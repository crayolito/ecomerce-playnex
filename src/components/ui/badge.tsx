import type { ReactNode } from "react";

/**
 * Badge del sistema (dirección de arte → §2 color, §4 tipografía).
 * Solo para estados reales o metadatos cortos; nunca como adorno.
 */
export type BadgeTone = "neutral" | "action" | "success" | "warning" | "danger" | "brand";

const TONE: Record<BadgeTone, string> = {
  neutral: "bg-surface text-text",
  action: "border border-action-text/50 text-action-text",
  success: "border border-success/40 text-success",
  warning: "border border-warning/40 text-warning",
  danger: "border border-danger/40 text-danger",
  brand: "bg-brand text-text",
};

type BadgeProps = {
  tone?: BadgeTone;
  size?: "sm" | "md";
  children: ReactNode;
  className?: string;
};

export function Badge({ tone = "neutral", size = "sm", children, className = "" }: BadgeProps) {
  return (
    <span
      className={[
        "inline-flex items-center gap-1 rounded-full font-medium leading-none",
        size === "sm" ? "px-2 py-1 text-xs" : "px-2.5 py-1.5 text-sm",
        TONE[tone],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {children}
    </span>
  );
}
