import "server-only";
import type { Queryable } from "../../product-detail/lib/price-fx";
import type { FraudOutcome } from "../domain/types";

/**
 * Vista del estado del pedido para el comprador (AC-C1/C2).
 * Allowlist explícita: NUNCA score, señales, razones, `releaseAt` ni fingerprint.
 */
export type ClientOrderView = {
  state: "procesando" | "listo";
  label: string;
};

export type ClientOrderViewFacts = {
  orderStatus: string;
  assessmentKind: "assessment" | "skipped" | "assessment_failed" | null;
  assessmentOutcome: FraudOutcome | null;
  hasResolution: boolean;
};

/**
 * Mapper puro: `paid` en demora/retención (o evaluación fallida) sin resolución
 * → «Procesando». El resto no expone nada del motor.
 */
export function clientOrderView(facts: ClientOrderViewFacts): ClientOrderView {
  const inReview =
    facts.orderStatus === "paid" &&
    !facts.hasResolution &&
    (facts.assessmentKind === "assessment_failed" ||
      (facts.assessmentKind === "assessment" &&
        (facts.assessmentOutcome === "demora" ||
          facts.assessmentOutcome === "retencion")));

  return inReview
    ? { state: "procesando", label: "Procesando" }
    : { state: "listo", label: "En preparación" };
}

type FactsRow = {
  order_status: string;
  assessment_kind: "assessment" | "skipped" | "assessment_failed" | null;
  assessment_outcome: FraudOutcome | null;
  has_resolution: boolean;
};

/** Lee solo lo necesario para el label; cero columnas del motor hacia el cliente. */
export async function loadClientOrderView(
  db: Queryable,
  orderId: string,
): Promise<ClientOrderView | null> {
  const result = await db.query<FactsRow>(
    `SELECT o.status AS order_status,
            a.kind AS assessment_kind,
            a.outcome AS assessment_outcome,
            EXISTS (
              SELECT 1 FROM fraud_decisions r
              WHERE r.order_id = o.id
                AND r.kind IN ('approved', 'rejected', 'delay_released')
            ) AS has_resolution
     FROM orders o
     LEFT JOIN LATERAL (
       SELECT kind, outcome FROM fraud_decisions d
       WHERE d.order_id = o.id
         AND d.kind IN ('assessment', 'skipped', 'assessment_failed')
       LIMIT 1
     ) a ON true
     WHERE o.id = $1`,
    [orderId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return clientOrderView({
    orderStatus: row.order_status,
    assessmentKind: row.assessment_kind,
    assessmentOutcome: row.assessment_outcome,
    hasResolution: row.has_resolution,
  });
}
