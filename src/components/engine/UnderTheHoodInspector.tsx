"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  Cpu,
  Droplets,
  Layers,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useId, useState } from "react";
import type { ParticleTopology, QualityTier, ShaderUniformConfig } from "@/engine/types";
import { cn } from "@/lib/cn";
import { useEngine } from "./EngineProvider";

type InspectorTab = "controls" | "architecture";

interface UniformControlMeta {
  key: keyof ShaderUniformConfig;
  label: string;
  min: number;
  max: number;
  step: number;
  decimals: number;
}

const UNIFORM_CONTROLS: readonly UniformControlMeta[] = [
  { key: "viscosity", label: "viscosity", min: 0, max: 1, step: 0.01, decimals: 2 },
  { key: "curlStrength", label: "curlStrength", min: 0, max: 2, step: 0.02, decimals: 2 },
  {
    key: "bloomIntensity",
    label: "bloomIntensity",
    min: 0,
    max: 1.5,
    step: 0.02,
    decimals: 2,
  },
  {
    key: "chromaticShift",
    label: "chromaticShift",
    min: 0,
    max: 1,
    step: 0.01,
    decimals: 2,
  },
  {
    key: "dissipation",
    label: "dissipation",
    min: 0.9,
    max: 0.995,
    step: 0.001,
    decimals: 3,
  },
  {
    key: "pointerForce",
    label: "pointerForce",
    min: 0.1,
    max: 2.5,
    step: 0.05,
    decimals: 2,
  },
];

const TOPOLOGY_OPTIONS: ReadonlyArray<{ id: ParticleTopology; label: string }> = [
  { id: "lattice", label: "Lattice" },
  { id: "fluid-wake", label: "Fluid Wake" },
  { id: "network", label: "Network" },
];

const TIER_OPTIONS: ReadonlyArray<{ id: QualityTier; label: string }> = [
  { id: "high", label: "High · 24k" },
  { id: "medium", label: "Med · 10k" },
  { id: "low", label: "Low · 1.8k" },
  { id: "static", label: "Static" },
];

const ARCHITECTURE_NOTES = [
  {
    title: "00 · MacCormack Fluid & Beer-Lambert Optics",
    detail:
      "Decoupled velocity FBO (128-192) + MacCormack (BFECC) pigment FBOs (512-1024). Light mode uses exponential Beer-Lambert transmission, refracted floor grid, and offset caustic shadows.",
  },
  {
    title: "01 · Pure-Velocity Stirring, Touch Scroll & Edge Jets",
    detail:
      "Desktop pointer and mobile passive touchmove + inertial scroll coasting inject pure velocity only (zero scroll hijacking, zero glowing trails). Offscreen perimeter nozzles stream organic plumes.",
  },
  {
    title: "02 · Interactive Topology Modes",
    detail:
      "Particles and 2D discs stay free-floating in Fluid Wake as you scroll, with optional on-demand morphing into Lattice or Network formations via the Engine Dock or this HUD.",
  },
  {
    title: "03 · Architecture Case Studies & Build Logs",
    detail:
      "Typed data contract in src/data/projects.ts powers domain filters, KPI strips, and interactive Iterative Build Logs proving constraint -> decision -> verification discipline.",
  },
  {
    title: "04 · Zero-Reconcile Loop & Static Export",
    detail:
      "Imperative RAF loop runs outside React with 4 Hz ring-buffer telemetry, DPR <= 2, auto-pause when hidden/offscreen, prefers-reduced-motion support, and 100% static GitHub Pages export.",
  },
] as const;

function FpsSparkline({
  samples,
  targetFps,
}: {
  samples: readonly number[];
  targetFps: number;
}) {
  const width = 264;
  const height = 42;
  const maxFps = targetFps <= 30 ? 45 : 75;

  const points =
    samples.length > 1
      ? samples
          .map((fps, idx) => {
            const x = (idx / (samples.length - 1)) * width;
            const y = height - (Math.min(fps, maxFps) / maxFps) * (height - 6) - 3;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(" ")
      : `0,${height - 8} ${width},${height - 8}`;

  const targetLineY = height - (targetFps / maxFps) * (height - 6) - 3;

  return (
    <div className="rounded-lg border border-hairline bg-void/80 p-2">
      <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-slate-subtle">
        <span>FRAME TIMELINE</span>
        <span>{targetFps <= 30 ? "30 FPS PACED" : "60 FPS TARGET"}</span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-10 w-full overflow-visible"
        role="img"
        aria-label="Live frames per second history graph"
      >
        <line
          x1={0}
          y1={targetLineY}
          x2={width}
          y2={targetLineY}
          stroke="var(--border-cyan)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <polyline
          fill="none"
          stroke="var(--accent-cyan)"
          strokeWidth="1.5"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={points}
        />
      </svg>
    </div>
  );
}

export function UnderTheHoodInspector() {
  const {
    telemetry,
    fpsHistory,
    uniforms,
    inspectorOpen,
    updateUniforms,
    resetUniforms,
    setTopology,
    setQualityTier,
    setPaused,
    reseedFluid,
    toggleInspector,
    setInspectorOpen,
  } = useEngine();

  const [activeTab, setActiveTab] = useState<InspectorTab>("controls");
  const panelId = useId();

  const statusTone =
    telemetry.webglVersion === "fallback" || telemetry.qualityTier === "static"
      ? "bg-magenta-signal"
      : telemetry.paused || telemetry.reducedMotion
        ? "bg-amber-signal"
        : "bg-cyan-signal";

  const statusLabel =
    telemetry.webglVersion === "fallback"
      ? "FALLBACK"
      : telemetry.qualityTier === "static"
        ? "STATIC"
        : telemetry.reducedMotion
          ? "REDUCED MOTION"
          : telemetry.paused
            ? "PAUSED"
            : `${telemetry.webglVersion.toUpperCase()} · LIVE`;

  return (
    <aside
      aria-label="Under the Hood WebGL Inspector"
      className="fixed right-4 bottom-4 z-40 flex flex-col items-end gap-3 sm:right-6 sm:bottom-6"
    >
      <AnimatePresence>
        {inspectorOpen && (
          <motion.section
            id={panelId}
            initial={{ opacity: 0, y: 14, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="glass-panel-dense scanline-micro w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-xl shadow-[0_24px_64px_rgba(0,0,0,0.65)]"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-hairline px-4 py-3">
              <div className="flex items-center gap-2">
                <span className={cn("h-2 w-2 rounded-full", statusTone)} />
                <span className="font-mono text-[11px] font-semibold tracking-[0.14em] text-ink uppercase">
                  Under the Hood
                </span>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={reseedFluid}
                  title="Fresh paint pour (reset fluid tank)"
                  aria-label="Fresh paint pour"
                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-transparent text-slate-muted transition-colors hover:border-hairline hover:bg-elevated hover:text-cyan-signal"
                >
                  <Droplets className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPaused(!telemetry.paused)}
                  title={telemetry.paused ? "Resume engine" : "Pause engine"}
                  aria-label={telemetry.paused ? "Resume engine" : "Pause engine"}
                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-transparent text-slate-muted transition-colors hover:border-hairline hover:bg-elevated hover:text-ink"
                >
                  {telemetry.paused ? (
                    <Play className="h-3.5 w-3.5" />
                  ) : (
                    <Pause className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setInspectorOpen(false)}
                  title="Close inspector"
                  aria-label="Close inspector"
                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-transparent text-slate-muted transition-colors hover:border-hairline hover:bg-elevated hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Mode Switcher */}
            <div className="grid grid-cols-2 border-b border-hairline bg-void/60 p-1 font-mono text-[11px]">
              <button
                type="button"
                onClick={() => setActiveTab("controls")}
                className={cn(
                  "flex cursor-pointer items-center justify-center gap-1.5 rounded-md py-1.5 transition-colors",
                  activeTab === "controls"
                    ? "bg-elevated text-cyan-signal"
                    : "text-slate-muted hover:text-ink",
                )}
              >
                <SlidersHorizontal className="h-3 w-3" />
                <span>Telemetry & Uniforms</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("architecture")}
                className={cn(
                  "flex cursor-pointer items-center justify-center gap-1.5 rounded-md py-1.5 transition-colors",
                  activeTab === "architecture"
                    ? "bg-elevated text-magenta-signal"
                    : "text-slate-muted hover:text-ink",
                )}
              >
                <Cpu className="h-3 w-3" />
                <span>Architecture</span>
              </button>
            </div>

            {activeTab === "controls" ? (
              <div className="max-h-[70vh] space-y-4 overflow-y-auto p-4">
                {/* Live Telemetry Readout */}
                <div className="grid grid-cols-3 gap-2 font-mono">
                  <div className="rounded-lg border border-hairline bg-void/70 px-2.5 py-2">
                    <p className="text-[9px] tracking-[0.12em] text-slate-subtle uppercase">
                      FPS
                    </p>
                    <p className="text-sm font-semibold text-cyan-signal">
                      {telemetry.fps > 0 ? telemetry.fps : "—"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-hairline bg-void/70 px-2.5 py-2">
                    <p className="text-[9px] tracking-[0.12em] text-slate-subtle uppercase">
                      Frame
                    </p>
                    <p className="text-sm font-semibold text-ink">
                      {telemetry.frameTimeMs > 0 ? `${telemetry.frameTimeMs}ms` : "—"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-hairline bg-void/70 px-2.5 py-2">
                    <p className="text-[9px] tracking-[0.12em] text-slate-subtle uppercase">
                      Particles
                    </p>
                    <p className="text-sm font-semibold text-magenta-signal">
                      {telemetry.activeParticles.toLocaleString()}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between font-mono text-[10px] text-slate-muted">
                  <span>{statusLabel}</span>
                  <span>
                    FBO{" "}
                    {telemetry.fluidResolution > 0
                      ? `${telemetry.fluidResolution}²`
                      : "OFF"}{" "}
                    · DPR {telemetry.dpr.toFixed(1)}
                  </span>
                </div>

                <FpsSparkline
                  samples={fpsHistory}
                  targetFps={telemetry.qualityTier === "low" ? 30 : 60}
                />

                {/* Topology Morph Selector */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between font-mono text-[10px] tracking-[0.12em] text-slate-subtle uppercase">
                    <span className="inline-flex items-center gap-1">
                      <Layers className="h-3 w-3 text-cyan-signal" />
                      Topology Morph
                    </span>
                    <span className="text-ink">{telemetry.activeTopology}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 font-mono text-[11px]">
                    {TOPOLOGY_OPTIONS.map((opt) => {
                      const active = telemetry.activeTopology === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setTopology(opt.id)}
                          className={cn(
                            "cursor-pointer rounded-md border px-2 py-1.5 transition-colors",
                            active
                              ? "border-cyan-signal/60 bg-cyan-signal/15 text-cyan-signal"
                              : "border-hairline bg-void/60 text-slate-muted hover:border-hairline-strong hover:text-ink",
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Quality Tier Selector */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between font-mono text-[10px] tracking-[0.12em] text-slate-subtle uppercase">
                    <span>Quality Tier</span>
                    <span className="text-ink">{telemetry.qualityTier}</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1 font-mono text-[10px]">
                    {TIER_OPTIONS.map((opt) => {
                      const active = telemetry.qualityTier === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setQualityTier(opt.id)}
                          className={cn(
                            "cursor-pointer rounded-md border px-1.5 py-1.5 transition-colors",
                            active
                              ? "border-magenta-signal/60 bg-magenta-signal/15 text-magenta-signal"
                              : "border-hairline bg-void/60 text-slate-muted hover:border-hairline-strong hover:text-ink",
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Shader Uniform Sliders */}
                <div className="space-y-2.5 border-t border-hairline pt-3">
                  <div className="flex items-center justify-between font-mono text-[10px] tracking-[0.12em] text-slate-subtle uppercase">
                    <span>GLSL Uniforms</span>
                    <button
                      type="button"
                      onClick={resetUniforms}
                      className="inline-flex cursor-pointer items-center gap-1 text-slate-muted transition-colors hover:text-cyan-signal"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset
                    </button>
                  </div>

                  {UNIFORM_CONTROLS.map((ctrl) => {
                    const value = uniforms[ctrl.key];
                    return (
                      <label key={ctrl.key} className="block space-y-1">
                        <div className="flex items-center justify-between font-mono text-[11px]">
                          <span className="text-slate-muted">{ctrl.label}</span>
                          <span className="text-ink">{value.toFixed(ctrl.decimals)}</span>
                        </div>
                        <input
                          type="range"
                          min={ctrl.min}
                          max={ctrl.max}
                          step={ctrl.step}
                          value={value}
                          onChange={(event) =>
                            updateUniforms({ [ctrl.key]: Number(event.target.value) })
                          }
                          className="hud-slider"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="max-h-[70vh] space-y-3 overflow-y-auto p-4">
                {ARCHITECTURE_NOTES.map((note) => (
                  <div
                    key={note.title}
                    className="rounded-lg border border-hairline bg-void/70 p-3"
                  >
                    <p className="mb-1 font-mono text-[11px] font-semibold text-cyan-signal">
                      {note.title}
                    </p>
                    <p className="text-xs leading-relaxed text-slate-muted">
                      {note.detail}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </motion.section>
        )}
      </AnimatePresence>

      {/* Persistent Floating Telemetry Pill */}
      <button
        type="button"
        onClick={toggleInspector}
        aria-expanded={inspectorOpen}
        aria-controls={panelId}
        className="glass-panel-dense group inline-flex cursor-pointer items-center gap-2.5 rounded-full px-4 py-2 font-mono text-xs text-ink shadow-[0_12px_36px_rgba(0,0,0,0.5)] transition-colors hover:border-cyan-signal/50"
      >
        <span className={cn("h-2 w-2 rounded-full", statusTone)} />
        <Activity className="h-3.5 w-3.5 text-cyan-signal" />
        <span className="tracking-wide">
          {telemetry.fps > 0 ? `${telemetry.fps} FPS` : statusLabel}
        </span>
        <span className="text-hairline-strong">·</span>
        <span className="text-slate-muted group-hover:text-ink">Under the Hood</span>
        <kbd className="rounded border border-hairline bg-void/80 px-1.5 py-0.5 text-[10px] text-slate-subtle">
          I
        </kbd>
      </button>
    </aside>
  );
}
