import type { DeliveryField } from "../domain/types";
import type { SessionViewer } from "../domain/access-policy";

/**
 * `DeliveryContentPort` — reveal sellado por ítem (AC-E19, enmienda 5 de la spec).
 *
 * Dueño: Entrega. Consumidor: Cuenta (`/cuenta/giftcards`) y cualquier superficie
 * futura. Existe para que el consumidor NO importe `entrega/infra/keyring` ni el
 * query a `deliveries`: el descifrado y la política de acceso viven en un solo
 * lugar (AC-E19b).
 *
 * Contrato: el viewer de sesión pasa `{ kind: 'user', userId, role }` (firma real
 * de `domain/access-policy.ts`); el admin NO revela contenido. Toda negativa se
 * responde `RESOURCE_NOT_FOUND` (404) sin filtrar si el ítem existe.
 */
export type DeliveryContentRequest = {
  orderItemId: string;
  viewer: SessionViewer;
};

export type DeliveryContentResult = {
  fields: DeliveryField[];
};

export type DeliveryContentPort = {
  getItemContent(req: DeliveryContentRequest): Promise<DeliveryContentResult>;
};
