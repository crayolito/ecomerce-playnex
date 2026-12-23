/**
 * Formato y copia del cobro Binance SAPI (S9). Lógica pura para test:
 * el monto se muestra/copia con los 5 decimales exactos y el código solo con
 * sus 5 caracteres, sin símbolos ni separadores.
 */

const DECIMAL_RE = /^(\d+)(?:\.(\d+))?$/;

/** Normaliza el decimal del servidor a 5 decimales de display/copia (sin redondear). */
export function formatBinanceAmount(amountExpected: string): string {
  const trimmed = amountExpected.trim();
  const match = DECIMAL_RE.exec(trimmed);
  if (!match) return trimmed;
  const whole = match[1]!;
  const fraction = match[2] ?? "";
  if (fraction.length > 5) return `${whole}.${fraction}`;
  return `${whole}.${fraction.padEnd(5, "0")}`;
}

export function binanceCopyValues(input: {
  amountExpected: string;
  noteCode: string;
}): { amount: string; noteCode: string } {
  return {
    amount: formatBinanceAmount(input.amountExpected),
    noteCode: input.noteCode.trim(),
  };
}

export type ClipboardWriter = {
  writeText: (text: string) => Promise<void>;
};

/** Copia exactamente `text`; nunca lanza y devuelve `false` si el port falla. */
export async function copyTextToClipboard(
  clipboard: ClipboardWriter | null | undefined,
  text: string,
): Promise<boolean> {
  if (!clipboard || typeof clipboard.writeText !== "function") return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
