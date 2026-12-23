/**
 * Contrato de vista de la recarga en cliente (espejo de `WalletTopupView` del
 * servidor): sin `token_hash`, `raw_confirmation` ni campos internos.
 */
export type WalletTopupStatus =
  | "created"
  | "pending"
  | "confirmed"
  | "late_confirmed"
  | "expired"
  | "mismatch"
  | "review"
  | "rejected";

export type WalletTopupFixedQr = {
  version: number;
  publicId: string;
  format: string;
  sha256: string;
  src: string;
};

export type WalletTopupClientView = {
  status: WalletTopupStatus;
  amountBob: string;
  baseUsdt: string;
  amountUsdtExpected: string;
  fxRateToBob: string;
  noteCode: string;
  expiresAt: string;
  createdAt: string;
  confirmedAt: string | null;
  fixedQr: WalletTopupFixedQr | null;
  failureReason: string | null;
  reviewReason: string | null;
};
