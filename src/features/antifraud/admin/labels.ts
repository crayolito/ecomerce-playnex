import type { FraudSignalCode } from "../domain/types";

/** Etiquetas legibles en español para la cola admin (señales, estados y motivos). */

export type FraudSignalContext = "order" | "topup";

const BASE_SIGNAL_LABELS: Record<FraudSignalCode, string> = {
  NEW_ACCOUNT_OR_EMAIL: "Cuenta nueva",
  HIGH_VALUE: "Monto alto",
  MANUAL_REVIEW_AMOUNT: "Monto de revisión manual",
  IP_BLOCKED: "IP bloqueada",
  MULTI_ACCOUNT_IP: "Multi-cuenta por IP",
  MULTI_ACCOUNT_FINGERPRINT: "Multi-cuenta por dispositivo",
  BURST_ORDERS: "Ráfaga de pedidos",
  FIRST_PURCHASE: "Primera compra",
  CRYPTO_PAYMENT: "Pago con cripto",
  ASSESSMENT_FAILED: "Evaluación fallida",
  SKIPPED: "Evaluación omitida",
  CURRENCY_RATE_MISSING: "Tasa de cambio faltante",
  DISPOSABLE_EMAIL: "Email desechable",
};

const TOPUP_SIGNAL_LABELS: Partial<Record<FraudSignalCode, string>> = {
  BURST_ORDERS: "Ráfaga de recargas",
  FIRST_PURCHASE: "Primera recarga",
};

export const FRAUD_SIGNAL_CODES = Object.keys(
  BASE_SIGNAL_LABELS,
) as FraudSignalCode[];

export function fraudSignalLabel(
  code: string,
  context: FraudSignalContext = "order",
): string {
  if (context === "topup" && code in TOPUP_SIGNAL_LABELS) {
    return TOPUP_SIGNAL_LABELS[code as FraudSignalCode] ?? BASE_SIGNAL_LABELS[code as FraudSignalCode];
  }
  return code in BASE_SIGNAL_LABELS
    ? BASE_SIGNAL_LABELS[code as FraudSignalCode]
    : "Otra señal de riesgo";
}

/** Separa `review_reason` (códigos CSV) en una lista estable sin duplicados. */
export function parseFraudReasonCodes(reason: string | null | undefined): string[] {
  if (!reason) return [];
  const out: string[] = [];
  for (const part of reason.split(",")) {
    const code = part.trim();
    if (code.length > 0 && !out.includes(code)) out.push(code);
  }
  return out;
}

export function toSignalLabels(
  codes: readonly string[] | null | undefined,
  context: FraudSignalContext,
): Array<{ code: string; label: string }> {
  if (!codes) return [];
  const out: Array<{ code: string; label: string }> = [];
  for (const code of codes) {
    if (!code || out.some((item) => item.code === code)) continue;
    out.push({ code, label: fraudSignalLabel(code, context) });
  }
  return out;
}

export function fraudReviewReasonLabel(
  kind: string,
  outcome: string | null,
): string {
  if (kind === "assessment_failed") return "Evaluación fallida";
  if (outcome === "retencion") return "Retención";
  if (outcome === "demora") return "Demora";
  return "Revisión manual";
}

const TOPUP_STATUS_LABELS: Record<string, string> = {
  created: "Creada",
  pending: "Pendiente",
  confirmed: "Confirmada",
  late_confirmed: "Confirmada tardía",
  expired: "Vencida",
  mismatch: "No coincide",
  review: "En revisión",
  rejected: "Rechazada",
};

export function walletTopupStatusLabel(status: string): string {
  return TOPUP_STATUS_LABELS[status] ?? "Estado desconocido";
}
