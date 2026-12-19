"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useCallback, useId, useMemo, useState, useTransition } from "react";
import { AlertModal } from "@/components/alert-modal";
import { toast } from "@/components/toast";
import { formatAccountDate } from "@/features/account/lib/format-account-date";
import { StatusBadge } from "@/features/account/components/status-badge";
import { BadgeXIcon } from "@/features/account/components/status-badge-icons";
import { amountToCents, formatCents } from "@/lib/currency/money";
import { isStoreCurrency } from "@/lib/currency/store-currency";
import { defaultTitleForCode } from "@/lib/errors/codes";
import { confirmQrBobPaymentAction } from "../actions/confirm-qr-payment";
import { listPendingQrPaymentsAction } from "../actions/pending-qr";
import type { PendingQrPaymentDTO } from "../application/list-pending-qr-payments";
import { ADMIN_CTA_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";
import { ConfigAlert } from "./admin-config-cards";
import { DataTable } from "./data-table";

type PendingQrPanelProps = {
  initial: { items: PendingQrPaymentDTO[]; nextCursor: string | null };
  count: number;
};

type ListError = { code: string; correlationId: string };

/** `created_at::text` trae `YYYY-MM-DD hh:mm:ss+00`; se presenta el día UTC, igual que el dashboard. */
function formatDay(iso: string | null): string {
  if (!iso) return "Sin vencimiento";
  const day = iso.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? formatAccountDate(day) : iso;
}

/** Moneda explícita junto al importe; nunca convierte ni suma monedas. */
function formatAmount(amount: string, currency: string): string {
  return isStoreCurrency(currency) ? formatCents(amountToCents(amount), currency) : `${currency} ${amount}`;
}

/** Código + texto de catálogo + correlación; nunca stack, SQL ni internals. */
function errorLine(error: ListError): string {
  return `${error.code}: ${defaultTitleForCode(error.code)} · ref. ${error.correlationId}`;
}

/** "Ver más" agrega páginas del cursor sin duplicar filas que ya estaban en pantalla. */
function mergePages(prev: PendingQrPaymentDTO[], next: PendingQrPaymentDTO[]): PendingQrPaymentDTO[] {
  const seen = new Set(prev.map((item) => item.paymentId));
  return [...prev, ...next.filter((item) => !seen.has(item.paymentId))];
}

/**
 * AC-ORD-17 / design §10 — cola "Pagos por confirmar" en `/admin/configuracion/pagos`.
 * El monto sale del DTO (`amount_expected` de la DB); la pantalla nunca lo edita ni lo calcula.
 */
export function AdminPendingQrPanel({ initial, count: initialCount }: PendingQrPanelProps) {
  const titleId = useId();
  const [items, setItems] = useState(initial.items);
  const [nextCursor, setNextCursor] = useState(initial.nextCursor);
  const [count, setCount] = useState(initialCount);
  const [target, setTarget] = useState<PendingQrPaymentDTO | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [error, setError] = useState<ListError | null>(null);
  const [isPending, startTransition] = useTransition();

  /** `cursor` ausente ⇒ primera página: reemplaza la lista y refresca el badge. */
  const loadPage = useCallback(async (cursor?: string) => {
    const result = await listPendingQrPaymentsAction(cursor ? { cursor } : {});
    if (!result.ok) {
      setError(result.error);
      setAnnouncement("No se pudo actualizar la lista de pagos.");
      return;
    }
    setError(null);
    setCount(result.data.total);
    setNextCursor(result.data.nextCursor);
    setItems((prev) => (cursor ? mergePages(prev, result.data.items) : result.data.items));
  }, []);

  const handleConfirm = useCallback(() => {
    if (!target) return;
    const payment = target;
    setTarget(null);
    setBusyId(payment.paymentId);
    startTransition(async () => {
      const result = await confirmQrBobPaymentAction({ paymentId: payment.paymentId });
      if (!result.ok) {
        setError(result.error);
        setAnnouncement("No se pudo confirmar el pago.");
        toast.error(`No se pudo confirmar el pago (${result.error.code})`);
        setBusyId(null);
        return;
      }
      const message =
        result.data.outcome === "late_confirmed"
          ? `Pago tardío registrado para conciliación (pedido ${payment.publicCode}).`
          : result.data.alreadyConfirmed
            ? "El pago ya estaba confirmado."
            : `Pago confirmado para el pedido ${payment.publicCode}.`;
      setAnnouncement(message);
      toast.success(message);
      await loadPage();
      setBusyId(null);
    });
  }, [target, loadPage]);

  const handleMore = useCallback(() => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    startTransition(async () => {
      await loadPage(nextCursor);
      setLoadingMore(false);
    });
  }, [nextCursor, loadingMore, loadPage]);

  const columns = useMemo<ColumnDef<PendingQrPaymentDTO, unknown>[]>(
    () => [
      {
        id: "publicCode",
        accessorKey: "publicCode",
        header: "Pedido",
        meta: { card: "primary", label: "Pedido" },
        cell: ({ row }) => <span className="font-medium tabular-nums">{row.original.publicCode}</span>,
      },
      {
        id: "amountExpected",
        accessorKey: "amountExpected",
        header: "Monto",
        meta: { card: "secondary", label: "Monto" },
        cell: ({ row }) => (
          <span className="tabular-nums">{formatAmount(row.original.amountExpected, row.original.currency)}</span>
        ),
      },
      {
        id: "createdAt",
        accessorKey: "createdAt",
        header: "Creado",
        meta: { card: "secondary", label: "Creado" },
        cell: ({ row }) => <span className="tabular-nums">{formatDay(row.original.createdAt)}</span>,
      },
      {
        id: "expiresAt",
        accessorKey: "expiresAt",
        header: "Vence",
        meta: { card: "secondary", label: "Vence" },
        cell: ({ row }) =>
          row.original.isExpired ? (
            <StatusBadge label="Vencido" tone="danger" icon={<BadgeXIcon />} />
          ) : (
            <span className="tabular-nums">{formatDay(row.original.expiresAt)}</span>
          ),
      },
      {
        id: "accion",
        header: "Acción",
        meta: { card: "secondary", label: "Acción" },
        cell: ({ row }) => {
          const item = row.original;
          const disabled = isPending || busyId === item.paymentId;
          return (
            <div className="flex flex-col items-start gap-1">
              <button
                type="button"
                onClick={() => setTarget(item)}
                disabled={disabled}
                aria-label={`Confirmar pago del pedido ${item.publicCode}`}
                className={ADMIN_SECONDARY_CTA_CLASS}
              >
                {busyId === item.paymentId ? "Confirmando…" : "Confirmar pago"}
              </button>
              {item.isExpired ? (
                <span className="text-xs text-muted">Vencido: se registrará como pago tardío para conciliación.</span>
              ) : null}
            </div>
          );
        },
      },
    ],
    [busyId, isPending],
  );

  return (
    <section
      data-testid="admin-pending-qr"
      aria-labelledby={titleId}
      aria-busy={isPending || loadingMore}
      className="space-y-4 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <h2 id={titleId} className="text-xl font-semibold tracking-tight text-text">
          Pagos por confirmar
        </h2>
        <span
          aria-label={`${count} pagos pendientes`}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-surface bg-bg px-3 text-sm text-text"
        >
          <span className="font-semibold tabular-nums">{count}</span>
          <span className="text-muted">{count === 1 ? "pendiente" : "pendientes"}</span>
        </span>
      </header>

      <p aria-live="polite" role="status" className="text-sm text-text">
        {announcement}
      </p>

      {error ? <ConfigAlert tone="error">No se pudo actualizar la lista ({errorLine(error)}).</ConfigAlert> : null}

      <DataTable
        compact
        compactLimit={items.length}
        data={items}
        columns={columns}
        getRowId={(row) => row.paymentId}
        empty={{
          title: "No hay pagos QR pendientes",
          body: "Cuando un cliente inicie un pago QR BOB, aparecerá acá para confirmarlo.",
        }}
        testId="admin-pending-qr-table"
      />

      {nextCursor ? (
        <button
          type="button"
          onClick={handleMore}
          disabled={loadingMore}
          aria-label="Ver más pagos pendientes"
          className={ADMIN_CTA_CLASS}
        >
          {loadingMore ? "Cargando…" : "Ver más"}
        </button>
      ) : null}

      <AlertModal
        open={target !== null}
        title="Confirmar pago QR"
        description={
          target
            ? `Vas a confirmar el pago del pedido ${target.publicCode} por ${formatAmount(target.amountExpected, target.currency)}. Si el pedido sigue siendo pagable se marca como pagado y dispara la entrega; si ya venció o no es pagable, el pago queda en “Pagos tardíos” para conciliación.`
            : ""
        }
        confirmLabel="Confirmar pago"
        cancelLabel="Cancelar"
        onConfirm={handleConfirm}
        onCancel={() => setTarget(null)}
      />
    </section>
  );
}
