"use client";

import { Briefcase, ChevronDown, ChevronUp, GraduationCap, MapPin } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { SectionHeading } from "@/components/ui/SectionHeading";
import type { EducationEntry, ExperienceEntry } from "@/data/experience";
import { cn } from "@/lib/cn";

function shortOrgName(org: string): string {
  const dotIdx = org.indexOf("·");
  return dotIdx > 0 ? org.slice(0, dotIdx).trim() : org;
}

interface SpineItem {
  id: string;
  label: string;
  sublabel: string;
}

export function ExperienceTimeline({
  entries,
  education,
}: {
  entries: readonly ExperienceEntry[];
  education: readonly EducationEntry[];
}) {
  const chapterRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [activeIndex, setActiveIndex] = useState(0);

  const spineItems: SpineItem[] = [
    ...entries.map((entry) => ({
      id: entry.id,
      label: shortOrgName(entry.organization),
      sublabel: entry.period.split("–")[0]?.trim() ?? entry.period,
    })),
    ...education.map((edu, idx) => ({
      id: `edu-${idx}`,
      label: edu.institution,
      sublabel: edu.period,
    })),
  ];

  const totalChapters = spineItems.length;

  const scrollToChapter = useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(totalChapters - 1, index));
      const node = chapterRefs.current[clamped];
      if (!node) return;
      node.scrollIntoView({ behavior: "smooth", block: "center" });
      setActiveIndex(clamped);
    },
    [totalChapters],
  );

  // Passively track whichever vertical scroll-snap chapter is centered in the viewport
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (observed) => {
        for (const item of observed) {
          if (item.isIntersecting) {
            const idxAttr = item.target.getAttribute("data-chapter-index");
            if (idxAttr !== null) {
              const parsed = Number(idxAttr);
              if (!Number.isNaN(parsed)) {
                setActiveIndex(parsed);
              }
            }
          }
        }
      },
      {
        rootMargin: "-38% 0px -38% 0px",
        threshold: 0.01,
      },
    );

    for (const node of chapterRefs.current) {
      if (node) observer.observe(node);
    }

    return () => observer.disconnect();
  }, [totalChapters]);

  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-start lg:gap-12">
      {/* Left Sticky Editorial Header + Vertical Chapter Progress Spine */}
      <div className="space-y-8 lg:sticky lg:top-28 lg:col-span-5">
        <SectionHeading
          index="02"
          eyebrow="Experience & Training"
          title="Hands-on IT operations, teaching, and software delivery."
          description="Scroll down to snap section-by-section through field election systems, SQL/web maintenance, programming instruction, independent engineering, and AWS cloud coursework."
        />

        {/* Vertical Chronological Progress Spine */}
        <div className="glass-panel-dense space-y-4 rounded-xl p-4 sm:p-5">
          <div className="flex items-center justify-between font-mono text-[10.5px] tracking-[0.14em] text-slate-subtle uppercase">
            <span>Vertical Scroll-Snap</span>
            <span>
              <strong className="text-cyan-signal">0{activeIndex + 1}</strong> / 0
              {totalChapters}
            </span>
          </div>

          <ol className="relative space-y-1.5" aria-label="Experience timeline chapters">
            {/* Continuous vertical hairline behind dots */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-3 bottom-3 left-[15px] w-px bg-hairline"
            />

            {spineItems.map((item, idx) => {
              const active = idx === activeIndex;
              const passed = idx < activeIndex;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => scrollToChapter(idx)}
                    aria-current={active ? "step" : undefined}
                    className={cn(
                      "group relative flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left font-mono text-xs transition-colors",
                      active
                        ? "bg-cyan-signal/12 text-ink"
                        : "text-slate-muted hover:bg-surface/60 hover:text-ink",
                    )}
                  >
                    <span className="flex items-center gap-3">
                      <span
                        className={cn(
                          "relative z-10 h-2.5 w-2.5 rounded-full border transition-all duration-300",
                          active
                            ? "scale-110 border-cyan-signal bg-cyan-signal shadow-[0_0_10px_var(--accent-cyan)]"
                            : passed
                              ? "border-cyan-signal/60 bg-cyan-signal/35"
                              : "border-hairline-strong bg-void",
                        )}
                      />
                      <span className={cn(active && "font-semibold")}>{item.label}</span>
                    </span>
                    <span className="text-[10px] text-slate-subtle">{item.sublabel}</span>
                  </button>
                </li>
              );
            })}
          </ol>

          <div className="flex items-center justify-between border-t border-hairline pt-3">
            <span className="font-mono text-[10px] text-slate-subtle">
              Scroll naturally or jump step-by-step
            </span>
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => scrollToChapter(activeIndex - 1)}
                disabled={activeIndex <= 0}
                aria-label="Snap to previous experience chapter"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-hairline bg-void/65 text-slate-muted transition-colors hover:border-cyan-signal/50 hover:text-ink disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => scrollToChapter(activeIndex + 1)}
                disabled={activeIndex >= totalChapters - 1}
                aria-label="Snap to next experience chapter"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-hairline bg-void/65 text-slate-muted transition-colors hover:border-cyan-signal/50 hover:text-ink disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Right Column: Vertically Scroll-Snapping Chapter Cards */}
      <div className="space-y-8 lg:col-span-7 lg:space-y-12">
        {entries.map((item, idx) => {
          const active = idx === activeIndex;
          return (
            <div
              key={item.id}
              data-chapter-index={idx}
              ref={(el) => {
                chapterRefs.current[idx] = el;
              }}
              className="flex min-h-[54svh] snap-center items-center lg:min-h-[64svh]"
            >
              <GlassPanel
                as="article"
                variant="dense"
                className={cn(
                  "flex w-full flex-col gap-5 p-6 transition-all duration-300 sm:p-8",
                  active
                    ? "border-cyan-signal/45 opacity-100 shadow-[0_24px_64px_var(--glass-shadow)]"
                    : "opacity-60 hover:opacity-90",
                )}
              >
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[10px] tracking-[0.14em] text-cyan-signal">
                        {`0${idx + 1} //`}
                      </span>
                      <Badge tone={item.accent}>{item.organization}</Badge>
                      {item.employmentType && (
                        <span className="rounded border border-hairline bg-void/50 px-2 py-0.5 font-mono text-[10px] tracking-wider text-slate-subtle uppercase">
                          {item.employmentType}
                        </span>
                      )}
                    </div>
                    <h3 className="font-display text-xl font-bold tracking-tight text-ink sm:text-2xl">
                      {item.role}
                    </h3>
                  </div>

                  <div className="flex flex-col items-start gap-1 font-mono text-xs text-slate-muted sm:items-end">
                    <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                      <Briefcase className="h-3.5 w-3.5 text-cyan-signal" />
                      <span>{item.period}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-subtle">
                      <MapPin className="h-3 w-3" />
                      <span>{item.location}</span>
                    </span>
                  </div>
                </div>

                <p className="text-sm leading-relaxed text-slate-muted">{item.summary}</p>

                <ul className="space-y-2.5 border-t border-hairline pt-4">
                  {item.highlights.map((point, pointIdx) => (
                    <li
                      key={point}
                      className="flex items-start gap-3 text-xs leading-relaxed text-ink/90 sm:text-sm"
                    >
                      <span className="mt-0.5 font-mono text-[10px] text-cyan-signal">
                        0{pointIdx + 1}
                      </span>
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>

                <ul
                  className="flex flex-wrap gap-1.5 border-t border-hairline pt-4"
                  aria-label={`${item.role} skills`}
                >
                  {item.skills.map((skill) => (
                    <li
                      key={skill}
                      className="rounded-md border border-hairline bg-void/50 px-2.5 py-1 font-mono text-[11px] text-slate-muted"
                    >
                      {skill}
                    </li>
                  ))}
                </ul>
              </GlassPanel>
            </div>
          );
        })}

        {/* Final Snap Chapter: Cloud & Technical Coursework */}
        {education.map((edu, eduIdx) => {
          const chapterIdx = entries.length + eduIdx;
          const active = chapterIdx === activeIndex;
          return (
            <div
              key={edu.institution}
              data-chapter-index={chapterIdx}
              ref={(el) => {
                chapterRefs.current[chapterIdx] = el;
              }}
              className="flex min-h-[54svh] snap-center items-center lg:min-h-[64svh]"
            >
              <GlassPanel
                as="article"
                variant="dense"
                className={cn(
                  "flex w-full flex-col gap-5 p-6 transition-all duration-300 sm:p-8",
                  active
                    ? "border-amber-signal/50 opacity-100 shadow-[0_24px_64px_var(--glass-shadow)]"
                    : "opacity-60 hover:opacity-90",
                )}
              >
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div className="space-y-1.5">
                    <div className="inline-flex items-center gap-2 font-mono text-[11px] tracking-[0.14em] text-amber-signal uppercase">
                      <span>{`0${chapterIdx + 1} //`}</span>
                      <GraduationCap className="h-4 w-4" />
                      <span>Cloud &amp; Technical Coursework</span>
                    </div>
                    <h3 className="font-display text-xl font-bold tracking-tight text-ink sm:text-2xl">
                      {edu.institution} · {edu.program}
                    </h3>
                  </div>

                  <span className="font-mono text-xs font-medium text-slate-muted">
                    {edu.period}
                  </span>
                </div>

                <p className="text-sm leading-relaxed text-slate-muted">{edu.details}</p>

                <ul className="flex flex-wrap gap-2 border-t border-hairline pt-4">
                  {edu.focus.map((course) => (
                    <li
                      key={course}
                      className="rounded-md border border-amber-signal/30 bg-amber-signal/10 px-3 py-1 font-mono text-[11px] text-ink"
                    >
                      {course}
                    </li>
                  ))}
                </ul>
              </GlassPanel>
            </div>
          );
        })}
      </div>
    </div>
  );
}
