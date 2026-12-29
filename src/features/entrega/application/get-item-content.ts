import "server-only";
import { KEYRING_INVALID, RATE_LIMITED, RESOURCE_NOT_FOUND } from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import { newCorrelationId } from "../../../lib/errors/correlation";
import { getPool } from "../../../lib/db/pool";
import { checkRateLimits, deliveryContentUserSpec } from "../../../lib/account/rate-limit-keys";
import type { Clock } from "../../../lib/rate-limit/memory-rate-limit";
import { logSecurityEvent } from "../../../lib/account/security-log";
import type { Queryable } from "../data/db";
import { canRevealOrderContent, type SessionViewer } from "../domain/access-policy";
import { flattenForView } from "../domain/content-envelope";
import { ContentDecodeError, openContent } from "../infra/keyring";
import type {
  DeliveryContentRequest,
  DeliveryContentResult,
} from "../ports/delivery-content-port";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type OwnerRow = { user_id: string | null; access_token_hash: Buffer | null };

/**
 * Reveal del contenido entregado de UN ítem (AC-E19). Dueño único del descifrado
 * y del aplanado: el consumidor solo recibe `{label,value}[]`.
 *
 * Orden deliberado:
 *  1. id fuera de forma ⇒ 404 antes de tocar la BD (un `$1::uuid` con basura es 500).
 *  2. rate limit por usuario ANTES de consultar (no se amplifica un flood).
 *  3. autorización con `canRevealOrderContent`: el admin administra metadata pero
 *     NO revela contenido; el invitado solo con el token del pedido.
 *  4. descifrado de una `deliveries.status='delivered'` + `flattenForView`.
 *
 * Toda negativa es `RESOURCE_NOT_FOUND`: nunca se filtra si el ítem existe, es de
 * otro usuario o simplemente no tiene contenido. El evento de seguridad sí queda
 * (authz denegada y rate limit son logging obligatorio, no opt-in).
 */
export async function getItemContent(
  input: DeliveryContentRequest,
  db: Queryable = getPool(),
  deps: { clock?: Clock } = {},
): Promise<DeliveryContentResult> {
  if (!UUID_RE.test(input.orderItemId)) throw new BusinessError(RESOURCE_NOT_FOUND);

  if (input.viewer.kind === "user") {
    const rate = checkRateLimits([deliveryContentUserSpec(input.viewer.userId)], deps.clock);
    if (!rate.allowed) {
      logSecurityEvent({
        type: "rate_limited",
        correlationId: newCorrelationId(),
        userId: input.viewer.userId,
        outcome: "denied",
      });
      throw new BusinessError(RATE_LIMITED);
    }
  }

  const owner = await db.query<OwnerRow>(
    `SELECT o.user_id, o.access_token_hash
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
      WHERE oi.id = $1
      LIMIT 1`,
    [input.orderItemId],
  );

  const resource = owner.rows[0];
  const allowed =
    resource !== undefined &&
    canRevealOrderContent(
      { userId: resource.user_id, accessTokenHash: resource.access_token_hash },
      input.viewer,
    );
  if (!allowed) {
    logSecurityEvent({
      type: "authz_denied",
      correlationId: newCorrelationId(),
      userId: input.viewer.kind === "user" ? input.viewer.userId : null,
      outcome: "denied",
    });
    throw new BusinessError(RESOURCE_NOT_FOUND);
  }

  const delivery = await db.query<{ content_enc: Buffer | null; manual_fulfillment_type: string | null }>(
    `SELECT d.content_enc, p.manual_fulfillment_type
       FROM deliveries d
       JOIN order_items oi ON oi.id = d.order_item_id
       LEFT JOIN product_variants v ON v.id = oi.variant_id
       LEFT JOIN products p ON p.id = v.product_id
      WHERE d.order_item_id = $1 AND d.status = 'delivered'
      LIMIT 1`,
    [input.orderItemId],
  );

  const blob = delivery.rows[0]?.content_enc ?? null;
  if (!blob) throw new BusinessError(RESOURCE_NOT_FOUND);

  try {
    return { fields: flattenForView(openContent(blob).value, delivery.rows[0].manual_fulfillment_type) };
  } catch (error) {
    if (error instanceof ContentDecodeError) throw new BusinessError(KEYRING_INVALID);
    throw error;
  }
}

export type { DeliveryContentRequest, DeliveryContentResult, SessionViewer };
