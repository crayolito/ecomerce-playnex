import "server-only";
import { UNAUTHENTICATED } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { SessionDTO } from "../../../lib/session/types";
import { loadAccountSettings } from "../../../lib/account/queries/account-summary";
import type { Queryable } from "../../product-detail/lib/price-fx";
import { getOrderByAccessToken, linkGuestOrderToUser } from "./order-access";

/**
 * Read-model de verificación: la autoridad es Cuenta (`AccountSettingsDTO`
 * derivado de `users.email_verified_at`), nunca `SessionDTO` ni un campo del
 * body (AC-SF-21, enmienda 7 de `specs/storefront`).
 */
export type AccountSettingsLoader = (
  db: Queryable,
  userId: string,
) => Promise<{ emailVerified: boolean } | null>;

export type LinkOrderInput = {
  db: Queryable;
  token: string;
  /** `null` = sin sesión ⇒ 401 (AC-SF-21). */
  session: SessionDTO | null;
  /** Inyectable para tests; en producción es el read-model de Cuenta. */
  loadSettings?: AccountSettingsLoader;
};

/**
 * Guard del `link` (AC-SF-21): sin sesión ⇒ 401; cuenta sin correo verificado o
 * inexistente (`null`) ⇒ 403 `EMAIL_NOT_VERIFIED` (fail-closed). El orden se
 * mantiene —token primero— para no cambiar el 404 que ya existía.
 */
export async function linkOrderForSession(input: LinkOrderInput): Promise<void> {
  if (input.session === null) throw new BusinessError(UNAUTHENTICATED);

  const load = input.loadSettings ?? loadAccountSettings;
  const order = await getOrderByAccessToken(input.db, input.token);
  const settings = await load(input.db, input.session.userId);
  await linkGuestOrderToUser({
    db: input.db,
    orderId: order.orderId,
    session: input.session,
    emailVerified: settings?.emailVerified === true,
  });
}
