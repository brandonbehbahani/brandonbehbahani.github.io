"use client";

import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  GitBranch,
  Layers,
  MonitorPlay,
  Pause,
  Play,
  PlayCircle,
  Terminal,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  type ComponentType,
  type KeyboardEvent,
  type TouchEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { ProjectVisualPreview } from "@/components/walkthroughs/ProjectVisuals";
import { getPublishedDemo } from "@/data/demos";
import {
  CASE_STUDIES,
  PROJECT_DOMAINS,
  type CaseStudy,
  type ProjectDomain,
} from "@/data/projects";
import { cn } from "@/lib/cn";

const SLIDESHOW_INTERVAL_MS = 7500;

const OPEN_DEMO_CLASS =
  "inline-flex items-center gap-1.5 rounded-lg border border-hairline-strong bg-void/65 px-3.5 py-2 font-mono text-xs font-medium text-ink transition-colors hover:border-cyan-signal/60 hover:text-cyan-signal";

type ExpandedPanelMode = "collapsed" | "details" | "walkthrough";
type DetailTab = "architecture" | "build-log";

const LazyTidepoolWalkthrough = dynamic(
  () =>
    import("@/components/walkthroughs/TidepoolWalkthrough").then(
      (mod) => mod.TidepoolWalkthrough,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex min-h-[24rem] items-center justify-center rounded-xl border border-hairline bg-void/50 font-mono text-xs text-slate-muted">
        Loading interactive protocol walkthrough…
      </div>
    ),
  },
);

const WALKTHROUGH_REGISTRY: Partial<Record<string, ComponentType>> = {
  "tidepool-hub": LazyTidepoolWalkthrough,
};

const DOMAIN_TONE: Record<ProjectDomain, BadgeTone> = {
  "AI & Agents": "amber",
  "Cloud & IT": "amber",
  "Full-Stack": "magenta",
  Systems: "cyan",
  Web3: "cyan",
};

function shortProjectName(title: string): string {
  const dashIdx = title.indexOf("—");
  return dashIdx > 0 ? title.slice(0, dashIdx).trim() : title;
}

function CaseStudySlide({
  study,
  expandedMode,
  onExpandedModeChange,
  isTimerRunning,
  slideCycleKey,
}: {
  study: CaseStudy;
  expandedMode: ExpandedPanelMode;
  onExpandedModeChange: (mode: ExpandedPanelMode) => void;
  isTimerRunning: boolean;
  slideCycleKey: string;
}) {
  const WalkthroughComponent = WALKTHROUGH_REGISTRY[study.slug];
  const publishedDemo = getPublishedDemo(study.slug);
  // Static demos under public/demos/ take precedence over a published demo page.
  const standaloneDemoHref = study.links?.live?.startsWith("/demos/")
    ? study.links.live
    : undefined;
  const [detailTab, setDetailTab] = useState<DetailTab>("architecture");

  const toggleDetails = () => {
    onExpandedModeChange(expandedMode === "details" ? "collapsed" : "details");
  };

  const toggleWalkthrough = () => {
    onExpandedModeChange(expandedMode === "walkthrough" ? "collapsed" : "walkthrough");
  };

  return (
    <GlassPanel
      as="article"
      variant="dense"
      className="relative z-10 flex flex-col justify-between gap-5 overflow-hidden p-6 sm:p-8"
    >
      {/* Slim Slideshow Progress Bar Along Top Edge */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 right-0 left-0 h-[2px] bg-hairline"
      >
        {isTimerRunning && (
          <div
            key={slideCycleKey}
            className="slideshow-bar-fill h-full w-full bg-cyan-signal/85"
          />
        )}
      </div>

      {/* Header + Concise Tagline */}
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

        <div className="space-y-1.5">
          <h3 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-[1.7rem]">
            {study.title}
          </h3>
          <p className="max-w-3xl text-sm leading-relaxed text-slate-muted sm:text-base">
            {study.tagline}
          </p>
        </div>

        {/* Compact Measurable Outcome KPI Strip */}
        <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3">
          {study.metrics.map((metric) => (
            <div
              key={metric.label}
              className="min-w-0 rounded-lg border border-hairline bg-void/55 px-3 py-2"
            >
              <dt className="font-mono text-[10px] tracking-[0.12em] text-slate-subtle uppercase">
                {metric.label}
              </dt>
              <dd className="mt-0.5 flex flex-wrap items-baseline gap-1.5 font-mono">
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

      {/* Bespoke Lightweight Software Animation Representing This Project */}
      {expandedMode !== "walkthrough" && <ProjectVisualPreview slug={study.slug} />}

      {/* Action Bar: Read More (Verbose Details) + Interactive Simulator (when available) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleDetails}
            aria-expanded={expandedMode === "details"}
            className={cn(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3.5 py-2 font-mono text-xs font-medium transition-colors",
              expandedMode === "details"
                ? "border-ink bg-ink text-void"
                : "border-hairline-strong bg-void/65 text-ink hover:border-cyan-signal/60 hover:text-cyan-signal",
            )}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>
              {expandedMode === "details"
                ? "Hide Details"
                : "Read More · Architecture & Build Log"}
            </span>
            {expandedMode === "details" ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          {WalkthroughComponent && (
            <button
              type="button"
              onClick={toggleWalkthrough}
              aria-expanded={expandedMode === "walkthrough"}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3.5 py-2 font-mono text-xs font-semibold transition-colors",
                expandedMode === "walkthrough"
                  ? "border-cyan-signal bg-cyan-signal/20 text-cyan-signal"
                  : "border-cyan-signal/55 bg-cyan-signal/12 text-cyan-signal hover:bg-cyan-signal/22",
              )}
            >
              <PlayCircle className="h-3.5 w-3.5" />
              <span>
                {expandedMode === "walkthrough"
                  ? "Close Interactive Simulator"
                  : "Launch Interactive Simulator"}
              </span>
            </button>
          )}

          {standaloneDemoHref ? (
            <a href={standaloneDemoHref} className={OPEN_DEMO_CLASS}>
              <MonitorPlay aria-hidden="true" className="h-3.5 w-3.5" />
              <span>Open demo</span>
            </a>
          ) : (
            publishedDemo && (
              <Link href={`/projects/${publishedDemo.slug}`} className={OPEN_DEMO_CLASS}>
                <MonitorPlay aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Open demo</span>
              </Link>
            )
          )}
        </div>

        <ul className="flex flex-wrap gap-1.5" aria-label="Technology stack">
          {study.stack.slice(0, 5).map((tech) => (
            <li
              key={tech}
              className="rounded-md border border-hairline bg-void/50 px-2 py-0.5 font-mono text-[10.5px] text-slate-muted"
            >
              {tech}
            </li>
          ))}
          {study.stack.length > 5 && (
            <li className="rounded-md border border-hairline bg-void/40 px-2 py-0.5 font-mono text-[10.5px] text-slate-subtle">
              +{study.stack.length - 5}
            </li>
          )}
        </ul>
      </div>

      {/* Expandable Full Interactive Walkthrough (e.g. Tidepool 4-Scene Protocol Simulator) */}
      {expandedMode === "walkthrough" && WalkthroughComponent && (
        <div className="animate-panel-in">
          <WalkthroughComponent />
        </div>
      )}

      {/* Expandable "Read More" Verbose Breakdown (Architecture + Build Log + Full Stack) */}
      {expandedMode === "details" && (
        <div className="animate-panel-in space-y-5 border-t border-hairline pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="inline-flex rounded-lg border border-hairline bg-void/65 p-0.5 font-mono text-[11px]"
              role="tablist"
              aria-label={`${study.title} detailed view`}
            >
              <button
                type="button"
                role="tab"
                aria-selected={detailTab === "architecture"}
                onClick={() => setDetailTab("architecture")}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors",
                  detailTab === "architecture"
                    ? "bg-ink font-semibold text-void"
                    : "text-slate-muted hover:text-ink",
                )}
              >
                <Layers className="h-3 w-3" />
                <span>Architecture Breakdown</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={detailTab === "build-log"}
                onClick={() => setDetailTab("build-log")}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors",
                  detailTab === "build-log"
                    ? "bg-ink font-semibold text-void"
                    : "text-slate-muted hover:text-ink",
                )}
              >
                <GitBranch className="h-3 w-3" />
                <span>Build Log ({study.buildLog.length})</span>
              </button>
            </div>

            <span className="font-mono text-[10.5px] text-slate-subtle">
              Slideshow paused while reading
            </span>
          </div>

          {detailTab === "architecture" ? (
            <div className="animate-panel-in grid gap-5 lg:grid-cols-12">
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
            </div>
          ) : (
            <div className="animate-panel-in space-y-3">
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
            </div>
          )}

          {/* Complete Stack List inside Expanded View */}
          <div className="border-t border-hairline pt-3">
            <ul className="flex flex-wrap gap-1.5" aria-label="Full technology stack">
              {study.stack.map((tech) => (
                <li
                  key={tech}
                  className="rounded-md border border-hairline bg-void/50 px-2.5 py-1 font-mono text-[11px] text-slate-muted"
                >
                  {tech}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </GlassPanel>
  );
}

export function CaseStudiesSection() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const [activeDomain, setActiveDomain] = useState<"All" | ProjectDomain>("All");
  const [activeIndex, setActiveIndex] = useState(0);
  const [direction, setDirection] = useState<"next" | "prev">("next");
  const [expandedMode, setExpandedMode] = useState<ExpandedPanelMode>("collapsed");
  const [userPaused, setUserPaused] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isInView, setIsInView] = useState(true);

  const filtered =
    activeDomain === "All"
      ? CASE_STUDIES
      : CASE_STUDIES.filter((study) => study.domain === activeDomain);

  const total = filtered.length;
  const safeIndex = total > 0 ? Math.min(activeIndex, total - 1) : 0;
  const activeStudy = filtered[safeIndex] ?? CASE_STUDIES[0]!;
  const nextStudy = total > 1 ? filtered[(safeIndex + 1) % total] : null;

  // Pause slideshow cleanly when #work is offscreen
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setIsInView(entry.isIntersecting);
      },
      { threshold: 0.15 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const isSlideshowRunning =
    total > 1 && !userPaused && !isHovered && expandedMode === "collapsed" && isInView;

  const goToIndex = useCallback(
    (targetIdx: number, dir?: "next" | "prev") => {
      if (total <= 1) return;
      const wrapped = ((targetIdx % total) + total) % total;
      setDirection(dir ?? (wrapped >= safeIndex ? "next" : "prev"));
      setExpandedMode("collapsed");
      setActiveIndex(wrapped);
    },
    [safeIndex, total],
  );

  const goPrev = useCallback(
    () => goToIndex(safeIndex - 1, "prev"),
    [goToIndex, safeIndex],
  );
  const goNext = useCallback(
    () => goToIndex(safeIndex + 1, "next"),
    [goToIndex, safeIndex],
  );

  // Slideshow auto-advance timer (pauses cleanly on hover, Read More, Simulator, offscreen, or reduced motion)
  useEffect(() => {
    if (!isSlideshowRunning) return;
    if (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      setDirection("next");
      setActiveIndex((prev) => (prev + 1) % total);
    }, SLIDESHOW_INTERVAL_MS);
    return () => window.clearTimeout(timer);
  }, [isSlideshowRunning, safeIndex, activeDomain, total]);

  const handleDomainChange = (domain: "All" | ProjectDomain) => {
    setActiveDomain(domain);
    setDirection("next");
    setExpandedMode("collapsed");
    setActiveIndex(0);
  };

  const handleCarouselKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT")
    ) {
      return;
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      goPrev();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      goNext();
    }
  };

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch || total <= 1) return;

    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.45) {
      if (dx < 0) goNext();
      else goPrev();
    }
  };

  const slideCycleKey = `${activeDomain}-${activeStudy.slug}-${safeIndex}`;

  return (
    <section
      ref={sectionRef}
      id="work"
      className="relative scroll-mt-20 px-6 py-24 sm:px-10 lg:py-32"
    >
      <div className="mx-auto w-full max-w-6xl space-y-8">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <SectionHeading
            index="03"
            eyebrow="Selected Projects"
            title="Real builds, shown in motion."
            description="Watch each project animate through the live slideshow, pause or jump to any build, and click Read More for full architecture breakdowns and build logs."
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
                  onClick={() => handleDomainChange(domain)}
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

        {/* Auto-Advancing Visual Project Slideshow */}
        <div
          role="region"
          aria-roledescription="carousel"
          aria-label="Selected engineering projects slideshow"
          onKeyDown={handleCarouselKeyDown}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className="space-y-4"
        >
          {/* Slide Selector Rail + Play/Pause + Prev/Next */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div
              className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0"
              role="tablist"
              aria-label="Choose project slide"
            >
              {filtered.map((study, idx) => {
                const selected = idx === safeIndex;
                const hasWalkthrough = Boolean(WALKTHROUGH_REGISTRY[study.slug]);
                return (
                  <button
                    key={study.slug}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => goToIndex(idx)}
                    className={cn(
                      "inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 font-mono text-[11px] transition-colors",
                      selected
                        ? "border-cyan-signal/60 bg-cyan-signal/14 font-semibold text-ink"
                        : "border-hairline bg-surface/60 text-slate-muted hover:border-hairline-strong hover:text-ink",
                    )}
                  >
                    <span className="text-[10px] text-slate-subtle">0{idx + 1}</span>
                    <span>{shortProjectName(study.title)}</span>
                    {hasWalkthrough && (
                      <span
                        title="Includes interactive simulator"
                        className="h-1.5 w-1.5 rounded-full bg-cyan-signal"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {total > 1 && (
              <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end">
                <button
                  type="button"
                  onClick={() => setUserPaused((p) => !p)}
                  aria-label={userPaused ? "Play slideshow" : "Pause slideshow"}
                  className={cn(
                    "glass-panel inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 font-mono text-[10.5px] transition-colors",
                    userPaused
                      ? "border-amber-signal/50 text-amber-signal"
                      : "text-slate-muted hover:border-cyan-signal/50 hover:text-ink",
                  )}
                >
                  {userPaused ? (
                    <>
                      <Play className="h-3 w-3" />
                      <span>Play</span>
                    </>
                  ) : (
                    <>
                      <Pause className="h-3 w-3" />
                      <span>Auto</span>
                    </>
                  )}
                </button>

                <span className="font-mono text-[11px] tracking-wider text-slate-muted">
                  <strong className="text-ink">0{safeIndex + 1}</strong> / 0{total}
                </span>

                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={goPrev}
                    aria-label="Previous project"
                    className="glass-panel flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-muted transition-colors hover:border-cyan-signal/50 hover:text-ink"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={goNext}
                    aria-label="Next project"
                    className="glass-panel flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-muted transition-colors hover:border-cyan-signal/50 hover:text-ink"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Active Slideshow Pane with Stacked-Deck Silhouette */}
          <div className="relative pb-2">
            {total > 1 && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-4 top-3 bottom-0 rounded-2xl border border-hairline bg-surface/35"
              />
            )}

            <div
              key={slideCycleKey}
              className={
                direction === "next" ? "animate-slide-next" : "animate-slide-prev"
              }
            >
              <CaseStudySlide
                study={activeStudy}
                expandedMode={expandedMode}
                onExpandedModeChange={setExpandedMode}
                isTimerRunning={isSlideshowRunning}
                slideCycleKey={slideCycleKey}
              />
            </div>
          </div>

          {/* Bottom Progress Segments + Quick Next Slide Jump */}
          {total > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <div className="flex items-center gap-1.5" aria-label="Slideshow progress">
                {filtered.map((study, idx) => {
                  const active = idx === safeIndex;
                  return (
                    <button
                      key={study.slug}
                      type="button"
                      onClick={() => goToIndex(idx)}
                      aria-label={`View ${study.title}`}
                      className={cn(
                        "h-1.5 cursor-pointer rounded-full transition-all duration-300",
                        active
                          ? "w-8 bg-cyan-signal"
                          : "w-2.5 bg-hairline-strong hover:bg-slate-muted",
                      )}
                    />
                  );
                })}
              </div>

              {nextStudy && (
                <button
                  type="button"
                  onClick={goNext}
                  className="group inline-flex cursor-pointer items-center gap-2 font-mono text-xs text-slate-muted transition-colors hover:text-cyan-signal"
                >
                  <span>
                    Next:{" "}
                    <strong className="text-ink group-hover:text-cyan-signal">
                      {shortProjectName(nextStudy.title)}
                    </strong>
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
