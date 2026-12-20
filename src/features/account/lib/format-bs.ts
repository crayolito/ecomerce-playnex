import { formatCents } from "../../../lib/currency/money";

/**
 * Formatea centavos enteros a display en bolivianos (Bs, es-BO).
 * Delegado al formateador único: misma salida que el resto del sitio.
 */
export function formatBs(centavos: number): string {
  return formatCents(centavos, "BOB");
}
