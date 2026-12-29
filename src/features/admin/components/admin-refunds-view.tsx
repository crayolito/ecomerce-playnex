"use client";

import { formatRefundAmount } from "@/lib/currency/wallet-money";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, useTransition } from "react";
import { toast } from "@/components/toast";
import { adminMarkRefundDoneAction, approveRefundToOriginalMethodAction, approveRefundToWalletAction, rejectRefundAction } from "../actions/refund-decision";
import { listRefundQueueAction } from "../actions/refund-queue";
import type { RefundQueueDTO, RefundQueueRowDTO } from "../application/list-refund-queue";
import { ADMIN_CTA_CLASS, ADMIN_INPUT_CLASS, ADMIN_LINK_CLASS, ADMIN_PAGE_CLASS, ADMIN_SECONDARY_CTA_CLASS } from "../lib/admin-ui";
import { formatOrderDay } from "../lib/order-format";
import { ConfigAlert } from "./admin-config-cards";
import { AdminRefundDecisionModal, type RefundDecisionKind } from "./admin-refund-decision-modal";

type Filters = { destination: "" | "wallet" | "original_method"; search: string };

const EMPTY_FILTERS: Filters = { destination: "", search: "" };

function buildInput(filters: Filters, status: "requested" | "approved") {
  return {
    status,
    destination: filters.destination === "" ? undefined : filters.destination,
    search: filters.search.trim() === "" ? undefined : filters.search.trim(),
    limit: 50 as const,
  };
}

/** AC-ORD-7/8/9/9b/10/16: cola de decisión por ítem + devoluciones a coordinar. */
export function AdminRefundsView({
  initialRequested,
  initialApproved,
}: {
  initialRequested: RefundQueueDTO;
  initialApproved: RefundQueueDTO;
}) {
  const [requested, setRequested] = useState<RefundQueueDTO>(initialRequested);
  const [approved, setApproved] = useState<RefundQueueDTO>(initialApproved);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [draft, setDraft] = useState<Filters>(EMPTY_FILTERS);
  const [selection, setSelection] = useState<{ kind: RefundDecisionKind; row: RefundQueueRowDTO } | null>(null);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [error, setError] = useState<{ code: string; correlationId: string } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [isPending, startTransition] = useTransition();
  const announcementRef = useRef<HTMLParagraphElement>(null);
  const titleId = useId();

  const load = useCallback((next: Filters) => {
    startTransition(async () => {
      const [pendingRows, approvedRows] = await Promise.all([
        listRefundQueueAction(buildInput(next, "requested")),
        listRefundQueueAction(buildInput(next, "approved")),
      ]);
      if (!pendingRows.ok) return setError(pendingRows.error);
      if (!approvedRows.ok) return setError(approvedRows.error);
      setError(null);
      setRequested(pendingRows.data);
      setApproved(approvedRows.data);
    });
  }, []);

  const apply = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFilters(draft);
    load(draft);
  };

  const clear = () => {
    setDraft(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
    load(EMPTY_FILTERS);
  };

  useEffect(() => {
    if (announcement === "") return;
    const timer = window.setTimeout(() => setAnnouncement(""), 3000);
    return () => window.clearTimeout(timer);
  }, [announcement]);

  /** Página siguiente de una sección: el cursor lo decide el servidor. */
  const loadMore = (status: "requested" | "approved") => {
    const page = status === "requested" ? requested : approved;
    if (!page.nextCursor) return;
    startTransition(async () => {
      const result = await listRefundQueueAction({ ...buildInput(filters, status), cursor: page.nextCursor ?? undefined });
      if (!result.ok) return setError(result.error);
      setError(null);
      const merged = { items: [...page.items, ...result.data.items], nextCursor: result.data.nextCursor, total: result.data.total };
      if (status === "requested") setRequested(merged);
      else setApproved(merged);
    });
  };

  const open = (kind: RefundDecisionKind, row: RefundQueueRowDTO) => {
    setModalError(null);
    setSelection({ kind, row });
  };

  const confirm = async ({ externalRef, reason }: { externalRef: string; reason: string }) => {
    if (!selection) return;
    const { kind, row } = selection;
    setSaving(true);
    setModalError(null);
    const refundId = row.refundId;
    const result =
      kind === "wallet"
        ? await approveRefundToWalletAction({ refundId })
        : kind === "coordinate"
          ? await approveRefundToOriginalMethodAction({ refundId, externalRef: externalRef === "" ? undefined : externalRef })
          : kind === "done"
            ? await adminMarkRefundDoneAction({ refundId, externalRef })
            : await rejectRefundAction({ refundId, reason });
    setSaving(false);
    if (!result.ok) {
      setModalError(`${result.error.code} · ref. ${result.error.correlationId}`);
      return;
    }
    const messages: Record<RefundDecisionKind, string> = {
      wallet: "Saldo acreditado",
      coordinate: "Devolución coordinada",
      done: "Marcada como devuelta",
      reject: "Solicitud rechazada",
    };
    const message = `${messages[kind]}: ${row.orderCode}.`;
    setAnnouncement(message);
    toast.success(message);
    setSelection(null);
    load(filters);
  };

  return (
    <main data-testid="admin-reembolsos" className={ADMIN_PAGE_CLASS}>
      <header className="space-y-1">
        <h1 id={titleId} className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">Reembolsos</h1>
        <p className="text-sm leading-relaxed text-muted">
          Una fila por solicitud de ítem, en orden de llegada. El monto es el prorrateo de la línea ya fijado por Pagos.
        </p>
        <Link href="/admin/pedidos" className={ADMIN_LINK_CLASS}>Volver a pedidos</Link>
      </header>

      {error ? (
        <ConfigAlert tone="error">
          No se pudo cargar la cola ({error.code} · ref. {error.correlationId}). Reintentá con “Limpiar”.
        </ConfigAlert>
      ) : null}

      <p ref={announcementRef} role="status" aria-live="polite" className="sr-only">{announcement}</p>

      <form onSubmit={apply} className="grid gap-3 rounded-xl bg-surface p-4 shadow-elevate-sm sm:grid-cols-2 lg:grid-cols-4" aria-label="Filtros de reembolsos">
        <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
          Destino
          <select
            value={draft.destination}
            onChange={(event) => setDraft({ ...draft, destination: event.target.value as Filters["destination"] })}
            className={ADMIN_INPUT_CLASS}
          >
            <option value="">Todos</option>
            <option value="wallet">Saldo</option>
            <option value="original_method">Devolución</option>
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-xs font-medium uppercase tracking-wide text-muted">
          Buscar
          <input
            value={draft.search}
            onChange={(event) => setDraft({ ...draft, search: event.target.value })}
            maxLength={120}
            placeholder="Pedido PX-… o email"
            className={ADMIN_INPUT_CLASS}
          />
        </label>
        <div className="flex items-end gap-2 sm:col-span-2">
          <button type="submit" disabled={isPending} className={ADMIN_CTA_CLASS}>
            {isPending ? "Filtrando…" : "Aplicar"}
          </button>
          <button type="button" onClick={clear} disabled={isPending} className={ADMIN_SECONDARY_CTA_CLASS}>
            Limpiar
          </button>
        </div>
      </form>

      <RefundSection
        title="Solicitudes"
        description="Pendientes de decisión. Acreditar a saldo solo existe para pedidos con usuario registrado."
        total={requested.total}
        rows={requested.items}
        empty="No hay solicitudes pendientes."
        hasMore={requested.nextCursor !== null}
        onMore={() => loadMore("requested")}
        actions={(row) => (
          <>
            {row.clientRegistered ? (
              <button type="button" onClick={() => open("wallet", row)} className={ADMIN_CTA_CLASS}>Acreditar a saldo</button>
            ) : null}
            <button type="button" onClick={() => open("coordinate", row)} className={ADMIN_SECONDARY_CTA_CLASS}>Coordinar devolución</button>
            <button type="button" onClick={() => open("reject", row)} className={ADMIN_SECONDARY_CTA_CLASS}>Rechazar</button>
          </>
        )}
      />

      <RefundSection
        title="Devoluciones a coordinar"
        description="Aprobadas cuyo dinero todavía no salió del sistema. Marcá devuelto cuando la transferencia esté hecha."
        total={approved.total}
        rows={approved.items}
        empty="No hay devoluciones pendientes de marcar."
        hasMore={approved.nextCursor !== null}
        onMore={() => loadMore("approved")}
        actions={(row) => (
          <>
            <button type="button" onClick={() => open("done", row)} className={ADMIN_CTA_CLASS}>Marcar devuelto</button>
            <button type="button" onClick={() => open("reject", row)} className={ADMIN_SECONDARY_CTA_CLASS}>Rechazar</button>
          </>
        )}
      />

      <AdminRefundDecisionModal
        open={selection !== null}
        kind={selection?.kind ?? null}
        row={selection?.row ?? null}
        pending={saving}
        error={modalError}
        onClose={() => setSelection(null)}
        onConfirm={confirm}
      />
    </main>
  );
}

function RefundSection({
  title,
  description,
  total,
  rows,
  empty,
  hasMore,
  onMore,
  actions,
}: {
  title: string;
  description: string;
  total: number;
  rows: RefundQueueRowDTO[];
  empty: string;
  hasMore: boolean;
  onMore: () => void;
  actions: (row: RefundQueueRowDTO) => React.ReactNode;
}) {
  return (
    <section aria-label={title} className="space-y-4 rounded-xl bg-surface p-4 shadow-elevate-sm sm:p-5">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold tracking-tight text-text">{title}</h2>
        <p className="text-sm text-muted">{description} <span className="tabular-nums">({total})</span></p>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-lg border border-surface bg-bg px-3 py-6 text-center text-sm text-muted">{empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-surface">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-surface bg-bg/40 text-xs uppercase tracking-wide text-muted">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">Pedido</th>
                <th scope="col" className="px-3 py-2 font-medium">Cliente</th>
                <th scope="col" className="px-3 py-2 font-medium">Ítem</th>
                <th scope="col" className="px-3 py-2 font-medium">Monto</th>
                <th scope="col" className="px-3 py-2 font-medium">Destino provisional</th>
                <th scope="col" className="px-3 py-2 font-medium">Solicitado</th>
                <th scope="col" className="px-3 py-2 font-medium">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.refundId} className="border-b border-surface/80 last:border-0 align-top">
                  <td className="px-3 py-2.5 tabular-nums text-text">{row.orderCode}</td>
                  <td className="px-3 py-2.5 text-text">
                    {row.clientLabel}
                    {row.clientEmail ? <span className="block text-xs text-muted">{row.clientEmail}</span> : null}
                    {row.guestWhatsapp ? <span className="block text-xs text-muted">WhatsApp: {row.guestWhatsapp}</span> : null}
                  </td>
                  <td className="px-3 py-2.5 text-text">
                    {row.itemTitle ?? "Sin ítem asociado"}
                    <span className="block text-xs text-muted">{row.itemStatus ?? "estado desconocido"}</span>
                    {row.itemDelivered ? (
                      <span className="mt-1 inline-flex rounded-full bg-warning/15 px-2 py-0.5 text-xs font-medium text-warning">Ítem ya entregado</span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2.5 tabular-nums text-text">{formatRefundAmount(row.amountUsd, row.amountBob)}</td>
                  <td className="px-3 py-2.5 text-text">{row.destination === "wallet" ? "Saldo" : "Devolución"}</td>
                  <td className="px-3 py-2.5 tabular-nums text-muted">{formatOrderDay(row.requestedAt)}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-2">{actions(row)}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {hasMore ? (
        <div className="flex justify-end">
          <button type="button" onClick={onMore} className={ADMIN_SECONDARY_CTA_CLASS}>Ver siguientes</button>
        </div>
      ) : null}
    </section>
  );
}
