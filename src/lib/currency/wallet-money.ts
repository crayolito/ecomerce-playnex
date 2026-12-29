/**
 * Wallet money rules shared by server and client (S9). The balance lives in
 * USD; Bs is only a view computed with the current rate. Exact BigInt math.
 */
import { formatMoney } from "./money";
import { resolveOrderDisplayMoney } from "./order-display";
import type { StoreCurrency } from "./store-currency";

const DECIMAL_RE = /^(\d+)(?:\.(\d+))?$/;
const MONEY_RE = /^(-?)(\d+)(?:\.(\d{1,2}))?$/;

export const WALLET_RATE_MISSING_NOTICE =
  "No hay tipo de cambio disponible. Te mostramos los montos en USD.";

function parse(value: string): { units: bigint; scale: number } {
  const match = DECIMAL_RE.exec(value.trim());
  if (!match) throw new Error("decimal inválido");
  const frac = match[2] ?? "";
  return { units: BigInt(`${match[1]}${frac}`), scale: frac.length };
}

export function formatWalletCents(cents: bigint): string {
  const digits = cents.toString().padStart(3, "0");
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/** Exact `(amountBob / fx) * 100` as a fraction. */
export function usdCentsRatio(
  amountBob: string,
  fxRate: string,
): { numerator: bigint; denominator: bigint } {
  const amount = parse(amountBob);
  const rate = parse(fxRate);
  if (rate.units === BigInt(0)) throw new Error("división por cero");
  return {
    numerator: amount.units * BigInt(`1${"0".repeat(rate.scale + 2)}`),
    denominator: rate.units * BigInt(`1${"0".repeat(amount.scale)}`),
  };
}

/**
 * USD credited or debited for a BOB amount (half-up). A positive amount never
 * becomes 0, which the ledger rejects; same floor as migration 0053.
 */
export function walletUsdFromBob(amountBob: string, fxRate: string): string {
  const { numerator, denominator } = usdCentsRatio(amountBob, fxRate);
  if (numerator === BigInt(0)) return "0.00";
  const cents = (numerator * BigInt(2) + denominator) / (denominator * BigInt(2));
  return formatWalletCents(cents > BigInt(0) ? cents : BigInt(1));
}

export type WalletView = {
  currency: StoreCurrency;
  fxRate: string | null;
  rateMissing: boolean;
};

export function resolveWalletView(requested: StoreCurrency, fxRate: string | null): WalletView {
  if (requested === "BOB" && fxRate === null) {
    return { currency: "USD", fxRate: null, rateMissing: true };
  }
  return { currency: requested, fxRate, rateMissing: false };
}

function formatSigned(value: string, currency: StoreCurrency, fxRate: string | null): string {
  const match = MONEY_RE.exec(value.trim());
  if (!match) throw new Error("formatWalletAmount: monto decimal inválido");
  const [, sign, whole, frac = ""] = match;
  const cents = BigInt(`${whole}${frac.padEnd(2, "0")}`);
  const magnitude = formatWalletCents(cents);
  const shown =
    fxRate === null
      ? magnitude
      : resolveOrderDisplayMoney({
          amount: magnitude,
          orderCurrency: "USD",
          fxRateToBob: fxRate,
          viewCurrency: currency,
        }).amount;
  const formatted = formatMoney(shown, currency);
  return sign ? formatted.replace(" ", " -") : formatted;
}

export function formatWalletAmount(amountUsd: string, view: WalletView): string {
  return view.currency === "BOB"
    ? formatSigned(amountUsd, "BOB", view.fxRate)
    : formatSigned(amountUsd, "USD", null);
}

export type WalletEntryMoney =
  | { kind: "usd"; amountUsd: string; balanceAfterUsd: string }
  | { kind: "historical"; amountBob: string; balanceAfterBob: string };

export function formatWalletEntry(
  entry: WalletEntryMoney,
  view: WalletView,
): { amount: string; balanceAfter: string; historical: boolean } {
  if (entry.kind === "historical") {
    return {
      amount: formatSigned(entry.amountBob, "BOB", null),
      balanceAfter: formatSigned(entry.balanceAfterBob, "BOB", null),
      historical: true,
    };
  }
  return {
    amount: formatWalletAmount(entry.amountUsd, view),
    balanceAfter: formatWalletAmount(entry.balanceAfterUsd, view),
    historical: false,
  };
}

/** Admin label; historical refunds closed before the conversion only have Bs. */
export function formatRefundAmount(amountUsd: string | null | undefined, amountBob: string): string {
  return amountUsd ? `${amountUsd} USD` : `${amountBob} BOB`;
}
