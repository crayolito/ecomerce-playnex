import Link from "next/link";
import type { ChatRequestDTO } from "../../../chat/domain/types";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClassName } from "@/components/ui/button";
import { Panel } from "@/components/ui/surface";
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
      <div data-testid="cuenta-soporte-vacio">
        <Panel className="flex flex-col items-start gap-3">
          <div>
            <p className="text-base font-semibold text-text">
              Todavía no hay solicitudes
            </p>
            <p className="mt-1 max-w-md text-sm text-muted">
              Si un pedido no llegó o tiene un problema, abre un reclamo desde el
              detalle de esa orden. La conversación aparece aquí.
            </p>
          </div>
          <Button href="/cuenta/ordenes" variant="primary" size="md">
            Ver mis órdenes
          </Button>
        </Panel>
      </div>
    );
  }

  return (
    <ul className="flex flex-col gap-3" data-testid="cuenta-soporte">
      {requests.map((request) => (
        <li key={request.id} data-testid="cuenta-soporte-item">
          <Panel as="article" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="text-base font-semibold text-text">
                {chatTopicLabel(request.topic)}
              </p>
              <Badge tone={request.status === "closed" ? "neutral" : "success"}>
                {chatStatusLabel(request.status)}
              </Badge>
            </div>
            <p className="text-xs text-muted">
              Abierta el {new Date(request.createdAt).toLocaleDateString("es-BO")}
              {request.closedAt
                ? ` · cerrada el ${new Date(request.closedAt).toLocaleDateString("es-BO")}`
                : ""}
            </p>
            {request.status === "closed" ? (
              <p
                className="rounded-md bg-bg px-3 py-2 text-sm text-muted"
                data-testid="cuenta-soporte-cerrada"
              >
                Solicitud cerrada. No se puede reabrir: si necesitas ayuda otra vez,
                abre una solicitud nueva desde el detalle del pedido.
              </p>
            ) : null}
            {request.refund ? (
              <p className="text-sm text-text" data-testid="cuenta-soporte-reembolso">
                {refundStatusLabel(request.refund.status)}
              </p>
            ) : null}
            <div>
              <Link
                href={`/cuenta/soporte-garantias/${request.id}`}
                data-testid="cuenta-soporte-abrir"
                className={buttonClassName("outline", "md")}
              >
                Ver conversación
              </Link>
            </div>
          </Panel>
        </li>
      ))}
    </ul>
  );
}
