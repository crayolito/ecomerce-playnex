"use client";

import { useMemo } from "react";
import {
  daysUntilCutoff,
  renewalUrgency,
  subscriptionElapsedPercent,
  type RenewalUrgency,
} from "../lib/subscription-progress";

type SubscriptionRenewalBarProps = {
  fechaInicio: string;
  fechaCorte: string;
};

const TONE_BAR: Record<RenewalUrgency, string> = {
  ok: "bg-success",
  soon: "bg-warning",
  urgent: "bg-danger",
};

export function SubscriptionRenewalBar({
  fechaInicio,
  fechaCorte,
}: SubscriptionRenewalBarProps) {
  // Derived from props + "today"; no effect/setState (lint set-state-in-effect).
  const progress = useMemo(() => {
    const today = new Date();
    const daysLeft = daysUntilCutoff(fechaCorte, today);
    return {
      daysLeft,
      urgency: renewalUrgency(daysLeft),
      percent: subscriptionElapsedPercent(fechaInicio, fechaCorte, today),
    };
  }, [fechaInicio, fechaCorte]);

  const { daysLeft, urgency, percent } = progress;
  const label =
    daysLeft < 0
      ? "Suscripción vencida"
      : daysLeft === 0
        ? "Renueva hoy"
        : daysLeft === 1
          ? "1 día para renovar"
          : `${daysLeft} días para renovar`;

  return (
    <div className="mt-2 space-y-1.5" data-testid="subscription-renewal-bar">
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-bg"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label={label}
      >
        <div
          className={`h-full rounded-full transition-[width] duration-200 ease-out ${TONE_BAR[urgency]}`}
          style={{ width: `${percent}%` }}
        />
      </div>
      <p
        className={[
          "text-xs font-medium tabular-nums",
          urgency === "ok"
            ? "text-success"
            : urgency === "soon"
              ? "text-warning"
              : "text-danger",
        ].join(" ")}
      >
        {label}
      </p>
    </div>
  );
}
