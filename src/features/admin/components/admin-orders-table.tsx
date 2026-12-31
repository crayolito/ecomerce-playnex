"use client";

import { useCallback, useEffect, useId, useRef, useState, useTransition } from "react";
import { getOrderAction, listOrdersAction } from "../actions/orders";
import type { OrderDetailDTO } from "../application/get-order";
import type {
  OrderBuyerType,
  OrderDeliveryFilter,
  OrderListDTO,
  OrderOrigin,
  OrderRowDTO,
  OrderStatus,
} from "../application/list-orders";
import { ADMIN_CTA_CLASS, ADMIN_INPUT_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";
import { ORDER_BUYER_TYPE_LABEL, ORDER_ORIGIN_LABEL } from "../lib/manual-order-labels";
import {
  DELIVERY_GROUP_LABEL,
  groupOrderItemsByOrigin,
} from "../lib/order-delivery-groups";
import { formatOrderAmount, formatOrderDay } from "../lib/order-format";
import type { OrdersSearchFilters } from "../lib/orders-search-params";
import { ConfigAlert } from "./admin-config-cards";
import { AdminOrderDrawer } from "./admin-order-drawer";
import { AdminManualOrderModal } from "./admin-manual-order-modal";
import { AdminDeliveryActions, adminDeliveryStatusLabel } from "./admin-entregas-view";
import { OrderStatusBadge } from "./admin-estado-badge";
import { AdminCloseIcon } from "./admin-nav-icons";

const STATUS_OPTIONS: { value: OrderStatus; label: string }[] = [
  { value: "pending_payment", label: "Pendiente de pago" },
  { value: "paid", label: "Pagado" },
  { value: "fulfilling", label: "En preparación" },
  { value: "completed", label: "Completado" },
  { value: "expired", label: "Expirado" },
  { value: "cancelled", label: "Cancelado" },
];

const PROVIDER_OPTIONS = [
  { value: "centralone", label: "Central One" },
  { value: "hexz", label: "Hexz Recargas" },
  { value: "zonamovie", label: "Zonamovie" },
] as const;

type Filters = {
  status: OrderStatus | "";
  delivery: OrderDeliveryFilter | "";
  currency: "" | "BOB" | "USD";
  needsAttention: boolean;
  email: string;
  buyerType: "" | OrderBuyerType;
  origin: "" | OrderOrigin;
  provider: "" | (typeof PROVIDER_OPTIONS)[number]["value"];
  productId: string;
};

const EMPTY_FILTERS: Filters = {
  status: "",
  delivery: "",
  currency: "",
  needsAttention: false,
  email: "",
  buyerType: "",
  origin: "",
  provider: "",
  productId: "",
};

function toFilters(initial?: OrdersSearchFilters): Filters {
  return {
    status: initial?.status ?? "",
    delivery: initial?.delivery ?? "",
    currency: initial?.currency ?? "",
    needsAttention: initial?.needsAttention ?? false,
    email: initial?.email ?? "",
    buyerType: initial?.buyerType ?? "",
    origin: initial?.origin ?? "",
    provider:
      PROVIDER_OPTIONS.find((option) => option.value === initial?.provider)?.value ?? "",
    productId: initial?.productId ?? "",
  };
}

function buildInput(filters: Filters, cursor: string | null) {
  return {
    status: filters.status === "" ? undefined : filters.status,
    delivery: filters.delivery === "" ? undefined : filters.delivery,
    currency: filters.currency === "" ? undefined : filters.currency,
    needsAttention: filters.needsAttention ? true : undefined,
    email: filters.email.trim() === "" ? undefined : filters.email.trim(),
    buyerType: filters.buyerType === "" ? undefined : filters.buyerType,
    origin: filters.origin === "" ? undefined : filters.origin,
    provider: filters.provider === "" ? undefined : filters.provider,
    productId: filters.productId.trim() === "" ? undefined : filters.productId.trim(),
    cursor: cursor ?? undefined,
    limit: 20 as const,
  };
}

/**
 * AC-ORD-1/3/17 — listado real con filtros por estado/moneda/atención/cliente/
 * comprador/origen/proveedor/producto, paginación keyset y detalle lateral.
 * Los datos filtrados los decide el servidor; el cliente solo refleja el DTO allowlisted.
 */
export function AdminOrdersTable({
  initial,
  initialFilters,
}: {
  initial: OrderListDTO;
  initialFilters?: OrdersSearchFilters;
}) {
  const [data, setData] = useState<OrderListDTO>(initial);
  const [filters, setFilters] = useState<Filters>(() => toFilters(initialFilters));
  const [pending, setPending] = useState<Filters>(() => toFilters(initialFilters));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [error, setError] = useState<{ code: string; correlationId: string } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [isPending, startTransition] = useTransition();
  const announcementRef = useRef<HTMLParagraphElement>(null);
  const liveId = useId();

  const load = useCallback(
    (nextFilters: Filters, cursor: string | null) => {
      startTransition(async () => {
        const result = await listOrdersAction(buildInput(nextFilters, cursor));
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setError(null);
        setData(result.data);
      });
    },
    [],
  );

  const handleSubmit = useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      setFilters(pending);
      load(pending, null);
    },
    [load, pending],
  );

  const handleClear = useCallback(() => {
    setPending(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
    load(EMPTY_FILTERS, null);
  }, [load]);

  const handleNextPage = useCallback(() => {
    if (data.nextCursor) load(filters, data.nextCursor);
  }, [data.nextCursor, filters, load]);

  /** Tras despejar la atención, vuelve a la primera página con los filtros vigentes. */
  const handleAttentionCleared = useCallback(
    (message: string) => {
      setAnnouncement(message);
      load(filters, null);
    },
    [filters, load],
  );

  /** Tras una entrega/reintento/liberación, recarga con los filtros vigentes. */
  const handleDeliveryChanged = useCallback(() => {
    load(filters, null);
  }, [filters, load]);

  useEffect(() => {
    if (announcement === "") return;
    const timer = window.setTimeout(() => setAnnouncement(""), 3000);
    return () => window.clearTimeout(timer);
  }, [announcement]);

  const hasRows = data.items.length > 0;

  return (
    <section aria-labelledby={liveId} className="space-y-4 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id={liveId} className="text-xl font-semibold tracking-tight text-text">Todos los pedidos</h2>
          <p className="text-sm text-muted tabular-nums">{data.total} pedido(s) con estos filtros</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setManualOpen(true)}
            className={ADMIN_CTA_CLASS}
          >
            Nuevo pedido manual
          </button>
          <button
            type="button"
            onClick={handleClear}
            className={ADMIN_SECONDARY_CTA_CLASS}
            disabled={isPending}
          >
            Limpiar filtros
          </button>
        </div>
      </div>

      {error ? (
        <ConfigAlert tone="error">
          No se pudo cargar el listado ({error.code} · ref. {error.correlationId}). Reintentá con “Limpiar filtros”.
        </ConfigAlert>
      ) : null}

      <p ref={announcementRef} role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Filtros de pedidos">
        <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
          Estado
          <select
            value={pending.status}
            onChange={(event) => setPending({ ...pending, status: event.target.value as Filters["status"] })}
            className={ADMIN_INPUT_CLASS}
          >
            <option value="">Todos</option>
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
          Entrega
          <select
            value={pending.delivery}
            onChange={(event) => setPending({ ...pending, delivery: event.target.value as Filters["delivery"] })}
            className={ADMIN_INPUT_CLASS}
          >
            <option value="">Todas</option>
            <option value="manual_pending">Pendiente de entrega manual</option>
            <option value="failed">Entrega fallida</option>
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
          Moneda
          <select
            value={pending.currency}
            onChange={(event) => setPending({ ...pending, currency: event.target.value as Filters["currency"] })}
            className={ADMIN_INPUT_CLASS}
          >
            <option value="">Todas</option>
            <option value="BOB">BOB</option>
            <option value="USD">USD</option>
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
          Comprador
          <select
            value={pending.buyerType}
            onChange={(event) => setPending({ ...pending, buyerType: event.target.value as Filters["buyerType"] })}
            className={ADMIN_INPUT_CLASS}
          >
            <option value="">Todos</option>
            <option value="guest">{ORDER_BUYER_TYPE_LABEL.guest}</option>
            <option value="customer">{ORDER_BUYER_TYPE_LABEL.customer}</option>
            <option value="reseller">{ORDER_BUYER_TYPE_LABEL.reseller}</option>
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
          Origen
          <select
            value={pending.origin}
            onChange={(event) => setPending({ ...pending, origin: event.target.value as Filters["origin"] })}
            className={ADMIN_INPUT_CLASS}
          >
            <option value="">Todos</option>
            <option value="storefront">{ORDER_ORIGIN_LABEL.storefront}</option>
            <option value="admin">{ORDER_ORIGIN_LABEL.admin}</option>
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
          Proveedor
          <select
            value={pending.provider}
            onChange={(event) => setPending({ ...pending, provider: event.target.value as Filters["provider"] })}
            className={ADMIN_INPUT_CLASS}
          >
            <option value="">Todos</option>
            {PROVIDER_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
          Producto o variante (UUID)
          <input
            value={pending.productId}
            onChange={(event) => setPending({ ...pending, productId: event.target.value })}
            maxLength={36}
            placeholder="00000000-0000-0000-0000-000000000000"
            className={ADMIN_INPUT_CLASS}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
          Cliente (email)
          <input
            value={pending.email}
            onChange={(event) => setPending({ ...pending, email: event.target.value })}
            maxLength={254}
            inputMode="email"
            placeholder="buscar@ejemplo.test"
            className={ADMIN_INPUT_CLASS}
          />
        </label>
        <label className="flex min-h-11 items-center gap-2 self-end text-sm text-text">
          <input
            type="checkbox"
            checked={pending.needsAttention}
            onChange={(event) => setPending({ ...pending, needsAttention: event.target.checked })}
            className="size-5 accent-action"
          />
          Solo con atención
        </label>
        <div className="sm:col-span-2 lg:col-span-4">
          <button type="submit" disabled={isPending} className={ADMIN_CTA_CLASS}>
            {isPending ? "Filtrando…" : "Aplicar filtros"}
          </button>
        </div>
      </form>

      {hasRows ? (
        <>
          <div className="overflow-x-auto rounded-xl border border-surface">
            <table className="w-full min-w-[760px] text-left text-sm">
              <caption className="sr-only">Pedidos con los filtros aplicados</caption>
              <thead className="border-b border-surface bg-bg/40 text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">Pedido</th>
                  <th scope="col" className="px-3 py-2 font-medium">Cliente</th>
                  <th scope="col" className="px-3 py-2 font-medium">Comprador</th>
                  <th scope="col" className="px-3 py-2 font-medium">Origen</th>
                  <th scope="col" className="px-3 py-2 font-medium">Estado</th>
                  <th scope="col" className="px-3 py-2 font-medium">Entrega</th>
                  <th scope="col" className="px-3 py-2 font-medium">Total</th>
                  <th scope="col" className="px-3 py-2 font-medium">Fecha</th>
                  <th scope="col" className="px-3 py-2 font-medium">Atención</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((row) => (
                  <OrderRow
                    key={row.id}
                    row={row}
                    onSelect={() => setSelectedId(row.id)}
                    onChanged={handleDeliveryChanged}
                  />
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleNextPage}
              disabled={data.nextCursor === null || isPending}
              className={ADMIN_SECONDARY_CTA_CLASS}
            >
              Ver siguientes
            </button>
          </div>
        </>
      ) : (
        <p className="rounded-lg border border-surface bg-bg px-3 py-6 text-center text-sm text-muted">
          No hay pedidos con estos filtros.
        </p>
      )}

      <AdminOrderDrawer
        orderId={selectedId}
        onClose={() => setSelectedId(null)}
        onAttentionCleared={handleAttentionCleared}
        onOrderChanged={handleDeliveryChanged}
      />
      <AdminManualOrderModal
        open={manualOpen}
        onClose={() => setManualOpen(false)}
        onCreated={(message) => {
          setAnnouncement(message);
          setManualOpen(false);
          load(filters, null);
        }}
      />
    </section>
  );
}

function OrderRow({
  row,
  onSelect,
  onChanged,
}: {
  row: OrderRowDTO;
  onSelect: () => void;
  onChanged: () => void;
}) {
  const total = formatOrderAmount(row.total, row.currency);
  const [deliveryOpen, setDeliveryOpen] = useState(false);
  return (
    <tr className="border-b border-surface/80 last:border-0 align-top">
      <td className="px-3 py-2.5">
        <button type="button" onClick={onSelect} className="text-left font-medium text-action-text hover:underline">
          {row.publicCode}
        </button>
      </td>
      <td className="px-3 py-2.5 text-text">{row.clientLabel || "Sin contacto"}</td>
      <td className="px-3 py-2.5 text-text">{ORDER_BUYER_TYPE_LABEL[row.buyerType] ?? row.buyerType}</td>
      <td className="px-3 py-2.5">
        <span
          className={
            row.origin === "admin"
              ? "inline-flex items-center rounded-full bg-action/15 px-2.5 py-1 text-xs font-medium text-action-text"
              : "inline-flex items-center rounded-full bg-bg px-2.5 py-1 text-xs font-medium text-muted"
          }
        >
          {ORDER_ORIGIN_LABEL[row.origin] ?? row.origin}
        </span>
      </td>
      <td className="px-3 py-2.5"><OrderStatusBadge status={row.status} /></td>
      <td className="px-3 py-2.5">
        {row.deliveryItems.length === 0 ? (
          <span className="text-xs text-muted">—</span>
        ) : (
          <div className="flex flex-col items-start gap-1.5">
            <span className="text-xs text-muted tabular-nums">
              {row.deliveryItems.length === 1
                ? "1 ítem operativo"
                : `${row.deliveryItems.length} ítems operativos`}
            </span>
            <button
              type="button"
              onClick={() => setDeliveryOpen(true)}
              className={ADMIN_SECONDARY_CTA_CLASS}
            >
              Ver / Entregar
            </button>
            {deliveryOpen ? (
              <AdminOrderDeliveryModal
                orderId={row.id}
                publicCode={row.publicCode}
                clientLabel={row.clientLabel || "Sin contacto"}
                deliveryItems={row.deliveryItems}
                onClose={() => setDeliveryOpen(false)}
                onChanged={onChanged}
              />
            ) : null}
          </div>
        )}
      </td>
      <td className="px-3 py-2.5 tabular-nums text-text">{total}</td>
      <td className="px-3 py-2.5 tabular-nums text-muted">{formatOrderDay(row.createdAt)}</td>
      <td className="px-3 py-2.5">
        {row.needsAttention ? (
          <span className="inline-flex items-center rounded-full bg-warning/15 px-2.5 py-1 text-xs font-medium text-warning">
            Requiere revisión
          </span>
        ) : (
          <span className="text-xs text-muted">—</span>
        )}
      </td>
    </tr>
  );
}

function AdminOrderDeliveryModal({
  orderId,
  publicCode,
  clientLabel,
  deliveryItems,
  onClose,
  onChanged,
}: {
  orderId: string;
  publicCode: string;
  clientLabel: string;
  deliveryItems: OrderRowDTO["deliveryItems"];
  onClose: () => void;
  onChanged: () => void;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [detail, setDetail] = useState<OrderDetailDTO | null>(null);
  const [error, setError] = useState<{ code: string; correlationId: string } | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [, startTransition] = useTransition();

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus();
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    startTransition(async () => {
      const result = await getOrderAction({ orderId });
      if (cancelled) return;
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setError(null);
      setDetail(result.data);
    });
    return () => {
      cancelled = true;
    };
  }, [orderId, refreshTick]);

  const handleChanged = () => {
    setRefreshTick((value) => value + 1);
    onChanged();
  };

  const grouped = detail ? groupOrderItemsByOrigin(detail.items) : null;
  const operationalById = new Map(deliveryItems.map((item) => [item.id, item]));

  return (
    <div
      className="fixed inset-0 z-50 flex min-h-dvh items-center justify-center bg-bg/80 p-4 sm:p-6"
      data-testid="admin-order-delivery-modal"
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="mx-auto flex max-h-[calc(100dvh-2rem)] w-full max-w-2xl flex-col rounded-2xl border border-surface bg-surface p-5 shadow-elevate-lg outline-none sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2 id={titleId} className="text-lg font-semibold text-text">
              Entrega del pedido {publicCode}
            </h2>
            <p className="text-sm text-muted">{detail?.order.clientEmail || clientLabel}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-muted"
          >
            <AdminCloseIcon />
          </button>
        </div>

        <div className="mt-4 min-h-0 flex-1 overflow-y-auto pr-1">
          {error ? (
            <ConfigAlert tone="error">
              No se pudo cargar el detalle ({error.code} · ref. {error.correlationId}).
            </ConfigAlert>
          ) : null}

          {!detail && !error ? (
            <p className="py-6 text-center text-sm text-muted">Cargando detalle del pedido…</p>
          ) : null}

          {detail && grouped ? (
            <div className="space-y-5">
              <dl className="grid gap-3 rounded-lg border border-surface bg-bg px-3 py-3 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted">Estado</dt>
                  <dd className="mt-1">
                    <OrderStatusBadge status={detail.order.status} />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted">Total</dt>
                  <dd className="mt-1 tabular-nums text-text">
                    {formatOrderAmount(detail.order.total, detail.order.currency)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted">Cliente</dt>
                  <dd className="mt-1 truncate text-text">
                    {detail.order.clientEmail || "Sin contacto"}
                  </dd>
                </div>
              </dl>

              <section aria-label="Pagos del pedido" className="space-y-2">
                <h3 className="text-xs font-medium uppercase tracking-wide text-muted">Pagos</h3>
                {detail.payments.length === 0 ? (
                  <p className="text-sm text-muted">Sin pagos registrados.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {detail.payments.map((payment) => (
                      <li
                        key={payment.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-surface bg-bg px-3 py-2 text-sm"
                      >
                        <span className="text-text">
                          {payment.methodCode} · {payment.status}
                        </span>
                        <span className="tabular-nums text-text">
                          {formatOrderAmount(payment.amountExpected, payment.currency)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {(["admin", "provider"] as const).map((group) => {
                const items = grouped[group];
                if (items.length === 0) return null;
                return (
                  <section
                    key={group}
                    aria-label={`Ítems de ${DELIVERY_GROUP_LABEL[group]}`}
                    data-testid={`delivery-group-${group}`}
                    className="space-y-2"
                  >
                    <h3 className="text-xs font-medium uppercase tracking-wide text-muted">
                      {DELIVERY_GROUP_LABEL[group]} · {items.length}
                    </h3>
                    <ul className="space-y-2">
                      {items.map((item) => {
                        const operational = operationalById.get(item.id);
                        return (
                          <li
                            key={item.id}
                            className="space-y-2 rounded-lg border border-surface bg-bg px-3 py-2.5"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-text">
                                  {item.productTitle} · {item.variantName}
                                </p>
                                <p className="text-xs text-muted tabular-nums">
                                  {item.quantity} ×{" "}
                                  {formatOrderAmount(item.unitPrice, detail.order.currency)} ={" "}
                                  {formatOrderAmount(item.lineTotal, detail.order.currency)}
                                </p>
                                <p className="text-xs text-muted">
                                  {adminDeliveryStatusLabel(item)}
                                  {group === "provider" && item.provider
                                    ? ` · ${item.provider}`
                                    : ""}
                                </p>
                                {item.failureReason ? (
                                  <p className="text-xs text-danger">
                                    Motivo interno: {item.failureReason}
                                  </p>
                                ) : null}
                              </div>
                            </div>
                            {operational ? (
                              <AdminDeliveryActions
                                item={operational}
                                orderCode={publicCode}
                                clientLabel={clientLabel}
                                onChanged={handleChanged}
                              />
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </div>
          ) : null}
        </div>

        <div className="mt-4 flex justify-end border-t border-surface pt-4">
          <button type="button" onClick={onClose} className={ADMIN_SECONDARY_CTA_CLASS}>
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
