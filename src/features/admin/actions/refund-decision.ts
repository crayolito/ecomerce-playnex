"use server";

import {
  adminMarkRefundDone as markRefundDoneUseCase,
  approveRefundToOriginalMethod,
  approveRefundToWallet,
} from "../application/approve-refund";
import { rejectRefund } from "../application/reject-refund";
import { adminDeps } from "../data/admin-runtime";
import { refundDecisionAdapter } from "../infra/refund-decision-adapter";

/**
 * Decisión de reembolsos (AC-ORD-8/9/9b/10). Authz, rate limit y audit de la
 * superficie son de Admin; la transición de dinero y la outbox son de Pagos.
 * El input es `unknown`: el allowlist estricto lo aplica la capa de aplicación.
 */
export async function approveRefundToWalletAction(raw: unknown) {
  return approveRefundToWallet(adminDeps(), refundDecisionAdapter, raw);
}

export async function approveRefundToOriginalMethodAction(raw: unknown) {
  return approveRefundToOriginalMethod(adminDeps(), refundDecisionAdapter, raw);
}

export async function adminMarkRefundDoneAction(raw: unknown) {
  return markRefundDoneUseCase(adminDeps(), refundDecisionAdapter, raw);
}

export async function rejectRefundAction(raw: unknown) {
  return rejectRefund(adminDeps(), refundDecisionAdapter, raw);
}
