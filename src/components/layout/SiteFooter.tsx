import { PROFILE } from "@/data/profile";

export function SiteFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-hairline bg-surface/55 backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-6xl flex-col items-start justify-between gap-4 px-6 pt-8 pb-24 sm:flex-row sm:items-center sm:px-10">
        <div className="space-y-1">
          <p className="font-display text-sm font-semibold text-ink">{PROFILE.name}</p>
          <p className="font-mono text-[11px] text-slate-muted">
            © {year} · Built iteratively with Next.js 16, WebGL2 &amp; TypeScript ·
            Inspectable by design.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-5 font-mono text-[11px] tracking-wider text-slate-muted uppercase">
          {PROFILE.socials.map((item) => (
            <a
              key={item.label}
              href={item.href}
              target="_blank"
              rel="noreferrer"
              className="transition-colors hover:text-ink"
            >
              {item.label}
            </a>
          ))}
          <a href="#hero" className="transition-colors hover:text-cyan-signal">
            Back to top ↑
          </a>
        </div>
      </div>
    </footer>
  );
}
