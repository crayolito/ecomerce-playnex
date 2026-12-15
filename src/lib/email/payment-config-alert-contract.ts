import { z } from "zod";

/**
 * Contrato productor↔consumidor del aviso de cambios de configuración de pagos
 * (specs/pagos-config-admin, AC-PC-04/13). Módulo compartido sin features.
 */
export const PAYMENT_CONFIG_ALERT_QUEUE = "email";
export const PAYMENT_CONFIG_ALERT_TYPE = "seguridad.payment_config_changed";
export const PAYMENT_CONFIG_ALERT_DEDUP_PREFIX =
  "security.payment_config_changed:";

export const PAYMENT_ALERT_CREDENTIAL_FIELD_KEYS = [
  "api_key",
  "api_secret",
  "merchant_id",
  "webhook_public_key",
  "base_url",
] as const;

export const PAYMENT_ALERT_METHOD_CODES = ["binance_pay", "qr_bob"] as const;

const paymentMethodCodeSchema = z.enum(PAYMENT_ALERT_METHOD_CODES);
const auditDateSchema = z.string().min(1).max(64);
const identifierSchema = z.string().min(1).max(200);
const maskedHintSchema = z.string().max(512);

const credentialAlertPayloadSchema = z
  .object({
    methodCode: paymentMethodCodeSchema,
    entityKind: z.literal("credential"),
    fieldKey: z.enum(PAYMENT_ALERT_CREDENTIAL_FIELD_KEYS),
    change: z.enum(["created", "updated"]),
    maskedHint: maskedHintSchema,
    actorUserId: identifierSchema,
    at: auditDateSchema,
    correlationId: identifierSchema,
  })
  .strict();

const qrAlertPayloadSchema = z
  .object({
    methodCode: paymentMethodCodeSchema,
    entityKind: z.literal("qr"),
    version: z.number().int().min(1).max(1_000_000),
    change: z.enum(["created", "published", "rollback"]),
    sha256: z.string().regex(/^[0-9a-f]{64}$/i),
    actorUserId: identifierSchema,
    at: auditDateSchema,
    correlationId: identifierSchema,
  })
  .strict();

export const paymentConfigAlertPayloadSchema = z.discriminatedUnion(
  "entityKind",
  [credentialAlertPayloadSchema, qrAlertPayloadSchema],
);

export type PaymentConfigAlertPayload = z.infer<
  typeof paymentConfigAlertPayloadSchema
>;
export type PaymentCredentialAlertPayload = z.infer<
  typeof credentialAlertPayloadSchema
>;
export type PaymentQrAlertPayload = z.infer<typeof qrAlertPayloadSchema>;

export const METHOD_LABELS: Record<
  (typeof PAYMENT_ALERT_METHOD_CODES)[number],
  string
> = {
  binance_pay: "Binance Pay",
  qr_bob: "QR BOB",
};

export const CREDENTIAL_FIELD_LABELS: Record<
  (typeof PAYMENT_ALERT_CREDENTIAL_FIELD_KEYS)[number],
  string
> = {
  api_key: "API Key",
  api_secret: "API Secret",
  merchant_id: "Merchant ID",
  webhook_public_key: "Clave pública del webhook",
  base_url: "URL base de la API",
};

export const PAYMENT_CHANGE_LABELS: Record<
  PaymentConfigAlertPayload["change"],
  string
> = {
  created: "creada",
  updated: "actualizada",
  published: "publicada",
  rollback: "restaurada por rollback",
};

export type PaymentConfigAlertVariables = {
  methodLabel: string;
  entityKind: "credential" | "qr";
  fieldLabel: string;
  version: string;
  change: string;
  maskedHint: string;
  sha256Short: string;
  actorLabel: string;
  at: string;
  correlationId: string;
  supportUrl: string;
};

export function buildPaymentConfigAlertVariables(
  payload: PaymentConfigAlertPayload,
  context: { actorLabel: string; supportUrl: string },
): PaymentConfigAlertVariables {
  const methodLabel = METHOD_LABELS[payload.methodCode];
  const fieldLabel =
    payload.entityKind === "credential"
      ? CREDENTIAL_FIELD_LABELS[payload.fieldKey]
      : "";
  const version =
    payload.entityKind === "qr" ? `v${payload.version}` : "";
  const maskedHint =
    payload.entityKind === "credential" ? payload.maskedHint : "";
  const sha256Short =
    payload.entityKind === "qr" ? payload.sha256.slice(0, 8) : "";
  return {
    methodLabel,
    entityKind: payload.entityKind,
    fieldLabel,
    version,
    change: PAYMENT_CHANGE_LABELS[payload.change],
    maskedHint,
    sha256Short,
    actorLabel: context.actorLabel,
    at: payload.at,
    correlationId: payload.correlationId,
    supportUrl: context.supportUrl,
  };
}

export function paymentConfigAlertDedupKey(auditLogId: string): string {
  return `${PAYMENT_CONFIG_ALERT_DEDUP_PREFIX}${auditLogId}`;
}
