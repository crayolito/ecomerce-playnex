"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  BadgeCheckIcon,
  BadgeShieldIcon,
  BadgeXIcon,
  StatusBadge,
} from "@/features/account";
import {
  ADMIN_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "@/features/admin";
import type { AdminMirrorVariant, AdminProviderAccount } from "../data/admin-providers";
import type { ProviderSyncRun } from "../data/provider-sync-runs";
import type { ProviderRequestSummary } from "../data/provider-requests";
import { updateProviderSettingsAction } from "../actions/update-provider-settings";
import { importAllProviderProductsAction } from "../actions/import-all-provider-products";

export function formatDateTime(value: string | null): string {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("es-BO", { dateStyle: "short", timeStyle: "short" }).format(parsed);
}

export function money(value: string | null, currency: string | null): string {
  if (value === null) return "desconocido";
  if (currency === "CREDITS") return `${value} créditos`;
  return `${value} ${currency ?? "USD"}`;
}

/**
 * Estado de saldo que decide los badges de la tarjeta (S3):
 * - `unknown`: nunca se sincronizó el saldo (`balanceAmount === null`) ⇒ no se
 *   publica stock nuevo hasta sincronizar (vista `v_variant_availability`).
 * - `low`: saldo conocido por debajo del umbral ⇒ tampoco publica stock nuevo.
 * - `ok`: saldo conocido y por encima del umbral (o sin umbral configurado).
 */
export type BalanceStatus = "unknown" | "low" | "ok";

export function balanceStatus(account: {
  balanceAmount: string | null;
  lowBalanceThreshold: string | null;
}): BalanceStatus {
  if (account.balanceAmount === null) return "unknown";
  if (account.lowBalanceThreshold === null) return "ok";
  const balance = Number(account.balanceAmount);
  const threshold = Number(account.lowBalanceThreshold);
  if (!Number.isFinite(balance) || !Number.isFinite(threshold)) return "unknown";
  return balance < threshold ? "low" : "ok";
}

/**
 * Equivalente en USD de un saldo en créditos (`porcentaje`? no: `tasa USD por
 * crédito` × saldo). `null` si falta tasa o saldo: nunca inventar un número.
 */
export function creditsUsdEquivalent(
  balanceAmount: string | null,
  creditsUsdRate: string | null,
  costCurrency: string,
): string | null {
  if (costCurrency !== "CREDITS" || balanceAmount === null || creditsUsdRate === null) return null;
  const balance = Number(balanceAmount);
  const rate = Number(creditsUsdRate);
  if (!Number.isFinite(balance) || !Number.isFinite(rate)) return null;
  return `≈ ${(balance * rate).toFixed(2)} USD`;
}

export function ResultMessage({ tone, text }: { tone: "error" | "ok"; text: string }) {
  return (
    <p
      role="status"
      className={`rounded-lg border px-3 py-2 text-sm ${
        tone === "error" ? "border-danger/40 text-danger" : "border-success/40 text-success"
      }`}
    >
      {text}
    </p>
  );
}

/**
 * Tarjeta de una cuenta de proveedor: estado de sync, saldo, umbral editable y
 * últimas corridas + espejo. Escribe con la server action y refresca el RSC.
 */
export function AccountCard({
  account,
  runs,
  variants,
  requests,
  onError,
  onDone,
}: {
  account: AdminProviderAccount;
  runs: ProviderSyncRun[];
  variants: AdminMirrorVariant[];
  /** E-1: últimas llamadas al proveedor (sin cuerpos ni credenciales). */
  requests: ProviderRequestSummary[];
  onError: (message: string) => void;
  onDone: (message: string) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [threshold, setThreshold] = useState(account.lowBalanceThreshold ?? "");

  const stale = account.stale;
  const balance = balanceStatus(account);
  const usdEquivalent = creditsUsdEquivalent(
    account.balanceAmount,
    account.creditsUsdRate,
    account.costCurrency,
  );

  const save = (patch: { enabled?: boolean; lowBalanceThreshold?: string | null }) => {
    startTransition(async () => {
      const result = await updateProviderSettingsAction({ provider: account.provider, ...patch });
      if (result.ok) {
        onDone("Cambios guardados.");
        router.refresh();
      } else {
        onError(`${result.error.code} (ref. ${result.error.correlationId})`);
      }
    });
  };

  const importAll = () => {
    startTransition(async () => {
      const result = await importAllProviderProductsAction({ provider: account.provider });
      if (!result.ok) {
        onError(`${result.error.code} (ref. ${result.error.correlationId})`);
        return;
      }
      const { productsCreated, variantsCreated, variantsExisting, categoriesCreated, skipped } = result.data;
      const parts = [
        `Productos nuevos: ${productsCreated}`,
        `variantes nuevas: ${variantsCreated}`,
      ];
      if (variantsExisting > 0) parts.push(`variantes agregadas a productos existentes: ${variantsExisting}`);
      if (categoriesCreated > 0) parts.push(`categorías ocultas creadas: ${categoriesCreated}`);
      if (skipped.length > 0) parts.push(`omitidos: ${skipped.length}`);
      onDone(`Traer todos: ${parts.join(" · ")}.`);
      router.refresh();
    });
  };

  return (
    <section
      data-testid={`provider-account-${account.provider}`}
      className="flex flex-col gap-4 rounded-xl border border-surface bg-bg p-4 sm:p-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-text">{account.displayName}</h2>
          <p className="text-xs text-muted">
            {account.provider} · costo en {account.costCurrency}
            {account.creditsUsdRate ? ` · tasa ${account.creditsUsdRate} USD/crédito` : ""} ·{" "}
            {account.hasWebhooks ? "con webhooks" : "sin webhooks (sondeo)"}
            {account.idempotencyWindowSeconds
              ? ` · ventana ${Math.round(account.idempotencyWindowSeconds / 60)} min`
              : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {account.runningSync ? (
            <StatusBadge label="Sync en curso" tone="action" icon={<BadgeShieldIcon />} />
          ) : null}
          {stale ? (
            <StatusBadge label="Sync vencido" tone="warning" icon={<BadgeShieldIcon />} />
          ) : (
            <StatusBadge label="Sync al día" tone="success" icon={<BadgeCheckIcon />} />
          )}
          {balance === "unknown" ? (
            <StatusBadge label="Sin saldo sincronizado" tone="warning" icon={<BadgeShieldIcon />} />
          ) : null}
          {balance === "low" ? (
            <StatusBadge label="Saldo bajo" tone="warning" icon={<BadgeShieldIcon />} />
          ) : null}
          {account.enabled ? (
            <StatusBadge label="Habilitado" tone="success" icon={<BadgeCheckIcon />} />
          ) : (
            <StatusBadge label="Deshabilitado" tone="muted" icon={<BadgeXIcon />} />
          )}
        </div>
      </header>

      {balance === "unknown" ? (
        <p
          role="status"
          data-testid="provider-balance-unknown"
          className="rounded-lg border border-warning/40 px-3 py-2 text-sm text-warning"
        >
          Sin saldo conocido: no se publica stock nuevo hasta sincronizar.
        </p>
      ) : null}
      {balance === "low" ? (
        <p
          role="status"
          data-testid="provider-balance-low"
          className="rounded-lg border border-warning/40 px-3 py-2 text-sm text-warning"
        >
          Saldo bajo el umbral: no se publica stock nuevo.
        </p>
      ) : null}

      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-xs text-muted">Saldo</dt>
          <dd className="tabular-nums text-text">
            {money(account.balanceAmount, account.costCurrency)}
            {usdEquivalent ? (
              <span className="ml-1 text-xs text-muted">({usdEquivalent})</span>
            ) : null}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Umbral</dt>
          <dd className="tabular-nums text-text">{account.lowBalanceThreshold ?? "sin umbral"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Último chequeo</dt>
          <dd className="text-text">{formatDateTime(account.balanceCheckedAt)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Último sync OK</dt>
          <dd className="text-text">{formatDateTime(account.lastOkSyncAt)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Planes espejo</dt>
          <dd className="tabular-nums text-text">
            {account.variantsTotal} ({account.variantsMissing} faltantes)
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Variantes vinculadas</dt>
          <dd className="tabular-nums text-text">{account.variantsLinked}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Alerta de saldo</dt>
          <dd className="text-text">{formatDateTime(account.lowBalanceAlertedAt)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Frescura</dt>
          <dd className="text-text">
            {account.syncIntervalMinutes} min × {account.staleAfterIntervals}
          </dd>
        </div>
      </dl>

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-muted">
          Umbral de saldo
          <input
            className={`${ADMIN_INPUT_CLASS} max-w-40`}
            inputMode="decimal"
            value={threshold}
            onChange={(event) => setThreshold(event.target.value)}
            placeholder="10.0000"
            aria-label={`Umbral de saldo de ${account.displayName}`}
          />
        </label>
        <button
          type="button"
          className={ADMIN_SECONDARY_CTA_CLASS}
          disabled={pending || threshold === (account.lowBalanceThreshold ?? "")}
          onClick={() => save({ lowBalanceThreshold: threshold.trim() === "" ? null : threshold.trim() })}
        >
          Guardar umbral
        </button>
        <button
          type="button"
          className={ADMIN_CTA_CLASS}
          disabled={pending}
          onClick={() => save({ enabled: !account.enabled })}
        >
          {account.enabled ? "Deshabilitar" : "Habilitar"}
        </button>
        <button
          type="button"
          className={ADMIN_CTA_CLASS}
          disabled={pending || !account.enabled || account.runningSync}
          onClick={importAll}
          data-testid="provider-import-all"
          title={
            !account.enabled
              ? "Habilitá el proveedor para traer sus productos"
              : account.runningSync
                ? "Esperá a que termine el sync en curso"
                : "Importa todos los ítems válidos no vinculados del espejo; no pisa ediciones del admin"
          }
        >
          Traer todos los productos
        </button>
      </div>
      <p className="text-xs text-muted">
        «Traer todos los productos» importa los ítems válidos no vinculados: los productos nuevos nacen
        ocultos y marcados como nuevos; las variantes nuevas de un producto existente nacen deshabilitadas;
        las categorías nuevas del proveedor se crean ocultas.
      </p>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="min-w-0">
          <h3 className="mb-2 text-sm font-medium text-text">Últimas corridas de sync</h3>
          {runs.length === 0 ? (
            <p className="text-sm text-muted">Sin corridas registradas.</p>
          ) : (
            <ul className="space-y-1 text-xs text-muted">
              {runs.map((run) => (
                <li key={run.id} className="flex flex-wrap gap-x-3 gap-y-1">
                  <span className="tabular-nums text-text">{formatDateTime(run.startedAt)}</span>
                  <span
                    className={
                      run.status === "ok"
                        ? "text-success"
                        : run.status === "failed"
                          ? "text-danger"
                          : "text-action-text"
                    }
                  >
                    {run.status}
                  </span>
                  <span>
                    {run.itemsSeen ?? "—"} vistos / {run.itemsChanged ?? "—"} cambios
                  </span>
                  {run.error ? <span className="text-danger">{run.error}</span> : null}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="min-w-0">
          <h3 className="mb-2 text-sm font-medium text-text">
            Espejo del catálogo (top {variants.length})
          </h3>
          {variants.length === 0 ? (
            <p className="text-sm text-muted">Todavía no hay planes sincronizados.</p>
          ) : (
            <ul className="max-h-56 space-y-1 overflow-y-auto text-xs text-muted">
              {variants.map((variant) => (
                <li key={variant.id} className="flex flex-wrap gap-x-2 gap-y-1">
                  <span className="text-text">{variant.externalTitle ?? variant.externalPriceId}</span>
                  <span className="tabular-nums">{variant.cost} USD</span>
                  {variant.linkedVariants > 0 ? (
                    <span className="text-success">{variant.linkedVariants} vinculada(s)</span>
                  ) : (
                    <span>sin vincular</span>
                  )}
                  {variant.linkedVariants > 0 ? (
                    variant.visible === null ? null : variant.visible ? (
                      <span className="text-success" data-testid="mirror-visible">
                        publicada
                      </span>
                    ) : (
                      <span className="text-warning" data-testid="mirror-oculta">
                        oculta en la vista
                      </span>
                    )
                  ) : null}
                  {variant.isTrial ? <span className="text-warning">prueba (no publicada)</span> : null}
                  {variant.missingSince ? <span className="text-danger">faltante</span> : null}
                </li>
              ))}
            </ul>
          )}
          {variants.some((variant) => variant.visible === false) ? (
            <p className="mt-2 text-xs text-muted" data-testid="mirror-oculta-nota">
              La publicación la decide <code>v_variant_availability</code>: si una
              variante figura oculta, revisá las señales de arriba (habilitado,
              saldo, umbral, sync). La tarjeta no recalcula esa regla.
            </p>
          ) : null}
        </div>
      </div>

      <div className="min-w-0">
        <h3 className="mb-2 text-sm font-medium text-text">
          Últimas llamadas al proveedor ({requests.length})
        </h3>
        {requests.length === 0 ? (
          <p className="text-sm text-muted">Sin llamadas registradas.</p>
        ) : (
          <ul
            className="max-h-56 space-y-1 overflow-y-auto text-xs text-muted"
            data-testid="provider-requests"
          >
            {requests.map((request) => (
              <li key={request.id} className="flex flex-wrap gap-x-2 gap-y-1">
                <span className="tabular-nums text-text">{formatDateTime(request.createdAt)}</span>
                <span className="font-mono">
                  {request.method} {request.endpoint}
                </span>
                <span
                  className={
                    request.statusCode !== null && request.statusCode >= 400
                      ? "text-danger"
                      : "tabular-nums"
                  }
                >
                  {request.statusCode ?? "—"}
                </span>
                <span className="tabular-nums">
                  {request.durationMs === null ? "—" : `${request.durationMs} ms`}
                </span>
                {request.error ? <span className="text-danger">{request.error}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
