"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { toast } from "@/components/toast";
import {
  chatStatusLabel,
  chatTopicLabel,
  refundStatusLabel,
} from "../../cuenta/lib/status-labels";
import type { ChatAdminRequestDTO, ChatStatus, ChatTopic } from "../domain/types";

const PAGE_SIZE = 20;

export type AdminConversationsFilters = {
  status: ChatStatus | null;
  topic: ChatTopic | null;
  q: string;
};

const DEFAULT_FILTERS: AdminConversationsFilters = {
  status: null,
  topic: null,
  q: "",
};

const STATUS_OPTIONS: ChatStatus[] = ["open", "closed"];
const TOPIC_OPTIONS: ChatTopic[] = ["manual_request", "order_issue", "general"];

/** Quién cerró (AC-C18) sin exponer hashes ni ids internos de pedido. */
function closedByLabel(request: ChatAdminRequestDTO): string | null {
  if (request.status !== "closed") return null;
  if (request.closedByType === "admin") {
    return request.closedByEmail
      ? `Cerrada por admin (${request.closedByEmail})`
      : "Cerrada por admin";
  }
  if (request.closedByType === "system") return "Cerrada por resolución automática";
  if (request.closedByType === "customer") return "Cerrada por el cliente";
  return "Cerrada";
}

function refundDestinationLabel(destination: "wallet" | "original_method"): string {
  return destination === "wallet" ? "Saldo de la cuenta" : "Medio original";
}

function buildHref(
  offset: number,
  filters: AdminConversationsFilters,
): string {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.topic) params.set("topic", filters.topic);
  if (filters.q) params.set("q", filters.q);
  if (offset > 0) params.set("offset", String(offset));
  const query = params.toString();
  return query ? `/admin/conversaciones?${query}` : "/admin/conversaciones";
}

/**
 * Bandeja `/admin/conversaciones` (AC-SOP-02/03/04): solicitudes reales con
 * filtros exactos, total, paginación offset y cierre de solicitudes abiertas.
 * Las cerradas son de solo lectura: no hay acción de reapertura.
 */
export function AdminConversationsList({
  requests,
  total,
  offset,
  filters = DEFAULT_FILTERS,
  loadErrorCode = null,
}: {
  requests: ChatAdminRequestDTO[];
  total: number;
  offset: number;
  filters?: AdminConversationsFilters;
  loadErrorCode?: string | null;
}) {
  const router = useRouter();
  const [closingId, setClosingId] = useState<string | null>(null);
  const hasFilters = Boolean(filters.status || filters.topic || filters.q);
  const hasNext = offset + PAGE_SIZE < total;
  const hasPrev = offset > 0;

  const handleClose = useCallback(
    async (request: ChatAdminRequestDTO) => {
      if (
        !window.confirm(
          "¿Cerrar esta solicitud? El cierre es terminal y no se puede reabrir.",
        )
      ) {
        return;
      }
      setClosingId(request.id);
      try {
        const res = await fetch(
          `/api/chat/conversations/${encodeURIComponent(request.id)}/close`,
          { method: "POST" },
        );
        if (!res.ok) {
          const problem = (await res.json().catch(() => ({}))) as { code?: string };
          toast.error(
            problem.code
              ? `No se pudo cerrar la solicitud (${problem.code})`
              : "No se pudo cerrar la solicitud",
          );
          return;
        }
        toast.success("Solicitud cerrada");
        router.refresh();
      } catch {
        toast.error("No se pudo cerrar la solicitud. Revisá tu conexión.");
      } finally {
        setClosingId(null);
      }
    },
    [router],
  );

  return (
    <div className="space-y-4">
      <form
        method="get"
        action="/admin/conversaciones"
        className="grid gap-3 rounded-xl bg-surface p-4 sm:grid-cols-[1fr_1fr_1.5fr_auto] sm:items-end"
        data-testid="admin-conversaciones-filtros"
      >
        <label className="block space-y-1.5">
          <span className="text-xs font-medium uppercase tracking-wide text-muted">
            Estado
          </span>
          <select
            name="status"
            defaultValue={filters.status ?? ""}
            className="min-h-11 w-full rounded-lg border border-surface bg-bg px-3 py-2.5 text-sm text-text"
          >
            <option value="">Todos</option>
            {STATUS_OPTIONS.map((status) => (
              <option key={status} value={status}>
                {chatStatusLabel(status)}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-medium uppercase tracking-wide text-muted">
            Tema
          </span>
          <select
            name="topic"
            defaultValue={filters.topic ?? ""}
            className="min-h-11 w-full rounded-lg border border-surface bg-bg px-3 py-2.5 text-sm text-text"
          >
            <option value="">Todos</option>
            {TOPIC_OPTIONS.map((topic) => (
              <option key={topic} value={topic}>
                {chatTopicLabel(topic)}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-medium uppercase tracking-wide text-muted">
            Código o email exacto
          </span>
          <input
            type="search"
            name="q"
            defaultValue={filters.q}
            placeholder="Código o email exacto"
            className="min-h-11 w-full rounded-lg border border-surface bg-bg px-3 py-2.5 text-sm text-text placeholder:text-muted"
          />
        </label>
        <div className="flex gap-2">
          <button
            type="submit"
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-action px-4 text-sm font-medium text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            Filtrar
          </button>
          {hasFilters ? (
            <Link
              href="/admin/conversaciones"
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-bg px-4 text-sm font-medium text-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              Limpiar
            </Link>
          ) : null}
        </div>
      </form>

      {loadErrorCode ? (
        <p
          role="alert"
          data-testid="admin-conversaciones-error"
          className="rounded-xl bg-surface p-4 text-sm font-medium text-action-text"
        >
          No pudimos cargar las solicitudes ({loadErrorCode}).
        </p>
      ) : (
        <p className="text-sm text-muted" data-testid="admin-conversaciones-total">
          {total} {total === 1 ? "solicitud" : "solicitudes"}
        </p>
      )}

      {loadErrorCode ? null : requests.length === 0 ? (
        <div className="rounded-xl bg-surface p-6 text-center" data-testid="admin-conversaciones-vacio">
          <p className="text-sm font-semibold text-text">
            {hasFilters ? "Sin solicitudes con estos filtros" : "Sin solicitudes en esta página"}
          </p>
          <p className="mt-1 text-sm text-muted">
            {hasFilters
              ? "Probá con otros filtros o limpiá la búsqueda."
              : offset > 0
                ? "Volvé a la primera página para ver las más recientes."
                : "Cuando un cliente abra una solicitud, va a aparecer acá."}
          </p>
        </div>
      ) : (
        <ul className="flex flex-col gap-3" data-testid="admin-conversaciones">
          {requests.map((request) => {
            const closedBy = closedByLabel(request);
            return (
              <li
                key={request.id}
                data-testid="admin-conversacion-item"
                data-status={request.status}
                className="rounded-xl bg-surface p-4 shadow-elevate-sm"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-semibold text-text">
                    {chatTopicLabel(request.topic)}
                    {request.orderCode ? ` · ${request.orderCode}` : ""}
                  </p>
                  <span className="rounded-full bg-bg px-3 py-1 text-xs font-medium text-muted">
                    {chatStatusLabel(request.status)}
                  </span>
                </div>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                  <span>{request.clientEmail ?? "Invitado"}</span>
                  {request.clientAnonymized ? (
                    <span className="rounded-full bg-bg px-2 py-0.5 text-[11px] font-medium text-muted">
                      Anonimizado
                    </span>
                  ) : null}
                  <span>
                    · abierta el{" "}
                    {new Date(request.createdAt).toLocaleDateString("es-BO")}
                  </span>
                </p>
                {request.note ? (
                  <p className="mt-2 whitespace-pre-line break-words text-sm text-text">
                    {request.note}
                  </p>
                ) : null}
                {request.refund ? (
                  <p className="mt-2 text-sm text-text">
                    {refundStatusLabel(request.refund.status)} ·{" "}
                    {request.refund.amountBob} BOB ·{" "}
                    {refundDestinationLabel(request.refund.destination)}
                  </p>
                ) : null}
                {closedBy ? (
                  <p className="mt-2 text-xs text-muted" data-testid="admin-conversacion-cerrada">
                    {closedBy}
                    {request.closedAt
                      ? ` el ${new Date(request.closedAt).toLocaleDateString("es-BO")}`
                      : ""}
                    {" · solo lectura"}
                    {request.closedByAnonymized ? " · Anonimizado" : ""}
                  </p>
                ) : null}
                {request.status === "open" ? (
                  <div className="mt-3">
                    <button
                      type="button"
                      data-testid="admin-conversacion-cerrar"
                      disabled={closingId === request.id}
                      onClick={() => void handleClose(request)}
                      className="inline-flex min-h-11 items-center rounded-lg bg-bg px-4 text-sm font-medium text-text hover:brightness-125 active:brightness-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {closingId === request.id ? "Cerrando…" : "Cerrar solicitud"}
                    </button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <nav
        className="flex items-center justify-between gap-2"
        aria-label="Paginación de conversaciones"
      >
        {hasPrev ? (
          <Link
            className="inline-flex min-h-11 items-center rounded-lg bg-surface px-4 text-sm font-semibold text-text"
            href={buildHref(Math.max(offset - PAGE_SIZE, 0), filters)}
          >
            Anterior
          </Link>
        ) : (
          <span />
        )}
        {hasNext ? (
          <Link
            className="inline-flex min-h-11 items-center rounded-lg bg-surface px-4 text-sm font-semibold text-text"
            href={buildHref(offset + PAGE_SIZE, filters)}
          >
            Siguiente
          </Link>
        ) : null}
      </nav>
    </div>
  );
}

export { PAGE_SIZE as ADMIN_CONVERSATIONS_PAGE_SIZE };
