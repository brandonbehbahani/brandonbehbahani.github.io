import {
  clamp,
  createDoubleFBO,
  createRenderTarget,
  GLProgram,
  type GLContext,
  type GLDoubleFBO,
  type GLFormatSpec,
  type GLFullscreenQuad,
  type GLRenderTarget,
  type Vec2,
} from "./gl";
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

export interface FluidSimulationOptions {
  resolution: number;
  formatSpec: GLFormatSpec;
  linearFiltering: boolean;
}

/**
 * Zero-dependency native WebGL2/1 2D incompressible Navier-Stokes atmospheric fluid solver.
 * Decouples fast velocity FBOs (96-192) from MacCormack pigment FBOs (256-1024).
 */
export class FluidSimulation {
  private readonly gl: GLContext;
  private readonly quad: GLFullscreenQuad;
  private readonly formatSpec: GLFormatSpec;
  private readonly filter: number;

  private simWidth = 128;
  private simHeight = 128;
  private dyeWidth = 512;
  private dyeHeight = 512;
  private viewportWidth = 1280;
  private viewportHeight = 720;
  private aspectRatio = 16 / 9;

  private velocity!: GLDoubleFBO;
  private dye!: GLDoubleFBO;
  private dyePhiHat: GLRenderTarget | null = null;
  private dyePhiHatRev: GLRenderTarget | null = null;
  private pressure!: GLDoubleFBO;
  private curl!: GLRenderTarget;
  private divergence!: GLRenderTarget;

  private readonly clearProg: GLProgram;
  private readonly seedProg: GLProgram;
  private readonly splatProg: GLProgram;
  private readonly curlProg: GLProgram;
  private readonly vorticityProg: GLProgram;
  private readonly divergenceProg: GLProgram;
  private readonly pressureProg: GLProgram;
  private readonly gradientSubtractProg: GLProgram;
  private readonly advectionProg: GLProgram;
  private maccormackProg: GLProgram | null = null;
  private readonly displayProg: GLProgram;

  private pressureIterations = 14;
  private useMacCormack = true;
  private fastDisplay = false;
  private readonly texelSize: Vec2 = { x: 1 / 128, y: 1 / 128 };
  private readonly dyeTexelSize: Vec2 = { x: 1 / 512, y: 1 / 512 };

  constructor(gl: GLContext, quad: GLFullscreenQuad, options: FluidSimulationOptions) {
    this.gl = gl;
    this.quad = quad;
    this.formatSpec = options.formatSpec;
    this.filter = options.linearFiltering ? gl.LINEAR : gl.NEAREST;

    this.clearProg = new GLProgram(gl, FLUID_BASE_VERT, FLUID_CLEAR_FRAG);
    this.seedProg = new GLProgram(gl, FLUID_BASE_VERT, FLUID_SEED_FRAG);
    this.splatProg = new GLProgram(gl, FLUID_BASE_VERT, FLUID_SPLAT_FRAG);
    this.curlProg = new GLProgram(gl, FLUID_BASE_VERT, FLUID_CURL_FRAG);
    this.vorticityProg = new GLProgram(gl, FLUID_BASE_VERT, FLUID_VORTICITY_FRAG);
    this.divergenceProg = new GLProgram(gl, FLUID_BASE_VERT, FLUID_DIVERGENCE_FRAG);
    this.pressureProg = new GLProgram(gl, FLUID_BASE_VERT, FLUID_PRESSURE_FRAG);
    this.gradientSubtractProg = new GLProgram(
      gl,
      FLUID_BASE_VERT,
      FLUID_GRADIENT_SUBTRACT_FRAG,
    );
    this.advectionProg = new GLProgram(gl, FLUID_BASE_VERT, FLUID_ADVECTION_FRAG);
    this.displayProg = new GLProgram(gl, FLUID_BASE_VERT, FLUID_DISPLAY_FRAG);

    this.allocateBuffers(options.resolution);
  }

  public get velocityTexture(): WebGLTexture {
    return this.velocity.read.texture;
  }

  public get dyeTexture(): WebGLTexture {
    return this.dye.read.texture;
  }

  public get curlTexture(): WebGLTexture {
    return this.curl.texture;
  }

  public get resolution(): number {
    return this.dyeWidth;
  }

  public get velocityTexelSize(): Vec2 {
    return this.texelSize;
  }

  public setViewportSize(width: number, height: number): void {
    this.viewportWidth = Math.max(1, width);
    this.viewportHeight = Math.max(1, height);
    this.aspectRatio = this.viewportWidth / this.viewportHeight;
  }

  public rebuildResolution(resolution: number): void {
    const safeRes = Math.max(256, resolution);
    if (safeRes === this.dyeWidth) return;
    this.disposeBuffers();
    this.allocateBuffers(safeRes);
  }

  private allocateBuffers(baseRes: number): void {
    const gl = this.gl;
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

    this.texelSize.x = 1 / this.simWidth;
    this.texelSize.y = 1 / this.simHeight;
    this.dyeTexelSize.x = 1 / this.dyeWidth;
    this.dyeTexelSize.y = 1 / this.dyeHeight;

    this.velocity = createDoubleFBO(
      gl,
      this.simWidth,
      this.simHeight,
      this.formatSpec,
      this.filter,
    );
    this.dye = createDoubleFBO(
      gl,
      this.dyeWidth,
      this.dyeHeight,
      this.formatSpec,
      this.filter,
    );

    if (this.useMacCormack) {
      if (!this.maccormackProg) {
        this.maccormackProg = new GLProgram(gl, FLUID_BASE_VERT, FLUID_MACCORMACK_FRAG);
      }
      this.dyePhiHat = createRenderTarget(
        gl,
        this.dyeWidth,
        this.dyeHeight,
        this.formatSpec,
        this.filter,
      );
      this.dyePhiHatRev = createRenderTarget(
        gl,
        this.dyeWidth,
        this.dyeHeight,
        this.formatSpec,
        this.filter,
      );
    } else {
      this.dyePhiHat = null;
      this.dyePhiHatRev = null;
    }

    this.pressure = createDoubleFBO(
      gl,
      this.simWidth,
      this.simHeight,
      this.formatSpec,
      gl.NEAREST,
    );
    this.curl = createRenderTarget(
      gl,
      this.simWidth,
      this.simHeight,
      this.formatSpec,
      this.filter,
    );
    this.divergence = createRenderTarget(
      gl,
      this.simWidth,
      this.simHeight,
      this.formatSpec,
      gl.NEAREST,
    );
  }

  private bindTarget(target: GLRenderTarget | null): void {
    const gl = this.gl;
    gl.disable(gl.BLEND);
    if (target) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.viewport(0, 0, target.width, target.height);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    }
  }

  public clearTank(): void {
    this.clearProg.use();
    this.clearProg.set2f("uTexelSize", this.texelSize.x, this.texelSize.y);
    this.clearProg.set1f("uValue", 0.0);

    this.clearProg.setTex("uTexture", 0, this.velocity.read.texture);
    this.bindTarget(this.velocity.write);
    this.quad.draw(this.clearProg);
    this.velocity.swap();

    this.clearProg.setTex("uTexture", 0, this.pressure.read.texture);
    this.bindTarget(this.pressure.write);
    this.quad.draw(this.clearProg);
    this.pressure.swap();

    this.clearProg.set2f("uTexelSize", this.dyeTexelSize.x, this.dyeTexelSize.y);
    this.clearProg.setTex("uTexture", 0, this.dye.read.texture);
    this.bindTarget(this.dye.write);
    this.quad.draw(this.clearProg);
    this.dye.swap();
  }

  public seedContainer(seed = 1.0): void {
    this.clearTank();
    this.seedProg.use();
    this.seedProg.set2f("uTexelSize", this.dyeTexelSize.x, this.dyeTexelSize.y);
    this.seedProg.set1f("uSeed", seed);
    this.bindTarget(this.dye.write);
    this.quad.draw(this.seedProg);
    this.dye.swap();
  }

  public splatVelocity(
    x: number,
    y: number,
    dx: number,
    dy: number,
    radius = 0.0024,
  ): void {
    this.splatProg.use();
    this.splatProg.set2f("uTexelSize", this.texelSize.x, this.texelSize.y);
    this.splatProg.setTex("uTarget", 0, this.velocity.read.texture);
    this.splatProg.set1f("uAspectRatio", this.aspectRatio);
    this.splatProg.set1f("uBlendMode", 0.0);
    this.splatProg.set1f("uMixStrength", 0.45);
    this.splatProg.set2f("uPoint", x, y);
    this.splatProg.set3f("uColor", dx, dy, 0);
    this.splatProg.set1f("uRadius", radius);
    this.bindTarget(this.velocity.write);
    this.quad.draw(this.splatProg);
    this.velocity.swap();
  }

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

    this.splatProg.use();
    this.splatProg.set2f("uTexelSize", this.dyeTexelSize.x, this.dyeTexelSize.y);
    this.splatProg.setTex("uTarget", 0, this.dye.read.texture);
    this.splatProg.set1f("uAspectRatio", this.aspectRatio);
    this.splatProg.set1f("uBlendMode", 1.0);
    this.splatProg.set1f("uMixStrength", mixStrength);
    this.splatProg.set2f("uPoint", x, y);
    this.splatProg.set3f("uColor", color[0], color[1], color[2]);
    this.splatProg.set1f("uRadius", dyeRadius);
    this.bindTarget(this.dye.write);
    this.quad.draw(this.splatProg);
    this.dye.swap();
  }

  public step(dt: number, uniforms: ShaderUniformConfig): void {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.033);

    // 1. Curl
    this.curlProg.use();
    this.curlProg.set2f("uTexelSize", this.texelSize.x, this.texelSize.y);
    this.curlProg.setTex("uVelocity", 0, this.velocity.read.texture);
    this.bindTarget(this.curl);
    this.quad.draw(this.curlProg);

    // 2. Vorticity confinement + prevailing westward current
    this.vorticityProg.use();
    this.vorticityProg.set2f("uTexelSize", this.texelSize.x, this.texelSize.y);
    this.vorticityProg.setTex("uVelocity", 0, this.velocity.read.texture);
    this.vorticityProg.setTex("uCurl", 1, this.curl.texture);
    this.vorticityProg.set1f("uCurlStrength", 8.0 + uniforms.curlStrength * 16.0);
    this.vorticityProg.set1f("uDt", safeDt);
    this.bindTarget(this.velocity.write);
    this.quad.draw(this.vorticityProg);
    this.velocity.swap();

    // 3. Divergence
    this.divergenceProg.use();
    this.divergenceProg.set2f("uTexelSize", this.texelSize.x, this.texelSize.y);
    this.divergenceProg.setTex("uVelocity", 0, this.velocity.read.texture);
    this.bindTarget(this.divergence);
    this.quad.draw(this.divergenceProg);

    // 4. Pressure relaxation
    this.clearProg.use();
    this.clearProg.set2f("uTexelSize", this.texelSize.x, this.texelSize.y);
    this.clearProg.setTex("uTexture", 0, this.pressure.read.texture);
    this.clearProg.set1f("uValue", 0.82);
    this.bindTarget(this.pressure.write);
    this.quad.draw(this.clearProg);
    this.pressure.swap();

    // 5. Jacobi pressure solver
    this.pressureProg.use();
    this.pressureProg.set2f("uTexelSize", this.texelSize.x, this.texelSize.y);
    this.pressureProg.setTex("uDivergence", 1, this.divergence.texture);
    for (let i = 0; i < this.pressureIterations; i += 1) {
      this.pressureProg.setTex("uPressure", 0, this.pressure.read.texture);
      this.bindTarget(this.pressure.write);
      this.quad.draw(this.pressureProg);
      this.pressure.swap();
    }

    // 6. Gradient subtraction (divergence-free projection)
    this.gradientSubtractProg.use();
    this.gradientSubtractProg.set2f("uTexelSize", this.texelSize.x, this.texelSize.y);
    this.gradientSubtractProg.setTex("uPressure", 0, this.pressure.read.texture);
    this.gradientSubtractProg.setTex("uVelocity", 1, this.velocity.read.texture);
    this.bindTarget(this.velocity.write);
    this.quad.draw(this.gradientSubtractProg);
    this.velocity.swap();

    // 7. Velocity advection
    const velocityDissipation = 0.99 - uniforms.viscosity * 0.052;
    this.advectionProg.use();
    this.advectionProg.set2f("uTexelSize", this.texelSize.x, this.texelSize.y);
    this.advectionProg.set2f("uVelTexelSize", this.texelSize.x, this.texelSize.y);
    this.advectionProg.setTex("uVelocity", 0, this.velocity.read.texture);
    this.advectionProg.setTex("uSource", 1, this.velocity.read.texture);
    this.advectionProg.set1f("uDt", safeDt);
    this.advectionProg.set1f("uDissipation", velocityDissipation);
    this.bindTarget(this.velocity.write);
    this.quad.draw(this.advectionProg);
    this.velocity.swap();

    const pigmentRetention =
      uniforms.dissipation >= 0.994
        ? 1.0
        : clamp(0.995 + (uniforms.dissipation - 0.9) * 0.05, 0.995, 1.0);

    if (
      this.useMacCormack &&
      this.maccormackProg &&
      this.dyePhiHat &&
      this.dyePhiHatRev
    ) {
      // 8. Second-order MacCormack pigment advection (desktop high/medium)
      this.advectionProg.use();
      this.advectionProg.set2f("uTexelSize", this.dyeTexelSize.x, this.dyeTexelSize.y);
      this.advectionProg.set2f("uVelTexelSize", this.texelSize.x, this.texelSize.y);
      this.advectionProg.setTex("uVelocity", 0, this.velocity.read.texture);
      this.advectionProg.setTex("uSource", 1, this.dye.read.texture);
      this.advectionProg.set1f("uDt", safeDt);
      this.advectionProg.set1f("uDissipation", 1.0);
      this.bindTarget(this.dyePhiHat);
      this.quad.draw(this.advectionProg);

      this.advectionProg.setTex("uSource", 1, this.dyePhiHat.texture);
      this.advectionProg.set1f("uDt", -safeDt);
      this.bindTarget(this.dyePhiHatRev);
      this.quad.draw(this.advectionProg);

      this.maccormackProg.use();
      this.maccormackProg.set2f("uTexelSize", this.dyeTexelSize.x, this.dyeTexelSize.y);
      this.maccormackProg.set2f("uVelTexelSize", this.texelSize.x, this.texelSize.y);
      this.maccormackProg.set2f(
        "uDyeTexelSize",
        this.dyeTexelSize.x,
        this.dyeTexelSize.y,
      );
      this.maccormackProg.setTex("uVelocity", 0, this.velocity.read.texture);
      this.maccormackProg.setTex("uSource", 1, this.dye.read.texture);
      this.maccormackProg.setTex("uPhiHat", 2, this.dyePhiHat.texture);
      this.maccormackProg.setTex("uPhiHatRev", 3, this.dyePhiHatRev.texture);
      this.maccormackProg.set1f("uDt", safeDt);
      this.maccormackProg.set1f("uDissipation", pigmentRetention);
      this.bindTarget(this.dye.write);
      this.quad.draw(this.maccormackProg);
      this.dye.swap();
    } else {
      // 8. Fast single-pass semi-Lagrangian dye advection on mobile low tier
      this.advectionProg.use();
      this.advectionProg.set2f("uTexelSize", this.dyeTexelSize.x, this.dyeTexelSize.y);
      this.advectionProg.set2f("uVelTexelSize", this.texelSize.x, this.texelSize.y);
      this.advectionProg.setTex("uVelocity", 0, this.velocity.read.texture);
      this.advectionProg.setTex("uSource", 1, this.dye.read.texture);
      this.advectionProg.set1f("uDt", safeDt);
      this.advectionProg.set1f("uDissipation", pigmentRetention);
      this.bindTarget(this.dye.write);
      this.quad.draw(this.advectionProg);
      this.dye.swap();
    }
  }

  public renderToScreen(
    elapsedTime: number,
    uniforms: ShaderUniformConfig,
    isLightMode: boolean,
  ): void {
    this.displayProg.use();
    this.displayProg.set2f("uTexelSize", this.dyeTexelSize.x, this.dyeTexelSize.y);
    this.displayProg.setTex("uDye", 0, this.dye.read.texture);
    this.displayProg.setTex("uVelocity", 1, this.velocity.read.texture);
    this.displayProg.set2f("uResolution", this.viewportWidth, this.viewportHeight);
    this.displayProg.set1f("uTime", elapsedTime);
    this.displayProg.set1f("uBloomIntensity", uniforms.bloomIntensity);
    this.displayProg.set1f("uChromaticShift", uniforms.chromaticShift);
    this.displayProg.set1f("uLightMode", isLightMode ? 1.0 : 0.0);
    this.displayProg.set1f("uFastMode", this.fastDisplay ? 1.0 : 0.0);
    this.bindTarget(null);
    this.quad.draw(this.displayProg);
  }

  private disposeBuffers(): void {
    this.velocity.dispose();
    this.dye.dispose();
    this.dyePhiHat?.dispose();
    this.dyePhiHatRev?.dispose();
    this.pressure.dispose();
    this.curl.dispose();
    this.divergence.dispose();
  }

  public dispose(): void {
    this.disposeBuffers();
    this.clearProg.dispose();
    this.seedProg.dispose();
    this.splatProg.dispose();
    this.curlProg.dispose();
    this.vorticityProg.dispose();
    this.divergenceProg.dispose();
    this.pressureProg.dispose();
    this.gradientSubtractProg.dispose();
    this.advectionProg.dispose();
    this.maccormackProg?.dispose();
    this.displayProg.dispose();
  }
}
