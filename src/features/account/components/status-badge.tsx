import type { CSSProperties, ReactNode } from "react";

export type StatusBadgeTone =
  | "success"
  | "action"
  | "warning"
  | "danger"
  | "muted";

type StatusBadgeProps = {
  label: string;
  tone: StatusBadgeTone;
  icon: ReactNode;
  testId?: string;
};

const TONE_TEXT: Record<StatusBadgeTone, string> = {
  success: "text-success",
  action: "text-action-text",
  warning: "text-warning",
  danger: "text-danger",
  muted: "text-muted",
};

const TONE_STYLE: Record<StatusBadgeTone, CSSProperties> = {
  success: {
    borderColor: "color-mix(in srgb, var(--color-success) 40%, transparent)",
    backgroundColor:
      "color-mix(in srgb, var(--color-success) 14%, var(--color-bg))",
  },
  action: {
    borderColor: "color-mix(in srgb, var(--color-action) 40%, transparent)",
    backgroundColor:
      "color-mix(in srgb, var(--color-action) 14%, var(--color-bg))",
  },
  warning: {
    borderColor: "color-mix(in srgb, var(--color-warning) 40%, transparent)",
    backgroundColor:
      "color-mix(in srgb, var(--color-warning) 14%, var(--color-bg))",
  },
  danger: {
    borderColor: "color-mix(in srgb, var(--color-danger) 40%, transparent)",
    backgroundColor:
      "color-mix(in srgb, var(--color-danger) 14%, var(--color-bg))",
  },
  muted: {
    borderColor: "var(--color-surface)",
    backgroundColor: "var(--color-bg)",
  },
};

/** Badge de estado unificado: ícono pequeño + color + texto. */
export function StatusBadge({ label, tone, icon, testId }: StatusBadgeProps) {
  return (
    <span
      data-testid={testId}
      style={TONE_STYLE[tone]}
      className={[
        "inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium",
        TONE_TEXT[tone],
      ].join(" ")}
    >
      <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center [&_svg]:h-3.5 [&_svg]:w-3.5">
        {icon}
      </span>
      <span className="min-w-0 truncate">{label}</span>
    </span>
  );
}
