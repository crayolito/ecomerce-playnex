import type { CheckoutMethodCode } from "../../checkout/lib/method-matrix";

/**
 * Mapeo de ids de método de la UI (`binance-pay`, `qr-boliviano`, `wallet`) a los
 * códigos reales del backend (`binance_pay`, `qr_bob`, `wallet`). El backend nunca
 * acepta el id de display (AC-SF-11).
 */

export const UI_METHOD_IDS = ["binance-pay", "qr-boliviano", "wallet"] as const;
export type UiMethodId = (typeof UI_METHOD_IDS)[number];

const UI_TO_METHOD: Record<UiMethodId, CheckoutMethodCode> = {
  "binance-pay": "binance_pay",
  "qr-boliviano": "qr_bob",
  wallet: "wallet",
};

const METHOD_TO_UI: Record<CheckoutMethodCode, UiMethodId> = {
  binance_pay: "binance-pay",
  qr_bob: "qr-boliviano",
  wallet: "wallet",
};

export function isUiMethodId(value: string): value is UiMethodId {
  return (UI_METHOD_IDS as readonly string[]).includes(value);
}

/** Id de UI → código real. Un id desconocido es un bug de la UI, no un input. */
export function toMethodCode(uiId: string): CheckoutMethodCode {
  if (!isUiMethodId(uiId)) throw new Error(`method-id-map: id desconocido ${uiId}`);
  return UI_TO_METHOD[uiId];
}

/** Código real → id de UI (display). Un código fuera del contrato es un bug del borde. */
export function toMethodUiId(code: string): UiMethodId {
  const uiId = METHOD_TO_UI[code as CheckoutMethodCode];
  if (!uiId) throw new Error(`method-id-map: código desconocido ${code}`);
  return uiId;
}
