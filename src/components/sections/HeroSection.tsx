"use client";

import { motion, useReducedMotion } from "framer-motion";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { EngineDock } from "@/components/engine/Phase2Controls";
import { PROFILE } from "@/data/profile";

const PILLAR_PREVIEW = [
  { index: "01 / IT", label: "Systems & Support" },
  { index: "02 / Cloud", label: "AWS Infrastructure" },
  { index: "03 / Web", label: "Full-Stack & SQL" },
  { index: "04 / Web3", label: "Smart Contracts" },
] as const;

export function HeroSection() {
  const prefersReduced = useReducedMotion();

  const reveal = prefersReduced
    ? { initial: false, animate: { opacity: 1, y: 0 } }
    : {
        initial: { opacity: 0, y: 18 },
        animate: { opacity: 1, y: 0 },
      };

  return (
    <section
      id="hero"
      className="hero-readability-scrim relative flex min-h-[calc(100dvh-4rem)] flex-col justify-between"
    >
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-end px-6 pt-12 pb-10 sm:px-10 sm:pt-16 sm:pb-12">
        <motion.div
          {...reveal}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          className="max-w-2xl space-y-6"
        >
          <div className="inline-flex items-center gap-3">
            <span aria-hidden="true" className="h-px w-8 bg-cyan-signal/80" />
            <p className="font-mono text-[11px] tracking-[0.2em] text-cyan-signal uppercase">
              {PROFILE.name} · {PROFILE.role}
            </p>
          </div>

          <h1 className="font-display text-4xl leading-[1.03] font-bold tracking-[-0.035em] text-ink sm:text-6xl lg:text-[4.1rem]">
            {PROFILE.headline}
          </h1>

          <p className="max-w-xl text-base leading-relaxed text-slate-muted sm:text-lg">
            {PROFILE.subheadline}
          </p>

          {/* Primary Conversion CTAs */}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <a
              href="#work"
              className="group inline-flex h-12 items-center justify-center gap-2 rounded-lg border border-ink/90 bg-ink px-6 text-sm font-semibold tracking-wide text-void shadow-[0_8px_24px_var(--glass-shadow)] transition-opacity duration-200 hover:opacity-90"
            >
              <span>View Projects</span>
              <ArrowDownRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:translate-y-0.5" />
            </a>

            <a
              href="#experience"
              className="glass-panel inline-flex h-12 items-center justify-center gap-2 rounded-lg px-6 text-sm font-medium tracking-wide text-ink transition-colors duration-200 hover:border-hairline-strong hover:bg-elevated/85"
            >
              <span>Work History</span>
              <ArrowDownRight className="h-4 w-4 text-slate-muted" />
            </a>

            <a
              href="#contact"
              className="glass-panel inline-flex h-12 items-center justify-center gap-2 rounded-lg px-6 text-sm font-medium tracking-wide text-ink transition-colors duration-200 hover:border-hairline-strong hover:bg-elevated/85"
            >
              <span>Get in Touch</span>
              <ArrowUpRight className="h-4 w-4 text-slate-muted" />
            </a>
          </div>

          {/* Crisp Capabilities Index */}
          <dl className="grid max-w-xl grid-cols-2 gap-x-8 gap-y-4 border-t border-hairline pt-6 sm:grid-cols-4">
            {PILLAR_PREVIEW.map((item) => (
              <div key={item.index}>
                <dt className="font-mono text-[10px] tracking-[0.14em] text-slate-subtle uppercase">
                  {item.index}
                </dt>
                <dd className="mt-1 text-xs font-medium text-ink">{item.label}</dd>
              </div>
            ))}
          </dl>
        </motion.div>
      </div>

      {/* Bottom Interactive Engine Control Dock */}
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 pb-6 sm:px-10 sm:pb-8">
        <EngineDock />
      </div>
    </section>
  );
}
