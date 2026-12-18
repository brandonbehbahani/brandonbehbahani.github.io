import {
  clamp,
  createDataTexture,
  createDoubleFBO,
  GLProgram,
  probePositionFormat,
  type GLContext,
  type GLDoubleFBO,
  type GLFormatSpec,
  type GLFullscreenQuad,
  type Vec2,
} from "./gl";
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

/** Fixed 12x12 GPGPU grid (up to 144 discs) matching GRID_SIZE in SPHERE_ADVECT_FRAG */
const GPGPU_GRID = 12;
const MAX_DISCS = GPGPU_GRID * GPGPU_GRID;

export const QUALITY_TIER_SPHERES: Readonly<Record<QualityTier, number>> = {
  high: MAX_DISCS,
  medium: 108,
  low: 64,
  static: 0,
};

const SPHERE_COPY_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uSource;
  void main() {
    gl_FragColor = texture2D(uSource, vUv);
  }
`;

// 6 vertices (2 triangles) per unit [-1..1] quad
const QUAD_CORNERS: ReadonlyArray<[number, number]> = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

/**
 * Zero-dependency native WebGL2/1 flat 2D fluid-embedded geometric discs.
 * Uses a 12x12 GPGPU ping-pong FBO with damped velocity advection and pairwise PBD
 * non-overlapping separation.
 */
export class SphereField {
  private readonly gl: GLContext;
  private readonly quad: GLFullscreenQuad;
  private readonly posFmt: GLFormatSpec;

  private readonly copyProg: GLProgram;
  private readonly advectProg: GLProgram;
  private readonly renderProg: GLProgram;

  private vbo: WebGLBuffer | null = null;
  private posFBO: GLDoubleFBO | null = null;
  private initPosTex: WebGLTexture | null = null;
  private homeTex: WebGLTexture | null = null;
  private metaTex: WebGLTexture | null = null;
  private latestDyeTex: WebGLTexture | null = null;

  private count = 0;
  private aspectRatio = 16 / 9;
  private isLightMode: boolean;
  private fade = 0;
  private spawnScanCursor = 0;
  private pendingSpawn: { x: number; y: number; vx: number; vy: number } | null = null;
  private targetTopology: ParticleTopology = "fluid-wake";
  private readonly weights = {
    lattice: 0,
    wake: 1,
    network: 0,
  };

  constructor(
    gl: GLContext,
    isWebGL2: boolean,
    quad: GLFullscreenQuad,
    initialCount: number,
    isLightMode: boolean,
  ) {
    this.gl = gl;
    this.quad = quad;
    this.isLightMode = isLightMode;
    this.posFmt = probePositionFormat(gl, isWebGL2);

    this.copyProg = new GLProgram(gl, SPHERE_QUAD_VERT, SPHERE_COPY_FRAG);
    this.advectProg = new GLProgram(gl, SPHERE_QUAD_VERT, SPHERE_ADVECT_FRAG);
    this.renderProg = new GLProgram(gl, SPHERE_VERT, SPHERE_FRAG);

    this.rebuild(initialCount);
  }

  public get sphereCount(): number {
    return this.count;
  }

  public setTopology(topology: ParticleTopology): void {
    this.targetTopology = topology;
  }

  public setFadeInstant(): void {
    this.fade = 1;
  }

  public setLightMode(isLight: boolean): void {
    this.isLightMode = isLight;
  }

  public setViewportSize(width: number, height: number): void {
    this.aspectRatio = Math.max(1, width) / Math.max(1, height);
  }

  public queueSpawn(x: number, y: number, vx: number, vy: number): void {
    if (this.count === 0) return;
    this.pendingSpawn = { x, y, vx, vy };
  }

  public resetPositions(): void {
    if (!this.posFBO || !this.initPosTex) return;
    const gl = this.gl;
    gl.disable(gl.BLEND);
    this.copyProg.use();
    this.copyProg.setTex("uSource", 0, this.initPosTex);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.posFBO.read.fbo);
    gl.viewport(0, 0, GPGPU_GRID, GPGPU_GRID);
    this.quad.draw(this.copyProg);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.posFBO.write.fbo);
    gl.viewport(0, 0, GPGPU_GRID, GPGPU_GRID);
    this.quad.draw(this.copyProg);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  public rebuild(sphereCount: number): void {
    const gl = this.gl;
    const clamped = Math.min(MAX_DISCS, Math.max(0, Math.floor(sphereCount)));
    if (clamped === this.count && this.vbo) return;

    this.disposeDynamicResources();
    this.count = clamped;
    if (clamped === 0) return;

    const totalTexels = MAX_DISCS;
    const initPosData = new Float32Array(totalTexels * 4);
    const homeData = new Float32Array(totalTexels * 4);
    const metaData = new Float32Array(totalTexels * 4);
    // 6 vertices per disc, 4 floats per vertex: [quadX, quadY, dataU, dataV]
    const quadVerts = new Float32Array(clamped * 6 * 4);

    const rand = mulberry32(20260417);

    for (let i = 0; i < totalTexels; i += 1) {
      initPosData[i * 4] = -10;
      initPosData[i * 4 + 1] = -10;
      metaData[i * 4] = 0;
    }

    const initialVisible = Math.max(24, Math.floor(clamped * 0.58));

    const hubCount = 14;
    const hubs: Array<[number, number]> = [];
    for (let h = 0; h < hubCount; h += 1) {
      const angle = h * 2.399963229728653;
      const r = 0.14 + Math.sqrt(h / hubCount) * 0.3;
      hubs.push([0.5 + Math.cos(angle) * r * 1.15, 0.5 + Math.sin(angle) * r * 0.9]);
    }

    const cols = Math.ceil(Math.sqrt(initialVisible * 1.6));
    const rows = Math.ceil(initialVisible / cols);
    const cellW = 0.9 / Math.max(1, cols);
    const cellH = 0.86 / Math.max(1, rows);

    for (let i = 0; i < clamped; i += 1) {
      const tx = i % GPGPU_GRID;
      const ty = Math.floor(i / GPGPU_GRID);
      const dataU = (tx + 0.5) / GPGPU_GRID;
      const dataV = (ty + 0.5) / GPGPU_GRID;

      const vBase = i * 6 * 4;
      for (let c = 0; c < 6; c += 1) {
        const corner = QUAD_CORNERS[c]!;
        quadVerts[vBase + c * 4] = corner[0];
        quadVerts[vBase + c * 4 + 1] = corner[1];
        quadVerts[vBase + c * 4 + 2] = dataU;
        quadVerts[vBase + c * 4 + 3] = dataV;
      }

      const i4 = i * 4;
      const gridIdx = i % initialVisible;
      const col = gridIdx % cols;
      const row = Math.floor(gridIdx / cols);

      const latX = 0.05 + (col + 0.5) * cellW;
      const latY = 0.07 + (row + 0.5) * cellH;

      if (i < initialVisible) {
        initPosData[i4] = clamp(latX + (rand() - 0.5) * cellW * 0.45, 0.03, 0.97);
        initPosData[i4 + 1] = clamp(latY + (rand() - 0.5) * cellH * 0.45, 0.03, 0.97);
      } else {
        initPosData[i4] = -10;
        initPosData[i4 + 1] = -10;
      }
      initPosData[i4 + 2] = 0;
      initPosData[i4 + 3] = 0;

      const hubIdx = i % hubCount;
      const hubA = hubs[hubIdx]!;
      const localAngle =
        ((Math.floor(i / hubCount) * 2.39996) % (Math.PI * 2)) + rand() * 0.2;
      const ringR = 0.025 + Math.sqrt((Math.floor(i / hubCount) + 1) / 14) * 0.085;
      const netX = clamp(hubA[0] + Math.cos(localAngle) * ringR, 0.05, 0.95);
      const netY = clamp(hubA[1] + Math.sin(localAngle) * ringR, 0.05, 0.95);

      homeData[i4] = latX;
      homeData[i4 + 1] = latY;
      homeData[i4 + 2] = netX;
      homeData[i4 + 3] = netY;

      const sizeRoll = Math.pow(rand(), 2.2);
      const radiusNdc = 0.0042 + sizeRoll * 0.0096;
      const colorIndex = i % 3;
      const inertia = 1.15 - sizeRoll * 0.45;
      const opacity = 0.58 + rand() * 0.28;

      metaData[i4] = radiusNdc;
      metaData[i4 + 1] = colorIndex;
      metaData[i4 + 2] = inertia;
      metaData[i4 + 3] = opacity;
    }

    this.initPosTex = createDataTexture(gl, initPosData, GPGPU_GRID, this.posFmt);
    this.homeTex = createDataTexture(gl, homeData, GPGPU_GRID, this.posFmt);
    this.metaTex = createDataTexture(gl, metaData, GPGPU_GRID, this.posFmt);
    this.posFBO = createDoubleFBO(gl, GPGPU_GRID, GPGPU_GRID, this.posFmt, gl.NEAREST);

    this.resetPositions();

    const vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, quadVerts, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.vbo = vbo;
  }

  public update(
    dt: number,
    _uniforms: ShaderUniformConfig,
    velocityTex: WebGLTexture,
    velTexelSize: Vec2,
    dyeTex: WebGLTexture,
  ): void {
    if (!this.posFBO || !this.homeTex || !this.metaTex || this.count === 0) return;

    const gl = this.gl;
    const safeDt = Math.min(Math.max(dt, 0.001), 0.035);
    const damp = 1 - Math.exp(-safeDt * 3.2);
    const goalLattice = this.targetTopology === "lattice" ? 1 : 0;
    const goalWake = this.targetTopology === "fluid-wake" ? 1 : 0;
    const goalNetwork = this.targetTopology === "network" ? 1 : 0;

    this.weights.lattice += (goalLattice - this.weights.lattice) * damp;
    this.weights.wake += (goalWake - this.weights.wake) * damp;
    this.weights.network += (goalNetwork - this.weights.network) * damp;

    if (this.fade < 1) {
      this.fade = Math.min(1, this.fade + safeDt * 2.2);
    }

    const sum = Math.max(
      0.0001,
      this.weights.lattice + this.weights.wake + this.weights.network,
    );

    gl.disable(gl.BLEND);
    this.advectProg.use();
    this.advectProg.setTex("uPosTex", 0, this.posFBO.read.texture);
    this.advectProg.setTex("uHomeTex", 1, this.homeTex);
    this.advectProg.setTex("uMetaTex", 2, this.metaTex);
    this.advectProg.setTex("uVelocityTex", 3, velocityTex);
    this.advectProg.set2f("uVelTexelSize", velTexelSize.x, velTexelSize.y);
    this.advectProg.set1f("uAspectRatio", this.aspectRatio);
    this.advectProg.set1f("uDt", safeDt);
    this.advectProg.set1f("uWeightLattice", this.weights.lattice / sum);
    this.advectProg.set1f("uWeightWake", this.weights.wake / sum);
    this.advectProg.set1f("uWeightNetwork", this.weights.network / sum);

    if (this.pendingSpawn) {
      this.advectProg.set1f("uSpawnActive", 1.0);
      this.advectProg.set2f("uSpawnPos", this.pendingSpawn.x, this.pendingSpawn.y);
      this.advectProg.set2f("uSpawnVel", this.pendingSpawn.vx, this.pendingSpawn.vy);
      this.advectProg.set1f("uSpawnStartIdx", this.spawnScanCursor);
      this.spawnScanCursor = (this.spawnScanCursor + 17) % MAX_DISCS;
      this.pendingSpawn = null;
    } else {
      this.advectProg.set1f("uSpawnActive", 0.0);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.posFBO.write.fbo);
    gl.viewport(0, 0, GPGPU_GRID, GPGPU_GRID);
    this.quad.draw(this.advectProg);
    this.posFBO.swap();

    this.latestDyeTex = dyeTex;
  }

  public render(): void {
    if (
      !this.vbo ||
      !this.posFBO ||
      !this.metaTex ||
      !this.latestDyeTex ||
      this.count === 0
    ) {
      return;
    }

    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    this.renderProg.use();
    this.renderProg.setTex("uPosTex", 0, this.posFBO.read.texture);
    this.renderProg.setTex("uMetaTex", 1, this.metaTex);
    this.renderProg.setTex("uDyeTex", 2, this.latestDyeTex);
    this.renderProg.set1f("uAspectRatio", this.aspectRatio);
    this.renderProg.set1f("uLightMode", this.isLightMode ? 1.0 : 0.0);
    this.renderProg.set1f("uFade", this.fade);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    const posLoc = this.renderProg.attrib("position");
    const dataUvLoc = this.renderProg.attrib("aDataUv");
    if (posLoc >= 0) {
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 16, 0);
    }
    if (dataUvLoc >= 0) {
      gl.enableVertexAttribArray(dataUvLoc);
      gl.vertexAttribPointer(dataUvLoc, 2, gl.FLOAT, false, 16, 8);
    }

    gl.drawArrays(gl.TRIANGLES, 0, this.count * 6);

    if (posLoc >= 0) gl.disableVertexAttribArray(posLoc);
    if (dataUvLoc >= 0) gl.disableVertexAttribArray(dataUvLoc);
    gl.disable(gl.BLEND);
  }

  private disposeDynamicResources(): void {
    const gl = this.gl;
    if (this.vbo) {
      gl.deleteBuffer(this.vbo);
      this.vbo = null;
    }
    if (this.posFBO) {
      this.posFBO.dispose();
      this.posFBO = null;
    }
    if (this.initPosTex) {
      gl.deleteTexture(this.initPosTex);
      this.initPosTex = null;
    }
    if (this.homeTex) {
      gl.deleteTexture(this.homeTex);
      this.homeTex = null;
    }
    if (this.metaTex) {
      gl.deleteTexture(this.metaTex);
      this.metaTex = null;
    }
  }

  public dispose(): void {
    this.disposeDynamicResources();
    this.copyProg.dispose();
    this.advectProg.dispose();
    this.renderProg.dispose();
  }
}
