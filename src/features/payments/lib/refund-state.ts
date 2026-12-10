/**
 * Dominio puro de reembolsos (sin `pg`, sin reloj): transiciones, tope por ítem
 * y compuerta de liberación antifraude. Todo string decimal, aritmética en centavos.
 */
import { compareDecimals } from "./money";

export type RefundStatus = "requested" | "approved" | "done" | "rejected";

export type RefundTransitionErrorCode =
  | "REFUND_ALREADY_PROCESSED"
  | "REFUND_ACTION_NOT_ALLOWED"
  | "REFUND_REJECT_REASON_REQUIRED";

export type Transition =
  | { ok: true; next: RefundStatus }
  | { ok: false; code: RefundTransitionErrorCode };

export type ApproveTransition =
  | { ok: true; next: RefundStatus; credit: boolean }
  | { ok: false; code: RefundTransitionErrorCode };

const DECIMAL_RE = /^(\d+)(?:\.(\d+))?$/;

/** Decimal positivo (o cero) a centavos. Más de 2 decimales = dato inválido. */
export function toCents(value: string): bigint {
  const match = DECIMAL_RE.exec(value);
  if (!match) throw new Error("decimal inválido");
  const frac = match[2] ?? "";
  if (frac.length > 2) throw new Error("decimal inválido");
  return BigInt(`${match[1]}${frac.padEnd(2, "0")}`);
}

export function fromCents(cents: bigint): string {
  const negative = cents < BigInt(0);
  const abs = negative ? -cents : cents;
  const digits = abs.toString().padStart(3, "0");
  return `${negative ? "-" : ""}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

export function addDecimals(a: string, b: string): string {
  return fromCents(toCents(a) + toCents(b));
}

export function planApprove(input: {
  status: RefundStatus;
  destination: "wallet" | "original_method";
  orderHasUser: boolean;
}): ApproveTransition {
  if (input.status !== "requested") {
    return { ok: false, code: "REFUND_ALREADY_PROCESSED" };
  }
  if (input.destination === "wallet" && !input.orderHasUser) {
    return { ok: false, code: "REFUND_ACTION_NOT_ALLOWED" };
  }
  if (input.destination === "wallet") {
    return { ok: true, next: "done", credit: true };
  }
  return { ok: true, next: "approved", credit: false };
}

export function planReject(input: {
  status: RefundStatus;
  reason: string;
}): Transition {
  if (input.status === "done" || input.status === "rejected") {
    return { ok: false, code: "REFUND_ALREADY_PROCESSED" };
  }
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length === 0 || reason.length > 300) {
    return { ok: false, code: "REFUND_REJECT_REASON_REQUIRED" };
  }
  return { ok: true, next: "rejected" };
}

/**
 * AC-R-08: tope POR ÍTEM. La suma de activos/done del ítem más el candidato no
 * puede superar el monto reembolsable de la línea (prorrateo ya capado).
 */
export function exceedsPaid(input: {
  itemActiveSumBob: string;
  candidateBob: string;
  itemRefundableBob: string;
}): boolean {
  const total = addDecimals(input.itemActiveSumBob, input.candidateBob);
  return compareDecimals(total, input.itemRefundableBob) > 0;
}

export type FraudDecisionKind =
  | "assessment"
  | "skipped"
  | "assessment_failed"
  | "approved"
  | "delay_released"
  | "rejected";

export type FraudOutcome = "normal" | "demora" | "retencion";

/**
 * AC-R-24: liberado ⇔ última decisión `approved`/`delay_released`, o
 * `assessment`/`skipped` con outcome `normal`. Sin decisión = no liberado.
 */
export function isReleasedForRefund(input: {
  latest: { kind: FraudDecisionKind; outcome: FraudOutcome | null } | null;
}): boolean {
  const latest = input.latest;
  if (!latest) return false;
  if (latest.kind === "approved" || latest.kind === "delay_released") {
    return true;
  }
  if (
    (latest.kind === "assessment" || latest.kind === "skipped") &&
    latest.outcome === "normal"
  ) {
    return true;
  }
  return false;
}
