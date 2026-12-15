import { allowlistFor } from "./events";
import { deliveryTypeLabel, itemStatusLabel } from "./labels";
import type {
  EmailEventId,
  EmailVariables,
  OrderEmailSystemBlock,
} from "./types";

/**
 * Valores de muestra deterministas para la preview del Admin y el `body_html`
 * que se guarda por versión: sin credenciales, sin PII y sin tokens reales.
 * Las URLs son del dominio público de la tienda con un token de mentira.
 */

const SAMPLE_URL_BASE = "https://playnexstore.com";
const SAMPLE_TOKEN = "PRUEBA-NO-REAL";

const SAMPLE_VALUES: Partial<Record<string, string>> = {
  fullName: "Ana Pérez",
  status: "aprobado",
  orderCode: "PX-000123",
  orderTotal: "BOB 250.00",
  orderUrl: `${SAMPLE_URL_BASE}/pedido/${SAMPLE_TOKEN}`,
  supportUrl: `${SAMPLE_URL_BASE}/soporte`,
  expiresInHours: "24",
  expiresInMinutes: "30",
  verifyUrl: `${SAMPLE_URL_BASE}/cuenta/verificar?token=${SAMPLE_TOKEN}`,
  resetUrl: `${SAMPLE_URL_BASE}/cuenta/recuperar?token=${SAMPLE_TOKEN}`,
  loginUrl: `${SAMPLE_URL_BASE}/cuenta/ingresar`,
  createPasswordUrl: `${SAMPLE_URL_BASE}/cuenta/crear-clave?token=${SAMPLE_TOKEN}`,
  forgotUrl: `${SAMPLE_URL_BASE}/cuenta/recuperar`,
  methodLabel: "Binance Pay",
  entityKind: "credential",
  fieldLabel: "API Key",
  version: "v1",
  change: "actualizada",
  maskedHint: "ABCD••••••••",
  sha256Short: "a1b2c3d4",
  actorLabel: "admin@playnexstore.com",
  at: "2026-12-14T15:00:00.000Z",
  correlationId: "00000000-0000-4000-8000-000000000000",
};

/** Un valor por cada variable de la allowlist del evento. */
export function sampleVariablesFor(id: EmailEventId): EmailVariables {
  const variables: Record<string, string> = {};
  for (const spec of allowlistFor(id)) {
    const sample = SAMPLE_VALUES[spec.name];
    if (sample === undefined) {
      throw new Error(`Sin valor de muestra para la variable ${spec.name}`);
    }
    variables[spec.name] = sample;
  }
  return variables;
}

/**
 * Bloque de sistema de muestra para la preview y el `body_html` guardado:
 * determinista, sin PII ni datos reales de un pedido.
 */
export function sampleOrderSystemBlock(): OrderEmailSystemBlock {
  return {
    orderCode: "PX-000123",
    items: [
      {
        productTitle: "Suscripción mensual",
        variantName: "Plan estándar",
        quantity: 1,
        lineTotal: "BOB 150.00",
        statusLabel: itemStatusLabel("delivered"),
        deliveryLabel: deliveryTypeLabel("provider_code"),
      },
      {
        productTitle: "Recarga de prueba",
        variantName: "Paquete chico",
        quantity: 1,
        lineTotal: "BOB 100.00",
        statusLabel: itemStatusLabel("awaiting_manual"),
        deliveryLabel: deliveryTypeLabel("manual_chat"),
      },
    ],
    total: "BOB 250.00",
    orderUrl: `${SAMPLE_URL_BASE}/pedido/${SAMPLE_TOKEN}`,
    supportUrl: `${SAMPLE_URL_BASE}/soporte`,
    supportEmail: "soporte@playnexstore.com",
  };
}
