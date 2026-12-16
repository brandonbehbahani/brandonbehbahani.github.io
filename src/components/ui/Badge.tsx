import type { ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/cn";

export type BadgeTone = "neutral" | "cyan" | "magenta" | "amber";

export interface BadgeProps extends ComponentPropsWithoutRef<"span"> {
  tone?: BadgeTone;
}

const toneClasses: Record<BadgeTone, string> = {
  neutral: "border-hairline bg-surface/80 text-slate-muted",
  cyan: "border-cyan-signal/35 bg-cyan-signal/10 text-cyan-signal",
  magenta: "border-magenta-signal/35 bg-magenta-signal/10 text-magenta-signal",
  amber: "border-amber-signal/35 bg-amber-signal/10 text-amber-signal",
};

export function Badge({ tone = "neutral", className, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] tracking-[0.12em] whitespace-nowrap uppercase",
        toneClasses[tone],
        className,
      )}
      {...props}
    />
  );
}
