"use client";

import { Moon, SlidersHorizontal, Sun } from "lucide-react";
import { useEngine } from "@/components/engine/EngineProvider";
import { PROFILE } from "@/data/profile";

const NAV_ITEMS = [
  { label: "Capabilities", href: "#capabilities" },
  { label: "Experience", href: "#experience" },
  { label: "Projects", href: "#work" },
  { label: "Contact", href: "#contact" },
] as const;

export function SiteHeader() {
  const { telemetry, toggleTheme, toggleInspector } = useEngine();
  const isLight = telemetry.theme === "light";

  return (
    <header className="sticky top-0 z-30 w-full border-b border-hairline bg-surface/72 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-6 sm:px-10">
        <a
          href="#hero"
          className="group flex items-center gap-3 focus-visible:rounded-md"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-md border border-hairline-strong bg-surface/90 font-display text-xs font-bold tracking-widest text-ink transition-colors group-hover:border-cyan-signal/60">
            {PROFILE.monogram}
          </span>
          <div className="flex flex-col">
            <span className="font-display text-sm font-semibold tracking-tight text-ink">
              {PROFILE.name}
            </span>
            <span className="hidden font-mono text-[10px] tracking-[0.14em] text-slate-muted uppercase sm:inline">
              {PROFILE.shortTagline}
            </span>
          </div>
        </a>

        <div className="flex items-center gap-4 sm:gap-6">
          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-6 md:flex"
          >
            {NAV_ITEMS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="font-mono text-[11px] tracking-[0.14em] text-slate-muted uppercase transition-colors hover:text-ink"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div
            className="hidden h-4 w-px bg-hairline-strong md:block"
            aria-hidden="true"
          />

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              title={
                isLight ? "Switch to dark obsidian theme" : "Switch to light studio theme"
              }
              aria-label={isLight ? "Switch to dark theme" : "Switch to light theme"}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-hairline bg-surface/70 text-slate-muted transition-colors hover:border-hairline-strong hover:text-ink"
            >
              {isLight ? (
                <Moon className="h-3.5 w-3.5" />
              ) : (
                <Sun className="h-3.5 w-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={toggleInspector}
              title="Toggle Under the Hood inspector (I)"
              className="hidden cursor-pointer items-center gap-1.5 rounded-lg border border-hairline bg-surface/70 px-2.5 py-1.5 font-mono text-[11px] text-slate-muted transition-colors hover:border-cyan-signal/50 hover:text-ink sm:inline-flex"
            >
              <SlidersHorizontal className="h-3 w-3 text-cyan-signal" />
              <span>HUD</span>
            </button>

            <a
              href="#contact"
              className="inline-flex h-8 items-center rounded-lg bg-ink px-3.5 font-mono text-[11px] font-semibold tracking-wider text-void uppercase transition-opacity hover:opacity-90"
            >
              Contact Me
            </a>
          </div>
        </div>
      </div>
    </header>
  );
}
