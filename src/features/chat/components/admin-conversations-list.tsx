import Link from "next/link";
import {
  chatStatusLabel,
  chatTopicLabel,
  refundStatusLabel,
} from "../../cuenta/lib/status-labels";
import type { ChatAdminRequestDTO } from "../domain/types";

const PAGE_SIZE = 20;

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

/**
 * Bandeja `/admin/conversaciones` (AC-C17/AC-C18): todas las solicitudes de
 * Entrega-Chat con su estado y trazado de cierre. Las cerradas son de solo
 * lectura: la solicitud no se reabre, así que no se ofrecen acciones.
 *
 * Paginación server-side por offset con tope de `PAGE_SIZE` (docs/escalabilidad).
 */
export function AdminConversationsList({
  requests,
  offset,
}: {
  requests: ChatAdminRequestDTO[];
  offset: number;
}) {
  if (requests.length === 0) {
    return (
      <div className="rounded-xl bg-surface p-6 text-center" data-testid="admin-conversaciones-vacio">
        <p className="text-sm font-semibold text-text">Sin solicitudes en esta página</p>
        <p className="mt-1 text-sm text-muted">
          {offset > 0
            ? "Volvé a la primera página para ver las más recientes."
            : "Cuando un cliente abra una solicitud, va a aparecer acá."}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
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
              <p className="mt-1 text-xs text-muted">
                {request.clientEmail ?? "Invitado"} · abierta el{" "}
                {new Date(request.createdAt).toLocaleDateString("es-BO")}
              </p>
              {closedBy ? (
                <p className="mt-2 text-xs text-muted" data-testid="admin-conversacion-cerrada">
                  {closedBy}
                  {request.closedAt
                    ? ` el ${new Date(request.closedAt).toLocaleDateString("es-BO")}`
                    : ""}
                  {" · solo lectura"}
                </p>
              ) : null}
              {request.refund ? (
                <p className="mt-2 text-sm text-text">
                  {refundStatusLabel(request.refund.status)}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>

      <nav className="flex items-center justify-between gap-2" aria-label="Paginación de conversaciones">
        {offset > 0 ? (
          <Link
            className="inline-flex min-h-11 items-center rounded-lg bg-surface px-4 text-sm font-semibold text-text"
            href={`/admin/conversaciones?offset=${Math.max(offset - PAGE_SIZE, 0)}`}
          >
            Anterior
          </Link>
        ) : (
          <span />
        )}
        {requests.length === PAGE_SIZE ? (
          <Link
            className="inline-flex min-h-11 items-center rounded-lg bg-surface px-4 text-sm font-semibold text-text"
            href={`/admin/conversaciones?offset=${offset + PAGE_SIZE}`}
          >
            Siguiente
          </Link>
        ) : null}
      </nav>
    </div>
  );
}

export { PAGE_SIZE as ADMIN_CONVERSATIONS_PAGE_SIZE };
