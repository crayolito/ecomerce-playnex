import "server-only";
import { UNAUTHENTICATED } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { SessionDTO } from "../../../lib/session/types";
import type { Queryable } from "../../product-detail/lib/price-fx";
import { getOrderByAccessToken, linkGuestOrderToUser } from "./order-access";

export type LinkOrderInput = {
  db: Queryable;
  token: string;
  /** `null` = sin sesión ⇒ 401. */
  session: SessionDTO | null;
};

/**
 * Vincula un pedido invitado a la cuenta de la sesión. Solo exige sesión:
 * la verificación de correo ya no bloquea el flujo de compra. El orden se
 * mantiene —token primero— para conservar el 404 uniforme.
 */
export async function linkOrderForSession(input: LinkOrderInput): Promise<void> {
  if (input.session === null) throw new BusinessError(UNAUTHENTICATED);

  const order = await getOrderByAccessToken(input.db, input.token);
  await linkGuestOrderToUser({
    db: input.db,
    orderId: order.orderId,
    session: input.session,
  });
}
