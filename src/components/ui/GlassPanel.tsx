import type { ComponentPropsWithoutRef, ElementType } from "react";
import { cn } from "@/lib/cn";

type GlassPanelVariant = "default" | "dense" | "subtle";

export interface GlassPanelProps<T extends ElementType = "div"> {
  as?: T;
  variant?: GlassPanelVariant;
  scanline?: boolean;
  className?: string;
}

const variantClasses: Record<GlassPanelVariant, string> = {
  default: "glass-panel",
  dense: "glass-panel-dense",
  subtle: "bg-surface/50 border border-hairline backdrop-blur-md",
};

export function GlassPanel<T extends ElementType = "div">({
  as,
  variant = "default",
  scanline = false,
  className,
  children,
  ...props
}: GlassPanelProps<T> & Omit<ComponentPropsWithoutRef<T>, keyof GlassPanelProps<T>>) {
  const Component = as ?? "div";

  return (
    <Component
      className={cn(
        "relative rounded-xl",
        variantClasses[variant],
        scanline && "scanline-micro",
        className,
      )}
      {...props}
    >
      {children}
    </Component>
  );
}
