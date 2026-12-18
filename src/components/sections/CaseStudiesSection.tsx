"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowUpRight, GitBranch, Layers, PlayCircle, Terminal } from "lucide-react";
import { type ComponentType, useState } from "react";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { TidepoolWalkthrough } from "@/components/walkthroughs/TidepoolWalkthrough";
import {
  CASE_STUDIES,
  PROJECT_DOMAINS,
  type CaseStudy,
  type ProjectDomain,
} from "@/data/projects";
import { cn } from "@/lib/cn";

type StudyViewMode = "walkthrough" | "architecture" | "build-log";

const WALKTHROUGH_REGISTRY: Partial<Record<string, ComponentType>> = {
  "tidepool-hub": TidepoolWalkthrough,
};

const DOMAIN_TONE: Record<ProjectDomain, BadgeTone> = {
  "Cloud & IT": "amber",
  "Full-Stack": "magenta",
  Systems: "cyan",
  Web3: "cyan",
};

function CaseStudyCard({ study }: { study: CaseStudy }) {
  const WalkthroughComponent = WALKTHROUGH_REGISTRY[study.slug];
  const [view, setView] = useState<StudyViewMode>(
    WalkthroughComponent ? "walkthrough" : "architecture",
  );
  const prefersReduced = useReducedMotion();

  return (
    <GlassPanel
      as="article"
      variant="dense"
      className="flex flex-col justify-between gap-6 p-6 sm:p-8"
    >
      {/* Card Header */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={DOMAIN_TONE[study.domain]}>{study.domain}</Badge>
            <span className="font-mono text-[11px] text-slate-subtle">{study.year}</span>
            {study.statusLabel && (
              <span className="rounded border border-hairline bg-void/50 px-2 py-0.5 font-mono text-[10px] tracking-wider text-slate-subtle uppercase">
                {study.statusLabel}
              </span>
            )}
          </div>

          {/* Interactive Walkthrough / Architecture / Build Log Toggle */}
          <div
            className="inline-flex flex-wrap rounded-lg border border-hairline bg-void/65 p-0.5 font-mono text-[11px]"
            role="tablist"
            aria-label={`${study.title} view mode`}
          >
            {WalkthroughComponent && (
              <button
                type="button"
                role="tab"
                aria-selected={view === "walkthrough"}
                onClick={() => setView("walkthrough")}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors",
                  view === "walkthrough"
                    ? "bg-ink font-semibold text-void"
                    : "text-cyan-signal hover:text-ink",
                )}
              >
                <PlayCircle className="h-3 w-3" />
                <span>Interactive</span>
              </button>
            )}
            <button
              type="button"
              role="tab"
              aria-selected={view === "architecture"}
              onClick={() => setView("architecture")}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors",
                view === "architecture"
                  ? "bg-ink font-semibold text-void"
                  : "text-slate-muted hover:text-ink",
              )}
            >
              <Layers className="h-3 w-3" />
              <span>Architecture</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "build-log"}
              onClick={() => setView("build-log")}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors",
                view === "build-log"
                  ? "bg-ink font-semibold text-void"
                  : "text-slate-muted hover:text-ink",
              )}
            >
              <GitBranch className="h-3 w-3" />
              <span>Build Log ({study.buildLog.length})</span>
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <h3 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-[1.7rem]">
            {study.title}
          </h3>
          <p className="max-w-3xl text-sm leading-relaxed text-slate-muted sm:text-base">
            {study.tagline}
          </p>
        </div>

        {/* Measurable Outcome KPI Strip */}
        <dl className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-3 sm:gap-3">
          {study.metrics.map((metric) => (
            <div
              key={metric.label}
              className="min-w-0 rounded-lg border border-hairline bg-void/55 px-3 py-2.5"
            >
              <dt className="font-mono text-[10px] tracking-[0.12em] text-slate-subtle uppercase">
                {metric.label}
              </dt>
              <dd className="mt-1 flex flex-wrap items-baseline gap-1.5 font-mono">
                <span className="text-sm font-semibold text-ink sm:text-base">
                  {metric.value}
                </span>
                {metric.delta && (
                  <span className="text-[11px] font-medium text-cyan-signal">
                    {metric.delta}
                  </span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      {/* Tab Body: Interactive Walkthrough, Architecture Overview, OR Iterative Build Log */}
      <AnimatePresence mode="wait" initial={false}>
        {view === "walkthrough" && WalkthroughComponent ? (
          <motion.div
            key="walkthrough"
            initial={prefersReduced ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
          >
            <WalkthroughComponent />
          </motion.div>
        ) : view === "architecture" ? (
          <motion.div
            key="architecture"
            initial={prefersReduced ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
            className="grid gap-5 border-t border-hairline pt-6 lg:grid-cols-12"
          >
            <div className="space-y-4 lg:col-span-5">
              <div>
                <p className="mb-1.5 font-mono text-[10px] tracking-[0.16em] text-magenta-signal uppercase">
                  01 · Problem
                </p>
                <p className="text-sm leading-relaxed text-slate-muted">
                  {study.problem}
                </p>
              </div>
              <div>
                <p className="mb-1.5 font-mono text-[10px] tracking-[0.16em] text-cyan-signal uppercase">
                  03 · Result &amp; Takeaway
                </p>
                <p className="text-sm leading-relaxed text-ink/90">{study.outcome}</p>
              </div>
            </div>

            <div className="lg:col-span-7">
              <p className="mb-2.5 font-mono text-[10px] tracking-[0.16em] text-amber-signal uppercase">
                02 · System Architecture
              </p>
              <ul className="space-y-2.5">
                {study.architecture.map((point, idx) => (
                  <li
                    key={point}
                    className="flex items-start gap-3 rounded-lg border border-hairline bg-void/45 px-3.5 py-2.5 text-xs leading-relaxed text-ink/90 sm:text-sm"
                  >
                    <span className="mt-0.5 font-mono text-[10px] text-cyan-signal">
                      0{idx + 1}
                    </span>
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="build-log"
            initial={prefersReduced ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
            className="space-y-3 border-t border-hairline pt-6"
          >
            <div className="flex items-center gap-2 font-mono text-[11px] text-slate-muted">
              <Terminal className="h-3.5 w-3.5 text-cyan-signal" />
              <span>
                ENGINEERING NOTES · DESIGN CONSTRAINTS, DECISIONS &amp; VERIFICATION
              </span>
            </div>

            <ol className="space-y-3">
              {study.buildLog.map((step) => (
                <li
                  key={step.phase}
                  className="rounded-lg border border-hairline bg-void/55 p-4"
                >
                  <p className="mb-2 font-mono text-xs font-semibold text-cyan-signal">
                    {step.phase}
                  </p>
                  <div className="grid gap-3 text-xs leading-relaxed sm:grid-cols-3">
                    <div>
                      <span className="block font-mono text-[10px] tracking-[0.12em] text-magenta-signal uppercase">
                        Constraint
                      </span>
                      <p className="mt-1 text-slate-muted">{step.constraint}</p>
                    </div>
                    <div>
                      <span className="block font-mono text-[10px] tracking-[0.12em] text-amber-signal uppercase">
                        Decision
                      </span>
                      <p className="mt-1 text-ink/90">{step.decision}</p>
                    </div>
                    <div>
                      <span className="block font-mono text-[10px] tracking-[0.12em] text-cyan-signal uppercase">
                        Verification
                      </span>
                      <p className="mt-1 text-slate-muted">{step.verification}</p>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Stack & External Links */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-hairline pt-5">
        <ul className="flex flex-wrap gap-1.5" aria-label="Technology stack">
          {study.stack.map((tech) => (
            <li
              key={tech}
              className="rounded-md border border-hairline bg-void/50 px-2.5 py-1 font-mono text-[11px] text-slate-muted"
            >
              {tech}
            </li>
          ))}
        </ul>

        {study.links && (
          <div className="flex items-center gap-3 font-mono text-xs">
            {study.links.repo && (
              <a
                href={study.links.repo}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-ink transition-colors hover:text-cyan-signal"
              >
                <span>Source</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            )}
            {study.links.live && (
              <a
                href={study.links.live}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-ink transition-colors hover:text-magenta-signal"
              >
                <span>Live</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        )}
      </div>
    </GlassPanel>
  );
}

export function CaseStudiesSection() {
  const [activeDomain, setActiveDomain] = useState<"All" | ProjectDomain>("All");

  const filtered =
    activeDomain === "All"
      ? CASE_STUDIES
      : CASE_STUDIES.filter((study) => study.domain === activeDomain);

  return (
    <section id="work" className="relative scroll-mt-20 px-6 py-24 sm:px-10 lg:py-32">
      <div className="mx-auto w-full max-w-6xl space-y-10">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <SectionHeading
            index="03"
            eyebrow="Selected Projects"
            title="Real builds, documented transparently."
            description="Explore interactive protocol walkthroughs, filter by domain, or switch any project to its Architecture and Build Log views to inspect real engineering decisions."
          />

          {/* Domain Filter Bar */}
          <div
            className="glass-panel-dense inline-flex flex-wrap items-center gap-1 self-start rounded-full p-1 lg:self-end"
            role="group"
            aria-label="Filter projects by engineering domain"
          >
            {PROJECT_DOMAINS.map((domain) => {
              const active = activeDomain === domain;
              const count =
                domain === "All"
                  ? CASE_STUDIES.length
                  : CASE_STUDIES.filter((s) => s.domain === domain).length;

              return (
                <button
                  key={domain}
                  type="button"
                  onClick={() => setActiveDomain(domain)}
                  aria-pressed={active}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 font-mono text-[11px] tracking-wider uppercase transition-colors",
                    active
                      ? "bg-ink font-semibold text-void"
                      : "text-slate-muted hover:text-ink",
                  )}
                >
                  <span>{domain}</span>
                  <span
                    className={cn(
                      "text-[10px]",
                      active ? "text-void/70" : "text-slate-subtle",
                    )}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-6">
          {filtered.map((study) => (
            <CaseStudyCard key={study.slug} study={study} />
          ))}
        </div>
      </div>
    </section>
  );
}
