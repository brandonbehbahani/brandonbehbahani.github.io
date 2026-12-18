import { CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { CAPABILITY_PILLARS } from "@/data/capabilities";

export function CapabilitiesSection() {
  return (
    <section
      id="capabilities"
      className="relative scroll-mt-20 px-6 py-24 sm:px-10 lg:py-32"
    >
      <div className="mx-auto w-full max-w-6xl space-y-12">
        <SectionHeading
          index="01"
          eyebrow="Capabilities & Technical Focus"
          title="Software development backed by real-world IT discipline."
          description="From troubleshooting field election systems and managing SQL inventory records to designing Multi-AZ AWS architectures, full-stack web apps, and tested Solidity contracts."
        />

        <div className="grid gap-5 md:grid-cols-2">
          {CAPABILITY_PILLARS.map((pillar) => (
            <GlassPanel
              key={pillar.index}
              variant="dense"
              className="flex h-full flex-col justify-between gap-6 p-6 sm:p-7"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-mono text-xs tracking-[0.14em] text-slate-subtle">
                    {`${pillar.index} //`}
                  </span>
                  <Badge tone={pillar.accent}>{pillar.domain}</Badge>
                </div>

                <h3 className="font-display text-xl font-bold tracking-tight text-ink sm:text-2xl">
                  {pillar.title}
                </h3>

                <p className="text-sm leading-relaxed text-slate-muted">
                  {pillar.summary}
                </p>

                <ul className="flex flex-wrap gap-1.5 pt-1">
                  {pillar.capabilities.map((cap) => (
                    <li
                      key={cap}
                      className="rounded-md border border-hairline bg-void/55 px-2.5 py-1 font-mono text-[11px] text-ink/90"
                    >
                      {cap}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="flex items-start gap-2.5 border-t border-hairline pt-4">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-cyan-signal" />
                <p className="font-mono text-[11px] leading-relaxed text-slate-muted">
                  <span className="font-semibold text-ink">Standard:</span>{" "}
                  {pillar.standard}
                </p>
              </div>
            </GlassPanel>
          ))}
        </div>
      </div>
    </section>
  );
}
