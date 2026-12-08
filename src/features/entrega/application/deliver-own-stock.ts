import type { Queryable } from "../data/db";
import {
  insertDeliveredDelivery,
  isUniqueViolation,
} from "../data/deliveries";
import { markItemDelivered, setItemFailed } from "../data/order-items";
import {
  lockReservedUnits,
  markUnitsDelivered,
} from "../data/stock-units";
import {
  buildStockEnvelope,
  type DeliveredContentV1,
} from "../domain/content-envelope";
import { FAILURE_REASON } from "../domain/types";
import { ContentDecodeError, openContent, sealContent } from "../infra/keyring";
import { getActiveKey } from "../../../lib/crypto/data-keyring";

export type OwnStockOutcome =
  | { kind: "delivered"; deliveryId: string }
  | { kind: "failed"; reason: string }
  | { kind: "noop" };

/**
 * TX-Release / own_stock (design §6.2). Corre DENTRO de la transacción del job.
 * - Keyring ausente/corrupto ⇒ propaga (fallo de CONFIGURACIÓN, AC-E15).
 * - Faltante o blob ilegible ⇒ ítem `failed` + unidades intactas (fallo de DATOS).
 */
export async function deliverOwnStock(
  db: Queryable,
  item: { id: string; quantity: number },
): Promise<OwnStockOutcome> {
  // 1) Clave primero: sin keyring no hay entrega ni marca de fallo de datos.
  getActiveKey();

  const units = await lockReservedUnits(db, item.id);
  if (units.length !== item.quantity) {
    await setItemFailed(db, item.id, FAILURE_REASON.unstockCount);
    return { kind: "failed", reason: FAILURE_REASON.unstockCount };
  }

  const payloads: unknown[] = [];
  try {
    for (const unit of units) {
      payloads.push(openContent(unit.payloadEnc).value);
    }
  } catch (error) {
    if (error instanceof ContentDecodeError) {
      await setItemFailed(db, item.id, FAILURE_REASON.unstockPayload);
      return { kind: "failed", reason: FAILURE_REASON.unstockPayload };
    }
    throw error;
  }

  const envelope: DeliveredContentV1 = buildStockEnvelope(payloads);
  const contentEnc = sealContent(envelope);

  let deliveryId: string;
  try {
    deliveryId = await insertDeliveredDelivery(db, {
      orderItemId: item.id,
      source: "own_stock",
      contentEnc,
      deliveredBy: null,
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // Red final de idempotencia: ya había una delivery `delivered` para el ítem.
    const completed = await markUnitsDelivered(db, units.map((unit) => unit.id));
    if (completed !== item.quantity) {
      throw new Error("stock_units entregadas no coinciden con la cantidad");
    }
    await markItemDelivered(db, item.id, ["processing"]);
    return { kind: "noop" };
  }

  const completed = await markUnitsDelivered(db, units.map((unit) => unit.id));
  if (completed !== item.quantity) {
    // Rollback del ítem: la TX completa se reintenta (design §6.2 paso 9).
    throw new Error("stock_units entregadas no coinciden con la cantidad");
  }
  await markItemDelivered(db, item.id, ["processing"]);
  return { kind: "delivered", deliveryId };
}
