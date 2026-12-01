"use client";

import { useEffect, useState } from "react";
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

type ProgressState = {
  daysLeft: number;
  urgency: RenewalUrgency;
  percent: number;
};

export function SubscriptionRenewalBar({
  fechaInicio,
  fechaCorte,
}: SubscriptionRenewalBarProps) {
  const [progress, setProgress] = useState<ProgressState | null>(null);

  useEffect(() => {
    const today = new Date();
    const daysLeft = daysUntilCutoff(fechaCorte, today);
    setProgress({
      daysLeft,
      urgency: renewalUrgency(daysLeft),
      percent: subscriptionElapsedPercent(fechaInicio, fechaCorte, today),
    });
  }, [fechaInicio, fechaCorte]);

  if (!progress) {
    return (
      <div
        className="mt-2 h-1.5 w-full rounded-full bg-bg"
        data-testid="subscription-renewal-bar"
        aria-hidden="true"
      />
    );
  }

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
