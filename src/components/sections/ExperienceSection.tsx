"use client";

import { motion, useReducedMotion } from "framer-motion";
import { Briefcase, GraduationCap, MapPin } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { EDUCATION, EXPERIENCE } from "@/data/experience";

export function ExperienceSection() {
  const prefersReduced = useReducedMotion();

  return (
    <section
      id="experience"
      className="relative scroll-mt-20 px-6 py-24 sm:px-10 lg:py-32"
    >
      <div className="mx-auto w-full max-w-6xl space-y-12">
        <SectionHeading
          index="02"
          eyebrow="Experience & Training"
          title="Hands-on IT operations, teaching, and software delivery."
          description="Practical track record supporting mission-critical county election systems, maintaining SQL and web platforms, teaching programming, and studying AWS cloud architecture."
        />

        {/* Work History Timeline Cards */}
        <div className="space-y-5">
          {EXPERIENCE.map((item, idx) => (
            <motion.div
              key={item.id}
              initial={prefersReduced ? false : { opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.15 }}
              transition={{
                duration: 0.45,
                delay: prefersReduced ? 0 : idx * 0.06,
                ease: [0.22, 1, 0.36, 1],
              }}
            >
              <GlassPanel
                as="article"
                variant="dense"
                className="flex flex-col gap-5 p-6 sm:p-8"
              >
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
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

                <p className="max-w-3xl text-sm leading-relaxed text-slate-muted">
                  {item.summary}
                </p>

                <ul className="space-y-2 border-t border-hairline pt-4">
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
            </motion.div>
          ))}
        </div>

        {/* Cloud & Technical Coursework */}
        <div className="space-y-4">
          {EDUCATION.map((edu) => (
            <GlassPanel
              key={edu.institution}
              variant="dense"
              className="flex flex-col gap-5 p-6 sm:p-8"
            >
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-2 font-mono text-[11px] tracking-[0.14em] text-amber-signal uppercase">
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

              <p className="max-w-4xl text-sm leading-relaxed text-slate-muted">
                {edu.details}
              </p>

              <ul className="flex flex-wrap gap-2">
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
          ))}
        </div>
      </div>
    </section>
  );
}
