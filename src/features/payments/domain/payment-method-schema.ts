import { PAYMENT_CREDENTIAL_INVALID } from "../../../lib/errors/codes";
import { DEFAULT_MASK_POLICY, type MaskPolicy } from "./credential-mask";

/**
 * Esquema en código de credenciales por método de pago (AC-PC-01).
 * No hay API para crear métodos ni campos: ampliar esto requiere desarrollo.
 */
export type PaymentMethodCode = "binance_pay" | "qr_bob";

export type CredentialValueKind = "secret" | "text" | "url";

export type CredentialFieldSchema = {
  fieldKey: string;
  label: string;
  /** Nombre de la variable de entorno legada mapeada 1:1 (solo binance_pay). */
  envVar: string | null;
  mask: MaskPolicy;
  valueKind: CredentialValueKind;
  maxLength: number;
};

export type CredentialGroupSchema = {
  id: string;
  label: string;
  fields: readonly CredentialFieldSchema[];
};

export type PaymentMethodSchema = {
  methodCode: PaymentMethodCode;
  label: string;
  currency: string;
  groups: readonly CredentialGroupSchema[];
  /** Vista plana de todos los campos permitidos del método. */
  fields: readonly CredentialFieldSchema[];
  /** Slots reservados sin documentación externa todavía. */
  pendingDocumentation: string | null;
};

const DEFAULT_PREFIX_MASK: MaskPolicy = DEFAULT_MASK_POLICY;
const OPAQUE_MASK: MaskPolicy = { kind: "opaque" };

const BINANCE_PAY_FIELDS: readonly CredentialFieldSchema[] = [
  {
    fieldKey: "api_key",
    label: "API Key",
    envVar: "BINANCE_PAY_API_KEY",
    mask: DEFAULT_PREFIX_MASK,
    valueKind: "secret",
    maxLength: 4_096,
  },
  {
    fieldKey: "api_secret",
    label: "API Secret",
    envVar: "BINANCE_PAY_API_SECRET",
    mask: OPAQUE_MASK,
    valueKind: "secret",
    maxLength: 16_384,
  },
  {
    fieldKey: "merchant_id",
    label: "Merchant ID",
    envVar: "BINANCE_PAY_MERCHANT_ID",
    mask: DEFAULT_PREFIX_MASK,
    valueKind: "text",
    maxLength: 4_096,
  },
  {
    fieldKey: "webhook_public_key",
    label: "Clave pública del webhook",
    envVar: "BINANCE_PAY_WEBHOOK_PUBLIC_KEY",
    mask: OPAQUE_MASK,
    valueKind: "secret",
    maxLength: 16_384,
  },
  {
    fieldKey: "base_url",
    label: "URL base de la API",
    envVar: "BINANCE_PAY_BASE_URL",
    mask: DEFAULT_PREFIX_MASK,
    valueKind: "url",
    maxLength: 2_048,
  },
];

const QR_BOB_GROUPS: readonly CredentialGroupSchema[] = [
  {
    id: "bank_api",
    label: "API del banco",
    fields: [],
  },
];

export const PAYMENT_METHOD_SCHEMAS: Readonly<
  Record<PaymentMethodCode, PaymentMethodSchema>
> = {
  binance_pay: {
    methodCode: "binance_pay",
    label: "Binance Pay",
    currency: "USDT",
    groups: [
      {
        id: "credentials",
        label: "Credenciales de API Binance Pay",
        fields: BINANCE_PAY_FIELDS,
      },
    ],
    fields: BINANCE_PAY_FIELDS,
    pendingDocumentation: null,
  },
  qr_bob: {
    methodCode: "qr_bob",
    label: "QR BOB",
    currency: "BOB",
    groups: QR_BOB_GROUPS,
    fields: [],
    pendingDocumentation: "Pendiente de documentación del banco",
  },
};

export function getPaymentMethodSchema(
  methodCode: string,
): PaymentMethodSchema | null {
  if (methodCode === "binance_pay" || methodCode === "qr_bob") {
    return PAYMENT_METHOD_SCHEMAS[methodCode];
  }
  return null;
}

export function isPaymentMethodCode(methodCode: string): methodCode is PaymentMethodCode {
  return methodCode === "binance_pay" || methodCode === "qr_bob";
}

export function getCredentialField(
  methodCode: string,
  fieldKey: string,
): CredentialFieldSchema | null {
  const schema = getPaymentMethodSchema(methodCode);
  if (!schema) return null;
  return schema.fields.find((field) => field.fieldKey === fieldKey) ?? null;
}

export type CredentialValidationResult =
  | { ok: true; value: string }
  | { ok: false; code: typeof PAYMENT_CREDENTIAL_INVALID; reason: string };

// Rechaza controles C0/C1 salvo saltos de línea/tab permitidos en PEM multilínea.
const FORBIDDEN_CONTROLS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u0080-\u009F]/;

function invalid(reason: string): CredentialValidationResult {
  return { ok: false, code: PAYMENT_CREDENTIAL_INVALID, reason };
}

function isValidHttpsUrl(value: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (!parsed.hostname) return false;
  if (parsed.username !== "" || parsed.password !== "") return false;
  if (parsed.search !== "" || parsed.hash !== "") return false;
  return true;
}

/**
 * Valida método/campo contra la allowlist y el valor según el tipo de campo.
 * Nunca escribe ni revela el valor recibido.
 */
export function validateCredentialField(
  methodCode: string,
  fieldKey: string,
  value: unknown,
): CredentialValidationResult {
  const method = getPaymentMethodSchema(methodCode);
  if (!method) return invalid("method_not_allowed");
  const field = method.fields.find((candidate) => candidate.fieldKey === fieldKey);
  if (!field) return invalid("field_not_allowed");
  if (typeof value !== "string") return invalid("value_type");

  const normalized = value.trim();
  if (normalized.length === 0) return invalid("empty");
  if (normalized.length > field.maxLength) return invalid("too_long");
  if (FORBIDDEN_CONTROLS.test(normalized)) return invalid("control_chars");

  if (field.valueKind === "url" && !isValidHttpsUrl(normalized)) {
    return invalid("url_invalid");
  }

  return { ok: true, value: normalized };
}
