"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { toast } from "@/components/toast";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { publishFxRateAction } from "../actions/fx-actions";
import type { FxFreshness, FxState } from "../lib/fx-freshness";
import { ADMIN_CTA_CLASS, ADMIN_INPUT_CLASS } from "../lib/admin-ui";
import { ConfigAlert, ConfigCard, ConfigField } from "./admin-config-cards";

export type FxCardCurrent = { rate: string; createdAt: string; freshness: FxFreshness };
export type FxHistoryRow = { id: string; rate: string; note: string | null; createdAt: string };

/** Mismo contrato que `fxPublishSchema`: el string viaja tal cual, sin pasar por float. */
const RATE_RE = /^\d{1,8}(\.\d{1,6})?$/;
const ZERO_RE = /^0*(\.0+)?$/;

const STATE_LABEL: Record<FxState, string> = { fresh: "Vigente", review: "Revisar", stale: "Vencida" };
const STATE_CLASS: Record<FxState, string> = {
  fresh: "border border-action bg-bg text-action-text",
  review: "bg-warning/15 text-text",
  stale: "bg-danger/15 text-text",
};

/** Timestamp determinista (UTC): el RSC y el cliente pintan lo mismo. */
function formatTimestamp(value: string): string {
  return new Intl.DateTimeFormat("es-BO", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(value));
}

function ageText(ageHours: number | null): string {
  if (ageHours === null) return "sin fecha válida";
  if (ageHours < 1) return "hace menos de 1 h";
  return `hace ${Math.floor(ageHours)} h`;
}

function errorLine(error: { code: string; correlationId: string }): string {
  return `${error.code}: ${defaultTitleForCode(error.code)} · ref. ${error.correlationId}`;
}

/**
 * AC-FX-01..04 — tasa USD→BOB append-only: vigente + antigüedad calculada en servidor,
 * badge con texto (el color no es el único indicador) e historial de solo lectura.
 * Publicar agrega una fila; nunca edita ni borra.
 */
export function AdminFxCard({
  current,
  history,
}: {
  current: FxCardCurrent | null;
  history: FxHistoryRow[] | null;
}) {
  const router = useRouter();
  const [rate, setRate] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = rate.trim();
    if (!RATE_RE.test(value) || ZERO_RE.test(value)) {
      setError("Tasa inválida: hasta 8 enteros y 6 decimales, mayor a 0.");
      return;
    }
    startTransition(async () => {
      const trimmedNote = note.trim();
      const result = await publishFxRateAction(
        trimmedNote === "" ? { rate: value } : { rate: value, note: trimmedNote },
      );
      if (!result.ok) {
        setError(errorLine(result.error));
        return;
      }
      setError(null);
      setRate("");
      setNote("");
      toast.success("Tasa publicada");
      router.refresh();
    });
  };

  const label = current ? STATE_LABEL[current.freshness.state] : null;
  const age = current ? ageText(current.freshness.ageHours) : null;

  return (
    <ConfigCard
      title="Tipo de cambio USD→BOB"
      description="Append-only: publicar agrega una fila y pasa a ser la vigente. No se edita ni se borra; la tasa vencida solo advierte."
    >
      {current ? (
        <div className="space-y-2">
          <p className="text-lg font-semibold tabular-nums text-text">1 USD = {current.rate} BOB</p>
          <p className="text-sm text-muted">
            Publicada el <span title={current.createdAt}>{formatTimestamp(current.createdAt)}</span> UTC
          </p>
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ${STATE_CLASS[current.freshness.state]}`}
            aria-label={`Antigüedad de la tasa: ${label} (${age})`}
          >
            {label} ({age})
          </span>
        </div>
      ) : (
        <ConfigAlert tone="warning">
          Sin tasa publicada. La tienda no puede cotizar en BOB hasta publicar una tasa.
        </ConfigAlert>
      )}

      <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row sm:items-end" aria-busy={pending}>
        <div className="w-full sm:max-w-[14rem]">
          <ConfigField
            id="fx-rate"
            label="Nueva tasa (BOB por USD)"
            help="Hasta 8 enteros y 6 decimales; se guarda como numeric(14,6)."
            helpId="fx-rate-help"
          >
            <input
              id="fx-rate"
              inputMode="decimal"
              value={rate}
              maxLength={16}
              placeholder="6.960000"
              aria-describedby="fx-rate-help"
              onChange={(event) => setRate(event.target.value)}
              className={`${ADMIN_INPUT_CLASS} tabular-nums`}
            />
          </ConfigField>
        </div>
        <div className="w-full sm:max-w-md">
          <ConfigField id="fx-note" label="Nota (opcional)" help="Máximo 200 caracteres." helpId="fx-note-help">
            <input
              id="fx-note"
              value={note}
              maxLength={200}
              aria-describedby="fx-note-help"
              onChange={(event) => setNote(event.target.value)}
              className={ADMIN_INPUT_CLASS}
            />
          </ConfigField>
        </div>
        <button type="submit" className={`${ADMIN_CTA_CLASS} w-fit`} disabled={pending}>
          Publicar tasa
        </button>
      </form>
      {error ? <ConfigAlert tone="error">{error}</ConfigAlert> : null}

      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-text">Historial (últimas 20)</h3>
        {history === null ? (
          <ConfigAlert tone="error">No se pudo cargar el historial; recargá la página.</ConfigAlert>
        ) : history.length === 0 ? (
          <p className="text-sm text-muted">Sin publicaciones todavía.</p>
        ) : (
          <ul className="divide-y divide-surface rounded-xl border border-surface">
            {history.map((row) => (
              <li key={row.id} className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2 text-sm">
                <span className="font-medium tabular-nums text-text">{row.rate} BOB</span>
                <span className="text-xs text-muted" title={row.createdAt}>
                  {formatTimestamp(row.createdAt)} UTC
                </span>
                {row.note ? <span className="w-full text-xs text-muted">{row.note}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </ConfigCard>
  );
}
