import Link from "next/link";
import type { ChatRequestDTO } from "../../../chat/domain/types";
import {
  chatStatusLabel,
  chatTopicLabel,
  refundStatusLabel,
} from "../../lib/status-labels";

/**
 * Solicitudes de soporte del usuario (AC-P8). El DTO de Entrega-Chat ya es la
 * allowlist de cliente: nunca trae `guest_email`, WhatsApp, hash ni IDs
 * internos de pedido, así que acá solo se pinta.
 *
 * Sin canal WhatsApp y sin “crear ticket”: crear una solicitud es de
 * Entrega-Chat, no de esta pantalla.
 */
export function SupportRequestsList({ requests }: { requests: ChatRequestDTO[] }) {
  if (requests.length === 0) {
    return (
      <div className="rounded-xl bg-surface p-6 text-center" data-testid="cuenta-soporte-vacio">
        <p className="text-sm font-semibold text-text">Todavía no hay solicitudes</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-muted">
          Si un pedido no llegó o tiene un problema, abre un reclamo desde el
          detalle de esa orden. La conversación aparece acá.
        </p>
        <Link
          href="/cuenta/ordenes"
          className="mt-4 inline-flex min-h-11 items-center justify-center rounded-lg bg-action px-4 text-sm font-semibold text-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          Ver mis órdenes
        </Link>
      </div>
    );
  }

  return (
    <ul className="flex flex-col gap-3" data-testid="cuenta-soporte">
      {requests.map((request) => (
        <li
          key={request.id}
          data-testid="cuenta-soporte-item"
          className="rounded-xl bg-surface p-4 shadow-elevate-sm"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-semibold text-text">
              {chatTopicLabel(request.topic)}
            </p>
            <span className="rounded-full bg-bg px-3 py-1 text-xs font-medium text-muted">
              {chatStatusLabel(request.status)}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted">
            Abierta el {new Date(request.createdAt).toLocaleDateString("es-BO")}
            {request.closedAt
              ? ` · cerrada el ${new Date(request.closedAt).toLocaleDateString("es-BO")}`
              : ""}
          </p>
          {request.status === "closed" ? (
            <p
              className="mt-2 rounded-lg bg-bg px-3 py-2 text-xs text-muted"
              data-testid="cuenta-soporte-cerrada"
            >
              Solicitud cerrada. No se puede reabrir: si necesitas ayuda otra vez,
              abre una solicitud nueva desde el detalle del pedido.
            </p>
          ) : null}
          {request.refund ? (
            <p className="mt-2 text-sm text-text" data-testid="cuenta-soporte-reembolso">
              {refundStatusLabel(request.refund.status)}
            </p>
          ) : null}
          <div className="mt-3">
            <Link
              href={`/cuenta/soporte-garantias/${request.id}`}
              data-testid="cuenta-soporte-abrir"
              className="inline-flex min-h-10 items-center rounded-lg border border-surface px-3 text-sm font-medium text-text hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              Ver conversación
            </Link>
          </div>
        </li>
      ))}
    </ul>
  );
}
