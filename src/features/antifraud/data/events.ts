import "server-only";
import type { Queryable } from "../../product-detail/lib/price-fx";

export type AntifraudEventKind =
  | "assessment_failed"
  | "approved"
  | "rejected"
  | "delay_released"
  | "skipped"
  | "edge_denied";

export type AntifraudEventInput = {
  kind: AntifraudEventKind;
  /** Código de señal/resultado (texto libre del núcleo). */
  signalCode: string;
  actorType?: "system" | "user";
  actorUserId?: string | null;
  meta?: Record<string, unknown>;
};

/** Claves que jamás entran a `meta` (AC-P1): el evento no guarda PII. */
const FORBIDDEN_META_KEY = /email|ip$|_ip|fingerprint|hash|password|token/i;

function assertNoPii(meta: Record<string, unknown> | undefined): void {
  if (!meta) return;
  for (const key of Object.keys(meta)) {
    if (FORBIDDEN_META_KEY.test(key)) {
      throw new Error(`antifraud_events: meta con dato prohibido (${key})`);
    }
  }
}

/**
 * Append-only (trigger `forbid_mutation`). Nunca guarda email/IP/hash crudos.
 * El actor `user` exige `actorUserId` (CHECK del esquema).
 */
export async function insertAntifraudEvent(
  db: Queryable,
  input: AntifraudEventInput,
): Promise<void> {
  const actorType = input.actorType ?? (input.actorUserId ? "user" : "system");
  assertNoPii(input.meta);
  await db.query(
    `INSERT INTO antifraud_events (kind, signal_code, actor_type, actor_user_id, meta)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [
      input.kind,
      input.signalCode,
      actorType,
      actorType === "user" ? (input.actorUserId ?? null) : null,
      JSON.stringify(input.meta ?? {}),
    ],
  );
}
