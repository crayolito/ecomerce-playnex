import Link from "next/link";
import type { ProviderDetailView as View } from "../application/admin-provider-detail";
import type {
  ProviderPurchaseOrderRow,
  ProviderPurchaseProductRow,
} from "../data/provider-purchases";
import { ADMIN_SECONDARY_CTA_CLASS } from "@/features/admin";
import { formatDateTime } from "./admin-provider-card";

const ORDER_STATUS_LABEL: Record<string, string> = {
  paid: "Pagado",
  fulfilling: "En preparación",
  completed: "Completado",
  cancelled: "Cancelado",
  expired: "Expirado",
  pending_payment: "Pendiente de pago",
};

const PROVIDER_STATUS_LABEL: Record<string, string> = {
  pending: "Pendiente",
  processing: "Procesando",
  completed: "Completado",
  failed: "Falló",
  unknown: "Sin confirmar",
  requires_action: "Requiere acción",
};

function bolivianos(amount: string | null): string {
  if (amount === null) return "—";
  const value = Number(amount);
  if (!Number.isFinite(value)) return "—";
  return `Bs ${value.toLocaleString("es-BO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function isFailed(row: ProviderPurchaseOrderRow): boolean {
  return (
    row.providerStatus === "failed" ||
    row.providerStatus === "requires_action" ||
    row.fulfillmentStatus === "failed"
  );
}

function statusTone(row: ProviderPurchaseOrderRow): string {
  if (isFailed(row)) return "border-danger/40 bg-danger/10 text-danger";
  if (row.providerStatus === "completed") return "border-success/40 bg-success/10 text-success";
  return "border-warning/40 bg-warning/10 text-warning";
}

function orderHref(orderId: string): string {
  return `/admin/pedidos?orderId=${encodeURIComponent(orderId)}`;
}

function PageLink({
  href,
  disabled,
  children,
}: {
  href: string;
  disabled: boolean;
  children: string;
}) {
  if (disabled) {
    return (
      <span className={`${ADMIN_SECONDARY_CTA_CLASS} pointer-events-none opacity-40`} aria-disabled="true">
        {children}
      </span>
    );
  }
  return (
    <Link href={href} className={ADMIN_SECONDARY_CTA_CLASS}>
      {children}
    </Link>
  );
}

/**
 * S3 — historial de productos comprados a este proveedor: totales, resumen por
 * producto y detalle por pedido con enlace directo a `/admin/pedidos`.
 */
export function ProviderPurchasesPanel({ view }: { view: View }) {
  const { account, purchases } = view;
  const { totals, products, orders, itemsTotal, page, pageSize } = purchases;
  const pageCount = Math.max(1, Math.ceil(itemsTotal / pageSize));
  const baseHref = (nextPage: number): string => {
    const params = new URLSearchParams({ tab: "pedidos" });
    if (nextPage > 1) params.set("page", String(nextPage));
    return `/admin/proveedores/${encodeURIComponent(account.provider)}?${params.toString()}`;
  };

  return (
    <div className="flex flex-col gap-5" data-testid="provider-purchases-panel">
      <section className="rounded-xl border border-surface bg-bg p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-text">Productos comprados a {account.displayName}</h2>
            <p className="text-xs text-muted">
              Solo pedidos pagados, en preparación o completados de este proveedor. El ingreso se pasa a Bs con
              el FX congelado del pedido; el costo sale del encargo del proveedor (si falta, del costo congelado
              del ítem). Si falta un costo se muestra «—», nunca se inventa.
            </p>
          </div>
          <span className="rounded-full border border-surface px-3 py-1 text-xs text-muted">
            {page} de {pageCount}
          </span>
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-lg border border-surface bg-surface p-3">
            <dt className="text-xs text-muted">Productos</dt>
            <dd className="tabular-nums text-text" data-testid="purchase-total-products">
              {totals.products}
            </dd>
          </div>
          <div className="rounded-lg border border-surface bg-surface p-3">
            <dt className="text-xs text-muted">Unidades compradas</dt>
            <dd className="tabular-nums text-text" data-testid="purchase-total-quantity">
              {totals.quantity}
            </dd>
          </div>
          <div className="rounded-lg border border-surface bg-surface p-3">
            <dt className="text-xs text-muted">Ingreso total</dt>
            <dd className="tabular-nums text-text" data-testid="purchase-total-revenue">
              {bolivianos(totals.revenueBob)}
            </dd>
          </div>
          <div className="rounded-lg border border-surface bg-surface p-3">
            <dt className="text-xs text-muted">Costo proveedor</dt>
            <dd className="tabular-nums text-text" data-testid="purchase-total-cost">
              {bolivianos(totals.costBob)}
            </dd>
          </div>
          <div className="rounded-lg border border-surface bg-surface p-3">
            <dt className="text-xs text-muted">Ganancia neta</dt>
            <dd
              className={`tabular-nums ${
                totals.profitBob !== null && Number(totals.profitBob) < 0 ? "text-danger" : "text-success"
              }`}
              data-testid="purchase-total-profit"
            >
              {bolivianos(totals.profitBob)}
            </dd>
          </div>
          <div className="rounded-lg border border-surface bg-surface p-3">
            <dt className="text-xs text-muted">Pedidos / fallos</dt>
            <dd className="tabular-nums text-text" data-testid="purchase-total-orders">
              {totals.orders}
              {totals.failed > 0 ? (
                <span className="ml-1 text-danger">
                  · {totals.failed} {totals.failed === 1 ? "fallo" : "fallos"}
                </span>
              ) : null}
            </dd>
          </div>
        </dl>
      </section>

      <section className="space-y-3" aria-labelledby="provider-purchases-products-heading">
        <div className="space-y-1">
          <h3 id="provider-purchases-products-heading" className="text-base font-semibold text-text">
            Resumen por producto
          </h3>
          <p className="text-xs text-muted">
            Agrupado por producto y variante; máximo {products.length} de {totals.products} producto(s).
          </p>
        </div>
        {products.length === 0 ? (
          <p className="rounded-xl border border-surface bg-bg p-5 text-sm text-muted">
            Todavía no hay productos comprados a este proveedor.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl bg-surface shadow-elevate-sm">
            <table className="w-full min-w-[48rem] border-collapse text-sm" data-testid="provider-purchases-products-table">
              <caption className="sr-only">Productos comprados a {account.displayName}</caption>
              <thead className="border-b border-surface bg-bg/40 text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Producto</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Cantidad comprada</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Pedidos</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Ingreso total</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Costo proveedor</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Ganancia neta</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Fallos</th>
                </tr>
              </thead>
              <tbody>
                {products.map((row) => (
                  <PurchaseProductRow key={`${row.variantId}:${row.productTitle}:${row.variantName}`} row={row} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="provider-purchases-orders-heading">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="space-y-1">
            <h3 id="provider-purchases-orders-heading" className="text-base font-semibold text-text">
              Detalle de pedidos y fallos
            </h3>
            <p className="text-xs text-muted">
              {itemsTotal} ítem(s) comprado(s) · los fallos muestran el motivo y enlazan al pedido.
            </p>
          </div>
        </div>
        {orders.length === 0 ? (
          <p className="rounded-xl border border-surface bg-bg p-5 text-sm text-muted">
            Sin pedidos de este proveedor para mostrar.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl bg-surface shadow-elevate-sm">
            <table className="w-full min-w-[56rem] border-collapse text-sm" data-testid="provider-purchases-orders-table">
              <caption className="sr-only">Pedidos comprados a {account.displayName}</caption>
              <thead className="border-b border-surface bg-bg/40 text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Pedido</th>
                  <th scope="col" className="px-4 py-3 font-medium">Producto</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Cant.</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Ingreso</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Costo</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Ganancia</th>
                  <th scope="col" className="px-4 py-3 font-medium">Estado</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">Acción</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((row) => (
                  <tr key={row.providerOrderId} className="border-b border-surface/80 align-top last:border-0">
                    <td className="px-4 py-3">
                      <span className="block font-medium text-text">{row.orderPublicCode}</span>
                      <span className="block text-xs text-muted">{formatDateTime(row.providerCreatedAt)}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="block text-text">{row.productTitle}</span>
                      {row.variantName ? (
                        <span className="block text-xs text-muted">{row.variantName}</span>
                      ) : null}
                      {row.lastError ? (
                        <span className="mt-1 block text-xs text-danger" data-testid="purchase-failure-detail">
                          {row.lastError}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-text">{row.quantity}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-text">{bolivianos(row.revenueBob)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-text">{bolivianos(row.costBob)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-text">{bolivianos(row.profitBob)}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${statusTone(row)}`}>
                        {PROVIDER_STATUS_LABEL[row.providerStatus] ?? row.providerStatus}
                      </span>
                      <span className="mt-1 block text-xs text-muted">
                        {ORDER_STATUS_LABEL[row.orderStatus] ?? row.orderStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={orderHref(row.orderId)}
                        className="inline-flex min-h-9 items-center justify-center rounded-lg border border-surface bg-bg px-3 py-1.5 text-xs font-medium text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                      >
                        Ver pedido
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pageCount > 1 || page > 1 ? (
          <nav
            aria-label="Paginación de productos comprados"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface px-4 py-3 shadow-elevate-sm"
          >
            <p className="text-xs tabular-nums text-muted">
              Página {page} de {pageCount} · solo pedidos de este proveedor
            </p>
            <div className="flex items-center gap-2">
              <PageLink href={baseHref(page - 1)} disabled={page <= 1}>
                Anterior
              </PageLink>
              <PageLink href={baseHref(page + 1)} disabled={page >= pageCount}>
                Siguiente
              </PageLink>
            </div>
          </nav>
        ) : null}
      </section>
    </div>
  );
}

function PurchaseProductRow({ row }: { row: ProviderPurchaseProductRow }) {
  return (
    <tr className="border-b border-surface/80 align-top last:border-0">
      <td className="px-4 py-3">
        <span className="block font-medium text-text">{row.productTitle}</span>
        {row.variantName ? <span className="block text-xs text-muted">{row.variantName}</span> : null}
      </td>
      <td className="px-4 py-3 text-right tabular-nums text-text">{row.quantity}</td>
      <td className="px-4 py-3 text-right tabular-nums text-text">{row.orders}</td>
      <td className="px-4 py-3 text-right tabular-nums text-text">{bolivianos(row.revenueBob)}</td>
      <td className="px-4 py-3 text-right tabular-nums text-text">{bolivianos(row.costBob)}</td>
      <td className="px-4 py-3 text-right tabular-nums text-text">{bolivianos(row.profitBob)}</td>
      <td className="px-4 py-3 text-right">
        {row.failed > 0 ? (
          <span className="inline-flex rounded-full border border-danger/40 bg-danger/10 px-2 py-0.5 text-xs font-medium text-danger">
            {row.failed}
          </span>
        ) : (
          <span className="text-xs text-muted">—</span>
        )}
      </td>
    </tr>
  );
}
