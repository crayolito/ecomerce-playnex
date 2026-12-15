"use client";

import type { ReactNode } from "react";
import { useCountUp } from "../lib/use-count-up";

type StatCardProps = {
  label: string;
  value: number;
  icon: ReactNode;
  /** Formatea el entero animado (ej. formatBs). Default: String(n). */
  formatValue?: (n: number) => string;
  footer?: ReactNode;
  testId?: string;
};

/**
 * Card de métrica unificada del panel de cuenta.
 * Ícono en contenedor de color + conteo animado al montar.
 */
export function StatCard({
  label,
  value,
  icon,
  formatValue = String,
  footer,
  testId,
}: StatCardProps) {
  const animated = useCountUp(value);

  return (
    <article
      data-testid={testId}
      className="elevate-interactive flex flex-col gap-3 rounded-xl bg-surface p-4 shadow-elevate-md sm:p-5"
    >
      <div className="flex items-start gap-3">
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-bg text-action-text">
          {icon}
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">
            {label}
          </p>
          <p className="text-xl font-semibold tabular-nums text-text sm:text-2xl">
            {formatValue(animated)}
          </p>
        </div>
      </div>
      {footer ? <div className="min-w-0">{footer}</div> : null}
    </article>
  );
}
