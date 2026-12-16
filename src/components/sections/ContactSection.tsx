"use client";

import { ArrowUpRight, Check, Copy, Mail, MapPin, Phone } from "lucide-react";
import { useState } from "react";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { PROFILE } from "@/data/profile";

export function ContactSection() {
  const [copied, setCopied] = useState(false);

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText(PROFILE.email);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      window.location.href = `mailto:${PROFILE.email}`;
    }
  };

  return (
    <section id="contact" className="relative scroll-mt-20 px-6 py-24 sm:px-10 lg:py-32">
      <div className="mx-auto w-full max-w-6xl space-y-10">
        <SectionHeading
          index="04"
          eyebrow="Contact & Availability"
          title="Ready to contribute to your engineering or IT team."
          description="Open to software development, full-stack web, IT support & systems administration, and cloud/Web3 opportunities in Miami-Dade, South Florida, or remote."
        />

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Primary Frictionless Conversion Card */}
          <GlassPanel
            variant="dense"
            className="flex flex-col justify-between gap-8 p-7 sm:p-9 lg:col-span-7"
          >
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 rounded-full border border-cyan-signal/35 bg-cyan-signal/10 px-3 py-1 font-mono text-[11px] text-cyan-signal">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-cyan-signal"
                />
                <span>{PROFILE.availability}</span>
              </div>

              <h3 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                Direct contact — email, phone, or LinkedIn.
              </h3>

              <p className="max-w-xl text-sm leading-relaxed text-slate-muted">
                Copy my email in one click, reach out directly by phone, or connect on
                LinkedIn and GitHub to review code and work history.
              </p>
            </div>

            <div className="space-y-4">
              {/* Direct Email Copy Box */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-void/65 px-4 py-3">
                <div className="flex items-center gap-3">
                  <Mail className="h-4 w-4 text-cyan-signal" />
                  <a
                    href={`mailto:${PROFILE.email}`}
                    className="font-mono text-sm font-medium text-ink transition-colors hover:text-cyan-signal"
                  >
                    {PROFILE.email}
                  </a>
                </div>

                <button
                  type="button"
                  onClick={handleCopyEmail}
                  aria-live="polite"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-hairline-strong bg-surface/90 px-3 py-1.5 font-mono text-xs font-medium text-ink transition-colors hover:border-cyan-signal/60"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-cyan-signal" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-slate-muted" />
                      <span>Copy Email</span>
                    </>
                  )}
                </button>
              </div>

              {/* Primary Direct Contact CTAs */}
              <div className="flex flex-wrap items-center gap-3">
                <a
                  href={`mailto:${PROFILE.email}?subject=Software%20%2F%20IT%20Opportunity`}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-lg border border-ink/90 bg-ink px-6 text-sm font-semibold tracking-wide text-void shadow-[0_8px_24px_var(--glass-shadow)] transition-opacity hover:opacity-90"
                >
                  <Mail className="h-4 w-4" />
                  <span>Send Email</span>
                  <ArrowUpRight className="h-4 w-4" />
                </a>

                <a
                  href={PROFILE.phoneHref}
                  className="glass-panel inline-flex h-12 items-center justify-center gap-2 rounded-lg px-5 text-sm font-medium text-ink transition-colors hover:border-hairline-strong hover:bg-elevated/85"
                >
                  <Phone className="h-4 w-4 text-cyan-signal" />
                  <span>{PROFILE.phone}</span>
                </a>
              </div>
            </div>
          </GlassPanel>

          {/* Secondary Links & Engagement Scope Card */}
          <GlassPanel
            variant="dense"
            className="flex flex-col justify-between gap-6 p-7 lg:col-span-5"
          >
            <div className="space-y-4">
              <p className="font-mono text-[11px] tracking-[0.16em] text-slate-subtle uppercase">
                Profiles &amp; Coordinates
              </p>

              <div className="space-y-2.5">
                {PROFILE.socials.map((social) => (
                  <a
                    key={social.label}
                    href={social.href}
                    target="_blank"
                    rel="noreferrer"
                    className="group flex items-center justify-between rounded-xl border border-hairline bg-void/55 px-4 py-3.5 transition-colors hover:border-hairline-strong hover:bg-elevated/70"
                  >
                    <div>
                      <p className="font-display text-sm font-semibold text-ink">
                        {social.label}
                      </p>
                      <p className="font-mono text-xs text-slate-muted">
                        {social.handle}
                      </p>
                    </div>
                    <ArrowUpRight className="h-4 w-4 text-slate-muted transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-cyan-signal" />
                  </a>
                ))}
              </div>
            </div>

            <div className="space-y-3 border-t border-hairline pt-5">
              <div className="flex items-center gap-2 font-mono text-xs text-slate-muted">
                <MapPin className="h-3.5 w-3.5 text-magenta-signal" />
                <span>{PROFILE.location}</span>
              </div>
              <p className="text-xs leading-relaxed text-slate-muted">
                Best fit: Software Developer, Full-Stack / Web Developer, IT Support &amp;
                Systems Technician, Junior Cloud / AWS Infrastructure roles, and Web3
                smart contract development.
              </p>
            </div>
          </GlassPanel>
        </div>
      </div>
    </section>
  );
}
