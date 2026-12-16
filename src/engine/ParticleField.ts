import * as THREE from "three";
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
 * GPU-coupled instanced particle system (10k - 30k+ vertices in a single draw call).
 * Precomputes three distinct 3D architectural topologies (lattice, fluid-wake, network)
 * and morphs smoothly on GPU while sampling the live Navier-Stokes velocity/dye FBOs.
 */
export class ParticleField {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;

  private geometry: THREE.BufferGeometry | null = null;
  private material: THREE.ShaderMaterial;
  private points: THREE.Points | null = null;
  private count = 0;

  private targetTopology: ParticleTopology = "lattice";
  private readonly weights = {
    lattice: 1,
    wake: 0,
    network: 0,
  };

  constructor(initialCount: number, dpr: number) {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.1, 40);
    this.camera.position.set(0, 0, 7.6);

    this.material = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uDpr: { value: dpr },
        uCurlStrength: { value: 0.85 },
        uPointerForce: { value: 1.25 },
        uBloomIntensity: { value: 0.55 },
        uChromaticShift: { value: 0.18 },
        uLightMode: { value: 1.0 },
        uWeightLattice: { value: 1 },
        uWeightWake: { value: 0 },
        uWeightNetwork: { value: 0 },
        uPointerNdc: { value: new THREE.Vector2(0, 0) },
        uVelocityTex: { value: null },
        uDyeTex: { value: null },
        uCurlTex: { value: null },
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.NormalBlending,
    });

    this.rebuild(initialCount);
  }

  public get particleCount(): number {
    return this.count;
  }

  public get topology(): ParticleTopology {
    return this.targetTopology;
  }

  public setLightMode(isLight: boolean): void {
    this.material.uniforms["uLightMode"]!.value = isLight ? 1.0 : 0.0;
    const nextBlending = isLight ? THREE.NormalBlending : THREE.AdditiveBlending;
    if (this.material.blending !== nextBlending) {
      this.material.blending = nextBlending;
      this.material.needsUpdate = true;
    }
  }

  public setTopology(topology: ParticleTopology): void {
    this.targetTopology = topology;
  }

  public setViewport(width: number, height: number, dpr: number): void {
    this.camera.aspect = Math.max(1, width) / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.material.uniforms["uDpr"]!.value = dpr;
  }

  public rebuild(particleCount: number): void {
    const clamped = Math.max(0, Math.floor(particleCount));
    if (clamped === this.count && this.points) return;

    if (this.points) {
      this.scene.remove(this.points);
      this.points = null;
    }
    if (this.geometry) {
      this.geometry.dispose();
      this.geometry = null;
    }

    this.count = clamped;
    if (clamped === 0) return;

    const rand = mulberry32(20261216);

    const latticePos = new Float32Array(clamped * 3);
    const wakePos = new Float32Array(clamped * 3);
    const networkPos = new Float32Array(clamped * 3);
    const randomAttr = new Float32Array(clamped * 3);
    const seeds = new Float32Array(clamped);

    // 1. Architectural 3D Lattice dimensions
    const layers = 4;
    const perLayer = Math.ceil(clamped / layers);
    const cols = Math.ceil(Math.sqrt(perLayer * 1.65));
    const rows = Math.ceil(perLayer / cols);

    // 2. Network constellation hubs (14 distributed cluster nodes)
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
      const i3 = i * 3;

      // --- Topology A: Ordered Architectural Lattice ---
      const layerIdx = Math.floor(i / perLayer);
      const idxInLayer = i % perLayer;
      const col = idxInLayer % cols;
      const row = Math.floor(idxInLayer / cols);

      const u = cols > 1 ? col / (cols - 1) - 0.5 : 0;
      const v = rows > 1 ? row / (rows - 1) - 0.5 : 0;
      const w = layers > 1 ? layerIdx / (layers - 1) - 0.5 : 0;

      // Subtle architectural wave elevation so lattice has crisp depth perspective
      const terrace = Math.sin(u * Math.PI * 3.0) * Math.cos(v * Math.PI * 2.0) * 0.28;
      latticePos[i3] = u * 11.2;
      latticePos[i3 + 1] = v * 6.4;
      latticePos[i3 + 2] = w * 2.2 + terrace;

      // --- Topology B: Aerodynamic Fluid-Wake Stream Ribbons ---
      const ribbonCount = 18;
      const ribbonIdx = i % ribbonCount;
      const ribbonY = (ribbonIdx / (ribbonCount - 1) - 0.5) * 5.8;
      const streamX = (rand() - 0.5) * 12.0;
      const waveY =
        Math.sin(streamX * 0.65 + ribbonIdx * 0.55) * 0.42 + (rand() - 0.5) * 0.22;
      const waveZ =
        Math.cos(streamX * 0.5 - ribbonIdx * 0.4) * 1.15 + (rand() - 0.5) * 0.45;
      wakePos[i3] = streamX;
      wakePos[i3 + 1] = ribbonY + waveY;
      wakePos[i3 + 2] = waveZ;

      // --- Topology C: Neural / Distributed Network Topology ---
      const isBridge = i % 3 === 0;
      const hubA = hubs[i % hubCount]!;
      if (isBridge) {
        const hubB = hubs[(i + 1 + (i % 4)) % hubCount]!;
        const t = rand();
        const jitter = 0.085;
        networkPos[i3] = hubA[0] + (hubB[0] - hubA[0]) * t + (rand() - 0.5) * jitter;
        networkPos[i3 + 1] = hubA[1] + (hubB[1] - hubA[1]) * t + (rand() - 0.5) * jitter;
        networkPos[i3 + 2] = hubA[2] + (hubB[2] - hubA[2]) * t + (rand() - 0.5) * jitter;
      } else {
        // Spherical shell + dense cluster nucleus around each hub
        const theta = rand() * Math.PI * 2;
        const phi = Math.acos(2 * rand() - 1);
        const r = Math.pow(rand(), 1.8) * 0.72;
        networkPos[i3] = hubA[0] + r * Math.sin(phi) * Math.cos(theta);
        networkPos[i3 + 1] = hubA[1] + r * Math.sin(phi) * Math.sin(theta);
        networkPos[i3 + 2] = hubA[2] + r * Math.cos(phi);
      }

      // Per-particle deterministic styling attributes
      randomAttr[i3] = rand(); // alpha / saturation variance
      randomAttr[i3 + 1] = rand(); // size variance
      randomAttr[i3 + 2] = rand(); // cyan-magenta bias
      seeds[i] = rand() * 100.0;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(latticePos, 3));
    geometry.setAttribute("aWakePos", new THREE.BufferAttribute(wakePos, 3));
    geometry.setAttribute("aNetworkPos", new THREE.BufferAttribute(networkPos, 3));
    geometry.setAttribute("aRandom", new THREE.BufferAttribute(randomAttr, 3));
    geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
    geometry.computeBoundingSphere();

    this.geometry = geometry;
    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
    this.scene.add(this.points);
  }

  public update(
    dt: number,
    elapsedTime: number,
    uniforms: ShaderUniformConfig,
    pointerNdc: THREE.Vector2,
    velocityTex: THREE.Texture,
    dyeTex: THREE.Texture,
    curlTex: THREE.Texture,
  ): void {
    // Exponentially damp topology blend weights for buttery transitions
    const damp = 1 - Math.exp(-Math.min(dt, 0.05) * 4.2);
    const goalLattice = this.targetTopology === "lattice" ? 1 : 0;
    const goalWake = this.targetTopology === "fluid-wake" ? 1 : 0;
    const goalNetwork = this.targetTopology === "network" ? 1 : 0;

    this.weights.lattice += (goalLattice - this.weights.lattice) * damp;
    this.weights.wake += (goalWake - this.weights.wake) * damp;
    this.weights.network += (goalNetwork - this.weights.network) * damp;

    // Normalize weights to guarantee unity sum
    const sum = Math.max(
      0.0001,
      this.weights.lattice + this.weights.wake + this.weights.network,
    );
    this.material.uniforms["uWeightLattice"]!.value = this.weights.lattice / sum;
    this.material.uniforms["uWeightWake"]!.value = this.weights.wake / sum;
    this.material.uniforms["uWeightNetwork"]!.value = this.weights.network / sum;

    this.material.uniforms["uTime"]!.value = elapsedTime;
    this.material.uniforms["uCurlStrength"]!.value = uniforms.curlStrength;
    this.material.uniforms["uPointerForce"]!.value = uniforms.pointerForce;
    this.material.uniforms["uBloomIntensity"]!.value = uniforms.bloomIntensity;
    this.material.uniforms["uChromaticShift"]!.value = uniforms.chromaticShift;
    (this.material.uniforms["uPointerNdc"]!.value as THREE.Vector2).copy(pointerNdc);
    this.material.uniforms["uVelocityTex"]!.value = velocityTex;
    this.material.uniforms["uDyeTex"]!.value = dyeTex;
    this.material.uniforms["uCurlTex"]!.value = curlTex;

    // Subtle pointer parallax on camera (never jarring)
    const targetCamX = pointerNdc.x * 0.28;
    const targetCamY = pointerNdc.y * 0.18;
    this.camera.position.x += (targetCamX - this.camera.position.x) * damp * 0.7;
    this.camera.position.y += (targetCamY - this.camera.position.y) * damp * 0.7;
    this.camera.lookAt(0, 0, 0);
  }

  public render(renderer: THREE.WebGLRenderer): void {
    if (!this.points || this.count === 0) return;
    renderer.setRenderTarget(null);
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(this.scene, this.camera);
    renderer.autoClear = prevAutoClear;
  }

  public dispose(): void {
    if (this.points) {
      this.scene.remove(this.points);
      this.points = null;
    }
    if (this.geometry) {
      this.geometry.dispose();
      this.geometry = null;
    }
    this.material.dispose();
  }
}
