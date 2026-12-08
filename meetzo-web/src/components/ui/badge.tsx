import type { HTMLAttributes } from "react";
import { cn } from "./utils";

type Variant = "default" | "secondary" | "outline" | "destructive" | "success" | "warning";

const VARIANTS: Record<Variant, string> = {
  default: "border-transparent bg-primary text-white",
  secondary: "border-transparent bg-primary/10 text-primary",
  outline: "border-primary/20 text-primary",
  destructive: "border-transparent bg-rose-600 text-white",
  success: "border-transparent bg-emerald-100 text-emerald-700",
  warning: "border-transparent bg-amber-100 text-amber-700",
};

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: Variant;
}

export function Badge({ className, variant = "default", ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors",
        VARIANTS[variant],
        className,
      )}
      {...props}
    />
  );
}
