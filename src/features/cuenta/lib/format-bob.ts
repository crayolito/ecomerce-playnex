import { formatMoney } from "../../../lib/currency/money";

/**
 * Formato BOB de un `numeric(14,2)` en texto (saldo de billetera).
 * Delegado al formateador único; el monto llega con signo opcional.
 */
export function formatBobAmount(value: string): string {
  const trimmed = value.trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (!match) return `Bs ${trimmed}`;
  const [, sign, integerPart, decimals = "00"] = match;
  const canonical = `${integerPart}.${decimals.padEnd(2, "0")}`;
  const formatted = formatMoney(canonical, "BOB");
  return sign ? formatted.replace("Bs ", `Bs ${sign}`) : formatted;
}
