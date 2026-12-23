"use client";

import { Activity } from "lucide-react";
import dynamic from "next/dynamic";
import { useId } from "react";
import { cn } from "@/lib/cn";
import { useEngine } from "./EngineProvider";

const UnderTheHoodDrawer = dynamic(
  () => import("./UnderTheHoodDrawer").then((mod) => mod.UnderTheHoodDrawer),
  { ssr: false },
);

export function UnderTheHoodInspector() {
  const { telemetry, inspectorOpen, toggleInspector } = useEngine();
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
      className="inspector-dock fixed right-4 bottom-4 z-40 flex flex-col items-end gap-3 sm:right-6 sm:bottom-6"
    >
      {inspectorOpen && (
        <UnderTheHoodDrawer
          panelId={panelId}
          statusTone={statusTone}
          statusLabel={statusLabel}
        />
      )}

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
