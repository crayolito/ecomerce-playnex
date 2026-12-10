import "server-only";
import type { PoolClient } from "pg";
import { isReleasedForRefund } from "../../payments/lib/refund-state";
import type { OrderReleasePort } from "../../payments/ports/order-release-port";
import {
  findAssessmentDecision,
  findResolutionDecision,
  type TerminalDecision,
} from "../data/fraud-decisions";

/**
 * AC-R-24: la **decisión efectiva** es la última fila de `fraud_decisions`
 * del pedido por `created_at DESC, id DESC`; cada etapa tiene su índice único
 * parcial, así que se leen ambas y se elige la más reciente.
 */
export function pickLatestDecision(
  assessment: TerminalDecision | null,
  resolution: TerminalDecision | null,
): TerminalDecision | null {
  if (!assessment) return resolution;
  if (!resolution) return assessment;
  if (assessment.created_at > resolution.created_at) return assessment;
  if (resolution.created_at > assessment.created_at) return resolution;
  return assessment.id >= resolution.id ? assessment : resolution;
}

export function createAntifraudOrderReleasePort(): OrderReleasePort {
  return {
    async isReleasedForRefund(db: PoolClient, orderId: string): Promise<boolean> {
      const [assessment, resolution] = await Promise.all([
        findAssessmentDecision(db, orderId),
        findResolutionDecision(db, orderId),
      ]);
      return isReleasedForRefund({
        latest: pickLatestDecision(assessment, resolution),
      });
    },
  };
}
