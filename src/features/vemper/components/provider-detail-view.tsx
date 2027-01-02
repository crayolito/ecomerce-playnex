"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  BadgeCheckIcon,
  BadgeShieldIcon,
  BadgeXIcon,
  StatusBadge,
} from "@/features/account";
import { ADMIN_CTA_CLASS, ADMIN_PAGE_CLASS } from "@/features/admin";
import type { ProviderDetailView as View } from "../application/admin-provider-detail";
import { forceProviderSyncAction } from "../actions/force-provider-sync";
import { ResultMessage } from "./admin-provider-card";
import { ProviderCatalogPanel } from "./provider-catalog-panel";
import { ProviderFailuresPanel } from "./provider-failures-panel";
import { ProviderHistoryPanel } from "./provider-history-panel";
import { ProviderLinkPanel } from "./provider-link-panel";
import { ProviderPurchasesPanel } from "./provider-purchases-panel";
import { ProviderSummaryPanel } from "./provider-summary-panel";
import { isSyncStale } from "../lib/provider-stale";
import { actionErrorMessage, type ResultState } from "./provider-detail-copy";

const TABS: Array<{ id: View["filters"]["tab"]; label: string }> = [
  { id: "resumen", label: "Resumen" },
  { id: "catalogo", label: "Catálogo" },
  { id: "pedidos", label: "Productos comprados" },
  { id: "fallos", label: "Fallos" },
  { id: "vinculacion", label: "Vinculación" },
  { id: "historial", label: "Historial" },
];

/**
 * `/admin/proveedores/[provider]` (AC-PAN-1..4). El RSC entrega la lectura
 * (authz + queries fijas); esta vista solo compone y dispara acciones.
 */
export function ProviderDetailView({ view }: { view: View }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ResultState>(null);
  const { account, filters } = view;
  const stale = isSyncStale(view.lastOkSyncAt, account.syncIntervalMinutes, account.staleAfterIntervals);

  const syncNow = () => {
    startTransition(async () => {
      const response = await forceProviderSyncAction({ provider: account.provider });
      if (!response.ok) {
        setResult({ tone: "error", text: actionErrorMessage(response.error.code, response.error.correlationId) });
        return;
      }
      const { sync, alreadyRunning } = response.data;
      setResult({
        tone: sync.status === "ok" ? "ok" : "error",
        text: alreadyRunning
          ? "Ya había un sync en curso; no se llamó dos veces al proveedor."
          : sync.status === "ok"
            ? `Sync completado: ${sync.itemsSeen ?? "—"} vistos, ${sync.itemsChanged ?? "—"} cambios.`
            : "El sync terminó con error; revisá las últimas corridas y los fallos.",
      });
      router.refresh();
    });
  };

  return (
    <main data-testid="admin-proveedor-detalle" className={ADMIN_PAGE_CLASS}>
      <header className="flex flex-col gap-3">
        <nav aria-label="Proveedores" className="text-xs text-muted">
          <Link className="underline-offset-2 hover:underline" href="/admin/proveedores">
            Proveedores
          </Link>
          <span aria-hidden="true"> / </span>
          <span className="text-text">{account.displayName}</span>
        </nav>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
              {account.displayName}
            </h1>
            <p className="text-xs text-muted">
              <code>{account.provider}</code> · costo en {account.costCurrency}
              {account.creditsUsdRate ? ` · tasa ${account.creditsUsdRate} USD/crédito` : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {account.enabled ? (
              <StatusBadge label="Habilitado" tone="success" icon={<BadgeCheckIcon />} />
            ) : (
              <StatusBadge label="Deshabilitado" tone="muted" icon={<BadgeXIcon />} />
            )}
            {stale ? (
              <StatusBadge label="Sync vencido" tone="warning" icon={<BadgeShieldIcon />} />
            ) : (
              <StatusBadge label="Sync al día" tone="success" icon={<BadgeCheckIcon />} />
            )}
            <button
              type="button"
              className={ADMIN_CTA_CLASS}
              disabled={pending || !account.enabled}
              onClick={syncNow}
              aria-describedby="sync-now-hint"
            >
              {pending ? "Sincronizando…" : "Sincronizar ahora"}
            </button>
          </div>
        </div>
        <p id="sync-now-hint" className="text-xs text-muted">
          Un sync manual respeta un enfriamiento de 5 minutos por proveedor y 10 por hora por admin.
        </p>
      </header>

      <div aria-live="polite" role="status" className="sr-only">
        {result?.text ?? ""}
      </div>
      {result ? <ResultMessage tone={result.tone} text={result.text} /> : null}

      <nav aria-label="Secciones del proveedor" className="flex flex-wrap gap-2">
        {TABS.map((tab) => {
          const active = filters.tab === tab.id;
          const params = new URLSearchParams(searchParamsFor(view.filters, tab.id));
          const href = `/admin/proveedores/${account.provider}?${params.toString()}`;
          return (
            <Link
              key={tab.id}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`rounded-lg border px-3 py-1.5 text-sm transition-colors ${
                active
                  ? "border-action bg-action/10 text-text"
                  : "border-surface bg-bg text-muted hover:text-text"
              }`}
            >
              {tab.label}
              {tab.id === "catalogo" ? (
                <span className="ml-1 tabular-nums text-xs">({view.summary.total})</span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      {filters.tab === "resumen" ? <ProviderSummaryPanel view={view} onResult={setResult} /> : null}
      {filters.tab === "catalogo" ? <ProviderCatalogPanel view={view} onResult={setResult} /> : null}
      {filters.tab === "pedidos" ? <ProviderPurchasesPanel view={view} /> : null}
      {filters.tab === "fallos" ? (
        <ProviderFailuresPanel
          providerName={account.displayName}
          failures={view.failures}
          syncFailures={view.syncFailures}
        />
      ) : null}
      {filters.tab === "vinculacion" ? <ProviderLinkPanel view={view} onResult={setResult} /> : null}
      {filters.tab === "historial" ? <ProviderHistoryPanel view={view} /> : null}
    </main>
  );
}

/** Conserva los filtros del catálogo al cambiar de pestaña (links compartibles). */
function searchParamsFor(filters: View["filters"], tab: View["filters"]["tab"]): Array<[string, string]> {
  const params: Array<[string, string]> = [["tab", tab]];
  if (filters.categoryExternalId) params.push(["category", filters.categoryExternalId]);
  if (filters.search) params.push(["q", filters.search]);
  if (filters.minPrice) params.push(["minPrice", filters.minPrice]);
  if (filters.maxPrice) params.push(["maxPrice", filters.maxPrice]);
  if (filters.stock && filters.stock !== "all") params.push(["stock", filters.stock]);
  if (filters.validation && filters.validation !== "all") params.push(["validation", filters.validation]);
  if (filters.cursor) params.push(["cursor", filters.cursor]);
  if (filters.purchasePage > 1) params.push(["page", String(filters.purchasePage)]);
  return params;
}
