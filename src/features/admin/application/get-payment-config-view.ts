import "server-only";
import { openPaymentSecret } from "../../../lib/crypto/payment-secret";
import type { OpenPaymentSecretResult } from "../../../lib/crypto/payment-secret";
import { readCloudinaryUploadConfig } from "../../../lib/cloudinary/sign-upload";
import {
  PAYMENT_METHOD_SCHEMAS,
  type CredentialFieldSchema,
} from "../../payments/domain/payment-method-schema";
import { maskCredential } from "../../payments/domain/credential-mask";
import {
  isPaymentMethodAvailable,
  resolveCheckoutMode,
  type PaymentCheckoutMode,
} from "../../payments/domain/method-registry";
import { loadBinancePayConfig, type EnvLike } from "../../payments/lib/binance-config";
import { isBinanceSapiConfigured } from "../../payments/lib/binance-sapi-config";
import {
  readCredentialRows,
  readQrStatusSummary,
  readSupportEmail,
  type QrStatusSummary,
  type ReadDb,
  type StoredCredentialRow,
} from "../data/payment-config-repository";

export type PaymentCredentialSource =
  | "database"
  | "environment"
  | "missing"
  | "unavailable";

export type PaymentConfigFieldView = {
  fieldKey: string;
  label: string;
  configured: boolean;
  maskedHint: string | null;
  maskPolicyKind: "prefix" | "opaque";
  updatedAt: string | null;
  updatedBy: string | null;
  source: PaymentCredentialSource;
  /** Versión optimista para `savePaymentCredential` (0 si no hay fila en DB). */
  version: number;
};

export type PaymentConfigMethodView = {
  methodCode: string;
  label: string;
  currency: string;
  mode: PaymentCheckoutMode;
  source: PaymentCredentialSource;
  available: boolean;
  qr: QrStatusSummary;
  fields: PaymentConfigFieldView[];
  pendingDocumentation: string | null;
};

export type PaymentConfigView = {
  methods: PaymentConfigMethodView[];
  supportEmailConfigured: boolean;
  cloudinaryConfigured: boolean;
  /** Flag booleano de credenciales SAPI en entorno; nunca expone valores. */
  binanceSapiConfigured: boolean;
};

export type OpenSecretFn = (
  blob: Buffer | Uint8Array,
  ctx: { methodCode: string; fieldKey: string },
) => OpenPaymentSecretResult;

export type PaymentConfigViewDeps = {
  db: ReadDb;
  env?: EnvLike;
  openSecret?: OpenSecretFn;
};

type ResolvedMethodCredentials = {
  source: PaymentCredentialSource;
  fields: PaymentConfigFieldView[];
};

function buildFieldsFromDatabase(
  methodCode: string,
  fields: readonly CredentialFieldSchema[],
  rows: StoredCredentialRow[],
  values: Map<string, string>,
): PaymentConfigFieldView[] {
  const rowByField = new Map(rows.map((row) => [row.fieldKey, row]));
  return fields.map((field) => {
    const value = values.get(field.fieldKey) ?? "";
    const row = rowByField.get(field.fieldKey);
    return {
      fieldKey: field.fieldKey,
      label: field.label,
      configured: true,
      maskedHint: maskCredential(value, field.mask),
      maskPolicyKind: field.mask.kind,
      updatedAt: row?.updatedAt ?? null,
      updatedBy: row?.updatedBy ?? null,
      source: "database" as const,
      version: row?.version ?? 0,
    };
  });
}

function buildFieldsUnavailable(
  fields: readonly CredentialFieldSchema[],
  rows: StoredCredentialRow[],
): PaymentConfigFieldView[] {
  const rowByField = new Map(rows.map((row) => [row.fieldKey, row]));
  return fields.map((field) => {
    const row = rowByField.get(field.fieldKey);
    return {
      fieldKey: field.fieldKey,
      label: field.label,
      configured: row !== undefined,
      maskedHint: null,
      maskPolicyKind: field.mask.kind,
      updatedAt: row?.updatedAt ?? null,
      updatedBy: row?.updatedBy ?? null,
      source: "unavailable" as const,
      version: row?.version ?? 0,
    };
  });
}

function buildFieldsFromEnv(
  fields: readonly CredentialFieldSchema[],
  env: EnvLike,
  methodSource: PaymentCredentialSource,
  rows: StoredCredentialRow[] = [],
): PaymentConfigFieldView[] {
  const rowByField = new Map(rows.map((row) => [row.fieldKey, row]));
  return fields.map((field) => {
    const raw = field.envVar ? env[field.envVar] : undefined;
    const value = typeof raw === "string" ? raw.trim() : "";
    const configured = value.length > 0;
    const row = rowByField.get(field.fieldKey);
    return {
      fieldKey: field.fieldKey,
      label: field.label,
      configured,
      maskedHint: configured ? maskCredential(value, field.mask) : null,
      maskPolicyKind: field.mask.kind,
      updatedAt: null,
      updatedBy: null,
      source: configured ? "environment" : methodSource === "unavailable" ? "unavailable" : "missing",
      // La versión sale de la fila DB si existe; 0 permite crear la primera.
      version: row?.version ?? 0,
    };
  });
}

async function resolveMethodCredentials(input: {
  db: ReadDb;
  env: EnvLike;
  methodCode: string;
  fields: readonly CredentialFieldSchema[];
  openSecret: OpenSecretFn;
}): Promise<ResolvedMethodCredentials> {
  const rows = await readCredentialRows(input.db, input.methodCode);
  if (rows.length > 0) {
    const allowed = new Set(input.fields.map((field) => field.fieldKey));
    const values = new Map<string, string>();
    for (const row of rows) {
      if (!allowed.has(row.fieldKey)) continue;
      const opened = input.openSecret(row.valueEnc, {
        methodCode: input.methodCode,
        fieldKey: row.fieldKey,
      });
      if (!opened.ok) {
        return {
          source: "unavailable",
          fields: buildFieldsUnavailable(input.fields, rows),
        };
      }
      values.set(row.fieldKey, opened.value);
    }
    if (values.size === input.fields.length) {
      return {
        source: "database",
        fields: buildFieldsFromDatabase(
          input.methodCode,
          input.fields,
          rows,
          values,
        ),
      };
    }
  }

  if (input.methodCode === "binance_pay") {
    const complete = loadBinancePayConfig(input.env) !== null;
    const source: PaymentCredentialSource = complete ? "environment" : "missing";
    return {
      source,
      fields: buildFieldsFromEnv(input.fields, input.env, source, rows),
    };
  }

  return {
    source: "missing",
    fields: buildFieldsFromEnv(input.fields, input.env, "missing", rows),
  };
}

/**
 * DTO de solo lectura para la UI admin (U4.3). Nunca incluye valores completos
 * ni `value_enc`; el enmascarado usa el helper único E2.
 */
export async function getPaymentConfigView(
  deps: PaymentConfigViewDeps,
): Promise<PaymentConfigView> {
  const env = deps.env ?? process.env;
  const openSecret = deps.openSecret ?? openPaymentSecret;
  const cloudinaryConfigured = readCloudinaryUploadConfig(env) !== null;
  const methods: PaymentConfigMethodView[] = [];

  for (const schema of Object.values(PAYMENT_METHOD_SCHEMAS)) {
    const resolved = await resolveMethodCredentials({
      db: deps.db,
      env,
      methodCode: schema.methodCode,
      fields: schema.fields,
      openSecret,
    });
    const qr = await readQrStatusSummary(deps.db, schema.methodCode);
    const mode =
      resolveCheckoutMode(schema.methodCode, env) ??
      (schema.methodCode === "qr_bob" ? "manual_qr" : "fixed_qr");
    const available = isPaymentMethodAvailable({
      methodCode: schema.methodCode,
      mode,
      qrPublishedVerified: qr.status === "published",
      cloudinaryConfigured,
      completeCredentials:
        resolved.source === "database" || resolved.source === "environment",
    });
    methods.push({
      methodCode: schema.methodCode,
      label: schema.label,
      currency: schema.currency,
      mode,
      source: resolved.source,
      available,
      qr,
      fields: resolved.fields,
      pendingDocumentation: schema.pendingDocumentation,
    });
  }

  const supportEmail = await readSupportEmail(deps.db);
  const binanceSapiConfigured = isBinanceSapiConfigured(env);
  return {
    methods,
    supportEmailConfigured: supportEmail !== null,
    cloudinaryConfigured,
    binanceSapiConfigured,
  };
}
