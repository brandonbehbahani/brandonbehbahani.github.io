import {
  GLProgram,
  writeLookAtMat4,
  writePerspectiveMat4,
  type GLContext,
  type Vec2,
} from "./gl";
import { PARTICLE_FRAG, PARTICLE_VERT } from "./shaders/particles.glsl";
import type { ParticleTopology, ShaderUniformConfig } from "./types";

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

/**
 * Zero-dependency native WebGL2/1 GPU-coupled particle system (1.8k - 24k vertices
 * in a single interleaved VBO draw call) morphing between lattice, fluid-wake, and network.
 */
export class ParticleField {
  private readonly gl: GLContext;
  private readonly prog: GLProgram;
  private vbo: WebGLBuffer | null = null;
  private count = 0;

  private isLightMode = true;
  private dpr = 1;
  private fade = 0;
  private aspect = 16 / 9;
  private camX = 0;
  private camY = 0;
  private readonly projMatrix = new Float32Array(16);
  private readonly viewMatrix = new Float32Array(16);

  private targetTopology: ParticleTopology = "fluid-wake";
  private readonly weights = {
    lattice: 0,
    wake: 1,
    network: 0,
  };

  // Cached per-frame draw state
  private elapsedTime = 0;
  private curlStrength = 0.85;
  private pointerForce = 1.25;
  private bloomIntensity = 0.55;
  private chromaticShift = 0.18;
  private pointerX = 0;
  private pointerY = 0;
  private velocityTex: WebGLTexture | null = null;
  private dyeTex: WebGLTexture | null = null;
  private curlTex: WebGLTexture | null = null;

  constructor(gl: GLContext, initialCount: number, dpr: number) {
    this.gl = gl;
    this.dpr = dpr;
    this.prog = new GLProgram(gl, PARTICLE_VERT, PARTICLE_FRAG);
    writePerspectiveMat4(this.projMatrix, 48, this.aspect, 0.1, 40);
    writeLookAtMat4(this.viewMatrix, 0, 0, 7.6);
    this.rebuild(initialCount);
  }

  public get particleCount(): number {
    return this.count;
  }

  public get topology(): ParticleTopology {
    return this.targetTopology;
  }

  public setFadeInstant(): void {
    this.fade = 1;
  }

  public setLightMode(isLight: boolean): void {
    this.isLightMode = isLight;
  }

  public setTopology(topology: ParticleTopology): void {
    this.targetTopology = topology;
  }

  public setViewport(width: number, height: number, dpr: number): void {
    this.aspect = Math.max(1, width) / Math.max(1, height);
    this.dpr = dpr;
    writePerspectiveMat4(this.projMatrix, 48, this.aspect, 0.1, 40);
  }

  public rebuild(particleCount: number): void {
    const gl = this.gl;
    const clamped = Math.max(0, Math.floor(particleCount));
    if (clamped === this.count && this.vbo) return;

    if (this.vbo) {
      gl.deleteBuffer(this.vbo);
      this.vbo = null;
    }

    this.count = clamped;
    if (clamped === 0) return;

    const rand = mulberry32(20261216);

    // 13 floats per vertex: position(3), aWakePos(3), aNetworkPos(3), aRandom(3), aSeed(1)
    const strideFloats = 13;
    const interleaved = new Float32Array(clamped * strideFloats);

    const layers = 4;
    const perLayer = Math.ceil(clamped / layers);
    const cols = Math.ceil(Math.sqrt(perLayer * 1.65));
    const rows = Math.ceil(perLayer / cols);

    const hubCount = 14;
    const hubs: Array<[number, number, number]> = [];
    for (let h = 0; h < hubCount; h += 1) {
      const goldenAngle = h * 2.399963229728653;
      const radius = 1.4 + Math.sqrt(h / hubCount) * 3.1;
      const hx = Math.cos(goldenAngle) * radius * 1.28;
      const hy = Math.sin(goldenAngle) * radius * 0.78;
      const hz = (rand() - 0.5) * 2.4;
      hubs.push([hx, hy, hz]);
    }

    for (let i = 0; i < clamped; i += 1) {
      const o = i * strideFloats;

      // Topology A: Ordered Architectural Lattice
      const layerIdx = Math.floor(i / perLayer);
      const idxInLayer = i % perLayer;
      const col = idxInLayer % cols;
      const row = Math.floor(idxInLayer / cols);

      const u = cols > 1 ? col / (cols - 1) - 0.5 : 0;
      const v = rows > 1 ? row / (rows - 1) - 0.5 : 0;
      const w = layers > 1 ? layerIdx / (layers - 1) - 0.5 : 0;
      const terrace = Math.sin(u * Math.PI * 3.0) * Math.cos(v * Math.PI * 2.0) * 0.28;

      interleaved[o] = u * 11.2;
      interleaved[o + 1] = v * 6.4;
      interleaved[o + 2] = w * 2.2 + terrace;

      // Topology B: Aerodynamic Fluid-Wake Stream Ribbons
      const ribbonCount = 18;
      const ribbonIdx = i % ribbonCount;
      const ribbonY = (ribbonIdx / (ribbonCount - 1) - 0.5) * 5.8;
      const streamX = (rand() - 0.5) * 12.0;
      const waveY =
        Math.sin(streamX * 0.65 + ribbonIdx * 0.55) * 0.42 + (rand() - 0.5) * 0.22;
      const waveZ =
        Math.cos(streamX * 0.5 - ribbonIdx * 0.4) * 1.15 + (rand() - 0.5) * 0.45;

      interleaved[o + 3] = streamX;
      interleaved[o + 4] = ribbonY + waveY;
      interleaved[o + 5] = waveZ;

      // Topology C: Neural / Distributed Network Topology
      const isBridge = i % 3 === 0;
      const hubA = hubs[i % hubCount]!;
      if (isBridge) {
        const hubB = hubs[(i + 1 + (i % 4)) % hubCount]!;
        const t = rand();
        const jitter = 0.085;
        interleaved[o + 6] = hubA[0] + (hubB[0] - hubA[0]) * t + (rand() - 0.5) * jitter;
        interleaved[o + 7] = hubA[1] + (hubB[1] - hubA[1]) * t + (rand() - 0.5) * jitter;
        interleaved[o + 8] = hubA[2] + (hubB[2] - hubA[2]) * t + (rand() - 0.5) * jitter;
      } else {
        const theta = rand() * Math.PI * 2;
        const phi = Math.acos(2 * rand() - 1);
        const r = Math.pow(rand(), 1.8) * 0.72;
        interleaved[o + 6] = hubA[0] + r * Math.sin(phi) * Math.cos(theta);
        interleaved[o + 7] = hubA[1] + r * Math.sin(phi) * Math.sin(theta);
        interleaved[o + 8] = hubA[2] + r * Math.cos(phi);
      }

      // Per-particle styling attributes
      interleaved[o + 9] = rand();
      interleaved[o + 10] = rand();
      interleaved[o + 11] = rand();
      interleaved[o + 12] = rand() * 100.0;
    }

    const vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, interleaved, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.vbo = vbo;
  }

  public update(
    dt: number,
    elapsedTime: number,
    uniforms: ShaderUniformConfig,
    pointerNdc: Vec2,
    velocityTex: WebGLTexture,
    dyeTex: WebGLTexture,
    curlTex: WebGLTexture,
  ): void {
    const damp = 1 - Math.exp(-Math.min(dt, 0.05) * 4.2);
    const goalLattice = this.targetTopology === "lattice" ? 1 : 0;
    const goalWake = this.targetTopology === "fluid-wake" ? 1 : 0;
    const goalNetwork = this.targetTopology === "network" ? 1 : 0;

    this.weights.lattice += (goalLattice - this.weights.lattice) * damp;
    this.weights.wake += (goalWake - this.weights.wake) * damp;
    this.weights.network += (goalNetwork - this.weights.network) * damp;

    if (this.fade < 1) {
      this.fade = Math.min(1, this.fade + Math.min(dt, 0.05) * 2.4);
    }

    this.elapsedTime = elapsedTime;
    this.curlStrength = uniforms.curlStrength;
    this.pointerForce = uniforms.pointerForce;
    this.bloomIntensity = uniforms.bloomIntensity;
    this.chromaticShift = uniforms.chromaticShift;
    this.pointerX = pointerNdc.x;
    this.pointerY = pointerNdc.y;
    this.velocityTex = velocityTex;
    this.dyeTex = dyeTex;
    this.curlTex = curlTex;

    const targetCamX = pointerNdc.x * 0.28;
    const targetCamY = pointerNdc.y * 0.18;
    this.camX += (targetCamX - this.camX) * damp * 0.7;
    this.camY += (targetCamY - this.camY) * damp * 0.7;
    writeLookAtMat4(this.viewMatrix, this.camX, this.camY, 7.6);
  }

  public render(): void {
    if (
      !this.vbo ||
      this.count === 0 ||
      !this.velocityTex ||
      !this.dyeTex ||
      !this.curlTex
    ) {
      return;
    }

    const gl = this.gl;
    const sum = Math.max(
      0.0001,
      this.weights.lattice + this.weights.wake + this.weights.network,
    );

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.enable(gl.BLEND);
    if (this.isLightMode) {
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    } else {
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    }

    this.prog.use();
    this.prog.setMat4("projectionMatrix", this.projMatrix);
    this.prog.setMat4("modelViewMatrix", this.viewMatrix);
    this.prog.set1f("uTime", this.elapsedTime);
    this.prog.set1f("uDpr", this.dpr);
    this.prog.set1f("uCurlStrength", this.curlStrength);
    this.prog.set1f("uPointerForce", this.pointerForce);
    this.prog.set1f("uBloomIntensity", this.bloomIntensity);
    this.prog.set1f("uChromaticShift", this.chromaticShift);
    this.prog.set1f("uFade", this.fade);
    this.prog.set1f("uLightMode", this.isLightMode ? 1.0 : 0.0);
    this.prog.set1f("uWeightLattice", this.weights.lattice / sum);
    this.prog.set1f("uWeightWake", this.weights.wake / sum);
    this.prog.set1f("uWeightNetwork", this.weights.network / sum);
    this.prog.set2f("uPointerNdc", this.pointerX, this.pointerY);
    this.prog.setTex("uVelocityTex", 0, this.velocityTex);
    this.prog.setTex("uDyeTex", 1, this.dyeTex);
    this.prog.setTex("uCurlTex", 2, this.curlTex);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    const stride = 13 * 4;
    const posLoc = this.prog.attrib("position");
    const wakeLoc = this.prog.attrib("aWakePos");
    const netLoc = this.prog.attrib("aNetworkPos");
    const rndLoc = this.prog.attrib("aRandom");
    const seedLoc = this.prog.attrib("aSeed");

    if (posLoc >= 0) {
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, stride, 0);
    }
    if (wakeLoc >= 0) {
      gl.enableVertexAttribArray(wakeLoc);
      gl.vertexAttribPointer(wakeLoc, 3, gl.FLOAT, false, stride, 12);
    }
    if (netLoc >= 0) {
      gl.enableVertexAttribArray(netLoc);
      gl.vertexAttribPointer(netLoc, 3, gl.FLOAT, false, stride, 24);
    }
    if (rndLoc >= 0) {
      gl.enableVertexAttribArray(rndLoc);
      gl.vertexAttribPointer(rndLoc, 3, gl.FLOAT, false, stride, 36);
    }
    if (seedLoc >= 0) {
      gl.enableVertexAttribArray(seedLoc);
      gl.vertexAttribPointer(seedLoc, 1, gl.FLOAT, false, stride, 48);
    }

    gl.drawArrays(gl.POINTS, 0, this.count);

    if (posLoc >= 0) gl.disableVertexAttribArray(posLoc);
    if (wakeLoc >= 0) gl.disableVertexAttribArray(wakeLoc);
    if (netLoc >= 0) gl.disableVertexAttribArray(netLoc);
    if (rndLoc >= 0) gl.disableVertexAttribArray(rndLoc);
    if (seedLoc >= 0) gl.disableVertexAttribArray(seedLoc);
    gl.disable(gl.BLEND);
  }

  public dispose(): void {
    if (this.vbo) {
      this.gl.deleteBuffer(this.vbo);
      this.vbo = null;
    }
    this.prog.dispose();
  }
}
