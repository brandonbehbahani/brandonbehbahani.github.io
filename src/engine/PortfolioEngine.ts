import * as THREE from "three";
import { inspectCapabilities, prefersReducedMotion } from "./capabilities";
import { FluidSimulation } from "./FluidSimulation";
import { ParticleField } from "./ParticleField";
import { QUALITY_TIER_SPHERES, SphereField } from "./SphereField";
import {
  DEFAULT_SHADER_UNIFORMS,
  QUALITY_TIER_FLUID_RES,
  QUALITY_TIER_MAX_DPR,
  QUALITY_TIER_PARTICLES,
  type EngineController,
  type EngineMountOptions,
  type EngineTelemetry,
  type EngineTheme,
  type ParticleTopology,
  type QualityTier,
  type ShaderUniformConfig,
  type TelemetryListener,
} from "./types";

/**
 * Understated planetary-atmosphere pigments (plus dark obsidian rifts so contrast
 * stays deep and natural as infrequent plumes endlessly fold into existing currents).
 */
const ATMOSPHERE_PLUMES: ReadonlyArray<[number, number, number]> = [
  [0.0, 0.68, 0.58], // Deep bioluminescent teal
  [0.05, 0.32, 0.84], // Atmospheric cobalt blue
  [0.0, 0.0, 0.0], // Obsidian void rift (preserves dark negative space)
  [0.4, 0.11, 0.78], // Deep ultraviolet purple
  [0.8, 0.11, 0.46], // Muted sunset rose-magenta
  [0.0, 0.0, 0.0], // Obsidian void rift
];

interface EdgeJet {
  x: number;
  y: number;
  edge: number;
  baseAngle: number;
  curveBias: number;
  speed: number;
  velRadius: number;
  dyeRadius: number;
  mixStrength: number;
  surgeFreq: number;
  surgePhase: number;
  driftRate: number;
  color: [number, number, number];
  elapsed: number;
  duration: number;
  dotsRemaining: number;
  nextDotAt: number;
}

/**
 * Decoupled imperative WebGL rendering controller.
 * Manages Three.js WebGLRenderer, high-definition MacCormack Navier-Stokes atmospheric fluid vessel,
 * GPU particle morphing, DPR clamping, visibility/offscreen pausing, and zero-allocation telemetry.
 */
export class PortfolioEngine implements EngineController {
  private canvas: HTMLCanvasElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private fluid: FluidSimulation | null = null;
  private particles: ParticleField | null = null;
  private spheres: SphereField | null = null;
  private atmosphereSeed = 1.7;

  private uniforms: ShaderUniformConfig = { ...DEFAULT_SHADER_UNIFORMS };
  private telemetry: EngineTelemetry = {
    fps: 0,
    frameTimeMs: 0,
    activeParticles: 0,
    qualityTier: "high",
    activeTopology: "fluid-wake",
    theme: "light",
    dpr: 1,
    webglVersion: "fallback",
    paused: false,
    offscreen: false,
    reducedMotion: false,
    fluidResolution: 0,
  };

  private readonly listeners = new Set<TelemetryListener>();
  private rafId: number | null = null;
  private lastTimestamp = 0;
  private elapsedTime = 0;
  private lastTelemetryPublish = 0;
  private lastAmbientPulse = 0;
  private lastPlumeTime = 0;
  private nextPlumeIntervalMs = 3800 + Math.random() * 5500;
  private lastRightInflowTime = 0;
  private nextRightInflowMs = 650 + Math.random() * 750;
  private activeJet: EdgeJet | null = null;
  private lastJetEdge = -1;
  private lowFpsDurationMs = 0;
  private userPinnedTier = false;
  private manualPaused = false;
  private tabHidden = false;
  private canvasOffscreen = false;
  private mounted = false;

  // Zero-allocation circular buffer for rolling frame times
  private readonly frameSamples = new Float32Array(45);
  private sampleIndex = 0;
  private sampleCount = 0;

  // Pointer kinematics (pure hydrodynamic stirring, zero cursor dye painting)
  private readonly pointerNdc = new THREE.Vector2(0, 0);
  private lastPointerX = 0.5;
  private lastPointerY = 0.5;
  private smoothedVx = 0;
  private smoothedVy = 0;
  private hasPointer = false;

  // Mobile touch-scroll & inertial momentum smearing state (passive, never blocks scroll)
  private activeTouchId: number | null = null;
  private isTouching = false;
  private lastTouchX = 0.5;
  private lastTouchY = 0.5;
  private lastTouchTime = 0;
  private lastTouchMoveTime = 0;
  private lastScrollY = 0;
  private coastWakeY = 0.5;
  // Queued touch/scroll deltas applied once per paced RAF frame (zero WebGL calls inside touch/scroll listeners)
  private hasPendingTouch = false;
  private pendingTouchStartX = 0.5;
  private pendingTouchStartY = 0.5;
  private pendingTouchEndX = 0.5;
  private pendingTouchEndY = 0.5;
  private pendingScrollDeltaY = 0;

  private convectionStep = 0;

  // Cleanup handles
  private resizeObserver: ResizeObserver | null = null;
  private intersectionObserver: IntersectionObserver | null = null;
  private motionMediaQuery: MediaQueryList | null = null;

  public mount(options: EngineMountOptions): void {
    this.unmount();

    this.canvas = options.canvas;
    this.mounted = true;
    this.manualPaused = false;
    this.userPinnedTier = Boolean(options.forceTier);
    this.uniforms = {
      ...DEFAULT_SHADER_UNIFORMS,
      ...(options.initialUniforms ?? {}),
    };

    const initialTopology = options.initialTopology ?? "fluid-wake";
    const initialTheme: EngineTheme = options.initialTheme ?? this.telemetry.theme;
    const reducedMotion = prefersReducedMotion();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.telemetry = {
      ...this.telemetry,
      dpr,
      reducedMotion,
      activeTopology: initialTopology,
      theme: initialTheme,
      paused: false,
      offscreen: false,
    };

    if (options.forceTier === "static") {
      this.telemetry = {
        ...this.telemetry,
        qualityTier: "static",
        activeParticles: 0,
        fluidResolution: 0,
        webglVersion: "fallback",
      };
      this.emitTelemetry();
      return;
    }

    try {
      const renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: false,
        alpha: false,
        depth: false,
        stencil: false,
        powerPreference: "high-performance",
        preserveDrawingBuffer: false,
      });

      const report = inspectCapabilities(renderer);
      const tier = options.forceTier ?? report.recommendedTier;
      const tierDpr = Math.min(window.devicePixelRatio || 1, QUALITY_TIER_MAX_DPR[tier]);
      renderer.setPixelRatio(tierDpr);
      renderer.autoClear = true;
      this.renderer = renderer;

      const fluidRes = QUALITY_TIER_FLUID_RES[tier];
      const particleCount = QUALITY_TIER_PARTICLES[tier];

      const width = this.canvas.clientWidth || window.innerWidth;
      const height = this.canvas.clientHeight || window.innerHeight;
      renderer.setSize(width, height, false);

      this.fluid = new FluidSimulation(renderer, {
        resolution: Math.max(256, fluidRes),
        renderTargetType: report.renderTargetType,
        linearFiltering: report.linearFiltering,
      });
      this.fluid.setViewportSize(width, height);

      this.particles = new ParticleField(particleCount, tierDpr);
      this.particles.setTopology(initialTopology);
      this.particles.setLightMode(initialTheme === "light");
      this.particles.setViewport(width, height, tierDpr);

      this.spheres = new SphereField(
        renderer,
        QUALITY_TIER_SPHERES[tier],
        initialTheme === "light",
      );
      this.spheres.setTopology(initialTopology);
      this.spheres.setViewportSize(width, height);

      this.telemetry = {
        fps: reducedMotion ? 0 : tier === "low" ? 30 : 60,
        frameTimeMs: reducedMotion ? 0 : tier === "low" ? 33.3 : 16.6,
        activeParticles: particleCount,
        qualityTier: tier,
        activeTopology: initialTopology,
        theme: initialTheme,
        dpr: tierDpr,
        webglVersion: report.version,
        paused: false,
        offscreen: false,
        reducedMotion,
        fluidResolution: this.fluid.resolution,
      };

      // Seed sparse asymmetric pockets & pre-mix into an understated alien atmosphere
      this.seedAtmosphere(this.atmosphereSeed);

      this.attachEvents();
      this.emitTelemetry();

      if (reducedMotion) {
        this.renderSingleFrame(0.016, false);
      } else {
        this.startLoop();
      }
    } catch {
      this.enterFallbackMode();
    }
  }

  public unmount(): void {
    this.mounted = false;
    this.activeJet = null;
    this.hasPendingTouch = false;
    this.pendingScrollDeltaY = 0;
    this.stopLoop();
    this.detachEvents();

    if (this.spheres) {
      this.spheres.dispose();
      this.spheres = null;
    }
    if (this.particles) {
      this.particles.dispose();
      this.particles = null;
    }
    if (this.fluid) {
      this.fluid.dispose();
      this.fluid = null;
    }
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
    this.canvas = null;
  }

  public setUniforms(partial: Partial<ShaderUniformConfig>): void {
    this.uniforms = {
      ...this.uniforms,
      ...partial,
    };
    if (this.telemetry.reducedMotion || this.manualPaused) {
      this.renderSingleFrame(0.016, false);
    }
  }

  public getUniforms(): ShaderUniformConfig {
    return { ...this.uniforms };
  }

  public resetUniforms(): void {
    this.uniforms = { ...DEFAULT_SHADER_UNIFORMS };
    if (this.telemetry.reducedMotion || this.manualPaused) {
      this.renderSingleFrame(0.016, false);
    }
  }

  public setTopology(topology: ParticleTopology): void {
    this.telemetry = {
      ...this.telemetry,
      activeTopology: topology,
    };
    if (this.particles) {
      this.particles.setTopology(topology);
      this.spheres?.setTopology(topology);
      // Inject a clean directional pulse when morphing so the transition feels physical
      this.pulseImpulse(0.5, 0.5, 160, 45);
    }
    if (this.telemetry.reducedMotion || this.manualPaused) {
      this.renderSingleFrame(0.016, false);
    }
    this.emitTelemetry();
  }

  public setQualityTier(tier: QualityTier): void {
    this.userPinnedTier = true;
    this.applyQualityTier(tier);
  }

  public setTheme(theme: EngineTheme): void {
    this.telemetry = {
      ...this.telemetry,
      theme,
    };
    this.particles?.setLightMode(theme === "light");
    this.spheres?.setLightMode(theme === "light");
    if (this.telemetry.reducedMotion || this.manualPaused) {
      this.renderSingleFrame(0.016, false);
    }
    this.emitTelemetry();
  }

  public setPaused(paused: boolean): void {
    this.manualPaused = paused;
    this.syncRunningState();
  }

  public pulseImpulse(nx: number, ny: number, dx: number, dy: number): void {
    if (!this.fluid || this.telemetry.qualityTier === "static") return;
    const force = this.uniforms.pointerForce;
    // Pure hydrodynamic swirl impulse inside the existing fluid vessel
    this.fluid.splatVelocity(nx, ny, dx * force, dy * force, 0.012);
  }

  public reseedFluid(): void {
    if (!this.fluid || this.telemetry.qualityTier === "static") return;
    this.activeJet = null;
    this.lastPlumeTime = performance.now();
    this.atmosphereSeed += 1.37;
    this.seedAtmosphere(this.atmosphereSeed);
    this.spheres?.resetPositions();
    if (this.telemetry.reducedMotion || this.manualPaused) {
      this.renderSingleFrame(0.016, false);
    }
  }

  public subscribeTelemetry(listener: TelemetryListener): () => void {
    this.listeners.add(listener);
    listener({ ...this.telemetry });
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getTelemetry(): EngineTelemetry {
    return { ...this.telemetry };
  }

  private applyQualityTier(tier: QualityTier): void {
    if (tier === "static") {
      this.stopLoop();
      if (this.particles) {
        this.particles.rebuild(0);
      }
      if (this.spheres) {
        this.spheres.rebuild(0);
      }
      this.telemetry = {
        ...this.telemetry,
        qualityTier: "static",
        activeParticles: 0,
        fluidResolution: 0,
        fps: 0,
        frameTimeMs: 0,
      };
      this.emitTelemetry();
      return;
    }

    // If transitioning out of static mode and renderer wasn't initialized, remount
    if (!this.renderer && this.canvas) {
      this.mount({
        canvas: this.canvas,
        initialUniforms: this.uniforms,
        initialTopology: this.telemetry.activeTopology,
        forceTier: tier,
      });
      return;
    }

    const particleCount = QUALITY_TIER_PARTICLES[tier];
    const fluidRes = QUALITY_TIER_FLUID_RES[tier];
    const nextDpr = Math.min(window.devicePixelRatio || 1, QUALITY_TIER_MAX_DPR[tier]);

    if (this.renderer && this.canvas) {
      const width = Math.max(1, this.canvas.clientWidth || window.innerWidth);
      const height = Math.max(1, this.canvas.clientHeight || window.innerHeight);
      this.renderer.setPixelRatio(nextDpr);
      this.renderer.setSize(width, height, false);
      this.particles?.setViewport(width, height, nextDpr);
    }

    if (this.fluid) {
      this.fluid.rebuildResolution(fluidRes);
      this.seedAtmosphere(this.atmosphereSeed, tier);
    }
    if (this.particles) {
      this.particles.rebuild(particleCount);
    }
    if (this.spheres) {
      this.spheres.rebuild(QUALITY_TIER_SPHERES[tier]);
    }

    this.telemetry = {
      ...this.telemetry,
      qualityTier: tier,
      activeParticles: particleCount,
      dpr: nextDpr,
      fluidResolution: this.fluid ? this.fluid.resolution : 0,
    };
    this.lowFpsDurationMs = 0;
    this.emitTelemetry();
    this.syncRunningState();
  }

  /**
   * Seeds sparse asymmetric pigment pockets and pre-mixes them via planetary jet-stream
   * shears so frame 1 opens immediately in an understated, deeply mixed atmospheric state.
   */
  private seedAtmosphere(
    seed: number,
    tier: QualityTier = this.telemetry.qualityTier,
  ): void {
    if (!this.fluid) return;
    this.fluid.seedContainer(seed);

    const s1 = Math.sin(seed * 1.7) * 0.08;
    const c1 = Math.cos(seed * 2.1) * 0.08;

    // Balanced full-viewport zonal jet streams & cyclones spanning left, center, and right
    this.fluid.splatVelocity(0.18 + s1, 0.74 + c1, 155, -82, 0.028);
    this.fluid.splatVelocity(0.24 - c1, 0.28 + s1, 148, 112, 0.028);
    this.fluid.splatVelocity(0.5 + s1, 0.52 - c1, -130, -115, 0.026);
    this.fluid.splatVelocity(0.76 - s1, 0.26 - c1, -165, 88, 0.028);
    this.fluid.splatVelocity(0.82 + c1, 0.72 + s1, -142, -98, 0.026);
    this.fluid.splatVelocity(0.36 + c1, 0.56 - s1, 125, -108, 0.024);

    // Lighter pre-mix step count on mobile low tier avoids mount stall while keeping lush swirls
    const warmupSteps = tier === "low" ? 12 : tier === "medium" ? 22 : 34;
    const warmupDt = tier === "low" ? 0.032 : 0.02;
    const midStep = Math.floor(warmupSteps * 0.5);

    for (let i = 0; i < warmupSteps; i += 1) {
      if (i === midStep) {
        this.fluid.splatVelocity(0.28 + s1, 0.58 - c1, -108, 86, 0.018);
        this.fluid.splatVelocity(0.7 - c1, 0.44 + s1, 112, -90, 0.018);
      }
      this.fluid.step(warmupDt, this.uniforms);
    }
  }

  private enterFallbackMode(): void {
    this.stopLoop();
    this.telemetry = {
      ...this.telemetry,
      fps: 0,
      frameTimeMs: 0,
      activeParticles: 0,
      fluidResolution: 0,
      qualityTier: "static",
      webglVersion: "fallback",
      paused: true,
    };
    this.emitTelemetry();
  }

  private attachEvents(): void {
    this.lastScrollY = window.scrollY || 0;
    window.addEventListener("pointermove", this.handlePointerMove, { passive: true });
    window.addEventListener("pointerdown", this.handlePointerDown, { passive: true });
    window.addEventListener("touchstart", this.handleTouchStart, { passive: true });
    window.addEventListener("touchmove", this.handleTouchMove, { passive: true });
    window.addEventListener("touchend", this.handleTouchEnd, { passive: true });
    window.addEventListener("touchcancel", this.handleTouchEnd, { passive: true });
    window.addEventListener("scroll", this.handleScroll, { passive: true });
    document.addEventListener("visibilitychange", this.handleVisibilityChange);

    if (this.canvas) {
      this.canvas.addEventListener("webglcontextlost", this.handleContextLost);
      this.canvas.addEventListener("webglcontextrestored", this.handleContextRestored);

      if (typeof ResizeObserver !== "undefined") {
        this.resizeObserver = new ResizeObserver(this.handleResize);
        this.resizeObserver.observe(this.canvas);
      } else {
        window.addEventListener("resize", this.handleResize, { passive: true });
      }

      if (typeof IntersectionObserver !== "undefined") {
        this.intersectionObserver = new IntersectionObserver(
          (entries) => {
            const entry = entries[0];
            if (!entry) return;
            this.canvasOffscreen = !entry.isIntersecting;
            this.syncRunningState();
          },
          { threshold: 0.01 },
        );
        this.intersectionObserver.observe(this.canvas);
      }
    }

    if (typeof window.matchMedia === "function") {
      this.motionMediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
      this.motionMediaQuery.addEventListener("change", this.handleReducedMotionChange);
    }
  }

  private detachEvents(): void {
    window.removeEventListener("pointermove", this.handlePointerMove);
    window.removeEventListener("pointerdown", this.handlePointerDown);
    window.removeEventListener("touchstart", this.handleTouchStart);
    window.removeEventListener("touchmove", this.handleTouchMove);
    window.removeEventListener("touchend", this.handleTouchEnd);
    window.removeEventListener("touchcancel", this.handleTouchEnd);
    window.removeEventListener("scroll", this.handleScroll);
    document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    window.removeEventListener("resize", this.handleResize);

    if (this.canvas) {
      this.canvas.removeEventListener("webglcontextlost", this.handleContextLost);
      this.canvas.removeEventListener("webglcontextrestored", this.handleContextRestored);
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.intersectionObserver) {
      this.intersectionObserver.disconnect();
      this.intersectionObserver = null;
    }
    if (this.motionMediaQuery) {
      this.motionMediaQuery.removeEventListener("change", this.handleReducedMotionChange);
      this.motionMediaQuery = null;
    }
  }

  private readonly handleResize = (): void => {
    if (!this.canvas || !this.renderer) return;
    const width = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const height = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    const dpr = Math.min(
      window.devicePixelRatio || 1,
      QUALITY_TIER_MAX_DPR[this.telemetry.qualityTier],
    );

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.fluid?.setViewportSize(width, height);
    this.particles?.setViewport(width, height, dpr);
    this.spheres?.setViewportSize(width, height);

    this.telemetry = {
      ...this.telemetry,
      dpr,
    };
    this.emitTelemetry();

    if (this.telemetry.reducedMotion || this.manualPaused) {
      this.renderSingleFrame(0.016, false);
    }
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (event.pointerType === "touch") return;
    if (
      !this.fluid ||
      this.telemetry.paused ||
      this.telemetry.reducedMotion ||
      this.telemetry.qualityTier === "static"
    ) {
      return;
    }

    const width = window.innerWidth || 1;
    const height = window.innerHeight || 1;
    const nx = THREE.MathUtils.clamp(event.clientX / width, 0, 1);
    const ny = THREE.MathUtils.clamp(1 - event.clientY / height, 0, 1);

    this.pointerNdc.set(nx * 2 - 1, ny * 2 - 1);

    if (!this.hasPointer) {
      this.lastPointerX = nx;
      this.lastPointerY = ny;
      this.hasPointer = true;
      return;
    }

    const deltaX = nx - this.lastPointerX;
    const deltaY = ny - this.lastPointerY;
    const dist = Math.hypot(deltaX, deltaY);

    if (dist < 0.0008) return;

    // Smooth hydrodynamic drag vector: cursor stirs existing fluids without painting light
    const forceScale = 480 * this.uniforms.pointerForce;
    const rawVx = THREE.MathUtils.clamp(deltaX * forceScale, -340, 340);
    const rawVy = THREE.MathUtils.clamp(deltaY * forceScale, -340, 340);
    this.smoothedVx = this.smoothedVx * 0.42 + rawVx * 0.58;
    this.smoothedVy = this.smoothedVy * 0.42 + rawVy * 0.58;

    const speed = Math.hypot(this.smoothedVx, this.smoothedVy);
    const steps = Math.min(8, Math.max(1, Math.ceil(dist / 0.01)));
    const invSteps = 1 / steps;
    // Tight hydrodynamic stir radius carves sharp, crisp folding paint tendrils
    const velRadius = THREE.MathUtils.clamp(
      0.0018 + (speed / 440) * 0.0022,
      0.0016,
      0.004,
    );

    for (let s = 1; s <= steps; s += 1) {
      const t = s * invSteps;
      const ix = this.lastPointerX + deltaX * t;
      const iy = this.lastPointerY + deltaY * t;
      const stepVx = this.smoothedVx * (0.58 + 0.42 * invSteps);
      const stepVy = this.smoothedVy * (0.58 + 0.42 * invSteps);

      this.fluid.splatVelocity(ix, iy, stepVx, stepVy, velRadius);
    }

    this.lastPointerX = nx;
    this.lastPointerY = ny;
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (event.pointerType === "touch") return;
    if (
      !this.fluid ||
      this.telemetry.paused ||
      this.telemetry.reducedMotion ||
      this.telemetry.qualityTier === "static"
    ) {
      return;
    }
    const nx = THREE.MathUtils.clamp(event.clientX / (window.innerWidth || 1), 0, 1);
    const ny = THREE.MathUtils.clamp(1 - event.clientY / (window.innerHeight || 1), 0, 1);
    const angle = this.elapsedTime * 1.4;
    const force = 175 * this.uniforms.pointerForce;
    // Pure vortex stir on click — no glowing splash
    this.fluid.splatVelocity(
      nx,
      ny,
      Math.cos(angle) * force,
      Math.sin(angle) * force,
      0.009,
    );
  };

  private readonly handleTouchStart = (event: TouchEvent): void => {
    const touch = event.changedTouches[0];
    if (!touch) return;
    const width = window.innerWidth || 1;
    const height = window.innerHeight || 1;
    const nx = THREE.MathUtils.clamp(touch.clientX / width, 0, 1);
    const ny = THREE.MathUtils.clamp(1 - touch.clientY / height, 0, 1);

    this.activeTouchId = touch.identifier;
    this.isTouching = true;
    this.lastTouchX = nx;
    this.lastTouchY = ny;
    this.coastWakeY = ny;
    this.hasPendingTouch = false;
    this.pendingTouchStartX = nx;
    this.pendingTouchStartY = ny;
    this.pendingTouchEndX = nx;
    this.pendingTouchEndY = ny;
    this.pendingScrollDeltaY = 0;
    this.lastTouchTime = performance.now();
    this.lastTouchMoveTime = this.lastTouchTime;
    this.lastScrollY = window.scrollY || 0;
    this.pointerNdc.set(nx * 2 - 1, ny * 2 - 1);
  };

  private readonly handleTouchMove = (event: TouchEvent): void => {
    if (
      !this.fluid ||
      this.telemetry.paused ||
      this.telemetry.reducedMotion ||
      this.telemetry.qualityTier === "static"
    ) {
      return;
    }

    let touch: Touch | undefined;
    if (this.activeTouchId !== null) {
      for (let i = 0; i < event.touches.length; i += 1) {
        const candidate = event.touches[i];
        if (candidate && candidate.identifier === this.activeTouchId) {
          touch = candidate;
          break;
        }
      }
    }
    touch ??= event.touches[0];
    if (!touch) return;

    const width = window.innerWidth || 1;
    const height = window.innerHeight || 1;
    const nx = THREE.MathUtils.clamp(touch.clientX / width, 0, 1);
    const ny = THREE.MathUtils.clamp(1 - touch.clientY / height, 0, 1);

    const now = performance.now();
    this.lastTouchTime = now;
    this.lastTouchMoveTime = now;
    this.lastScrollY = window.scrollY || 0;
    this.pointerNdc.set(nx * 2 - 1, ny * 2 - 1);

    // Pure-JS queue only — never invoke synchronous WebGL splats inside high-rate touchmove events
    if (!this.hasPendingTouch) {
      this.pendingTouchStartX = this.lastTouchX;
      this.pendingTouchStartY = this.lastTouchY;
    }
    this.pendingTouchEndX = nx;
    this.pendingTouchEndY = ny;
    this.hasPendingTouch = true;

    this.lastTouchX = nx;
    this.lastTouchY = ny;
    this.coastWakeY = ny;
  };

  private readonly handleTouchEnd = (event: TouchEvent): void => {
    if (this.activeTouchId !== null) {
      let ended = false;
      for (let i = 0; i < event.changedTouches.length; i += 1) {
        if (event.changedTouches[i]?.identifier === this.activeTouchId) {
          ended = true;
          break;
        }
      }
      if (!ended) return;
    }

    this.isTouching = false;
    this.activeTouchId = null;
    this.lastTouchTime = performance.now();
    this.lastScrollY = window.scrollY || 0;
  };

  private readonly handleScroll = (): void => {
    const currentScrollY = window.scrollY || 0;
    const deltaScrollY = currentScrollY - this.lastScrollY;
    this.lastScrollY = currentScrollY;

    if (
      !this.fluid ||
      this.telemetry.paused ||
      this.telemetry.reducedMotion ||
      this.telemetry.qualityTier === "static" ||
      Math.abs(deltaScrollY) < 1
    ) {
      return;
    }

    const now = performance.now();
    // Queue scroll delta for post-touch inertial coasting or throttled touch drag;
    // flushed at most once per paced animation frame so scrolling never stalls the GPU
    const isPostTouchCoast = !this.isTouching && now - this.lastTouchTime < 950;
    const isThrottledTouchDrag = this.isTouching && now - this.lastTouchMoveTime > 50;
    if (!isPostTouchCoast && !isThrottledTouchDrag) return;

    this.pendingScrollDeltaY += deltaScrollY;
  };

  private flushMobileTouchImpulses(): void {
    if (!this.fluid) {
      this.hasPendingTouch = false;
      this.pendingScrollDeltaY = 0;
      return;
    }

    // Normalize velocity against active FBO resolution (192 high, 128 med, 96 low)
    // so coarser mobile grids never move fluid faster than desktop
    const velGridScale = Math.min(1, 1 / (this.fluid.velocityTexelSize.x * 192));

    if (this.hasPendingTouch) {
      this.hasPendingTouch = false;
      this.pendingScrollDeltaY = 0;

      const deltaX = this.pendingTouchEndX - this.pendingTouchStartX;
      const deltaY = this.pendingTouchEndY - this.pendingTouchStartY;
      const dist = Math.hypot(deltaX, deltaY);
      if (dist < 0.002) return;

      // Calm, viscous thumb smear capped to at most 2 splats per paced frame
      const forceScale = 230 * this.uniforms.pointerForce * velGridScale;
      const maxSpeed = 145 * velGridScale + 35;
      const rawVx = THREE.MathUtils.clamp(deltaX * forceScale, -maxSpeed, maxSpeed);
      const rawVy = THREE.MathUtils.clamp(deltaY * forceScale, -maxSpeed, maxSpeed);
      this.smoothedVx = this.smoothedVx * 0.55 + rawVx * 0.45;
      this.smoothedVy = this.smoothedVy * 0.55 + rawVy * 0.45;

      const speed = Math.hypot(this.smoothedVx, this.smoothedVy);
      const steps = dist > 0.065 ? 2 : 1;
      const invSteps = 1 / steps;
      const velRadius = THREE.MathUtils.clamp(
        0.0038 + (speed / 220) * 0.0034,
        0.0038,
        0.0072,
      );
      const curlBias =
        Math.sin(this.elapsedTime * 3.2 + this.pendingTouchEndY * 6.0) * speed * 0.08;

      for (let s = 1; s <= steps; s += 1) {
        const t = s * invSteps;
        const ix = this.pendingTouchStartX + deltaX * t;
        const iy = this.pendingTouchStartY + deltaY * t;
        this.fluid.splatVelocity(
          ix,
          iy,
          (this.smoothedVx + curlBias) * (0.72 + 0.28 * invSteps),
          this.smoothedVy * (0.72 + 0.28 * invSteps),
          velRadius,
        );
      }
      return;
    }

    if (Math.abs(this.pendingScrollDeltaY) < 1.5) {
      this.pendingScrollDeltaY = 0;
      return;
    }

    const deltaScrollY = this.pendingScrollDeltaY;
    this.pendingScrollDeltaY = 0;

    const height = window.innerHeight || 1;
    const normDeltaY = deltaScrollY / height;
    const maxCoast = 110 * velGridScale + 25;
    const wakeVy = THREE.MathUtils.clamp(
      normDeltaY * 185 * this.uniforms.pointerForce * velGridScale,
      -maxCoast,
      maxCoast,
    );
    const lateralCurl =
      this.smoothedVx * 0.22 + Math.sin(this.elapsedTime * 2.8) * Math.abs(wakeVy) * 0.08;

    const nextY = THREE.MathUtils.clamp(this.coastWakeY + normDeltaY * 0.45, 0.14, 0.86);
    const midY = (this.coastWakeY + nextY) * 0.5;
    this.coastWakeY = nextY;

    const velRadius = THREE.MathUtils.clamp(
      0.0042 + Math.min(Math.abs(normDeltaY) * 0.03, 0.0032),
      0.0042,
      0.0074,
    );

    this.fluid.splatVelocity(this.lastTouchX, midY, lateralCurl, wakeVy, velRadius);
  }

  private readonly handleVisibilityChange = (): void => {
    this.tabHidden = document.hidden;
    this.syncRunningState();
  };

  private readonly handleReducedMotionChange = (event: MediaQueryListEvent): void => {
    this.telemetry = {
      ...this.telemetry,
      reducedMotion: event.matches,
    };
    this.syncRunningState();
    if (event.matches) {
      this.renderSingleFrame(0.016, false);
    }
  };

  private readonly handleContextLost = (event: Event): void => {
    event.preventDefault();
    this.enterFallbackMode();
  };

  private readonly handleContextRestored = (): void => {
    if (!this.canvas || !this.mounted) return;
    this.mount({
      canvas: this.canvas,
      initialUniforms: this.uniforms,
      initialTopology: this.telemetry.activeTopology,
    });
  };

  private syncRunningState(): void {
    const shouldPause =
      this.manualPaused ||
      this.tabHidden ||
      this.canvasOffscreen ||
      this.telemetry.reducedMotion ||
      this.telemetry.qualityTier === "static" ||
      this.telemetry.webglVersion === "fallback";

    this.telemetry = {
      ...this.telemetry,
      paused: shouldPause,
      offscreen: this.canvasOffscreen,
    };

    if (shouldPause) {
      this.stopLoop();
    } else if (this.mounted && this.rafId === null) {
      this.startLoop();
    }
    this.emitTelemetry();
  }

  private startLoop(): void {
    if (this.rafId !== null) return;
    const now = performance.now();
    this.lastTimestamp = now;
    if (this.lastPlumeTime === 0) {
      this.lastPlumeTime = now;
    }
    if (this.lastRightInflowTime === 0) {
      this.lastRightInflowTime = now;
    }
    this.rafId = window.requestAnimationFrame(this.tick);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private readonly tick = (now: number): void => {
    if (!this.mounted) return;
    this.rafId = window.requestAnimationFrame(this.tick);

    const rawDeltaMs = now - this.lastTimestamp;

    // Pace mobile low-tier rendering to ~30 FPS so native touch scrolling stays 60/120Hz
    // while cutting mobile GPU fill-rate & thermal load in half
    if (this.telemetry.qualityTier === "low" && rawDeltaMs < 31) {
      return;
    }

    this.lastTimestamp = now;

    // Guard against resume spikes
    if (rawDeltaMs <= 0 || rawDeltaMs > 250) {
      return;
    }

    const dt = rawDeltaMs / 1000;
    this.elapsedTime += dt;

    // Smoothly damp pointer velocity EMA when idle
    this.smoothedVx *= Math.exp(-dt * 7.5);
    this.smoothedVy *= Math.exp(-dt * 7.5);

    // Flush queued mobile touch/scroll impulses once per paced frame (prevents touch GPU stalls)
    this.flushMobileTouchImpulses();

    // Ultra-gentle pure-velocity planetary drift
    if (now - this.lastAmbientPulse > 3400 && this.fluid) {
      this.lastAmbientPulse = now;
      this.convectionStep += 1;
      const t = this.elapsedTime * 0.2 + this.convectionStep * 1.15;
      const ax = 0.5 + Math.cos(t) * 0.32;
      const ay = 0.5 + Math.sin(t * 1.12) * 0.26;
      const vx = -Math.sin(t) * 24;
      const vy = Math.cos(t * 1.12) * 22;
      this.fluid.splatVelocity(ax, ay, vx, vy, 0.026);
    }

    // Steady organic right-edge inflow compensates for dots carried off the left edge
    // by the westward current (self-regulating: only recycles parked offscreen dots)
    if (
      this.telemetry.activeTopology === "fluid-wake" &&
      this.spheres &&
      now - this.lastRightInflowTime >= this.nextRightInflowMs
    ) {
      this.lastRightInflowTime = now;
      this.nextRightInflowMs = 520 + Math.random() * 980;

      const ry = 0.05 + Math.random() * 0.9;
      const vx = -(0.028 + Math.random() * 0.024);
      const vy = (Math.random() - 0.5) * 0.012;
      this.spheres.queueSpawn(1.001, ry, vx, vy);
    }

    // Irregular (~3.2s-14.5s) offscreen edge-nozzle jets with widely varied size & duration
    if (!this.activeJet && now - this.lastPlumeTime >= this.nextPlumeIntervalMs) {
      this.activeJet = this.createEdgeJet();
      this.lastPlumeTime = now;
      this.nextPlumeIntervalMs = 3200 + Math.pow(Math.random(), 1.35) * 11500;
    }

    if (this.activeJet && this.fluid) {
      this.activeJet.elapsed += dt;
      const t = this.activeJet.elapsed / this.activeJet.duration;
      if (t >= 1) {
        this.activeJet = null;
      } else {
        // Asymmetric surge envelope + organic pressure wobble so volume never feels mechanical
        const baseEnv = Math.pow(Math.sin(t * Math.PI), 0.85);
        const pressurePulse =
          0.68 +
          0.46 *
            Math.sin(t * Math.PI * this.activeJet.surgeFreq + this.activeJet.surgePhase);
        const flow = Math.max(0.05, baseEnv * pressurePulse);

        const angle =
          this.activeJet.baseAngle +
          Math.sin(t * Math.PI * 1.6 + this.activeJet.surgePhase) *
            this.activeJet.curveBias;
        const stepSpeed = this.activeJet.speed * flow;

        // Subtle nozzle wander along the edge breaks up uniform tube-like symmetry
        const wander = Math.sin(t * Math.PI * 1.2) * this.activeJet.driftRate;
        const jx =
          this.activeJet.edge <= 1
            ? this.activeJet.x
            : THREE.MathUtils.clamp(this.activeJet.x + wander, 0.06, 0.94);
        const jy =
          this.activeJet.edge >= 2
            ? this.activeJet.y
            : THREE.MathUtils.clamp(this.activeJet.y + wander, 0.06, 0.94);

        const dynamicVelR = this.activeJet.velRadius * (0.72 + 0.48 * flow);
        const dynamicDyeR = this.activeJet.dyeRadius * (0.68 + 0.54 * flow);

        this.fluid.splatAtmospherePlume(
          jx,
          jy,
          Math.cos(angle) * stepSpeed,
          Math.sin(angle) * stepSpeed,
          this.activeJet.color,
          dynamicVelR,
          dynamicDyeR,
          this.activeJet.mixStrength * flow,
        );

        // Stream fresh 2D Pink/Purple/Blue discs directly inside the incoming edge fluid jet
        if (
          this.activeJet.dotsRemaining > 0 &&
          t >= this.activeJet.nextDotAt &&
          this.spheres
        ) {
          this.activeJet.dotsRemaining -= 1;
          const remainingSpan = Math.max(0.08, 0.88 - t);
          this.activeJet.nextDotAt =
            t +
            (remainingSpan / Math.max(1, this.activeJet.dotsRemaining + 1)) *
              (0.65 + Math.random() * 0.7);

          const velTexel = this.fluid.velocityTexelSize;
          const spawnSpread = (Math.random() - 0.5) * 0.024;
          const sx =
            this.activeJet.edge <= 1
              ? jx
              : THREE.MathUtils.clamp(jx + spawnSpread, 0.04, 0.96);
          const sy =
            this.activeJet.edge >= 2
              ? jy
              : THREE.MathUtils.clamp(jy + spawnSpread, 0.04, 0.96);

          const jetUvSpeed = Math.min(0.42, stepSpeed * velTexel.x * 0.95);
          this.spheres.queueSpawn(
            sx,
            sy,
            Math.cos(angle) * jetUvSpeed,
            Math.sin(angle) * jetUvSpeed,
          );
        }
      }
    }

    this.renderSingleFrame(dt, true);

    // Record frame duration into zero-allocation ring buffer
    this.frameSamples[this.sampleIndex] = rawDeltaMs;
    this.sampleIndex = (this.sampleIndex + 1) % this.frameSamples.length;
    if (this.sampleCount < this.frameSamples.length) {
      this.sampleCount += 1;
    }

    // Publish telemetry at 4 Hz to keep React UI overhead negligible
    if (now - this.lastTelemetryPublish >= 250) {
      this.lastTelemetryPublish = now;
      let sum = 0;
      for (let i = 0; i < this.sampleCount; i += 1) {
        sum += this.frameSamples[i] ?? 16.6;
      }
      const avgMs = this.sampleCount > 0 ? sum / this.sampleCount : 16.6;
      const fps = avgMs > 0 ? Math.min(240, Math.round(1000 / avgMs)) : 0;

      this.telemetry = {
        ...this.telemetry,
        fps,
        frameTimeMs: Number(avgMs.toFixed(1)),
      };
      this.emitTelemetry();

      // Adaptive quality governor: gracefully step down if sustained FPS < 34
      if (!this.userPinnedTier && fps > 0 && fps < 34) {
        this.lowFpsDurationMs += 250;
        if (this.lowFpsDurationMs >= 3000) {
          this.lowFpsDurationMs = 0;
          if (this.telemetry.qualityTier === "high") {
            this.applyQualityTier("medium");
          } else if (this.telemetry.qualityTier === "medium") {
            this.applyQualityTier("low");
          }
        }
      } else {
        this.lowFpsDurationMs = 0;
      }
    }
  };

  private createEdgeJet(): EdgeJet {
    // Pick a different viewport perimeter edge than the previous jet (0=left, 1=right, 2=bottom, 3=top)
    let edge = Math.floor(Math.random() * 4);
    if (edge === this.lastJetEdge) {
      edge = (edge + 1) % 4;
    }
    this.lastJetEdge = edge;

    const along = 0.18 + Math.random() * 0.64;
    const spread = (Math.random() - 0.5) * 0.75; // +/- ~21 deg organic inward angle

    let x = 0.014;
    let y = along;
    let baseAngle = spread; // rightward (+x)

    if (edge === 1) {
      x = 0.986;
      y = along;
      baseAngle = Math.PI + spread; // leftward (-x)
    } else if (edge === 2) {
      x = along;
      y = 0.014;
      baseAngle = Math.PI * 0.5 + spread; // upward (+y)
    } else if (edge === 3) {
      x = along;
      y = 0.986;
      baseAngle = -Math.PI * 0.5 + spread; // downward (-y)
    }

    const color =
      ATMOSPHERE_PLUMES[Math.floor(Math.random() * ATMOSPHERE_PLUMES.length)]!;

    // Distinct organic injection archetypes (tiny fast wisp, mid swirl, slow broad cloud billow)
    const roll = Math.random();
    let dyeRadius: number;
    let speed: number;
    let duration: number;
    let mixStrength: number;

    if (roll < 0.34) {
      // Quick, crisp narrow micro-jet
      dyeRadius = 0.0024 + Math.random() * 0.0034;
      speed = 155 + Math.random() * 115;
      duration = 0.34 + Math.random() * 0.48;
      mixStrength = 0.28 + Math.random() * 0.22;
    } else if (roll < 0.72) {
      // Mid-scale meandering current
      dyeRadius = 0.0055 + Math.random() * 0.0075;
      speed = 68 + Math.random() * 82;
      duration = 0.75 + Math.random() * 0.95;
      mixStrength = 0.22 + Math.random() * 0.2;
    } else {
      // Slow, heavy, irregular broad atmospheric seep
      dyeRadius = 0.012 + Math.random() * 0.013;
      speed = 28 + Math.random() * 44;
      duration = 1.4 + Math.random() * 1.2;
      mixStrength = 0.16 + Math.random() * 0.18;
    }

    const velRadius = dyeRadius * (1.1 + Math.random() * 0.55);
    const dotsRemaining =
      roll < 0.34
        ? 1 + Math.floor(Math.random() * 2) // 1-2 dots for quick wisps
        : roll < 0.72
          ? 2 + Math.floor(Math.random() * 3) // 2-4 dots for mid currents
          : 3 + Math.floor(Math.random() * 4); // 3-6 dots for broad billows

    return {
      x,
      y,
      edge,
      baseAngle,
      curveBias: (Math.random() - 0.5) * 0.85,
      speed,
      velRadius,
      dyeRadius,
      mixStrength,
      surgeFreq: 1.4 + Math.random() * 2.8,
      surgePhase: Math.random() * Math.PI * 2,
      driftRate: (Math.random() - 0.5) * 0.055,
      color,
      elapsed: 0,
      duration,
      dotsRemaining,
      nextDotAt: 0.1 + Math.random() * 0.16,
    };
  }

  private renderSingleFrame(dt: number, advanceFluid: boolean): void {
    if (!this.renderer || !this.fluid || !this.particles) return;

    if (advanceFluid) {
      this.fluid.step(dt, this.uniforms);
    }
    this.fluid.renderToScreen(
      this.elapsedTime,
      this.uniforms,
      this.telemetry.theme === "light",
    );

    this.particles.update(
      dt,
      this.elapsedTime,
      this.uniforms,
      this.pointerNdc,
      this.fluid.velocityTexture,
      this.fluid.dyeTexture,
      this.fluid.curlTexture,
    );
    this.particles.render(this.renderer);

    if (this.spheres) {
      this.spheres.update(
        advanceFluid ? dt : 0,
        this.uniforms,
        this.fluid.velocityTexture,
        this.fluid.velocityTexelSize,
        this.fluid.dyeTexture,
      );
      this.spheres.render();
    }
  }

  private emitTelemetry(): void {
    const snapshot: EngineTelemetry = { ...this.telemetry };
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
