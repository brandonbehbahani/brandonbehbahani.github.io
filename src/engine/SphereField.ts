import * as THREE from "three";
import {
  SPHERE_ADVECT_FRAG,
  SPHERE_FRAG,
  SPHERE_QUAD_VERT,
  SPHERE_VERT,
} from "./shaders/spheres.glsl";
import type { ParticleTopology, QualityTier, ShaderUniformConfig } from "./types";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fixed 16x16 GPGPU grid (up to 256 discs) matching GRID_SIZE in SPHERE_ADVECT_FRAG */
const GPGPU_GRID = 16;
const MAX_DISCS = GPGPU_GRID * GPGPU_GRID;

export const QUALITY_TIER_SPHERES: Readonly<Record<QualityTier, number>> = {
  high: MAX_DISCS,
  medium: 204,
  low: 152,
  static: 0,
};

interface DoubleFBO {
  read: THREE.WebGLRenderTarget;
  write: THREE.WebGLRenderTarget;
  swap(): void;
  dispose(): void;
}

function probePositionTargetType(renderer: THREE.WebGLRenderer): THREE.TextureDataType {
  const gl = renderer.getContext();
  const tryType = (type: THREE.TextureDataType): boolean => {
    const rt = new THREE.WebGLRenderTarget(4, 4, {
      type,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });
    const prev = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(rt);
      return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    } catch {
      return false;
    } finally {
      renderer.setRenderTarget(prev);
      rt.dispose();
    }
  };

  if (tryType(THREE.FloatType)) return THREE.FloatType;
  if (tryType(THREE.HalfFloatType)) return THREE.HalfFloatType;
  return THREE.UnsignedByteType;
}

function createDataTexture(
  data: Float32Array,
  size: number,
  type: THREE.TextureDataType,
): THREE.DataTexture {
  if (type === THREE.HalfFloatType) {
    const half = new Uint16Array(data.length);
    for (let i = 0; i < data.length; i += 1) {
      half[i] = THREE.DataUtils.toHalfFloat(data[i] ?? 0);
    }
    const tex = new THREE.DataTexture(
      half,
      size,
      size,
      THREE.RGBAFormat,
      THREE.HalfFloatType,
    );
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    return tex;
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

function createDoublePositionFBO(size: number, type: THREE.TextureDataType): DoubleFBO {
  const opts: THREE.RenderTargetOptions = {
    type,
    format: THREE.RGBAFormat,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: false,
    stencilBuffer: false,
  };
  let read = new THREE.WebGLRenderTarget(size, size, opts);
  let write = new THREE.WebGLRenderTarget(size, size, opts);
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

/**
 * Flat 2D fluid-embedded Pink, Purple, and Blue geometric discs.
 * Uses a 14x14 GPGPU ping-pong FBO with heavily damped velocity advection and
 * pairwise non-overlapping PBD separation so discs glide calmly inside the fluid
 * with zero jitter, zero overlap, and zero 3D dome shading.
 */
export class SphereField {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly posTargetType: THREE.TextureDataType;

  private readonly simScene: THREE.Scene;
  private readonly simCamera: THREE.OrthographicCamera;
  private readonly simQuadGeo: THREE.PlaneGeometry;
  private readonly simMesh: THREE.Mesh;
  private readonly copyMat: THREE.ShaderMaterial;
  private readonly advectMat: THREE.ShaderMaterial;

  private readonly renderScene: THREE.Scene;
  private readonly renderCamera: THREE.OrthographicCamera;
  private readonly renderMat: THREE.ShaderMaterial;

  private geometry: THREE.InstancedBufferGeometry | null = null;
  private mesh: THREE.Mesh | null = null;
  private posFBO: DoubleFBO | null = null;
  private initPosTex: THREE.DataTexture | null = null;
  private homeTex: THREE.DataTexture | null = null;
  private metaTex: THREE.DataTexture | null = null;

  private count = 0;
  private aspectRatio = 16 / 9;
  private spawnScanCursor = 0;
  private pendingSpawn: { x: number; y: number; vx: number; vy: number } | null = null;
  private targetTopology: ParticleTopology = "fluid-wake";
  private readonly weights = {
    lattice: 0,
    wake: 1,
    network: 0,
  };

  constructor(renderer: THREE.WebGLRenderer, initialCount: number, isLightMode: boolean) {
    this.renderer = renderer;
    this.posTargetType = probePositionTargetType(renderer);

    this.simScene = new THREE.Scene();
    this.simCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.simQuadGeo = new THREE.PlaneGeometry(2, 2);

    this.copyMat = new THREE.ShaderMaterial({
      vertexShader: SPHERE_QUAD_VERT,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        uniform sampler2D uSource;
        void main() {
          gl_FragColor = texture2D(uSource, vUv);
        }
      `,
      uniforms: {
        uSource: { value: null },
      },
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });

    this.advectMat = new THREE.ShaderMaterial({
      vertexShader: SPHERE_QUAD_VERT,
      fragmentShader: SPHERE_ADVECT_FRAG,
      uniforms: {
        uPosTex: { value: null },
        uHomeTex: { value: null },
        uMetaTex: { value: null },
        uVelocityTex: { value: null },
        uVelTexelSize: { value: new THREE.Vector2(1 / 128, 1 / 128) },
        uAspectRatio: { value: this.aspectRatio },
        uDt: { value: 0.016 },
        uWeightLattice: { value: 0 },
        uWeightWake: { value: 1 },
        uWeightNetwork: { value: 0 },
        uSpawnActive: { value: 0 },
        uSpawnPos: { value: new THREE.Vector2(0.5, 0.5) },
        uSpawnVel: { value: new THREE.Vector2(0, 0) },
        uSpawnStartIdx: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });

    this.simMesh = new THREE.Mesh(this.simQuadGeo, this.copyMat);
    this.simScene.add(this.simMesh);

    this.renderScene = new THREE.Scene();
    this.renderCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1);
    this.renderMat = new THREE.ShaderMaterial({
      vertexShader: SPHERE_VERT,
      fragmentShader: SPHERE_FRAG,
      uniforms: {
        uPosTex: { value: null },
        uMetaTex: { value: null },
        uDyeTex: { value: null },
        uAspectRatio: { value: this.aspectRatio },
        uLightMode: { value: isLightMode ? 1.0 : 0.0 },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    this.rebuild(initialCount);
  }

  public get sphereCount(): number {
    return this.count;
  }

  public setTopology(topology: ParticleTopology): void {
    this.targetTopology = topology;
  }

  public setLightMode(isLight: boolean): void {
    this.renderMat.uniforms["uLightMode"]!.value = isLight ? 1.0 : 0.0;
  }

  public setViewportSize(width: number, height: number): void {
    this.aspectRatio = Math.max(1, width) / Math.max(1, height);
    this.advectMat.uniforms["uAspectRatio"]!.value = this.aspectRatio;
    this.renderMat.uniforms["uAspectRatio"]!.value = this.aspectRatio;
  }

  /**
   * Queues a single parked offscreen disc to be injected into the pool at an edge nozzle
   * with matching inward jet velocity on the next advection step (zero onscreen popping).
   */
  public queueSpawn(x: number, y: number, vx: number, vy: number): void {
    if (this.count === 0) return;
    this.pendingSpawn = { x, y, vx, vy };
  }

  public resetPositions(): void {
    if (!this.posFBO || !this.initPosTex) return;
    this.copyMat.uniforms["uSource"]!.value = this.initPosTex;
    this.simMesh.material = this.copyMat;

    const prevTarget = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.posFBO.read);
    this.renderer.render(this.simScene, this.simCamera);
    this.renderer.setRenderTarget(this.posFBO.write);
    this.renderer.render(this.simScene, this.simCamera);
    this.renderer.setRenderTarget(prevTarget);
  }

  public rebuild(sphereCount: number): void {
    const clamped = Math.min(MAX_DISCS, Math.max(0, Math.floor(sphereCount)));
    if (clamped === this.count && this.mesh) return;

    this.disposeDynamicResources();
    this.count = clamped;
    if (clamped === 0) return;

    const totalTexels = MAX_DISCS;
    const initPosData = new Float32Array(totalTexels * 4);
    const homeData = new Float32Array(totalTexels * 4);
    const metaData = new Float32Array(totalTexels * 4);
    const dataUvs = new Float32Array(clamped * 2);

    const rand = mulberry32(20260417);

    // Park unused texels far offscreen; reserve ~38% of active pool offscreen so
    // incoming edge jets immediately have fresh discs ready to inject into the scene
    for (let i = 0; i < totalTexels; i += 1) {
      initPosData[i * 4] = -10;
      initPosData[i * 4 + 1] = -10;
      metaData[i * 4] = 0;
    }

    const initialVisible = Math.max(32, Math.floor(clamped * 0.68));

    // 14 distributed network cluster hubs in [0..1] UV space
    const hubCount = 14;
    const hubs: Array<[number, number]> = [];
    for (let h = 0; h < hubCount; h += 1) {
      const angle = h * 2.399963229728653;
      const r = 0.14 + Math.sqrt(h / hubCount) * 0.3;
      hubs.push([0.5 + Math.cos(angle) * r * 1.15, 0.5 + Math.sin(angle) * r * 0.9]);
    }

    // Cleanly spaced non-overlapping initial Poisson-like stratified grid
    const cols = Math.ceil(Math.sqrt(initialVisible * 1.6));
    const rows = Math.ceil(initialVisible / cols);
    const cellW = 0.9 / Math.max(1, cols);
    const cellH = 0.86 / Math.max(1, rows);

    for (let i = 0; i < clamped; i += 1) {
      const tx = i % GPGPU_GRID;
      const ty = Math.floor(i / GPGPU_GRID);
      dataUvs[i * 2] = (tx + 0.5) / GPGPU_GRID;
      dataUvs[i * 2 + 1] = (ty + 0.5) / GPGPU_GRID;

      const i4 = i * 4;
      const gridIdx = i % initialVisible;
      const col = gridIdx % cols;
      const row = Math.floor(gridIdx / cols);

      const latX = 0.05 + (col + 0.5) * cellW;
      const latY = 0.07 + (row + 0.5) * cellH;

      if (i < initialVisible) {
        // Confine jitter strictly inside inner 45% of each cell so discs start 100% separated
        initPosData[i4] = THREE.MathUtils.clamp(
          latX + (rand() - 0.5) * cellW * 0.45,
          0.03,
          0.97,
        );
        initPosData[i4 + 1] = THREE.MathUtils.clamp(
          latY + (rand() - 0.5) * cellH * 0.45,
          0.03,
          0.97,
        );
      } else {
        // Reserve pool parked offscreen, ready to flow in inside edge fluid injections
        initPosData[i4] = -10;
        initPosData[i4 + 1] = -10;
      }
      initPosData[i4 + 2] = 0;
      initPosData[i4 + 3] = 0;

      // Network hub target (well-spaced ring around hub so discs don't stack on top of each other)
      const hubIdx = i % hubCount;
      const hubA = hubs[hubIdx]!;
      const localAngle =
        ((Math.floor(i / hubCount) * 2.39996) % (Math.PI * 2)) + rand() * 0.2;
      const ringR = 0.025 + Math.sqrt((Math.floor(i / hubCount) + 1) / 14) * 0.085;
      const netX = THREE.MathUtils.clamp(
        hubA[0] + Math.cos(localAngle) * ringR,
        0.05,
        0.95,
      );
      const netY = THREE.MathUtils.clamp(
        hubA[1] + Math.sin(localAngle) * ringR,
        0.05,
        0.95,
      );

      homeData[i4] = latX;
      homeData[i4 + 1] = latY;
      homeData[i4 + 2] = netX;
      homeData[i4 + 3] = netY;

      // Small varied 2D flat disc radii (~3.5px tiny dots to ~10.5px crisp discs)
      const sizeRoll = Math.pow(rand(), 2.2);
      const radiusNdc = 0.0042 + sizeRoll * 0.0096;
      const colorIndex = i % 3; // 0 = Pink, 1 = Purple, 2 = Blue
      const inertia = 1.15 - sizeRoll * 0.45;
      const opacity = 0.58 + rand() * 0.28;

      metaData[i4] = radiusNdc;
      metaData[i4 + 1] = colorIndex;
      metaData[i4 + 2] = inertia;
      metaData[i4 + 3] = opacity;
    }

    this.initPosTex = createDataTexture(initPosData, GPGPU_GRID, this.posTargetType);
    this.homeTex = createDataTexture(homeData, GPGPU_GRID, this.posTargetType);
    this.metaTex = createDataTexture(metaData, GPGPU_GRID, this.posTargetType);
    this.posFBO = createDoublePositionFBO(GPGPU_GRID, this.posTargetType);

    this.resetPositions();

    // Pure flat 2D instanced quads (2 triangles per disc — crisp SDF circles, zero 3D!)
    const baseQuad = new THREE.PlaneGeometry(2, 2);
    const instanced = new THREE.InstancedBufferGeometry();
    instanced.index = baseQuad.index;
    instanced.attributes = { ...baseQuad.attributes };
    instanced.instanceCount = clamped;
    instanced.setAttribute("aDataUv", new THREE.InstancedBufferAttribute(dataUvs, 2));

    this.geometry = instanced;
    this.mesh = new THREE.Mesh(instanced, this.renderMat);
    this.mesh.frustumCulled = false;
    this.renderScene.add(this.mesh);
  }

  public update(
    dt: number,
    _uniforms: ShaderUniformConfig,
    velocityTex: THREE.Texture,
    velTexelSize: THREE.Vector2,
    dyeTex: THREE.Texture,
  ): void {
    if (!this.posFBO || !this.homeTex || !this.metaTex || this.count === 0) return;

    const safeDt = Math.min(Math.max(dt, 0.001), 0.035);
    const damp = 1 - Math.exp(-safeDt * 3.2);
    const goalLattice = this.targetTopology === "lattice" ? 1 : 0;
    const goalWake = this.targetTopology === "fluid-wake" ? 1 : 0;
    const goalNetwork = this.targetTopology === "network" ? 1 : 0;

    this.weights.lattice += (goalLattice - this.weights.lattice) * damp;
    this.weights.wake += (goalWake - this.weights.wake) * damp;
    this.weights.network += (goalNetwork - this.weights.network) * damp;

    const sum = Math.max(
      0.0001,
      this.weights.lattice + this.weights.wake + this.weights.network,
    );

    this.advectMat.uniforms["uPosTex"]!.value = this.posFBO.read.texture;
    this.advectMat.uniforms["uHomeTex"]!.value = this.homeTex;
    this.advectMat.uniforms["uMetaTex"]!.value = this.metaTex;
    this.advectMat.uniforms["uVelocityTex"]!.value = velocityTex;
    (this.advectMat.uniforms["uVelTexelSize"]!.value as THREE.Vector2).copy(velTexelSize);
    this.advectMat.uniforms["uDt"]!.value = safeDt;
    this.advectMat.uniforms["uWeightLattice"]!.value = this.weights.lattice / sum;
    this.advectMat.uniforms["uWeightWake"]!.value = this.weights.wake / sum;
    this.advectMat.uniforms["uWeightNetwork"]!.value = this.weights.network / sum;

    if (this.pendingSpawn) {
      this.advectMat.uniforms["uSpawnActive"]!.value = 1.0;
      (this.advectMat.uniforms["uSpawnPos"]!.value as THREE.Vector2).set(
        this.pendingSpawn.x,
        this.pendingSpawn.y,
      );
      (this.advectMat.uniforms["uSpawnVel"]!.value as THREE.Vector2).set(
        this.pendingSpawn.vx,
        this.pendingSpawn.vy,
      );
      this.advectMat.uniforms["uSpawnStartIdx"]!.value = this.spawnScanCursor;
      this.spawnScanCursor = (this.spawnScanCursor + 17) % MAX_DISCS;
      this.pendingSpawn = null;
    } else {
      this.advectMat.uniforms["uSpawnActive"]!.value = 0.0;
    }

    this.simMesh.material = this.advectMat;
    this.renderer.setRenderTarget(this.posFBO.write);
    this.renderer.render(this.simScene, this.simCamera);
    this.posFBO.swap();

    this.renderMat.uniforms["uPosTex"]!.value = this.posFBO.read.texture;
    this.renderMat.uniforms["uMetaTex"]!.value = this.metaTex;
    this.renderMat.uniforms["uDyeTex"]!.value = dyeTex;
  }

  public render(): void {
    if (!this.mesh || this.count === 0) return;
    this.renderer.setRenderTarget(null);
    const prevAutoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;
    this.renderer.render(this.renderScene, this.renderCamera);
    this.renderer.autoClear = prevAutoClear;
  }

  private disposeDynamicResources(): void {
    if (this.mesh) {
      this.renderScene.remove(this.mesh);
      this.mesh = null;
    }
    if (this.geometry) {
      this.geometry.dispose();
      this.geometry = null;
    }
    if (this.posFBO) {
      this.posFBO.dispose();
      this.posFBO = null;
    }
    if (this.initPosTex) {
      this.initPosTex.dispose();
      this.initPosTex = null;
    }
    if (this.homeTex) {
      this.homeTex.dispose();
      this.homeTex = null;
    }
    if (this.metaTex) {
      this.metaTex.dispose();
      this.metaTex = null;
    }
  }

  public dispose(): void {
    this.disposeDynamicResources();
    this.simQuadGeo.dispose();
    this.copyMat.dispose();
    this.advectMat.dispose();
    this.renderMat.dispose();
  }
}
