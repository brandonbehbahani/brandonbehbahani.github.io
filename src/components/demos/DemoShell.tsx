import { ArrowLeft, ArrowUpRight, CircleCheck, FlaskConical, Info } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { GlassPanel } from "@/components/ui/GlassPanel";
import type { DemoCategory, DemoEntry, DemoStatus } from "@/data/demos";

const CATEGORY_BADGE: Record<DemoCategory, { label: string; tone: BadgeTone }> = {
  simulator: { label: "Simulated", tone: "amber" },
  "byo-key": { label: "BYO API Key", tone: "magenta" },
  "local-software": { label: "Local Software", tone: "cyan" },
};

const STATUS_LABEL: Record<DemoStatus, string> = {
  live: "Live demo",
  planned: "Planned",
};

const REAL_PREFIX = "Real: ";
const SIMULATED_PREFIX = "Simulated: ";

function notesWithPrefix(notes: DemoEntry["realVsSimulated"], prefix: string): string[] {
  return notes
    .filter((note) => note.startsWith(prefix))
    .map((note) => {
      const text = note.slice(prefix.length);
      return text.charAt(0).toUpperCase() + text.slice(1);
    });
}

function NoteList({ notes }: { notes: readonly string[] }) {
  return (
    <ul className="mt-2.5 list-disc space-y-2 pl-4 text-sm leading-relaxed text-slate-muted marker:text-slate-subtle">
      {notes.map((note) => (
        <li key={note}>{note}</li>
      ))}
    </ul>
  );
}

export function DemoShell({ demo, children }: { demo: DemoEntry; children: ReactNode }) {
  const category = CATEGORY_BADGE[demo.category];

  return (
    <main
      id="main-content"
      className="mx-auto w-full max-w-6xl space-y-6 px-4 pt-6 pb-28 sm:px-10 sm:pt-10"
    >
      <nav
        aria-label="Demo navigation"
        className="flex flex-wrap items-center justify-between gap-3 font-mono text-xs"
      >
        <Link
          href="/#work"
          className="glass-panel inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-ink transition-colors hover:text-cyan-signal"
        >
          <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
          <span>Back to projects</span>
        </Link>
        {demo.repo && (
          <a
            href={demo.repo}
            target="_blank"
            rel="noreferrer"
            className="glass-panel inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-ink transition-colors hover:text-cyan-signal"
          >
            <span>
              View source<span className="sr-only"> (opens in a new tab)</span>
            </span>
            <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
          </a>
        )}
      </nav>

      <GlassPanel as="header" variant="dense" className="space-y-4 p-5 sm:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={category.tone}>{category.label}</Badge>
          <Badge>{STATUS_LABEL[demo.status]}</Badge>
        </div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-balance break-words text-ink sm:text-3xl">
          {demo.title}
        </h1>
        <p className="max-w-3xl text-sm leading-relaxed text-slate-muted sm:text-base">
          {demo.summary}
        </p>
      </GlassPanel>

      <GlassPanel
        as="section"
        variant="dense"
        aria-labelledby="demo-body-heading"
        className="p-3 sm:p-6"
      >
        <h2 id="demo-body-heading" className="sr-only">
          Interactive demo
        </h2>
        {demo.notice && (
          <p className="mb-5 flex items-start gap-2.5 rounded-lg border border-amber-signal/45 bg-amber-signal/10 px-3.5 py-2.5 text-sm leading-relaxed text-ink">
            <Info
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-signal"
            />
            <span>{demo.notice}</span>
          </p>
        )}
        {children}
      </GlassPanel>

      <GlassPanel
        as="section"
        variant="dense"
        aria-labelledby="demo-reality-heading"
        className="p-5 sm:p-8"
      >
        <h2
          id="demo-reality-heading"
          className="font-display text-lg font-semibold text-ink"
        >
          What&apos;s real vs. simulated
        </h2>
        <div className="mt-4 grid gap-6 md:grid-cols-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
              <CircleCheck aria-hidden="true" className="h-4 w-4 text-emerald-signal" />
              Real
            </h3>
            <NoteList notes={notesWithPrefix(demo.realVsSimulated, REAL_PREFIX)} />
          </div>
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
              <FlaskConical aria-hidden="true" className="h-4 w-4 text-amber-signal" />
              Simulated
            </h3>
            <NoteList notes={notesWithPrefix(demo.realVsSimulated, SIMULATED_PREFIX)} />
          </div>
        </div>
      </GlassPanel>
    </main>
  );
}
