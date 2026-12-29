"use client";

import { formatRefundAmount } from "@/lib/currency/wallet-money";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { toast } from "@/components/toast";
import { Badge } from "@/components/ui/badge";
import {
  ADMIN_CTA_CLASS,
  ADMIN_DANGER_CTA_CLASS,
  ADMIN_INPUT_CLASS,
  ADMIN_SECONDARY_CTA_CLASS,
} from "@/features/admin/lib/admin-ui";
import {
  chatStatusLabel,
  chatTopicLabel,
  refundStatusLabel,
} from "../../cuenta/lib/status-labels";
import { ADMIN_CONVERSATIONS_PAGE_SIZE } from "../domain/page-size";
import type {
  ChatAdminRequestDTO,
  ChatStatus,
  ChatTopic,
} from "../domain/types";
import {
  chatApiErrorMessage,
  closeBlockedMessage,
  formatShortDateTime,
} from "../lib/chat-ui";

const PAGE_SIZE = ADMIN_CONVERSATIONS_PAGE_SIZE;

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
const TOPIC_OPTIONS: ChatTopic[] = [
  "general",
  "order_issue",
  "manual_request",
];

const TOPIC_TONE: Record<ChatTopic, "action" | "warning" | "success"> = {
  general: "action",
  order_issue: "warning",
  manual_request: "success",
};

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
 * Bandeja `/admin/conversaciones` (AC-SOP-02/03/04, S5): solicitudes reales con
 * filtros server-side exactos (estado, tema, código de pedido o email), total,
 * paginación offset y cierre de solicitudes abiertas. El botón de cierre solo
 * aparece cuando `canClose` es true; si está bloqueado se explica el motivo
 * (tema o rol). Las cerradas son de solo lectura: no hay reapertura.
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
          const problem = (await res.json().catch(() => ({}))) as {
            code?: string;
            detail?: string;
          };
          toast.error(chatApiErrorMessage(problem.code, problem.detail));
          return;
        }
        toast.success("Solicitud cerrada");
        router.refresh();
      } catch {
        toast.error(
          "No se pudo cerrar la solicitud. Revisa tu conexión e intenta de nuevo.",
        );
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
        className="grid gap-3 rounded-2xl border border-surface bg-surface p-4 shadow-elevate-sm sm:grid-cols-[1fr_1fr_1.5fr_auto] sm:items-end sm:p-5"
        data-testid="admin-conversaciones-filtros"
      >
        <label className="block space-y-1.5">
          <span className="text-xs font-medium uppercase tracking-wide text-muted">
            Estado
          </span>
          <select
            name="status"
            defaultValue={filters.status ?? ""}
            className={ADMIN_INPUT_CLASS}
          >
            <option value="">Todas</option>
            {STATUS_OPTIONS.map((status) => (
              <option key={status} value={status}>
                {status === "open" ? "Abiertas" : "Cerradas"}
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
            className={ADMIN_INPUT_CLASS}
          >
            <option value="">Todas</option>
            {TOPIC_OPTIONS.map((topic) => (
              <option key={topic} value={topic}>
                {chatTopicLabel(topic)}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-medium uppercase tracking-wide text-muted">
            Buscar por código de pedido o email
          </span>
          <input
            type="search"
            name="q"
            defaultValue={filters.q}
            placeholder="Código o email exacto"
            aria-label="Buscar por código de pedido o email exacto"
            className={ADMIN_INPUT_CLASS}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={ADMIN_CTA_CLASS}>
            Filtrar
          </button>
          {hasFilters ? (
            <Link href="/admin/conversaciones" className={ADMIN_SECONDARY_CTA_CLASS}>
              Limpiar filtros
            </Link>
          ) : null}
        </div>
      </form>

      <p
        data-testid="admin-conversaciones-reglas"
        className="rounded-xl border border-surface bg-bg/50 px-4 py-3 text-xs leading-relaxed text-muted"
      >
        <span className="font-medium text-text">Reglas de cierre:</span> una
        consulta general abierta la puede cerrar el cliente o un admin (se cierra
        sola a las 24 h). Un problema con un pedido solo lo cierra un admin. Una
        entrega manual se cierra automáticamente al completar la entrega.
      </p>

      {loadErrorCode ? (
        <p
          role="alert"
          data-testid="admin-conversaciones-error"
          className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2.5 text-sm leading-relaxed text-danger"
        >
          No pudimos cargar las solicitudes. Intenta recargar la página en unos
          segundos.
        </p>
      ) : (
        <p
          className="text-sm text-muted"
          data-testid="admin-conversaciones-total"
        >
          {total} {total === 1 ? "solicitud" : "solicitudes"}
          {hasFilters ? " con los filtros aplicados" : ""}
        </p>
      )}

      {loadErrorCode ? null : requests.length === 0 ? (
        <div
          className="rounded-2xl border border-surface bg-surface px-5 py-10 text-center shadow-elevate-sm"
          data-testid="admin-conversaciones-vacio"
        >
          <p className="text-sm font-semibold text-text">
            {hasFilters
              ? "Sin solicitudes con estos filtros"
              : "Sin solicitudes en esta página"}
          </p>
          <p className="mt-1 text-sm text-muted">
            {hasFilters
              ? "Prueba con otros filtros o limpia la búsqueda."
              : offset > 0
                ? "Vuelve a la primera página para ver las más recientes."
                : "Cuando un cliente abra una solicitud, va a aparecer acá."}
          </p>
          {hasFilters ? (
            <Link
              href="/admin/conversaciones"
              className={`${ADMIN_SECONDARY_CTA_CLASS} mt-4`}
            >
              Limpiar filtros
            </Link>
          ) : null}
        </div>
      ) : (
        <ul className="flex flex-col gap-3" data-testid="admin-conversaciones">
          {requests.map((request) => {
            const closedBy = closedByLabel(request);
            const lastActivity =
              request.lastMessageAt ?? request.closedAt ?? request.createdAt;
            const blockedCopy =
              request.status === "open" &&
              !request.canClose &&
              request.closeBlockedReason !== "closed"
                ? closeBlockedMessage(request.closeBlockedReason)
                : null;
            return (
              <li
                key={request.id}
                data-testid="admin-conversacion-item"
                data-status={request.status}
                data-topic={request.topic}
                className="rounded-2xl border border-surface bg-surface p-4 shadow-elevate-sm transition-[border-color] duration-150 ease-out hover:border-action/40 sm:p-5"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={TOPIC_TONE[request.topic]}>
                        {chatTopicLabel(request.topic)}
                      </Badge>
                      <Badge tone={request.status === "open" ? "success" : "neutral"}>
                        {chatStatusLabel(request.status)}
                      </Badge>
                      {request.orderCode ? (
                        <span className="inline-flex items-center rounded-lg border border-surface bg-bg px-2 py-1 font-mono text-xs font-medium text-text tabular-nums">
                          {request.orderCode}
                        </span>
                      ) : (
                        <span className="text-xs text-muted">Sin pedido asociado</span>
                      )}
                    </div>

                    <div className="space-y-0.5">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-text">
                        <span className="break-all">
                          {request.clientEmail ?? "Invitado"}
                        </span>
                        {request.clientAnonymized ? (
                          <span className="rounded-full border border-surface bg-bg px-2 py-0.5 text-[11px] font-medium text-muted">
                            Anonimizado
                          </span>
                        ) : null}
                      </p>
                      <p className="text-xs text-muted">
                        Abierta el {formatShortDateTime(request.createdAt)} ·
                        Última actividad: {formatShortDateTime(lastActivity)}
                      </p>
                    </div>

                    {request.note ? (
                      <p className="line-clamp-3 whitespace-pre-line break-words rounded-lg border border-surface bg-bg/50 px-3 py-2 text-sm leading-relaxed text-text">
                        {request.note}
                      </p>
                    ) : null}

                    {request.refund ? (
                      <p className="text-xs text-text">
                        {refundStatusLabel(request.refund.status)} ·{" "}
                        <span className="tabular-nums">
                          {formatRefundAmount(request.refund.amountUsd, request.refund.amountBob)}
                        </span>{" "}
                        · {refundDestinationLabel(request.refund.destination)}
                      </p>
                    ) : null}

                    {closedBy ? (
                      <p
                        className="text-xs text-muted"
                        data-testid="admin-conversacion-cerrada"
                      >
                        {closedBy}
                        {request.closedAt
                          ? ` el ${formatShortDateTime(request.closedAt)}`
                          : ""}
                        {" · solo lectura"}
                        {request.closedByAnonymized ? " · Anonimizado" : ""}
                      </p>
                    ) : null}

                    {blockedCopy ? (
                      <p
                        className="rounded-lg border border-surface bg-bg/60 px-3 py-2 text-xs leading-relaxed text-muted"
                        data-testid="admin-conversacion-cierre-bloqueado"
                      >
                        No se puede cerrar manualmente: {blockedCopy}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2 lg:flex-col lg:items-stretch">
                    <Link
                      href={`/admin/conversaciones/${request.id}`}
                      data-testid="admin-conversacion-abrir"
                      className={ADMIN_SECONDARY_CTA_CLASS}
                    >
                      Abrir conversación
                    </Link>
                    {request.status === "open" && request.canClose ? (
                      <button
                        type="button"
                        data-testid="admin-conversacion-cerrar"
                        disabled={closingId === request.id}
                        onClick={() => void handleClose(request)}
                        className={ADMIN_DANGER_CTA_CLASS}
                      >
                        {closingId === request.id
                          ? "Cerrando…"
                          : "Cerrar solicitud"}
                      </button>
                    ) : null}
                    {request.status === "closed" ? (
                      <span className="inline-flex min-h-11 items-center justify-center rounded-lg border border-surface bg-bg/60 px-3 text-xs text-muted">
                        Solo lectura
                      </span>
                    ) : null}
                  </div>
                </div>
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
            className={ADMIN_SECONDARY_CTA_CLASS}
            href={buildHref(Math.max(offset - PAGE_SIZE, 0), filters)}
          >
            Anterior
          </Link>
        ) : (
          <span />
        )}
        {hasNext ? (
          <Link
            className={ADMIN_SECONDARY_CTA_CLASS}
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
