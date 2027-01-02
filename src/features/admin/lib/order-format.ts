import { formatAccountDate } from "../../account/lib/format-account-date";
import { formatStoreMoney } from "../../../lib/currency/money";
import { isStoreCurrency } from "../../../lib/currency/store-currency";

/**
 * Formato compartido del panel de pedidos. `created_at::text` llega como
 * `YYYY-MM-DD hh:mm:ss+00`: se presenta el día UTC, igual que el dashboard.
 */
export function formatOrderDay(iso: string): string {
  const day = iso.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? formatAccountDate(day) : iso;
}

/** Moneda explícita junto al importe; nunca convierte ni suma monedas. */
export function formatOrderAmount(amount: string, currency: string): string {
  return isStoreCurrency(currency) ? formatStoreMoney(amount, currency) : `${currency} ${amount}`;
}
