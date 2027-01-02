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
import {
  ADMIN_CTA_CLASS,
  ADMIN_ICON_BTN_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_LINK_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import { ORDER_BUYER_TYPE_LABEL, ORDER_ORIGIN_LABEL } from "../lib/manual-order-labels";
import {
  paymentMethodLabel,
  paymentStatusLabel,
  paymentStatusTone,
  type PaymentStatusTone,
} from "../lib/order-display-labels";
import {
  DELIVERY_GROUP_LABEL,
  groupOrderItemsByOrigin,
} from "../lib/order-delivery-groups";
import { formatOrderAmount, formatOrderDay } from "../lib/order-format";
import type { OrdersSearchFilters } from "../lib/orders-search-params";
import { ConfigAlert } from "./admin-config-cards";
import { AdminOrderDrawer } from "./admin-order-drawer";
import { AdminManualOrderModal } from "./admin-manual-order-modal";
import { AdminOrderRefundModal } from "./admin-order-refund-modal";
import { AdminDeliveryActions, adminDeliveryStatusLabel } from "./admin-entregas-view";
import {
  canRefundItemFromModal,
  canRefundOrderToWallet,
  canRefundWholeOrderFromModal,
} from "../lib/order-refund-eligibility";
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

const DETAIL_TONE_CLASS: Record<PaymentStatusTone, string> = {
  success: "border-success/40 bg-success/10 text-success",
  warning: "border-warning/40 bg-warning/10 text-warning",
  danger: "border-danger/40 bg-danger/10 text-danger",
  muted: "border-surface bg-bg text-muted",
};

function detailItemStatusTone(item: OrderDetailDTO["items"][number]): PaymentStatusTone {
  if (item.refundStatus === "requested" || item.refundStatus === "approved") return "warning";
  if (item.refundStatus === "done" || item.fulfillmentStatus === "delivered") return "success";
  if (item.fulfillmentStatus === "failed") return "danger";
  if (
    item.fulfillmentStatus === "awaiting_manual" ||
    item.fulfillmentStatus === "pending" ||
    item.fulfillmentStatus === "reserved" ||
    item.fulfillmentStatus === "processing"
  ) {
    return "warning";
  }
  return "muted";
}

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
  initialOrderId = null,
}: {
  initial: OrderListDTO;
  initialFilters?: OrdersSearchFilters;
  /** Deep link (`?orderId=`) para abrir directo el detalle lateral. */
  initialOrderId?: string | null;
}) {
  const [data, setData] = useState<OrderListDTO>(initial);
  const [filters, setFilters] = useState<Filters>(() => toFilters(initialFilters));
  const [pending, setPending] = useState<Filters>(() => toFilters(initialFilters));
  const [selectedId, setSelectedId] = useState<string | null>(initialOrderId);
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
            <table className="w-full min-w-[560px] text-left text-sm">
              <caption className="sr-only">Pedidos con los filtros aplicados</caption>
              <thead className="border-b border-surface bg-bg/40 text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">Pedido</th>
                  <th scope="col" className="px-3 py-2 font-medium">Cliente</th>
                  <th scope="col" className="px-3 py-2 font-medium">Estado</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Total</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Acciones</th>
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
  const [detailOpen, setDetailOpen] = useState(false);
  return (
    <tr className="border-b border-surface/80 last:border-0 align-middle">
      <td className="px-3 py-3">
        <button type="button" onClick={onSelect} className="text-left font-medium text-action-text hover:underline">
          {row.publicCode}
        </button>
        <span className="mt-0.5 block text-xs tabular-nums text-muted">{formatOrderDay(row.createdAt)}</span>
      </td>
      <td className="max-w-[16rem] truncate px-3 py-3 text-text">{row.clientLabel || "Sin contacto"}</td>
      <td className="px-3 py-3"><OrderStatusBadge status={row.status} /></td>
      <td className="px-3 py-3 text-right tabular-nums text-text">{total}</td>
      <td className="px-3 py-3 text-right">
        <button
          type="button"
          onClick={() => setDetailOpen(true)}
          className="inline-flex min-h-9 items-center justify-center rounded-lg border border-surface bg-bg px-3 py-1.5 text-xs font-medium text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          Ver detalle
        </button>
        {detailOpen ? (
          <AdminOrderDeliveryModal
            orderId={row.id}
            publicCode={row.publicCode}
            clientLabel={row.clientLabel || "Sin contacto"}
            deliveryItems={row.deliveryItems}
            onClose={() => setDetailOpen(false)}
            onChanged={onChanged}
          />
        ) : null}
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
  const [refundItem, setRefundItem] = useState<{ id: string; title: string } | null>(null);
  const [refundWhole, setRefundWhole] = useState(false);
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
  const buyerType = detail?.order.buyerType ?? "";
  const orderStatus = detail?.order.status ?? "";
  const hasConfirmedPayment = detail?.payments.some((payment) => payment.status === "confirmed") ?? false;
  const isGuestOrder = detail?.order.buyerType === "guest";
  const refundContext = { buyerType, orderStatus, hasConfirmedPayment };
  const canWholeOrderRefund = detail
    ? canRefundWholeOrderFromModal({
        ...refundContext,
        items: detail.items.map((item) => ({
          fulfillmentStatus: item.fulfillmentStatus,
          fulfillmentType: item.fulfillmentType,
          refundStatus: item.refundStatus,
        })),
      })
    : false;
  const canWalletRefund = detail ? canRefundOrderToWallet(refundContext) : false;

  return (
    <div
      className="fixed inset-0 z-50 flex min-h-dvh items-center justify-center bg-bg/80 p-4 backdrop-blur-sm sm:p-6"
      data-testid="admin-order-delivery-modal"
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="mx-auto flex max-h-[calc(100dvh-2rem)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-surface bg-surface shadow-elevate-lg outline-none"
      >
        <header className="flex items-start justify-between gap-3 border-b border-surface bg-bg/40 px-5 py-4 sm:px-6 sm:py-5">
          <div className="min-w-0 flex-1 space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
              Pedido
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id={titleId}
                className="text-xl font-semibold tracking-tight text-text sm:text-2xl"
              >
                {publicCode}
              </h2>
              {detail ? <OrderStatusBadge status={detail.order.status} /> : null}
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted">
              {detail ? (
                <span className="rounded-md border border-surface bg-bg px-2 py-0.5 text-sm font-semibold tabular-nums text-text">
                  {formatOrderAmount(detail.order.total, detail.order.currency)}
                </span>
              ) : null}
              <span className="min-w-0 truncate text-sm">
                {detail?.order.clientEmail || clientLabel}
              </span>
              {detail ? <span>{formatOrderDay(detail.order.createdAt)}</span> : null}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className={ADMIN_ICON_BTN_CLASS}
          >
            <AdminCloseIcon />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          {error ? (
            <ConfigAlert tone="error">
              No se pudo cargar el detalle ({error.code} · ref. {error.correlationId}).
            </ConfigAlert>
          ) : null}

          {!detail && !error ? (
            <p className="py-10 text-center text-sm text-muted">Cargando detalle del pedido…</p>
          ) : null}

          {detail && grouped ? (
            <div className="space-y-6">
              {isGuestOrder ? (
                <ConfigAlert tone="warning">
                  Pedido de invitado: el reembolso se coordina por el medio original; no se acredita a
                  billetera desde acá.
                </ConfigAlert>
              ) : null}
              <section aria-label="Ítems del pedido" className="space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold text-text">Productos</h3>
                  <span className="text-xs tabular-nums text-muted">
                    {detail.items.length} ítem{detail.items.length === 1 ? "" : "s"}
                  </span>
                </div>
                {detail.items.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-surface px-4 py-4 text-sm text-muted">
                    Sin productos registrados.
                  </p>
                ) : null}
                {(["admin", "provider"] as const).map((group) => {
                  const items = grouped[group];
                  if (items.length === 0) return null;
                  return (
                    <div
                      key={group}
                      aria-label={`Ítems de ${DELIVERY_GROUP_LABEL[group]}`}
                      data-testid={`delivery-group-${group}`}
                      className="overflow-hidden rounded-xl border border-surface bg-bg/40"
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-surface px-4 py-2.5">
                        <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                          {DELIVERY_GROUP_LABEL[group]}
                        </h4>
                        <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted">
                          {items.length}
                        </span>
                      </div>
                      <ul className="divide-y divide-surface">
                        {items.map((item) => {
                          const operational = operationalById.get(item.id);
                          const tone = detailItemStatusTone(item);
                          const canRefundItem =
                            canWalletRefund &&
                            canRefundItemFromModal({
                              ...refundContext,
                              item: {
                                fulfillmentStatus: item.fulfillmentStatus,
                                fulfillmentType: item.fulfillmentType,
                                refundStatus: item.refundStatus,
                              },
                              hasOperationalWalletRefundAction: Boolean(operational?.canWalletRefund),
                            });
                          return (
                            <li key={item.id} className="space-y-3 px-4 py-3.5">
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0 space-y-1">
                                  <p className="text-sm font-medium leading-snug text-text">
                                    {item.productTitle}
                                  </p>
                                  <p className="text-xs text-muted">
                                    {item.variantName}
                                    {group === "provider" && item.provider
                                      ? ` · ${item.provider}`
                                      : ""}
                                  </p>
                                  <div className="pt-0.5">
                                    <span
                                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${DETAIL_TONE_CLASS[tone]}`}
                                    >
                                      {adminDeliveryStatusLabel(item)}
                                    </span>
                                  </div>
                                </div>
                                <div className="shrink-0 text-right">
                                  <p className="text-sm font-semibold tabular-nums text-text">
                                    {formatOrderAmount(item.lineTotal, detail.order.currency)}
                                  </p>
                                  <p className="mt-0.5 text-xs tabular-nums text-muted">
                                    {item.quantity} ×{" "}
                                    {formatOrderAmount(item.unitPrice, detail.order.currency)}
                                  </p>
                                </div>
                              </div>
                              {item.failureReason ? (
                                <p className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
                                  Motivo interno: {item.failureReason}
                                </p>
                              ) : null}
                              {operational ? (
                                <AdminDeliveryActions
                                  item={operational}
                                  orderCode={publicCode}
                                  clientLabel={clientLabel}
                                  onChanged={handleChanged}
                                />
                              ) : null}
                              {canRefundItem ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRefundItem({ id: item.id, title: item.productTitle })
                                  }
                                  className={ADMIN_LINK_CLASS}
                                >
                                  Reembolsar producto
                                </button>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })}
              </section>

              <section aria-label="Pagos del pedido" className="space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold text-text">Pagos</h3>
                  <span className="text-xs tabular-nums text-muted">
                    {detail.payments.length} pago{detail.payments.length === 1 ? "" : "s"}
                  </span>
                </div>
                {detail.payments.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-surface px-4 py-4 text-sm text-muted">
                    Sin pagos registrados.
                  </p>
                ) : (
                  <ul className="divide-y divide-surface overflow-hidden rounded-xl border border-surface bg-bg/40">
                    {detail.payments.map((payment) => {
                      const tone = paymentStatusTone(payment.status);
                      return (
                        <li
                          key={payment.id}
                          className="flex items-start justify-between gap-3 px-4 py-3"
                        >
                          <div className="min-w-0 space-y-1">
                            <p className="text-sm font-medium text-text">
                              {paymentMethodLabel(payment.methodCode)}
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${DETAIL_TONE_CLASS[tone]}`}
                              >
                                {paymentStatusLabel(payment.status)}
                              </span>
                              <span className="text-xs text-muted">
                                {formatOrderDay(payment.createdAt)}
                              </span>
                            </div>
                          </div>
                          <p className="shrink-0 text-sm font-semibold tabular-nums text-text">
                            {formatOrderAmount(payment.amountExpected, payment.currency)}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>
          ) : null}
        </div>

        <footer className="flex flex-col-reverse gap-2 border-t border-surface px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            {canWholeOrderRefund ? (
              <button
                type="button"
                onClick={() => setRefundWhole(true)}
                className={ADMIN_SECONDARY_CTA_CLASS}
              >
                Reembolsar pedido total
              </button>
            ) : null}
          </div>
          <button type="button" onClick={onClose} className={ADMIN_SECONDARY_CTA_CLASS}>
            Cerrar
          </button>
        </footer>
      </div>
      {detail && refundItem ? (
        <AdminOrderRefundModal
          open
          orderId={orderId}
          orderCode={publicCode}
          orderItemId={refundItem.id}
          productTitle={refundItem.title}
          onClose={() => setRefundItem(null)}
          onRefunded={handleChanged}
        />
      ) : null}
      {detail && refundWhole ? (
        <AdminOrderRefundModal
          open
          orderId={orderId}
          orderCode={publicCode}
          onClose={() => setRefundWhole(false)}
          onRefunded={handleChanged}
        />
      ) : null}
    </div>
  );
}
