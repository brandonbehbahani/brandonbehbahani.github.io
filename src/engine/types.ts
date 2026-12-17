export type QualityTier = "high" | "medium" | "low" | "static";

export type ParticleTopology = "lattice" | "fluid-wake" | "network";

export type EngineTheme = "light" | "dark";

export interface ShaderUniformConfig {
  /** Navier-Stokes velocity damping coefficient (0.0 - 1.0) */
  viscosity: number;
  /** Curl-noise turbulence amplitude driving particle velocity (0.0 - 2.0) */
  curlStrength: number;
  /** Selective post-process glow intensity (0.0 - 1.5) */
  bloomIntensity: number;
  /** Subtle RGB channel dispersion micro-accent (0.0 - 1.0) */
  chromaticShift: number;
  /** Dye trail persistence per frame (0.90 - 0.995) */
  dissipation: number;
  /** Pointer velocity injection multiplier (0.1 - 2.5) */
  pointerForce: number;
}

export interface EngineTelemetry {
  fps: number;
  frameTimeMs: number;
  activeParticles: number;
  qualityTier: QualityTier;
  activeTopology: ParticleTopology;
  theme: EngineTheme;
  dpr: number;
  webglVersion: "webgl2" | "webgl1" | "fallback";
  paused: boolean;
  offscreen: boolean;
  reducedMotion: boolean;
  fluidResolution: number;
}

export interface EngineMountOptions {
  canvas: HTMLCanvasElement;
  initialUniforms?: Partial<ShaderUniformConfig>;
  initialTopology?: ParticleTopology;
  initialTheme?: EngineTheme;
  forceTier?: QualityTier;
}

export type TelemetryListener = (snapshot: EngineTelemetry) => void;

/**
 * Decoupled imperative graphics engine contract.
 * Runs completely outside React state reconciliation.
 */
export interface EngineController {
  mount(options: EngineMountOptions): void;
  unmount(): void;
  setUniforms(partial: Partial<ShaderUniformConfig>): void;
  getUniforms(): ShaderUniformConfig;
  resetUniforms(): void;
  setTopology(topology: ParticleTopology): void;
  setQualityTier(tier: QualityTier): void;
  setTheme(theme: EngineTheme): void;
  setPaused(paused: boolean): void;
  pulseImpulse(nx: number, ny: number, dx: number, dy: number): void;
  reseedFluid(): void;
  subscribeTelemetry(listener: TelemetryListener): () => void;
  getTelemetry(): EngineTelemetry;
}

export const DEFAULT_SHADER_UNIFORMS: Readonly<ShaderUniformConfig> = {
  viscosity: 0.24,
  curlStrength: 1.05,
  bloomIntensity: 0.52,
  chromaticShift: 0.12,
  dissipation: 0.999,
  pointerForce: 1.25,
};

export const QUALITY_TIER_PARTICLES: Readonly<Record<QualityTier, number>> = {
  high: 24_000,
  medium: 10_000,
  low: 1_800,
  static: 0,
};

/** High-resolution dye FBOs on desktop; lean 256² on mobile low tier for smooth fill-rate */
export const QUALITY_TIER_FLUID_RES: Readonly<Record<QualityTier, number>> = {
  high: 1024,
  medium: 512,
  low: 256,
  static: 0,
};

export const QUALITY_TIER_MAX_DPR: Readonly<Record<QualityTier, number>> = {
  high: 2,
  medium: 1.5,
  low: 1,
  static: 1,
};
