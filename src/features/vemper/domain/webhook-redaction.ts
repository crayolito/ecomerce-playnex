/**
 * Redacción del body del webhook de Vemper (AC-RED-1). El cuerpo completo
 * incluye `gift_cards` con `code`/`pin` (canjeables) y `error_message`; nada
 * de eso se persiste. La allowlist es CERRADA: solo campos escalares de
 * diagnóstico y el conteo de tarjetas, nunca su contenido.
 */
export type RedactedWebhookBody = Record<string, unknown>;

/** Campos escalares de diagnóstico seguros de persistir, tal cual llegan. */
const SCALAR_ALLOWLIST = [
  "id",
  "external_order_id",
  "order_id",
  "status",
  "total_amount",
] as const;

export function redactVemperWebhookPayload(
  payload: Record<string, unknown>,
): RedactedWebhookBody {
  const redacted: RedactedWebhookBody = {};
  for (const key of SCALAR_ALLOWLIST) {
    const value = payload[key];
    // Solo escalares: objetos, arrays, booleanos y null se omiten porque la
    // allowlist es de campos de diagnóstico, no de estructura arbitraria.
    if (typeof value === "string" || typeof value === "number") {
      redacted[key] = value;
    }
  }
  // El conteo es lo único que se deriva de `gift_cards`; los elementos
  // (`code`/`pin`/`serial_number`/`value`) nunca se copian.
  redacted.gift_cards_count = Array.isArray(payload.gift_cards)
    ? payload.gift_cards.length
    : 0;
  return redacted;
}
