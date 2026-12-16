"use client";

import { Droplets, Moon, Sun } from "lucide-react";
import type { ParticleTopology } from "@/engine/types";
import { cn } from "@/lib/cn";
import { useEngine } from "./EngineProvider";

const TOPOLOGIES: ReadonlyArray<{
  id: ParticleTopology;
  label: string;
}> = [
  { id: "lattice", label: "Lattice" },
  { id: "fluid-wake", label: "Fluid Wake" },
  { id: "network", label: "Network" },
];

export function EngineDock() {
  const { telemetry, setTopology, reseedFluid, toggleTheme } = useEngine();
  const isLight = telemetry.theme === "light";

  return (
    <div className="glass-panel-dense inline-flex flex-wrap items-center gap-1 rounded-full p-1">
      <div
        className="flex items-center gap-0.5"
        role="group"
        aria-label="Particle topology"
      >
        {TOPOLOGIES.map((item) => {
          const active = telemetry.activeTopology === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTopology(item.id)}
              className={cn(
                "cursor-pointer rounded-full px-3.5 py-1.5 font-mono text-[11px] tracking-wider uppercase transition-colors duration-200",
                active
                  ? "bg-ink font-semibold text-void"
                  : "text-slate-muted hover:text-ink",
              )}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <span aria-hidden="true" className="mx-1 h-4 w-px bg-hairline-strong" />

      <button
        type="button"
        onClick={reseedFluid}
        title="Generate a fresh asymmetric fluid distribution"
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 font-mono text-[11px] tracking-wider text-slate-muted uppercase transition-colors duration-200 hover:bg-elevated/80 hover:text-cyan-signal"
      >
        <Droplets className="h-3.5 w-3.5" />
        <span>Reseed</span>
      </button>

      <span aria-hidden="true" className="mx-1 h-4 w-px bg-hairline-strong" />

      <button
        type="button"
        onClick={toggleTheme}
        title={isLight ? "Switch to dark obsidian theme" : "Switch to light studio theme"}
        aria-label={isLight ? "Switch to dark theme" : "Switch to light theme"}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 font-mono text-[11px] tracking-wider text-slate-muted uppercase transition-colors duration-200 hover:bg-elevated/80 hover:text-ink"
      >
        {isLight ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
        <span>{isLight ? "Dark" : "Light"}</span>
      </button>
    </div>
  );
}
