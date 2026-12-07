import "server-only";
import type { Queryable } from "../../product-detail/lib/price-fx";

export type PurgeResult = {
  registrationIpObservations: number;
  deviceFingerprints: number;
  checkoutDeviceContext: number;
};

export type PurgeInput = {
  /** Días de retención operativa. Sin valor → no se purga (no se inventa política). */
  retentionDays: number | null;
  batch?: number;
};

const DEFAULT_BATCH = 200;

async function tableExists(db: Queryable, name: string): Promise<boolean> {
  const result = await db.query<{ present: string | null }>(
    `SELECT to_regclass($1)::text AS present`,
    [`public.${name}`],
  );
  return result.rows[0]?.present != null;
}

/**
 * Purga operativa A (AC-P3 parte A): borra señales viejas SOLO si la tabla
 * existe (las tablas de capa B viven en APPLY-B; acá son no-op) y solo con
 * ventana de retención declarada. Lotes acotados para no bloquear el tick.
 */
export async function purgeOperationalData(
  db: Queryable,
  input: PurgeInput,
): Promise<PurgeResult> {
  const empty: PurgeResult = {
    registrationIpObservations: 0,
    deviceFingerprints: 0,
    checkoutDeviceContext: 0,
  };
  if (input.retentionDays === null) return empty;

  const batch = input.batch ?? DEFAULT_BATCH;
  const result = { ...empty };

  if (await tableExists(db, "registration_ip_observations")) {
    const deleted = await db.query(
      `DELETE FROM registration_ip_observations
       WHERE id IN (
         SELECT id FROM registration_ip_observations
         WHERE created_at < now() - ($1::int * interval '1 day')
         LIMIT $2
       )`,
      [input.retentionDays, batch],
    );
    result.registrationIpObservations = deleted.rowCount ?? 0;
  }

  if (await tableExists(db, "user_device_fingerprints")) {
    const deleted = await db.query(
      `DELETE FROM user_device_fingerprints
       WHERE id IN (
         SELECT f.id FROM user_device_fingerprints f
         JOIN users u ON u.id = f.user_id
         WHERE u.deleted_at IS NOT NULL
         LIMIT $1
       )`,
      [batch],
    );
    result.deviceFingerprints = deleted.rowCount ?? 0;
  }

  if (await tableExists(db, "checkout_device_context")) {
    const deleted = await db.query(
      `DELETE FROM checkout_device_context
       WHERE id IN (
         SELECT c.id FROM checkout_device_context c
         JOIN orders o ON o.id = c.order_id
         WHERE EXISTS (
             SELECT 1 FROM fraud_decisions d
             WHERE d.order_id = o.id
               AND d.kind IN ('approved', 'rejected', 'delay_released')
           )
           OR (o.status IN ('expired', 'cancelled')
               AND NOT EXISTS (SELECT 1 FROM fraud_decisions d2 WHERE d2.order_id = o.id))
         LIMIT $1
       )`,
      [batch],
    );
    result.checkoutDeviceContext = deleted.rowCount ?? 0;
  }

  return result;
}
