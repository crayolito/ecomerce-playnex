"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ADMIN_INPUT_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "@/features/admin";
import type { ProviderDetailView as View } from "../application/admin-provider-detail";
import { updateProviderSettingsAction } from "../actions/update-provider-settings";
import { formatDateTime, money } from "./admin-provider-card";
import { actionErrorMessage, type ResultState } from "./provider-detail-copy";

/** Mismo vocabulario que el Historial: una sola forma de nombrar el estado. */
function runStatusLabel(status: "ok" | "failed" | "running"): string {
  return status === "ok" ? "OK" : status === "failed" ? "Falló" : "En curso";
}

function plural(count: number, singular: string, pluralForm: string): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/**
 * AC-PAN-2, AC-SALDO-1..3 — saldo con su moneda real (créditos y su equivalente
 * en USD), umbral editable y el intervalo de sync (30–480 min). Guarda con la
 * server action existente: la allowlist y el audit viven en el servidor.
 */
export function ProviderSummaryPanel({
  view,
  onResult,
}: {
  view: View;
  onResult: (state: ResultState) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { account } = view;
  const [threshold, setThreshold] = useState(account.lowBalanceThreshold ?? "");
  const [interval, setIntervalMinutes] = useState(String(account.syncIntervalMinutes));
  const [rate, setRate] = useState(account.creditsUsdRate ?? "");

  const credits = account.costCurrency === "CREDITS";
  const lowBalance =
    account.balanceAmount !== null &&
    account.lowBalanceThreshold !== null &&
    Number(account.balanceAmount) < Number(account.lowBalanceThreshold);
  const usdEquivalent =
    credits && account.balanceAmount !== null && account.creditsUsdRate
      ? (Number(account.balanceAmount) * Number(account.creditsUsdRate)).toFixed(2)
      : null;

  const intervalNumber = Number(interval);
  const intervalValid = Number.isInteger(intervalNumber) && intervalNumber >= 30 && intervalNumber <= 480;
  const dirty =
    threshold !== (account.lowBalanceThreshold ?? "") ||
    interval !== String(account.syncIntervalMinutes) ||
    (credits && rate !== (account.creditsUsdRate ?? ""));

  const save = () => {
    startTransition(async () => {
      const response = await updateProviderSettingsAction({
        provider: account.provider,
        lowBalanceThreshold: threshold.trim() === "" ? null : threshold.trim(),
        syncIntervalMinutes: intervalNumber,
        ...(credits && rate.trim() !== "" ? { creditsUsdRate: rate.trim() } : {}),
      });
      if (!response.ok) {
        onResult({ tone: "error", text: actionErrorMessage(response.error.code, response.error.correlationId) });
        return;
      }
      onResult({ tone: "ok", text: "Ajustes del proveedor guardados." });
      router.refresh();
    });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="flex flex-col gap-3 rounded-xl border border-surface bg-bg p-4 sm:p-5">
        <h2 className="text-lg font-semibold text-text">Saldo y frescura</h2>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-xs text-muted">Saldo</dt>
            <dd className="tabular-nums text-text" data-testid="provider-balance">
              {money(account.balanceAmount, account.costCurrency)}
              {usdEquivalent ? (
                <span className="block text-xs text-muted">≈ {usdEquivalent} USD</span>
              ) : null}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Umbral</dt>
            <dd className="tabular-nums text-text">
              {account.lowBalanceThreshold ?? "sin umbral"}
              {lowBalance ? (
                <span className="block text-xs text-warning" data-testid="low-balance-warning">
                  Por debajo del umbral: no se publica stock nuevo
                </span>
              ) : null}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Último sync OK</dt>
            <dd className="text-text">{formatDateTime(view.lastOkSyncAt)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Último chequeo de saldo</dt>
            <dd className="text-text">{formatDateTime(account.balanceCheckedAt)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Catálogo espejo</dt>
            <dd className="tabular-nums text-text">
              {plural(view.summary.total, "ítem", "ítems")} · {plural(view.summary.valid, "válido", "válidos")} ·{" "}
              {plural(view.summary.invalid, "inválido", "inválidos")} ·{" "}
              {plural(view.summary.pending, "pendiente", "pendientes")}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Vinculados</dt>
            <dd className="tabular-nums text-text">{view.summary.linked}</dd>
          </div>
        </dl>
        <p className="text-xs text-muted">
          El sync corre cada {account.syncIntervalMinutes} min y se considera vencido tras{" "}
          {account.staleAfterIntervals} intervalos sin una corrida OK.
        </p>
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-surface bg-bg p-4 sm:p-5">
        <h2 className="text-lg font-semibold text-text">Ajustes de la cuenta</h2>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Umbral de saldo
          <input
            className={`${ADMIN_INPUT_CLASS} max-w-48`}
            inputMode="decimal"
            value={threshold}
            onChange={(event) => setThreshold(event.target.value)}
            placeholder="10.0000"
            aria-label="Umbral de saldo"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Intervalo de sync (min, 30–480)
          <input
            className={`${ADMIN_INPUT_CLASS} max-w-48`}
            inputMode="numeric"
            value={interval}
            onChange={(event) => setIntervalMinutes(event.target.value)}
            aria-invalid={!intervalValid}
            aria-describedby="interval-error"
            aria-label="Intervalo de sync en minutos"
          />
          {!intervalValid ? (
            <span id="interval-error" className="text-danger">
              El intervalo debe ser un entero entre 30 y 480.
            </span>
          ) : null}
        </label>
        {credits ? (
          <label className="flex flex-col gap-1 text-xs text-muted">
            Tasa USD por crédito
            <input
              className={`${ADMIN_INPUT_CLASS} max-w-48`}
              inputMode="decimal"
              value={rate}
              onChange={(event) => setRate(event.target.value)}
              placeholder="0.020000"
              aria-label="Tasa USD por crédito"
            />
          </label>
        ) : null}
        <button
          type="button"
          className={ADMIN_SECONDARY_CTA_CLASS}
          disabled={pending || !dirty || !intervalValid}
          onClick={save}
        >
          Guardar ajustes
        </button>
        <p className="text-xs text-muted">
          Sólo umbral, intervalo y tasa: el resto de la cuenta lo administra el backend.
        </p>
      </section>

      <section className="flex flex-col gap-2 rounded-xl border border-surface bg-bg p-4 sm:p-5 lg:col-span-2">
        <h2 className="text-lg font-semibold text-text">Últimas corridas</h2>
        {view.runs.length === 0 ? (
          <p className="text-sm text-muted">Sin corridas registradas.</p>
        ) : (
          <ul className="space-y-1 text-xs text-muted" data-testid="summary-runs">
            {view.runs.slice(0, 5).map((run) => (
              <li key={run.id} className="flex flex-wrap gap-x-3 gap-y-1">
                <span className="tabular-nums text-text">{formatDateTime(run.startedAt)}</span>
                <span
                  className={
                    run.status === "ok" ? "text-success" : run.status === "failed" ? "text-danger" : "text-action-text"
                  }
                >
                  {runStatusLabel(run.status)}
                </span>
                <span>{run.trigger === "manual" ? "manual" : "programada"}</span>
                <span>
                  {run.itemsSeen ?? "—"} vistos / {plural(run.itemsChanged ?? 0, "cambio", "cambios")}
                </span>
                {run.error ? <span className="text-danger">{run.error}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
