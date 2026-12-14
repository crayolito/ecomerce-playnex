import "server-only";
import { getPool } from "../db/pool";
import type { Queryable } from "../db/queryable";
import { newCorrelationId } from "../errors/correlation";
import { describeError, logEvent } from "../log/app-log";

/**
 * WhatsApp de soporte del storefront (specs/home-editable D8): única fuente
 * `store_settings.support_whatsapp`. `NULL`/vacío ⇒ `null` (canal oculto, sin
 * placeholder inventado). El enlace `wa.me` usa solo los dígitos.
 *
 * Vive en `src/lib/support` para que el chrome y el home lo compartan sin que
 * `lib` dependa de una feature (regla de capas). Mismo contrato que
 * `buildSupportChannels` de `features/support`.
 */
export function whatsappHrefFromSetting(value: string | null | undefined): string | null {
  const digits = value?.replace(/\D/g, "") ?? "";
  return digits.length > 0 ? `https://wa.me/${digits}` : null;
}

function safeLogMessage(error: unknown): string {
  return describeError(error).replace(/<[^>]*>/g, " ").replace(/[<>]/g, "");
}

export async function getShopSupportWhatsapp(
  db: Queryable = getPool(),
  logger: typeof logEvent = logEvent,
): Promise<string | null> {
  try {
    const result = await db.query<{ support_whatsapp: string | null }>(
      `SELECT support_whatsapp FROM store_settings WHERE id = true`,
    );
    const raw = result.rows[0]?.support_whatsapp ?? null;
    return whatsappHrefFromSetting(raw);
  } catch (error) {
    logger("error", "home.support.error", {
      correlationId: newCorrelationId(),
      message: safeLogMessage(error),
    });
    return null;
  }
}
