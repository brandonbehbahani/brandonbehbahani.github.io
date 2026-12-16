import { cn } from "@/lib/cn";

export interface SectionHeadingProps {
  index: string;
  eyebrow: string;
  title: string;
  description?: string;
  className?: string;
}

export function SectionHeading({
  index,
  eyebrow,
  title,
  description,
  className,
}: SectionHeadingProps) {
  return (
    <div className={cn("max-w-2xl space-y-4", className)}>
      <div className="inline-flex items-center gap-3">
        <span className="font-mono text-[11px] font-semibold tracking-[0.16em] text-cyan-signal">
          {index}
        </span>
        <span aria-hidden="true" className="h-px w-8 bg-hairline-strong" />
        <p className="font-mono text-[11px] tracking-[0.18em] text-slate-muted uppercase">
          {eyebrow}
        </p>
      </div>
      <h2 className="font-display text-3xl leading-[1.08] font-bold tracking-[-0.03em] text-ink sm:text-4xl lg:text-[2.75rem]">
        {title}
      </h2>
      {description && (
        <p className="text-sm leading-relaxed text-slate-muted sm:text-base">
          {description}
        </p>
      )}
    </div>
  );
}
