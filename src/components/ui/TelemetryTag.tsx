import { cn } from "@/lib/cn";

export interface TelemetryTagProps {
  label: string;
  value: string;
  accent?: "cyan" | "magenta" | "amber" | "neutral";
  className?: string;
}

const accentDotClasses = {
  cyan: "bg-cyan-signal",
  magenta: "bg-magenta-signal",
  amber: "bg-amber-signal",
  neutral: "bg-slate-muted",
} as const;

export function TelemetryTag({
  label,
  value,
  accent = "cyan",
  className,
}: TelemetryTagProps) {
  return (
    <div
      className={cn(
        "inline-flex items-center gap-2 rounded-md border border-hairline bg-void/70 px-2.5 py-1 font-mono text-[11px]",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn("h-1.5 w-1.5 rounded-full", accentDotClasses[accent])}
      />
      <span className="tracking-[0.12em] text-slate-subtle uppercase">{label}</span>
      <span className="text-ink">{value}</span>
    </div>
  );
}
