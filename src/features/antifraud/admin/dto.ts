/**
 * DTOs de la cola de revisión antifraude (pedidos y recargas). Allowlist
 * explícita: nunca viajan tokens, hashes ni snapshots crudos del proveedor.
 */

export type ReviewQueueRow = {
  orderId: string;
  publicCode: string;
  currency: string;
  total: string;
  outcome: "demora" | "retencion" | null;
  kind: "assessment" | "assessment_failed";
  score: number | null;
  signalCodes: string[];
  amountBob: string | null;
  decidedAt: string;
};

export type ReviewQueuePage = {
  items: ReviewQueueRow[];
  nextCursor: string | null;
};

export type TopupReviewQueueRow = {
  topupId: string;
  userId: string;
  userEmail: string;
  createdAt: string;
  amountBob: string;
  amountUsd: string;
  amountUsdtExpected: string;
  fxRateToBob: string;
  status: "review";
  reviewReason: string | null;
  createdIp: string | null;
};

export type TopupReviewQueuePage = {
  items: TopupReviewQueueRow[];
  nextCursor: string | null;
};
