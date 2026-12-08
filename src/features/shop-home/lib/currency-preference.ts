import {
  CURRENCY_COOKIE,
  CURRENCY_COOKIE_MAX_AGE_SEC,
  isStoreCurrency,
  type StoreCurrency,
} from "../../../lib/currency/store-currency";

/** Solo navegador: el selector escribe la preferencia; el servidor la revalida al resolver el precio. */
const listeners = new Set<() => void>();

export function subscribeCurrencyPreference(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

/** `null` si el usuario nunca eligió (el header usa entonces el default que llega por props). */
export function readStoredCurrency(): StoreCurrency | null {
  const prefix = `${CURRENCY_COOKIE}=`;
  const entry = document.cookie.split("; ").find((part) => part.startsWith(prefix));
  const value = entry?.slice(prefix.length);
  return isStoreCurrency(value) ? value : null;
}

export function storeCurrencyPreference(currency: StoreCurrency): void {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${CURRENCY_COOKIE}=${currency}; Path=/; Max-Age=${CURRENCY_COOKIE_MAX_AGE_SEC}; SameSite=Lax${secure}`;
  listeners.forEach((listener) => listener());
}
