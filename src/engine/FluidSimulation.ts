import * as THREE from "three";
import {
  FLUID_ADVECTION_FRAG,
  FLUID_BASE_VERT,
  FLUID_CLEAR_FRAG,
  FLUID_CURL_FRAG,
  FLUID_DISPLAY_FRAG,
  FLUID_DIVERGENCE_FRAG,
  FLUID_GRADIENT_SUBTRACT_FRAG,
  FLUID_MACCORMACK_FRAG,
  FLUID_PRESSURE_FRAG,
  FLUID_SEED_FRAG,
  FLUID_SPLAT_FRAG,
  FLUID_VORTICITY_FRAG,
} from "./shaders/fluid.glsl";
import type { ShaderUniformConfig } from "./types";

interface DoubleFBO {
  read: THREE.WebGLRenderTarget;
  write: THREE.WebGLRenderTarget;
  swap(): void;
  dispose(): void;
}

function createRenderTarget(
  width: number,
  height: number,
  type: THREE.TextureDataType,
  filter: THREE.MagnificationTextureFilter,
): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(width, height, {
    type,
    format: THREE.RGBAFormat,
    minFilter: filter,
    magFilter: filter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: false,
    stencilBuffer: false,
  });
}

function createDoubleFBO(
  width: number,
  height: number,
  type: THREE.TextureDataType,
  filter: THREE.MagnificationTextureFilter,
): DoubleFBO {
  let read = createRenderTarget(width, height, type, filter);
  let write = createRenderTarget(width, height, type, filter);
  return {
    get read() {
      return read;
    },
    get write() {
      return write;
    },
    swap() {
      const tmp = read;
      read = write;
      write = tmp;
    },
    dispose() {
      read.dispose();
      write.dispose();
    },
  };
}

export interface FluidSimulationOptions {
  resolution: number;
  renderTargetType: THREE.TextureDataType;
  linearFiltering: boolean;
}

/**
 * Multi-pass 2D incompressible Navier-Stokes UV blacklight paint-in-water solver.
 * Decouples fast velocity FBOs (128-192) from high-definition MacCormack pigment FBOs (512-1024)
 * so neon paint ribbons stay razor-sharp as the user stirs them.
 */
export class FluidSimulation {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera: THREE.OrthographicCamera;
  private readonly quadGeo: THREE.PlaneGeometry;
  private readonly passScene: THREE.Scene;
  private readonly passMesh: THREE.Mesh;

  private readonly renderTargetType: THREE.TextureDataType;
  private readonly filter: THREE.MagnificationTextureFilter;

  private simWidth: number;
  private simHeight: number;
  private dyeWidth: number;
  private dyeHeight: number;
  private aspectRatio = 16 / 9;

  private velocity!: DoubleFBO;
  private dye!: DoubleFBO;
  private dyePhiHat!: THREE.WebGLRenderTarget;
  private dyePhiHatRev!: THREE.WebGLRenderTarget;
  private pressure!: DoubleFBO;
  private curl!: THREE.WebGLRenderTarget;
  private divergence!: THREE.WebGLRenderTarget;

  private readonly clearMat: THREE.ShaderMaterial;
  private readonly seedMat: THREE.ShaderMaterial;
  private readonly splatMat: THREE.ShaderMaterial;
  private readonly curlMat: THREE.ShaderMaterial;
  private readonly vorticityMat: THREE.ShaderMaterial;
  private readonly divergenceMat: THREE.ShaderMaterial;
  private readonly pressureMat: THREE.ShaderMaterial;
  private readonly gradientSubtractMat: THREE.ShaderMaterial;
  private readonly advectionMat: THREE.ShaderMaterial;
  private readonly maccormackMat: THREE.ShaderMaterial;
  private readonly displayMat: THREE.ShaderMaterial;

  private pressureIterations = 14;
  private useMacCormack = true;
  private fastDisplay = false;
  private readonly texelSize = new THREE.Vector2(1 / 128, 1 / 128);
  private readonly dyeTexelSize = new THREE.Vector2(1 / 512, 1 / 512);

  constructor(renderer: THREE.WebGLRenderer, options: FluidSimulationOptions) {
    this.renderer = renderer;
    this.renderTargetType = options.renderTargetType;
    this.filter = options.linearFiltering ? THREE.LinearFilter : THREE.NearestFilter;

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeo = new THREE.PlaneGeometry(2, 2);
    this.passScene = new THREE.Scene();

    const makePass = (
      fragmentShader: string,
      uniforms: Record<string, THREE.IUniform>,
    ): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial({
        vertexShader: FLUID_BASE_VERT,
        fragmentShader,
        uniforms: {
          uTexelSize: { value: this.texelSize },
          ...uniforms,
        },
        depthTest: false,
        depthWrite: false,
        blending: THREE.NoBlending,
      });

    this.clearMat = makePass(FLUID_CLEAR_FRAG, {
      uTexture: { value: null },
      uValue: { value: 0.8 },
    });

    this.seedMat = makePass(FLUID_SEED_FRAG, {
      uSeed: { value: 1.0 },
    });

    this.splatMat = makePass(FLUID_SPLAT_FRAG, {
      uTarget: { value: null },
      uAspectRatio: { value: this.aspectRatio },
      uColor: { value: new THREE.Vector3() },
      uPoint: { value: new THREE.Vector2() },
      uRadius: { value: 0.0028 },
      uBlendMode: { value: 0.0 },
      uMixStrength: { value: 0.45 },
    });

    this.curlMat = makePass(FLUID_CURL_FRAG, {
      uVelocity: { value: null },
    });

    this.vorticityMat = makePass(FLUID_VORTICITY_FRAG, {
      uVelocity: { value: null },
      uCurl: { value: null },
      uCurlStrength: { value: 22.0 },
      uDt: { value: 0.016 },
    });

    this.divergenceMat = makePass(FLUID_DIVERGENCE_FRAG, {
      uVelocity: { value: null },
    });

    this.pressureMat = makePass(FLUID_PRESSURE_FRAG, {
      uPressure: { value: null },
      uDivergence: { value: null },
    });

    this.gradientSubtractMat = makePass(FLUID_GRADIENT_SUBTRACT_FRAG, {
      uPressure: { value: null },
      uVelocity: { value: null },
    });

    this.advectionMat = makePass(FLUID_ADVECTION_FRAG, {
      uVelocity: { value: null },
      uSource: { value: null },
      uVelTexelSize: { value: this.texelSize },
      uDt: { value: 0.016 },
      uDissipation: { value: 1.0 },
    });

    this.maccormackMat = makePass(FLUID_MACCORMACK_FRAG, {
      uVelocity: { value: null },
      uSource: { value: null },
      uPhiHat: { value: null },
      uPhiHatRev: { value: null },
      uVelTexelSize: { value: this.texelSize },
      uDyeTexelSize: { value: this.dyeTexelSize },
      uDt: { value: 0.016 },
      uDissipation: { value: 1.0 },
    });

    this.displayMat = makePass(FLUID_DISPLAY_FRAG, {
      uDye: { value: null },
      uVelocity: { value: null },
      uResolution: { value: new THREE.Vector2(1280, 720) },
      uTime: { value: 0 },
      uBloomIntensity: { value: 0.52 },
      uChromaticShift: { value: 0.12 },
      uLightMode: { value: 1.0 },
      uFastMode: { value: 0.0 },
    });

    this.passMesh = new THREE.Mesh(this.quadGeo, this.clearMat);
    this.passScene.add(this.passMesh);

    this.simWidth = 128;
    this.simHeight = 128;
    this.dyeWidth = 512;
    this.dyeHeight = 512;

    this.allocateBuffers(options.resolution);
  }

  public get velocityTexture(): THREE.Texture {
    return this.velocity.read.texture;
  }

  public get dyeTexture(): THREE.Texture {
    return this.dye.read.texture;
  }

  public get curlTexture(): THREE.Texture {
    return this.curl.texture;
  }

  public get resolution(): number {
    return this.dyeWidth;
  }

  public get velocityTexelSize(): THREE.Vector2 {
    return this.texelSize;
  }

  public setViewportSize(width: number, height: number): void {
    const safeW = Math.max(1, width);
    const safeH = Math.max(1, height);
    this.aspectRatio = safeW / safeH;
    (this.displayMat.uniforms["uResolution"]!.value as THREE.Vector2).set(safeW, safeH);
  }

  public rebuildResolution(resolution: number): void {
    const safeRes = Math.max(256, resolution);
    if (safeRes === this.dyeWidth) return;
    this.disposeBuffers();
    this.allocateBuffers(safeRes);
  }

  private allocateBuffers(baseRes: number): void {
    const dyeRes = Math.max(256, baseRes);
    const isLow = dyeRes <= 256;
    const isMed = dyeRes <= 512 && !isLow;

    this.pressureIterations = isLow ? 6 : isMed ? 10 : 14;
    this.useMacCormack = !isLow;
    this.fastDisplay = isLow;

    const simRes = isLow ? 96 : isMed ? 128 : 192;

    this.simWidth = simRes;
    this.simHeight = simRes;
    this.dyeWidth = dyeRes;
    this.dyeHeight = dyeRes;

    this.texelSize.set(1 / this.simWidth, 1 / this.simHeight);
    this.dyeTexelSize.set(1 / this.dyeWidth, 1 / this.dyeHeight);

    this.velocity = createDoubleFBO(
      this.simWidth,
      this.simHeight,
      this.renderTargetType,
      this.filter,
    );
    this.dye = createDoubleFBO(
      this.dyeWidth,
      this.dyeHeight,
      this.renderTargetType,
      this.filter,
    );
    this.dyePhiHat = createRenderTarget(
      this.dyeWidth,
      this.dyeHeight,
      this.renderTargetType,
      this.filter,
    );
    this.dyePhiHatRev = createRenderTarget(
      this.dyeWidth,
      this.dyeHeight,
      this.renderTargetType,
      this.filter,
    );
    this.pressure = createDoubleFBO(
      this.simWidth,
      this.simHeight,
      this.renderTargetType,
      THREE.NearestFilter,
    );
    this.curl = createRenderTarget(
      this.simWidth,
      this.simHeight,
      this.renderTargetType,
      this.filter,
    );
    this.divergence = createRenderTarget(
      this.simWidth,
      this.simHeight,
      this.renderTargetType,
      THREE.NearestFilter,
    );
  }

  private renderPass(
    material: THREE.ShaderMaterial,
    target: THREE.WebGLRenderTarget | null,
  ): void {
    this.passMesh.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.passScene, this.camera);
  }

  /**
   * Clears velocity, pressure, and pigment to pure dark UV water ahead of cursive write-on.
   */
  public clearTank(): void {
    this.clearMat.uniforms["uTexelSize"]!.value = this.texelSize;
    this.clearMat.uniforms["uTexture"]!.value = this.velocity.read.texture;
    this.clearMat.uniforms["uValue"]!.value = 0.0;
    this.renderPass(this.clearMat, this.velocity.write);
    this.velocity.swap();

    this.clearMat.uniforms["uTexture"]!.value = this.pressure.read.texture;
    this.renderPass(this.clearMat, this.pressure.write);
    this.pressure.swap();

    this.clearMat.uniforms["uTexelSize"]!.value = this.dyeTexelSize;
    this.clearMat.uniforms["uTexture"]!.value = this.dye.read.texture;
    this.renderPass(this.clearMat, this.dye.write);
    this.dye.swap();
  }

  /**
   * Resets velocity to calm space and pours sparse asymmetric atmospheric pockets.
   * No colors ever spawn randomly after this initial seed.
   */
  public seedContainer(seed = 1.0): void {
    this.clearTank();

    this.seedMat.uniforms["uTexelSize"]!.value = this.dyeTexelSize;
    this.seedMat.uniforms["uSeed"]!.value = seed;
    this.renderPass(this.seedMat, this.dye.write);
    this.dye.swap();
  }

  /**
   * Injects pure hydrodynamic velocity into the tank (zero dye or cursor glow).
   */
  public splatVelocity(
    x: number,
    y: number,
    dx: number,
    dy: number,
    radius = 0.0024,
  ): void {
    this.splatMat.uniforms["uTexelSize"]!.value = this.texelSize;
    this.splatMat.uniforms["uTarget"]!.value = this.velocity.read.texture;
    this.splatMat.uniforms["uAspectRatio"]!.value = this.aspectRatio;
    this.splatMat.uniforms["uBlendMode"]!.value = 0.0;
    (this.splatMat.uniforms["uPoint"]!.value as THREE.Vector2).set(x, y);
    (this.splatMat.uniforms["uColor"]!.value as THREE.Vector3).set(dx, dy, 0);
    this.splatMat.uniforms["uRadius"]!.value = radius;
    this.renderPass(this.splatMat, this.velocity.write);
    this.velocity.swap();
  }

  /**
   * Injects a smooth pigment stream (or dark obsidian current) from a perimeter edge nozzle
   * using soft pigment-mix blending weighted by a temporal sine envelope (zero popping/flashing).
   */
  public splatAtmospherePlume(
    x: number,
    y: number,
    dx: number,
    dy: number,
    color: [number, number, number],
    velRadius = 0.009,
    dyeRadius = 0.0075,
    mixStrength = 0.36,
  ): void {
    this.splatVelocity(x, y, dx, dy, velRadius);

    this.splatMat.uniforms["uTexelSize"]!.value = this.dyeTexelSize;
    this.splatMat.uniforms["uTarget"]!.value = this.dye.read.texture;
    this.splatMat.uniforms["uAspectRatio"]!.value = this.aspectRatio;
    this.splatMat.uniforms["uBlendMode"]!.value = 1.0;
    this.splatMat.uniforms["uMixStrength"]!.value = mixStrength;
    (this.splatMat.uniforms["uPoint"]!.value as THREE.Vector2).set(x, y);
    (this.splatMat.uniforms["uColor"]!.value as THREE.Vector3).set(
      color[0],
      color[1],
      color[2],
    );
    this.splatMat.uniforms["uRadius"]!.value = dyeRadius;
    this.renderPass(this.splatMat, this.dye.write);
    this.dye.swap();
  }

  public step(dt: number, uniforms: ShaderUniformConfig): void {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.033);

    // 1. Curl
    this.curlMat.uniforms["uTexelSize"]!.value = this.texelSize;
    this.curlMat.uniforms["uVelocity"]!.value = this.velocity.read.texture;
    this.renderPass(this.curlMat, this.curl);

    // 2. Vorticity confinement (rolls paint streams into delicate sharp tendrils)
    this.vorticityMat.uniforms["uTexelSize"]!.value = this.texelSize;
    this.vorticityMat.uniforms["uVelocity"]!.value = this.velocity.read.texture;
    this.vorticityMat.uniforms["uCurl"]!.value = this.curl.texture;
    this.vorticityMat.uniforms["uCurlStrength"]!.value =
      8.0 + uniforms.curlStrength * 16.0;
    this.vorticityMat.uniforms["uDt"]!.value = safeDt;
    this.renderPass(this.vorticityMat, this.velocity.write);
    this.velocity.swap();

    // 3. Divergence
    this.divergenceMat.uniforms["uTexelSize"]!.value = this.texelSize;
    this.divergenceMat.uniforms["uVelocity"]!.value = this.velocity.read.texture;
    this.renderPass(this.divergenceMat, this.divergence);

    // 4. Pressure relaxation
    this.clearMat.uniforms["uTexelSize"]!.value = this.texelSize;
    this.clearMat.uniforms["uTexture"]!.value = this.pressure.read.texture;
    this.clearMat.uniforms["uValue"]!.value = 0.82;
    this.renderPass(this.clearMat, this.pressure.write);
    this.pressure.swap();

    // 5. Jacobi pressure solver
    this.pressureMat.uniforms["uTexelSize"]!.value = this.texelSize;
    this.pressureMat.uniforms["uDivergence"]!.value = this.divergence.texture;
    for (let i = 0; i < this.pressureIterations; i += 1) {
      this.pressureMat.uniforms["uPressure"]!.value = this.pressure.read.texture;
      this.renderPass(this.pressureMat, this.pressure.write);
      this.pressure.swap();
    }

    // 6. Gradient subtraction (divergence-free projection)
    this.gradientSubtractMat.uniforms["uTexelSize"]!.value = this.texelSize;
    this.gradientSubtractMat.uniforms["uPressure"]!.value = this.pressure.read.texture;
    this.gradientSubtractMat.uniforms["uVelocity"]!.value = this.velocity.read.texture;
    this.renderPass(this.gradientSubtractMat, this.velocity.write);
    this.velocity.swap();

    // 7. Velocity advection
    const velocityDissipation = 0.99 - uniforms.viscosity * 0.052;
    this.advectionMat.uniforms["uTexelSize"]!.value = this.texelSize;
    this.advectionMat.uniforms["uVelTexelSize"]!.value = this.texelSize;
    this.advectionMat.uniforms["uVelocity"]!.value = this.velocity.read.texture;
    this.advectionMat.uniforms["uSource"]!.value = this.velocity.read.texture;
    this.advectionMat.uniforms["uDt"]!.value = safeDt;
    this.advectionMat.uniforms["uDissipation"]!.value = velocityDissipation;
    this.renderPass(this.advectionMat, this.velocity.write);
    this.velocity.swap();

    const pigmentRetention =
      uniforms.dissipation >= 0.994
        ? 1.0
        : THREE.MathUtils.clamp(0.995 + (uniforms.dissipation - 0.9) * 0.05, 0.995, 1.0);

    if (this.useMacCormack) {
      // 8. Second-order MacCormack pigment advection (desktop high/medium)
      this.advectionMat.uniforms["uTexelSize"]!.value = this.dyeTexelSize;
      this.advectionMat.uniforms["uVelTexelSize"]!.value = this.texelSize;
      this.advectionMat.uniforms["uVelocity"]!.value = this.velocity.read.texture;
      this.advectionMat.uniforms["uSource"]!.value = this.dye.read.texture;
      this.advectionMat.uniforms["uDt"]!.value = safeDt;
      this.advectionMat.uniforms["uDissipation"]!.value = 1.0;
      this.renderPass(this.advectionMat, this.dyePhiHat);

      this.advectionMat.uniforms["uSource"]!.value = this.dyePhiHat.texture;
      this.advectionMat.uniforms["uDt"]!.value = -safeDt;
      this.renderPass(this.advectionMat, this.dyePhiHatRev);

      this.maccormackMat.uniforms["uTexelSize"]!.value = this.dyeTexelSize;
      this.maccormackMat.uniforms["uVelTexelSize"]!.value = this.texelSize;
      this.maccormackMat.uniforms["uDyeTexelSize"]!.value = this.dyeTexelSize;
      this.maccormackMat.uniforms["uVelocity"]!.value = this.velocity.read.texture;
      this.maccormackMat.uniforms["uSource"]!.value = this.dye.read.texture;
      this.maccormackMat.uniforms["uPhiHat"]!.value = this.dyePhiHat.texture;
      this.maccormackMat.uniforms["uPhiHatRev"]!.value = this.dyePhiHatRev.texture;
      this.maccormackMat.uniforms["uDt"]!.value = safeDt;
      this.maccormackMat.uniforms["uDissipation"]!.value = pigmentRetention;
      this.renderPass(this.maccormackMat, this.dye.write);
      this.dye.swap();
    } else {
      // 8. Fast single-pass semi-Lagrangian dye advection on mobile low tier (3x lighter)
      this.advectionMat.uniforms["uTexelSize"]!.value = this.dyeTexelSize;
      this.advectionMat.uniforms["uVelTexelSize"]!.value = this.texelSize;
      this.advectionMat.uniforms["uVelocity"]!.value = this.velocity.read.texture;
      this.advectionMat.uniforms["uSource"]!.value = this.dye.read.texture;
      this.advectionMat.uniforms["uDt"]!.value = safeDt;
      this.advectionMat.uniforms["uDissipation"]!.value = pigmentRetention;
      this.renderPass(this.advectionMat, this.dye.write);
      this.dye.swap();
    }
  }

  public renderToScreen(
    elapsedTime: number,
    uniforms: ShaderUniformConfig,
    isLightMode: boolean,
  ): void {
    this.displayMat.uniforms["uDye"]!.value = this.dye.read.texture;
    this.displayMat.uniforms["uVelocity"]!.value = this.velocity.read.texture;
    this.displayMat.uniforms["uTime"]!.value = elapsedTime;
    this.displayMat.uniforms["uBloomIntensity"]!.value = uniforms.bloomIntensity;
    this.displayMat.uniforms["uChromaticShift"]!.value = uniforms.chromaticShift;
    this.displayMat.uniforms["uLightMode"]!.value = isLightMode ? 1.0 : 0.0;
    this.displayMat.uniforms["uFastMode"]!.value = this.fastDisplay ? 1.0 : 0.0;
    this.renderPass(this.displayMat, null);
  }

  private disposeBuffers(): void {
    this.velocity.dispose();
    this.dye.dispose();
    this.dyePhiHat.dispose();
    this.dyePhiHatRev.dispose();
    this.pressure.dispose();
    this.curl.dispose();
    this.divergence.dispose();
  }

  public dispose(): void {
    this.disposeBuffers();
    this.quadGeo.dispose();
    this.clearMat.dispose();
    this.seedMat.dispose();
    this.splatMat.dispose();
    this.curlMat.dispose();
    this.vorticityMat.dispose();
    this.divergenceMat.dispose();
    this.pressureMat.dispose();
    this.gradientSubtractMat.dispose();
    this.advectionMat.dispose();
    this.maccormackMat.dispose();
    this.displayMat.dispose();
  }
}
