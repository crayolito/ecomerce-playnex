/**
 * Formato BOB sin aritmética float: el saldo llega como `numeric(14,2)` en texto.
 * Trabaja sobre los dígitos del string y devuelve `Bs 1.234,50`.
 */
export function formatBobAmount(value: string): string {
  const trimmed = value.trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (!match) return `Bs ${trimmed}`;
  const [, sign, integerPart, decimals = "00"] = match;
  const grouped = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const cents = decimals.padEnd(2, "0");
  return `Bs ${sign}${grouped},${cents}`;
}
