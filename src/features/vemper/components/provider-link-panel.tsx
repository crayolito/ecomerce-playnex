"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ADMIN_CTA_CLASS, ADMIN_INPUT_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "@/features/admin";
import type { ProviderDetailView as View } from "../application/admin-provider-detail";
import { linkProviderVariantAction } from "../actions/link-provider-variant";
import { supportsNoInputLinking } from "../domain/linkable-providers";
import { money } from "./admin-provider-card";
import { actionErrorMessage, type ResultState } from "./provider-detail-copy";

const MARGIN_FIELDS = [
  { key: "clientBob", label: "Bolivia (BOB) — Cliente" },
  { key: "clientUsd", label: "Internacional (USD) — Cliente" },
  { key: "resellerBob", label: "Bolivia (BOB) — Revendedor" },
  { key: "resellerUsd", label: "Internacional (USD) — Revendedor" },
] as const;

/**
 * AC-LINK-1..3 — vincular / desvincular plan ↔ variante con la action existente
 * (sin lógica duplicada). Vemper aparece deshabilitado con la explicación real:
 * sus recargas piden datos por producto y ese mapeo no está verificado.
 */
export function ProviderLinkPanel({
  view,
  onResult,
}: {
  view: View;
  onResult: (state: ResultState) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [linking, setLinking] = useState<string | null>(null);
  const [variantId, setVariantId] = useState("");
  const [fulfillment, setFulfillment] = useState<"provider_code" | "provider_topup">("provider_code");
  const [enabled, setEnabled] = useState(false);
  const [margins, setMargins] = useState<Record<string, string>>({});
  const { account, catalog } = view;
  const canLink = supportsNoInputLinking(account.provider);

  // El `id` del ítem ES el `provider_variant_id`: un solo mapa alcanza.
  const linkedByPlan = new Map(view.linked.map((link) => [link.providerVariantId, link]));

  const submit = (providerVariantId: string) => {
    startTransition(async () => {
      const marginPayload: Record<string, number> = {};
      for (const field of MARGIN_FIELDS) {
        const raw = margins[field.key]?.trim();
        if (raw) marginPayload[field.key] = Number(raw);
      }
      const response = await linkProviderVariantAction({
        productVariantId: variantId,
        providerVariantId,
        fulfillmentType: fulfillment,
        isEnabled: enabled,
        ...(Object.keys(marginPayload).length > 0 ? { margins: marginPayload } : {}),
      });
      if (!response.ok) {
        onResult({ tone: "error", text: actionErrorMessage(response.error.code, response.error.correlationId) });
        return;
      }
      onResult({ tone: "ok", text: "Plan vinculado a la variante." });
      setLinking(null);
      setVariantId("");
      router.refresh();
    });
  };

  const unlink = (providerVariantId: string, productVariantId: string, title: string) => {
    const confirmed = window.confirm(
      `¿Desvincular “${title}”? La variante queda deshabilitada y sin costo hasta que la vuelvas a vincular.`,
    );
    if (!confirmed) return;
    startTransition(async () => {
      const response = await linkProviderVariantAction({
        productVariantId,
        providerVariantId: null,
      });
      if (!response.ok) {
        onResult({ tone: "error", text: actionErrorMessage(response.error.code, response.error.correlationId) });
        return;
      }
      onResult({ tone: "ok", text: "Vínculo eliminado; la variante quedó deshabilitada." });
      router.refresh();
    });
  };

  if (!canLink) {
    return (
      <section className="flex flex-col gap-2 rounded-xl border border-surface bg-bg p-6">
        <h2 className="text-lg font-semibold text-text">Vinculación de planes</h2>
        <p className="text-sm text-muted">
          {account.displayName} no admite vinculación desde acá: sus recargas piden datos por producto y ese
          mapeo todavía no está verificado. Para Vemper, importá los ítems y administrá la entrega por producto.
        </p>
        <button type="button" className={ADMIN_CTA_CLASS} disabled aria-describedby="link-disabled-reason">
          Vincular plan
        </button>
        <p id="link-disabled-reason" className="text-xs text-muted">
          Deshabilitado a propósito: no se finge soporte que el backend no puede cumplir.
        </p>
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">
        Elegí una variante local sin vínculo y asociála al plan. El costo se copia del espejo; los slots quedan
        en modo derivado.
      </p>

      {view.linkable.length === 0 ? (
        <p className="rounded-xl border border-surface bg-bg p-6 text-sm text-muted">
          No hay variantes locales libres para vincular.
        </p>
      ) : null}

      {view.linked.length > 0 ? (
        <section className="flex flex-col gap-2 rounded-xl border border-surface bg-bg p-4">
          <h2 className="text-lg font-semibold text-text">Vínculos vigentes</h2>
          <ul className="divide-y divide-surface text-sm" data-testid="provider-linked-list">
            {view.linked.map((link) => (
              <li key={link.productVariantId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="text-text">
                  {link.productTitle} · {link.variantName}
                  <span className="ml-2 text-xs text-muted">{link.fulfillmentType}</span>
                  {link.isEnabled ? null : <span className="ml-2 text-xs text-warning">deshabilitada</span>}
                </span>
                <button
                  type="button"
                  className={ADMIN_SECONDARY_CTA_CLASS}
                  disabled={pending}
                  onClick={() => unlink(link.providerVariantId, link.productVariantId, link.productTitle)}
                >
                  Desvincular
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="flex flex-col gap-3 rounded-xl border border-surface bg-bg p-4">
        <h2 className="text-lg font-semibold text-text">Planes del catálogo</h2>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Variante local
          <select
            className={`${ADMIN_INPUT_CLASS} w-full max-w-md`}
            value={variantId}
            onChange={(event) => setVariantId(event.target.value)}
            aria-label="Variante local a vincular"
          >
            <option value="">Elegí una variante</option>
            {view.linkable.map((variant) => (
              <option key={variant.id} value={variant.id}>
                {variant.productTitle} · {variant.variantName}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap gap-3">
          <label className="flex flex-col gap-1 text-xs text-muted">
            Tipo de entrega
            <select
              className={`${ADMIN_INPUT_CLASS} w-44`}
              value={fulfillment}
              onChange={(event) => setFulfillment(event.target.value === "provider_topup" ? "provider_topup" : "provider_code")}
              aria-label="Tipo de entrega"
            >
              <option value="provider_code">Código del proveedor</option>
              <option value="provider_topup">Recarga del proveedor</option>
            </select>
          </label>
          {MARGIN_FIELDS.map((field) => (
            <label key={field.key} className="flex flex-col gap-1 text-xs text-muted">
              {field.label} (%)
              <input
                className={`${ADMIN_INPUT_CLASS} w-28`}
                inputMode="decimal"
                value={margins[field.key] ?? ""}
                onChange={(event) =>
                  setMargins((current) => ({ ...current, [field.key]: event.target.value }))
                }
                aria-label={`Margen ${field.label}`}
              />
            </label>
          ))}
          <label className="flex items-center gap-2 pb-1 text-xs text-muted">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(event) => setEnabled(event.target.checked)}
              aria-label="Habilitar la variante al vincular"
            />
            Habilitar al vincular
          </label>
        </div>

        {catalog.items.length === 0 ? (
          <p className="text-sm text-muted">El catálogo del proveedor está vacío.</p>
        ) : (
          <ul className="divide-y divide-surface text-sm" data-testid="provider-link-plans">
            {catalog.items.map((item) => {
              const linked = linkedByPlan.get(item.id);
              return (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="text-text">
                    {item.externalTitle ?? item.externalPriceId}
                    <span className="ml-2 tabular-nums text-xs text-muted">
                      {money(item.costSourceAmount ?? item.cost, item.costSourceCurrency ?? "CREDITS")}
                    </span>
                    {linked ? (
                      <span className="ml-2 text-xs text-success">vinculado a {linked.productTitle}</span>
                    ) : null}
                  </span>
                  {linked ? (
                    <button
                      type="button"
                      className={ADMIN_SECONDARY_CTA_CLASS}
                      disabled={pending}
                      onClick={() => unlink(linked.providerVariantId, linked.productVariantId, linked.productTitle)}
                    >
                      Desvincular
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={ADMIN_SECONDARY_CTA_CLASS}
                      disabled={pending || variantId === "" || !item.isActive || item.missingSince !== null}
                      onClick={() => {
                        setLinking(item.id);
                        submit(item.id);
                      }}
                      title={
                        !item.isActive
                          ? "El plan no está activo en el espejo"
                          : item.missingSince
                            ? "El plan falta en la última sincronización"
                            : "Vincular el plan a la variante elegida"
                      }
                    >
                      {linking === item.id && pending ? "Vinculando…" : "Vincular a variante"}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
