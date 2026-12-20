"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { useCallback, useId, useMemo, useState, useTransition } from "react";
import { toast } from "@/components/toast";
import { formatAccountDate } from "@/features/account/lib/format-account-date";
import { amountToCents, formatCents } from "@/lib/currency/money";
import { isStoreCurrency } from "@/lib/currency/store-currency";
import { defaultTitleForCode } from "@/lib/errors/codes";
import {
  listLatePaymentsAction,
  resolveLatePaymentAction,
} from "../actions/late-payments";
import type {
  LatePaymentQueueItemDTO,
  LatePaymentResolution,
} from "../application/late-payments";
import {
  ADMIN_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "../lib/admin-ui";
import { ConfigAlert } from "./admin-config-cards";
import { DataTable } from "./data-table";

type LatePaymentsPanelProps = {
  initial: { items: LatePaymentQueueItemDTO[]; nextCursor: string | null };
  count: number;
};

type ListError = { code: string; correlationId: string };

const RESOLUTION_OPTIONS: { value: LatePaymentResolution; label: string }[] = [
  { value: "fulfilled_manually", label: "Cumplido manualmente" },
  { value: "refunded_externally", label: "Reembolsado por fuera" },
  { value: "discarded", label: "Descartar" },
];

function formatDay(iso: string | null): string {
  if (!iso) return "Sin vencimiento";
  const day = iso.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? formatAccountDate(day) : iso;
}

function formatAmount(amount: string, currency: string): string {
  return isStoreCurrency(currency)
    ? formatCents(amountToCents(amount), currency)
    : `${currency} ${amount}`;
}

function errorLine(error: ListError): string {
  return `${error.code}: ${defaultTitleForCode(error.code)} · ref. ${error.correlationId}`;
}

function mergePages(
  prev: LatePaymentQueueItemDTO[],
  next: LatePaymentQueueItemDTO[],
): LatePaymentQueueItemDTO[] {
  const seen = new Set(prev.map((item) => item.id));
  return [...prev, ...next.filter((item) => !seen.has(item.id))];
}

/**
 * Cola "Pagos tardíos" (AC-LP-12..14): solo muestra datos allowlist y resuelve
 * el caso con una transición terminal. Nunca modifica montos, pedidos ni pagos:
 * la pantalla solo envía id, resolución y (en `discarded`) el motivo.
 */
export function AdminLatePaymentsPanel({
  initial,
  count: initialCount,
}: LatePaymentsPanelProps) {
  const titleId = useId();
  const reasonId = useId();
  const [items, setItems] = useState(initial.items);
  const [nextCursor, setNextCursor] = useState(initial.nextCursor);
  const [count, setCount] = useState(initialCount);
  const [target, setTarget] = useState<LatePaymentQueueItemDTO | null>(null);
  const [resolution, setResolution] =
    useState<LatePaymentResolution>("fulfilled_manually");
  const [reason, setReason] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [error, setError] = useState<ListError | null>(null);
  const [isPending, startTransition] = useTransition();

  const loadPage = useCallback(async (cursor?: string) => {
    const result = await listLatePaymentsAction(cursor ? { cursor } : {});
    if (!result.ok) {
      setError(result.error);
      setAnnouncement("No se pudo actualizar la lista de pagos tardíos.");
      return;
    }
    setError(null);
    setCount(result.data.total);
    setNextCursor(result.data.nextCursor);
    setItems((prev) =>
      cursor ? mergePages(prev, result.data.items) : result.data.items,
    );
  }, []);

  const openResolution = useCallback((item: LatePaymentQueueItemDTO) => {
    setError(null);
    setResolution("fulfilled_manually");
    setReason("");
    setTarget(item);
  }, []);

  const closeResolution = useCallback(() => {
    if (isPending) return;
    setTarget(null);
  }, [isPending]);

  const handleResolve = useCallback(() => {
    if (!target) return;
    const item = target;
    if (resolution === "discarded" && reason.trim().length === 0) {
      setError(null);
      setAnnouncement("El motivo de descarte es obligatorio.");
      return;
    }
    // El payload solo lleva id, resolución y motivo (cuando corresponde). Nunca montos.
    const payload =
      resolution === "discarded"
        ? { lateConfirmationId: item.id, resolution, reason: reason.trim() }
        : { lateConfirmationId: item.id, resolution };
    startTransition(async () => {
      const result = await resolveLatePaymentAction(payload);
      if (!result.ok) {
        setError(result.error);
        setAnnouncement("No se pudo resolver el pago tardío.");
        toast.error(`No se pudo resolver el pago tardío (${result.error.code})`);
        if (
          result.error.code === "LATE_PAYMENT_ALREADY_RESOLVED" ||
          result.error.code === "RESOURCE_NOT_FOUND"
        ) {
          setTarget(null);
          await loadPage();
        }
        return;
      }
      setTarget(null);
      const message = `Caso de pago tardío resuelto (pedido ${item.publicCode}).`;
      setAnnouncement(message);
      toast.success(message);
      setItems((prev) => prev.filter((row) => row.id !== item.id));
      await loadPage();
    });
  }, [target, resolution, reason, loadPage]);

  const handleMore = useCallback(() => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    startTransition(async () => {
      await loadPage(nextCursor);
      setLoadingMore(false);
    });
  }, [nextCursor, loadingMore, loadPage]);

  const columns = useMemo<ColumnDef<LatePaymentQueueItemDTO, unknown>[]>(
    () => [
      {
        id: "publicCode",
        accessorKey: "publicCode",
        header: "Pedido",
        meta: { card: "primary", label: "Pedido" },
        cell: ({ row }) => (
          <span className="font-medium tabular-nums">
            {row.original.publicCode}
          </span>
        ),
      },
      {
        id: "methodCode",
        accessorKey: "methodCode",
        header: "Método",
        meta: { card: "secondary", label: "Método" },
      },
      {
        id: "amounts",
        header: "Esperado / Recibido",
        meta: { card: "secondary", label: "Esperado / Recibido" },
        cell: ({ row }) => (
          <span className="tabular-nums">
            {formatAmount(row.original.amountExpected, row.original.currency)} /{" "}
            {formatAmount(row.original.amountReceived, row.original.currency)}
          </span>
        ),
      },
      {
        id: "orderStatus",
        accessorKey: "orderStatus",
        header: "Estado del pedido",
        meta: { card: "secondary", label: "Estado del pedido" },
      },
      {
        id: "reason",
        accessorKey: "reason",
        header: "Motivo",
        meta: { card: "secondary", label: "Motivo" },
      },
      {
        id: "correlationId",
        accessorKey: "correlationId",
        header: "Correlación",
        meta: { card: "secondary", label: "Correlación" },
        cell: ({ row }) => (
          <code className="text-xs">{row.original.correlationId}</code>
        ),
      },
      {
        id: "createdAt",
        accessorKey: "createdAt",
        header: "Creado",
        meta: { card: "secondary", label: "Creado" },
        cell: ({ row }) => (
          <span className="tabular-nums">
            {formatDay(row.original.createdAt)}
          </span>
        ),
      },
      {
        id: "actions",
        header: "Acciones",
        meta: { card: "hidden" },
        cell: ({ row }) => {
          const item = row.original;
          return (
            <button
              type="button"
              onClick={() => openResolution(item)}
              disabled={isPending}
              aria-label={`Resolver pago tardío del pedido ${item.publicCode}`}
              className={ADMIN_SECONDARY_CTA_CLASS}
            >
              Resolver
            </button>
          );
        },
      },
    ],
    [isPending, openResolution],
  );

  return (
    <section
      aria-labelledby={titleId}
      data-testid="admin-late-payments"
      className="space-y-4 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5"
    >
      <div className="space-y-1">
        <h2 id={titleId} className="text-xl font-semibold tracking-tight text-text">
          Pagos tardíos
        </h2>
        <p className="text-sm text-muted">
          Confirmaciones recibidas después de que el pedido dejó de ser pagable.
          Resolver el caso no modifica el pedido, el pago ni el stock.
        </p>
        <p className="text-sm text-muted" aria-live="polite">
          Casos abiertos: <span className="font-medium tabular-nums">{count}</span>
        </p>
      </div>

      {error ? (
        <ConfigAlert tone="error">{errorLine(error)}</ConfigAlert>
      ) : null}

      {announcement ? (
        <p role="status" className="text-sm text-muted">
          {announcement}
        </p>
      ) : null}

      <DataTable
        compact
        compactLimit={items.length}
        data={items}
        columns={columns}
        getRowId={(row) => row.id}
        empty={{
          title: "No hay pagos tardíos abiertos",
          body: "Cuando llegue una confirmación para un pedido no pagable, aparecerá acá para conciliación.",
        }}
        testId="admin-late-payments-table"
      />

      {nextCursor ? (
        <button
          type="button"
          onClick={handleMore}
          disabled={loadingMore}
          aria-label="Ver más pagos tardíos"
          className={ADMIN_CTA_CLASS}
        >
          {loadingMore ? "Cargando…" : "Ver más"}
        </button>
      ) : null}

      {target ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${titleId}-dialog`}
            className="w-full max-w-md space-y-4 rounded-xl bg-surface p-5 shadow-elevate-lg"
          >
            <h3 id={`${titleId}-dialog`} className="text-lg font-semibold text-text">
              Resolver pago tardío · {target.publicCode}
            </h3>
            <p className="text-sm text-muted">
              La resolución es terminal y solo concilia el caso.
            </p>

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-text">Resolución</legend>
              {RESOLUTION_OPTIONS.map((option) => (
                <label key={option.value} className="flex items-center gap-2 text-sm text-text">
                  <input
                    type="radio"
                    name="late-resolution"
                    value={option.value}
                    checked={resolution === option.value}
                    onChange={() => setResolution(option.value)}
                    disabled={isPending}
                  />
                  {option.label}
                </label>
              ))}
            </fieldset>

            {resolution === "discarded" ? (
              <div className="space-y-1">
                <label htmlFor={reasonId} className="text-sm font-medium text-text">
                  Motivo del descarte
                </label>
                <textarea
                  id={reasonId}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  maxLength={300}
                  rows={3}
                  disabled={isPending}
                  className={ADMIN_INPUT_CLASS}
                />
              </div>
            ) : null}

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={closeResolution}
                disabled={isPending}
                className={ADMIN_SECONDARY_CTA_CLASS}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleResolve}
                disabled={isPending}
                className={ADMIN_CTA_CLASS}
              >
                {isPending ? "Resolviendo…" : "Confirmar resolución"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
