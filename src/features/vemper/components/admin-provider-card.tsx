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
import type { AdminProviderAccount } from "../data/admin-providers";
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
 * Tarjeta de una cuenta de proveedor: estado de sync, saldo, umbral e intervalo
 * editables. Escribe con la server action y refresca el RSC.
 */
export function AccountCard({
  account,
  onError,
  onDone,
}: {
  account: AdminProviderAccount;
  onError: (message: string) => void;
  onDone: (message: string) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [threshold, setThreshold] = useState(account.lowBalanceThreshold ?? "");
  const [interval, setInterval] = useState(String(account.syncIntervalMinutes));

  const stale = account.stale;
  const balance = balanceStatus(account);
  const usdEquivalent = creditsUsdEquivalent(
    account.balanceAmount,
    account.creditsUsdRate,
    account.costCurrency,
  );

  const save = (patch: {
    enabled?: boolean;
    lowBalanceThreshold?: string | null;
    syncIntervalMinutes?: number;
  }) => {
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

  const saveInterval = () => {
    const trimmed = interval.trim();
    if (!/^\d+$/.test(trimmed)) {
      onError("Ingresá un intervalo de sync entero entre 30 y 480 minutos.");
      return;
    }
    const minutes = Number(trimmed);
    if (!Number.isInteger(minutes) || minutes < 30 || minutes > 480) {
      onError("Ingresá un intervalo de sync entre 30 y 480 minutos.");
      return;
    }
    if (minutes === account.syncIntervalMinutes) return;
    save({ syncIntervalMinutes: minutes });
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
          <dt className="text-xs text-muted">Último sync OK</dt>
          <dd className="text-text">{formatDateTime(account.lastOkSyncAt)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Variantes vinculadas</dt>
          <dd className="tabular-nums text-text">
            {account.variantsLinked} / {account.variantsTotal}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Frescura</dt>
          <dd className="tabular-nums text-text">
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
        <label className="flex flex-col gap-1 text-xs text-muted">
          Intervalo de sync (min)
          <input
            type="number"
            min={30}
            max={480}
            step={1}
            className={`${ADMIN_INPUT_CLASS} max-w-32`}
            inputMode="numeric"
            value={interval}
            onChange={(event) => setInterval(event.target.value)}
            aria-label={`Intervalo de sync (min) de ${account.displayName}`}
          />
        </label>
        <button
          type="button"
          className={ADMIN_SECONDARY_CTA_CLASS}
          disabled={pending || interval === String(account.syncIntervalMinutes)}
          onClick={saveInterval}
        >
          Guardar intervalo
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

    </section>
  );
}
