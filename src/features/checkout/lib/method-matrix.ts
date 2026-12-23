import "server-only";
import {
  CURRENCY_METHOD_MISMATCH,
  WALLET_NOT_FOR_GUEST,
} from "../../../lib/errors/codes";
import { BusinessError } from "../../../lib/errors/problem";
import type { StoreCurrency } from "../../product-detail/lib/price-fx";

export type CheckoutMethodCode = "qr_bob" | "wallet" | "binance_pay";

const METHODS_BY_CURRENCY: Record<StoreCurrency, ReadonlySet<CheckoutMethodCode>> =
  {
    BOB: new Set(["qr_bob", "wallet"]),
    USD: new Set(["binance_pay", "wallet"]),
  };

/** Matriz de métodos de una moneda (orden estable); la consume AC-MR-22. */
export function methodsOfCurrency(currency: StoreCurrency): CheckoutMethodCode[] {
  return [...METHODS_BY_CURRENCY[currency]];
}

export function assertPaymentMethodAllowed(input: {
  currency: StoreCurrency;
  methodCode: string;
  isGuest: boolean;
}): asserts input is {
  currency: StoreCurrency;
  methodCode: CheckoutMethodCode;
  isGuest: boolean;
} {
  const allowed = METHODS_BY_CURRENCY[input.currency];
  if (!allowed.has(input.methodCode as CheckoutMethodCode)) {
    throw new BusinessError(CURRENCY_METHOD_MISMATCH);
  }
  if (input.methodCode === "wallet" && input.isGuest) {
    throw new BusinessError(WALLET_NOT_FOR_GUEST);
  }
}
