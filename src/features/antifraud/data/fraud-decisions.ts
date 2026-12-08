import "server-only";
import type { Queryable } from "../../product-detail/lib/price-fx";
import type {
  FraudOutcome,
  FraudSettingsSnapshot,
  FraudSignalCode,
} from "../domain/types";

export type DecisionKind =
  | "assessment"
  | "skipped"
  | "delay_released"
  | "approved"
  | "rejected"
  | "assessment_failed";

/** Etapas del índice único parcial (AC-G4): evaluación y resolución. */
export const ASSESSMENT_STAGE_KINDS = [
  "assessment",
  "skipped",
  "assessment_failed",
] as const;

export type TerminalDecision = {
  id: string;
  kind: DecisionKind;
  outcome: FraudOutcome | null;
  created_at: string;
};

/** Última decisión de evaluación del pedido (una sola vive por el índice parcial). */
export async function findAssessmentDecision(
  db: Queryable,
  orderId: string,
): Promise<TerminalDecision | null> {
  const result = await db.query<TerminalDecision>(
    `SELECT id, kind, outcome, created_at::text AS created_at
     FROM fraud_decisions
     WHERE order_id = $1
       AND kind IN ('assessment', 'skipped', 'assessment_failed')
     LIMIT 1`,
    [orderId],
  );
  return result.rows[0] ?? null;
}

/** Decisión de resolución (approved | rejected | delay_released), si existe. */
export async function findResolutionDecision(
  db: Queryable,
  orderId: string,
): Promise<TerminalDecision | null> {
  const result = await db.query<TerminalDecision>(
    `SELECT id, kind, outcome, created_at::text AS created_at
     FROM fraud_decisions
     WHERE order_id = $1
       AND kind IN ('approved', 'rejected', 'delay_released')
     LIMIT 1`,
    [orderId],
  );
  return result.rows[0] ?? null;
}

export type InsertDecisionInput = {
  orderId: string;
  paymentId: string | null;
  kind: DecisionKind;
  outcome: FraudOutcome | null;
  score?: number | null;
  signalCodes?: readonly FraudSignalCode[];
  amountBob?: string | null;
  currency?: "BOB" | "USD" | null;
  amountOriginal?: string | null;
  fxRateToBob?: string | null;
  settingsSnapshot?: FraudSettingsSnapshot | null;
  actorUserId?: string | null;
  reason?: string | null;
};

/** Insert append-only. El índice único terminal hace de idempotencia en base (AC-G4). */
export async function insertDecision(
  db: Queryable,
  input: InsertDecisionInput,
): Promise<string> {
  const actorType = input.actorUserId ? "user" : "system";
  const result = await db.query<{ id: string }>(
    `INSERT INTO fraud_decisions (
       order_id, payment_id, kind, outcome, score, signal_codes,
       amount_bob, currency, amount_original, fx_rate_to_bob,
       settings_snapshot, actor_type, actor_user_id, reason
     ) VALUES (
       $1, $2, $3, $4, $5, $6::text[],
       $7::numeric, $8, $9::numeric, $10::numeric,
       $11::jsonb, $12, $13, $14
     )
     RETURNING id`,
    [
      input.orderId,
      input.paymentId,
      input.kind,
      input.outcome,
      input.score ?? null,
      [...(input.signalCodes ?? [])],
      input.amountBob ?? null,
      input.currency ?? null,
      input.amountOriginal ?? null,
      input.fxRateToBob ?? null,
      JSON.stringify(input.settingsSnapshot ?? {}),
      actorType,
      input.actorUserId ?? null,
      input.reason ?? null,
    ],
  );
  return result.rows[0].id;
}

export function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { code?: unknown }).code === "23505"
  );
}
