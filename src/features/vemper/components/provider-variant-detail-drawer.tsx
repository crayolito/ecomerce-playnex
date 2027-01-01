"use client";

import { useEffect, useState, useTransition } from "react";
import { BadgeCheckIcon, BadgeXIcon, StatusBadge } from "@/features/account";
import { AdminDrawer } from "@/features/admin";
import { ORDER_STATUS_LABEL } from "@/features/admin/components/admin-estado-badge";
import type { ProviderCatalogItem } from "../data/provider-catalog";
import type { ProviderVariantDetail } from "../data/provider-variant-detail";
import { getProviderVariantDetailAction } from "../actions/get-provider-variant-detail";
import { formatDateTime, money } from "./admin-provider-card";
import { actionErrorMessage, validationReasonCopy } from "./provider-detail-copy";

const ORDER_STATUS_TEXT = new Map<string, string>(Object.entries(ORDER_STATUS_LABEL));

function orderStatusLabel(status: string): string {
  return ORDER_STATUS_TEXT.get(status) ?? status;
}

/** Contenido del detalle (S3): ítem del espejo, vínculos locales y pedidos reales. */
export function ProviderVariantDetailContent({
  detail,
  credits,
}: {
  detail: ProviderVariantDetail;
  credits: boolean;
}) {
  const { item, linkedProducts, orders } = detail;
  const categories =
    item.categories.length > 0
      ? item.categories.map((category) => category.name).join(", ")
      : item.categoryExternalIds.length > 0
        ? item.categoryExternalIds.join(", ")
        : "Sin categoría";
  const stockOrPlan = credits
    ? item.externalProductId ?? "—"
    : item.stock === null
      ? "—"
      : String(item.stock);

  return (
    <div className="flex flex-col gap-5" data-testid="provider-variant-detail-content">
      <header className="space-y-1">
        <h3 className="text-lg font-semibold text-text">
          {item.externalTitle ?? item.externalPriceId}
        </h3>
        <p className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs text-muted">
          <span>ID externo: {item.externalPriceId}</span>
          {item.externalProductId ? <span>Producto: {item.externalProductId}</span> : null}
        </p>
      </header>

      <dl className="grid grid-cols-1 gap-3 rounded-xl border border-surface bg-bg p-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted">Categoría(s)</dt>
          <dd className="text-text">{categories}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{credits ? "Plan" : "Stock"}</dt>
          <dd className="tabular-nums text-text">{stockOrPlan}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Costo</dt>
          <dd className="tabular-nums text-text">
            {money(item.costSourceAmount ?? item.cost, item.costSourceCurrency ?? (credits ? "CREDITS" : "USD"))}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Validación</dt>
          <dd className="flex flex-col gap-1">
            {item.validationStatus === "valid" ? (
              <StatusBadge label="Válido" tone="success" icon={<BadgeCheckIcon />} />
            ) : item.validationStatus === "pending" ? (
              <StatusBadge label="Pendiente" tone="muted" icon={<BadgeXIcon />} />
            ) : (
              <StatusBadge label="Inválido" tone="danger" icon={<BadgeXIcon />} />
            )}
            {item.validationReasons.length > 0 ? (
              <ul className="list-disc pl-4 text-xs text-muted">
                {item.validationReasons.map((reason) => (
                  <li key={`${reason.code}:${reason.field}`}>{validationReasonCopy(reason.code)}</li>
                ))}
              </ul>
            ) : null}
            {item.validatedAt ? (
              <span className="text-xs text-muted">Validado: {formatDateTime(item.validatedAt)}</span>
            ) : null}
          </dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-xs text-muted">Sincronización</dt>
          <dd className={item.missingSince ? "text-danger" : "text-text"}>
            {item.missingSince
              ? `Faltante desde ${formatDateTime(item.missingSince)}`
              : "Presente en la última sincronización"}
            {!item.isActive ? <span className="ml-2 text-xs text-warning">inactivo en el espejo</span> : null}
          </dd>
        </div>
      </dl>

      <section className="flex flex-col gap-2" aria-labelledby="provider-detail-local-heading">
        <h4 id="provider-detail-local-heading" className="text-sm font-semibold text-text">
          Productos locales vinculados
        </h4>
        {linkedProducts.length === 0 ? (
          <p
            className="rounded-xl border border-surface bg-bg p-4 text-sm text-muted"
            data-testid="provider-detail-no-links"
          >
            Este ítem no está vinculado a ningún producto local, así que no tiene pedidos asociados.
          </p>
        ) : (
          <ul
            className="divide-y divide-surface rounded-xl border border-surface bg-bg text-sm"
            data-testid="provider-detail-linked"
          >
            {linkedProducts.map((linked) => (
              <li key={linked.variantId} className="flex flex-wrap items-center gap-x-2 gap-y-1 p-3">
                <span className="text-text">
                  {linked.productTitle} · {linked.variantName}
                </span>
                <span className="text-xs text-muted">{linked.fulfillmentType}</span>
                {linked.isEnabled ? null : <span className="text-xs text-warning">deshabilitada</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-2" aria-labelledby="provider-detail-orders-heading">
        <h4 id="provider-detail-orders-heading" className="text-sm font-semibold text-text">
          Pedidos con este producto
        </h4>
        {linkedProducts.length === 0 ? (
          <p
            className="rounded-xl border border-surface bg-bg p-4 text-sm text-muted"
            data-testid="provider-detail-orders-empty"
          >
            Sin vínculo local: no hay pedidos para mostrar.
          </p>
        ) : orders.length === 0 ? (
          <p
            className="rounded-xl border border-surface bg-bg p-4 text-sm text-muted"
            data-testid="provider-detail-orders-empty"
          >
            Todavía no hay pedidos con este producto.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-surface">
              <table className="w-full border-collapse text-sm" data-testid="provider-detail-orders-table">
                <caption className="sr-only">Pedidos con este producto</caption>
                <thead className="border-b border-surface bg-bg/40 text-left text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th scope="col" className="p-2">Código</th>
                    <th scope="col" className="p-2">Estado</th>
                    <th scope="col" className="p-2">Fecha</th>
                    <th scope="col" className="p-2">Cantidad</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((order) => (
                    <tr key={order.orderId} className="border-b border-surface/80 last:border-0">
                      <td className="p-2 font-mono text-xs text-text">{order.publicCode}</td>
                      <td className="p-2 text-text">{orderStatusLabel(order.status)}</td>
                      <td className="p-2 tabular-nums text-text">{formatDateTime(order.createdAt)}</td>
                      <td className="p-2 tabular-nums text-text">{order.quantity}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {detail.hasMoreOrders ? (
              <p className="text-xs text-muted">
                Mostrando los {orders.length} pedidos más recientes.
              </p>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}

/**
 * Drawer "Ver detalle" del catálogo del proveedor: carga bajo demanda el ítem
 * seleccionado por server action (authz admin + alcance por proveedor).
 */
export function ProviderVariantDetailDrawer({
  provider,
  item,
  credits,
  onClose,
}: {
  provider: string;
  item: ProviderCatalogItem | null;
  credits: boolean;
  onClose: () => void;
}) {
  const itemId = item?.id ?? null;
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ProviderVariantDetail | null>(null);
  const [error, setError] = useState<{ code: string; correlationId: string } | null>(null);
  const [, startTransition] = useTransition();

  if (itemId !== loadedId) {
    setLoadedId(itemId);
    setDetail(null);
    setError(null);
  }

  useEffect(() => {
    if (itemId === null) return;
    let cancelled = false;
    startTransition(async () => {
      const response = await getProviderVariantDetailAction({
        provider,
        providerVariantId: itemId,
      });
      if (cancelled) return;
      if (!response.ok) {
        setError({ code: response.error.code, correlationId: response.error.correlationId });
        return;
      }
      setDetail(response.data);
    });
    return () => {
      cancelled = true;
    };
  }, [provider, itemId]);

  const title = detail?.item.externalTitle ?? item?.externalTitle ?? "Detalle del producto";

  return (
    <AdminDrawer
      open={item !== null}
      title={title}
      onClose={onClose}
      testId="provider-variant-detail-drawer"
    >
      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-danger/40 px-3 py-2 text-sm text-danger"
        >
          {actionErrorMessage(error.code, error.correlationId)}
        </p>
      ) : detail ? (
        <ProviderVariantDetailContent detail={detail} credits={credits} />
      ) : (
        <p className="text-sm text-muted" role="status">
          Cargando detalle…
        </p>
      )}
    </AdminDrawer>
  );
}
