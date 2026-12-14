import "server-only";
import { CONFIG_MISSING, KEYRING_INVALID } from "../../../lib/errors/codes";
import { openPaymentSecret } from "../../../lib/crypto/payment-secret";
import {
  PAYMENT_METHOD_SCHEMAS,
  type CredentialFieldSchema,
} from "../domain/payment-method-schema";
import {
  loadBinancePayConfig,
  type BinancePayConfig,
  type EnvLike,
} from "../lib/binance-config";

/**
 * Resolución DB cifrada → fallback env legado → missing/unavailable
 * (specs/pagos-config-admin, AC-PC-03/21/22). No cachea: el caché vive en
 * `payment-credentials-cache.ts`.
 */
export type CredentialsDb = {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
};

export type PaymentSecretOpener = (
  blob: Buffer | Uint8Array,
  ctx: { methodCode: string; fieldKey: string },
) => ReturnType<typeof openPaymentSecret>;

export type PaymentCredentialsKeyring = {
  open: PaymentSecretOpener;
};

export type PaymentCredentialsSource =
  | "database"
  | "environment"
  | "missing"
  | "unavailable";

export type PaymentCredentialsErrorCode =
  | typeof CONFIG_MISSING
  | typeof KEYRING_INVALID
  | "DB_ERROR";

export type ResolvedPaymentMethodCredentials = {
  methodCode: string;
  source: PaymentCredentialsSource;
  values: BinancePayConfig | null;
  error?: PaymentCredentialsErrorCode;
};

export type ResolvePaymentCredentialsDeps = {
  db: CredentialsDb;
  env?: EnvLike;
  keyring?: PaymentCredentialsKeyring;
};

const DEFAULT_KEYRING: PaymentCredentialsKeyring = {
  open: openPaymentSecret,
};

const BINANCE_FIELD_TO_CONFIG: Readonly<Record<string, keyof BinancePayConfig>> = {
  api_key: "apiKey",
  api_secret: "apiSecret",
  merchant_id: "merchantId",
  webhook_public_key: "webhookPublicKey",
  base_url: "baseUrl",
};

type CredentialRow = {
  field_key: string;
  value_enc: Uint8Array;
};

function unavailable(error: PaymentCredentialsErrorCode): ResolvedPaymentMethodCredentials {
  return { methodCode: "binance_pay", source: "unavailable", values: null, error };
}

function resolveFromEnv(
  env: EnvLike,
  methodCode: string,
): ResolvedPaymentMethodCredentials {
  const config = loadBinancePayConfig(env);
  if (!config) {
    return { methodCode, source: "missing", values: null };
  }
  return { methodCode, source: "environment", values: config };
}

/**
 * Devuelve las credenciales de `binance_pay` según la matriz DB×env×keyring:
 * - DB con las 5 filas y descifrado OK → `database` (ignora env).
 * - DB incompleta → fallback env (`environment` o `missing`).
 * - DB con filas pero keyring ausente/corrupto o descifrado fallido → `unavailable`.
 */
export async function resolveBinancePayCredentials(
  deps: ResolvePaymentCredentialsDeps,
): Promise<ResolvedPaymentMethodCredentials> {
  const env = deps.env ?? process.env;
  const keyring = deps.keyring ?? DEFAULT_KEYRING;

  let rows: CredentialRow[];
  try {
    const result = await deps.db.query(
      `SELECT field_key, value_enc
         FROM payment_method_credentials
        WHERE method_code = 'binance_pay'`,
    );
    rows = [];
    for (const rawRow of result.rows) {
      if (typeof rawRow !== "object" || rawRow === null) continue;
      if (!("field_key" in rawRow) || !("value_enc" in rawRow)) continue;
      const { field_key: fieldKey, value_enc: valueEnc } = rawRow;
      if (typeof fieldKey !== "string") continue;
      if (!(valueEnc instanceof Uint8Array)) continue;
      rows.push({ field_key: fieldKey, value_enc: Buffer.from(valueEnc) });
    }
  } catch {
    return unavailable("DB_ERROR");
  }

  if (rows.length === 0) {
    return resolveFromEnv(env, "binance_pay");
  }

  const allowedFields = new Map<string, CredentialFieldSchema>(
    PAYMENT_METHOD_SCHEMAS.binance_pay.fields.map((field) => [
      field.fieldKey,
      field,
    ]),
  );
  const decrypted = new Map<string, string>();
  for (const row of rows) {
    if (!allowedFields.has(row.field_key)) continue;
    const opened = keyring.open(row.value_enc, {
      methodCode: "binance_pay",
      fieldKey: row.field_key,
    });
    if (!opened.ok) {
      return unavailable(opened.code);
    }
    decrypted.set(row.field_key, opened.value);
  }

  if (decrypted.size !== PAYMENT_METHOD_SCHEMAS.binance_pay.fields.length) {
    // Juego incompleto: transición a env legado.
    return resolveFromEnv(env, "binance_pay");
  }

  const values: Partial<BinancePayConfig> = {};
  for (const [fieldKey, configKey] of Object.entries(BINANCE_FIELD_TO_CONFIG)) {
    const secret = decrypted.get(fieldKey);
    if (secret === undefined) {
      return resolveFromEnv(env, "binance_pay");
    }
    values[configKey] = secret;
  }
  if (
    !values.apiKey ||
    !values.apiSecret ||
    !values.merchantId ||
    !values.webhookPublicKey ||
    !values.baseUrl
  ) {
    return resolveFromEnv(env, "binance_pay");
  }

  return {
    methodCode: "binance_pay",
    source: "database",
    values: {
      apiKey: values.apiKey,
      apiSecret: values.apiSecret,
      merchantId: values.merchantId,
      webhookPublicKey: values.webhookPublicKey,
      baseUrl: values.baseUrl,
    },
  };
}

/** Alias de diseño: resuelve la configuración Binance desde DB/env. */
export async function resolveBinancePayConfig(
  deps: ResolvePaymentCredentialsDeps,
): Promise<ResolvedPaymentMethodCredentials> {
  return resolveBinancePayCredentials(deps);
}

/** Resolver genérico por método; `qr_bob` no tiene credenciales en v1. */
export async function resolvePaymentMethodCredentials(
  methodCode: string,
  deps: ResolvePaymentCredentialsDeps,
): Promise<ResolvedPaymentMethodCredentials> {
  if (methodCode === "binance_pay") return resolveBinancePayCredentials(deps);
  if (methodCode === "qr_bob") {
    return { methodCode: "qr_bob", source: "missing", values: null };
  }
  return { methodCode, source: "unavailable", values: null, error: "DB_ERROR" };
}
