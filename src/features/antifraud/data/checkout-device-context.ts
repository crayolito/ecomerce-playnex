import "server-only";
import type { Queryable } from "../../product-detail/lib/price-fx";

/** Contexto de dispositivo del checkout guest; se purga post-decisión terminal. */

export async function recordCheckoutDeviceContext(
  db: Queryable,
  input: { orderId: string; fingerprintHash: string },
): Promise<void> {
  await db.query(
    `INSERT INTO checkout_device_context (order_id, fingerprint_hash)
     VALUES ($1, $2)
     ON CONFLICT (order_id)
     DO UPDATE SET fingerprint_hash = EXCLUDED.fingerprint_hash`,
    [input.orderId, input.fingerprintHash],
  );
}
