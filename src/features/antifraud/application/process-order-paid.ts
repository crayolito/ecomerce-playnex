import "server-only";
import type { PoolClient } from "pg";
import { assessOrder, type AssessmentFailureCode } from "./assess-order";
import { loadFraudSettings } from "../data/fraud-settings";
import {
  insertDecision,
  findAssessmentDecision,
  isUniqueViolation,
} from "../data/fraud-decisions";
import { enqueueFraudJob, hasReleaseJob } from "../data/jobs";
import { insertAntifraudEvent } from "../data/events";
import { isDomainBlocked, isIpBlocked } from "../data/blocked-lists";
import { emailDomain } from "../domain/edge-checks";
import {
  loadPaymentMethod,
  loadSignalFacts,
  lockOrder,
} from "../data/order-signals";
import type { FraudSettingsSnapshot, FraudSignalCode } from "../domain/types";

export type ProcessOrderPaidInput = {
  orderId: string;
  paymentId: string | null;
  now?: Date;
};

export type ProcessOrderPaidResult =
  | { status: "noop"; reason: "not_found" | "not_paid" | "already_assessed" | "release_enqueued" }
  | { status: "skipped_disabled"; decisionId: string }
  | {
      status: "assessed";
      outcome: "normal" | "demora" | "retencion";
      score: number;
      decisionId: string;
      released: boolean;
      delayed: boolean;
    };

/**
 * Fallo de evaluación: NO libera nada y NO inventa decisión terminal.
 * El tick reintenta; al agotar intentos registra `assessment_failed` + retención.
 */
export class AssessmentRetryError extends Error {
  readonly code: AssessmentFailureCode;

  constructor(code: AssessmentFailureCode) {
    super(`antifraude: evaluación imposible (${code})`);
    this.name = "AssessmentRetryError";
    this.code = code;
  }
}

/**
 * TX-Assess (worker `order.paid`), fail-closed (AC-G1/G2/G4):
 * bloquea el pedido, deduplica por decisión terminal, evalúa y encola
 * `order.release` / `fraud.delay` o deja el pedido retenido.
 * Cualquier fallo de datos (tasa congelada, settings, señales) lanza
 * `AssessmentRetryError`: el pedido NO se libera por default.
 */
export async function processOrderPaid(
  db: PoolClient,
  input: ProcessOrderPaidInput,
): Promise<ProcessOrderPaidResult> {
  const now = input.now ?? new Date();

  const order = await lockOrder(db, input.orderId);
  if (!order) return { status: "noop", reason: "not_found" };
  if (order.status !== "paid") return { status: "noop", reason: "not_paid" };

  const already = await findAssessmentDecision(db, order.id);
  if (already) return { status: "noop", reason: "already_assessed" };

  // El pedido ya tiene `order.release` (normal/demora/approve previo): no re-evaluar.
  if (await hasReleaseJob(db, order.id)) {
    return { status: "noop", reason: "release_enqueued" };
  }

  const settings = await loadFraudSettings(db);
  if (settings === null) throw new AssessmentRetryError("SETTINGS_MISSING");

  if (!settings.enabled) {
    const decisionId = await insertDecision(db, {
      orderId: order.id,
      paymentId: input.paymentId,
      kind: "skipped",
      outcome: "normal",
      score: null,
      signalCodes: ["SKIPPED"],
      currency: order.currency,
      amountOriginal: order.total,
      fxRateToBob: order.fx_rate_to_bob,
      settingsSnapshot: settings,
      reason: "motor deshabilitado",
    });
    await enqueueFraudJob(db, {
      type: "order.release",
      orderId: order.id,
      paymentId: input.paymentId,
      runAt: now,
      via: "normal",
      releasedAt: now,
    });
    return { status: "skipped_disabled", decisionId };
  }

  const [paymentMethod, facts, ipHit, domainHit] = await Promise.all([
    loadPaymentMethod(db, { orderId: order.id, paymentId: input.paymentId }),
    loadSignalFacts(db, {
      orderId: order.id,
      userId: order.user_id,
      guestEmail: order.guest_email,
      orderCreatedAt: order.created_at,
      burstWindowMinutes: settings.burstWindowMinutes,
      now,
    }),
    // Spec §10/§11: en el gate la pertenencia a la lista fuerza retención,
    // con independencia de los toggles de borde (red de seguridad post-pago).
    isIpBlocked(db, order.created_ip),
    isDomainBlocked(db, emailDomain(order.buyer_email ?? "")),
  ]);

  const hardHoldCodes: FraudSignalCode[] = [];
  if (ipHit) hardHoldCodes.push("IP_BLOCKED");
  if (domainHit) hardHoldCodes.push("DISPOSABLE_EMAIL");

  const assessment = assessOrder(
    {
      currency: order.currency,
      total: order.total,
      fxRateToBob: order.fx_rate_to_bob,
      paymentMethod,
      accountAgeHours: facts.accountAgeHours,
      priorPaidLikeCount: facts.priorPaidLikeCount,
      recentOrdersInWindow: facts.recentOrdersInWindow,
      hardHold: hardHoldCodes.length > 0,
      hardHoldCodes,
    },
    settings,
  );
  if (!assessment.ok) throw new AssessmentRetryError(assessment.code);

  const decisionId = await recordAssessment(db, {
    orderId: order.id,
    paymentId: input.paymentId,
    amountBob: assessment.amountBob,
    currency: order.currency,
    amountOriginal: order.total,
    fxRateToBob: order.fx_rate_to_bob,
    score: assessment.score.score,
    codes: assessment.score.codes,
    outcome: assessment.outcome,
    settings,
  });

  if (assessment.outcome === "normal") {
    await enqueueFraudJob(db, {
      type: "order.release",
      orderId: order.id,
      paymentId: input.paymentId,
      runAt: now,
      via: "normal",
      releasedAt: now,
    });
    return {
      status: "assessed",
      outcome: "normal",
      score: assessment.score.score,
      decisionId,
      released: true,
      delayed: false,
    };
  }

  if (assessment.outcome === "demora") {
    const runAt = new Date(now.getTime() + settings.delayMinutes * 60_000);
    await enqueueFraudJob(db, {
      type: "fraud.delay",
      orderId: order.id,
      paymentId: input.paymentId,
      decisionId,
      runAt,
      releasedAt: now,
    });
    return {
      status: "assessed",
      outcome: "demora",
      score: assessment.score.score,
      decisionId,
      released: false,
      delayed: true,
    };
  }

  return {
    status: "assessed",
    outcome: "retencion",
    score: assessment.score.score,
    decisionId,
    released: false,
    delayed: false,
  };
}

async function recordAssessment(
  db: PoolClient,
  input: {
    orderId: string;
    paymentId: string | null;
    amountBob: string;
    currency: "BOB" | "USD";
    amountOriginal: string;
    fxRateToBob: string;
    score: number;
    codes: readonly FraudSignalCode[];
    outcome: "normal" | "demora" | "retencion";
    settings: FraudSettingsSnapshot;
  },
): Promise<string> {
  try {
    return await insertDecision(db, {
      orderId: input.orderId,
      paymentId: input.paymentId,
      kind: "assessment",
      outcome: input.outcome,
      score: input.score,
      signalCodes: input.codes,
      amountBob: input.amountBob,
      currency: input.currency,
      amountOriginal: input.amountOriginal,
      fxRateToBob: input.fxRateToBob,
      settingsSnapshot: input.settings,
    });
  } catch (err) {
    // Carrera con otro worker: el índice terminal ya registró la evaluación.
    if (isUniqueViolation(err)) {
      const existing = await findAssessmentDecision(db, input.orderId);
      if (existing) return existing.id;
    }
    throw err;
  }
}

/**
 * Al agotar reintentos: registra `assessment_failed` (retención + señal) y NO
 * libera el pedido. Idempotente por el índice terminal.
 */
export async function markAssessmentFailed(
  db: PoolClient,
  input: { orderId: string; paymentId: string | null; code: AssessmentFailureCode },
): Promise<boolean> {
  const order = await lockOrder(db, input.orderId);
  if (!order || order.status !== "paid") return false;
  if (await findAssessmentDecision(db, order.id)) return false;

  try {
    await insertDecision(db, {
      orderId: order.id,
      paymentId: input.paymentId,
      kind: "assessment_failed",
      outcome: "retencion",
      score: null,
      signalCodes: ["ASSESSMENT_FAILED"],
      currency: order.currency,
      amountOriginal: order.total,
      fxRateToBob: order.fx_rate_to_bob,
      reason: input.code,
    });
    await insertAntifraudEvent(db, {
      kind: "assessment_failed",
      signalCode: input.code,
      meta: { orderId: order.id, decision: "retencion" },
    });
    return true;
  } catch (err) {
    if (isUniqueViolation(err)) return false;
    throw err;
  }
}
