import { formatMoney } from "../../../lib/currency/money";
import { parseStoreCurrency } from "../../../lib/currency/store-currency";

/**
 * Formatea el total de una orden en su moneda real (USD/BOB); un valor
 * desconocido cae a BOB con el mismo formateador único del sitio.
 */
export function formatOrderTotal(value: string, currency: string): string {
  return formatMoney(value, parseStoreCurrency(currency));
}
