import type { ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/cn";

export type ButtonVariant = "primary" | "secondary" | "ghost";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ComponentPropsWithoutRef<"button"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "bg-ink text-void font-semibold border border-ink/90 hover:opacity-90 shadow-[0_8px_24px_var(--glass-shadow)]",
  secondary: "glass-panel text-ink hover:border-hairline-strong hover:bg-elevated/85",
  ghost:
    "bg-transparent text-slate-muted border border-transparent hover:text-ink hover:border-hairline hover:bg-surface/40",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-xs tracking-wide",
  md: "h-10 px-4 text-sm",
  lg: "h-12 px-6 text-sm tracking-wide",
};

export function Button({
  variant = "secondary",
  size = "md",
  className,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg font-medium transition-colors duration-200 disabled:pointer-events-none disabled:opacity-45",
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...props}
    />
  );
}
