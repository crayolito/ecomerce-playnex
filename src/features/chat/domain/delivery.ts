import type { DeliveryField } from "../../entrega/domain/types";
import type { ChatDeliveryAccount, ChatDeliveryFields } from "./types";

export const CHAT_DELIVERY_BODY_MAX = 4000;
export const CHAT_DELIVERY_TEXT_MAX = 500;
export const CHAT_DELIVERY_BODY_PREFIX = "Entrega —";

const FORBIDDEN_CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanText(
  raw: unknown,
  input: { max: number; required: boolean; trim?: boolean },
): string | null {
  if (raw === undefined || raw === null) return input.required ? null : "";
  if (typeof raw !== "string") return null;
  const value = input.trim === false ? raw : raw.trim();
  if (value.length === 0) return input.required ? null : "";
  if (value.length > input.max) return null;
  if (value.includes("<") || value.includes(">") || FORBIDDEN_CONTROL_CHARS.test(value)) {
    return null;
  }
  return value;
}

/** `code_pool`: exactamente `quantity` códigos no vacíos, sin duplicados. */
export function normalizeCodePool(
  raw: unknown,
  quantity: number,
): { kind: "code_pool"; codes: string[] } | null {
  if (!Number.isInteger(quantity) || quantity < 1) return null;
  if (!Array.isArray(raw) || raw.length !== quantity) return null;
  const codes: string[] = [];
  for (const item of raw) {
    const code = cleanText(item, { max: CHAT_DELIVERY_TEXT_MAX, required: true });
    if (!code) return null;
    if (codes.includes(code)) return null;
    codes.push(code);
  }
  return { kind: "code_pool", codes };
}

/** `account_pool`: exactamente `quantity` cuentas con email/password no vacíos. */
export function normalizeAccountPool(
  raw: unknown,
  quantity: number,
): { kind: "account_pool"; accounts: ChatDeliveryAccount[] } | null {
  if (!Number.isInteger(quantity) || quantity < 1) return null;
  if (!Array.isArray(raw) || raw.length !== quantity) return null;
  const accounts: ChatDeliveryAccount[] = [];
  for (const item of raw) {
    if (!isRecord(item)) return null;
    const email = cleanText(item.email, { max: 254, required: true });
    const password = cleanText(item.password, { max: 500, required: true });
    if (!email || !password) return null;
    const profile = cleanText(item.profile, { max: 200, required: false });
    if (profile === null) return null;
    const cutoffDate = cleanText(item.cutoffDate, { max: 100, required: false });
    if (cutoffDate === null) return null;
    accounts.push({
      email,
      password,
      ...(profile ? { profile } : {}),
      ...(cutoffDate ? { cutoffDate } : {}),
    });
  }
  return { kind: "account_pool", accounts };
}

/** Valida y normaliza el borrador según tipo de ítem y cantidad. */
export function normalizeDeliveryDraftFields(
  raw: unknown,
  manualFulfillmentType: "code_pool" | "account_pool",
  quantity: number,
): ChatDeliveryFields | null {
  if (!isRecord(raw)) return null;
  if (manualFulfillmentType === "code_pool") {
    if (raw.kind !== undefined && raw.kind !== "code_pool") return null;
    return normalizeCodePool(raw.codes, quantity);
  }
  if (raw.kind !== undefined && raw.kind !== "account_pool") return null;
  return normalizeAccountPool(raw.accounts, quantity);
}

/** Mensaje legible para el comprador a partir de los campos estructurados. */
export function formatDeliveryBody(
  productTitle: string,
  fields: ChatDeliveryFields,
): string {
  const title = productTitle.trim() || "Pedido";
  const lines: string[] = [`${CHAT_DELIVERY_BODY_PREFIX} ${title}`];
  if (fields.kind === "code_pool") {
    fields.codes.forEach((code, index) => {
      lines.push(`Código ${index + 1}: ${code}`);
    });
  } else if (fields.kind === "account_pool") {
    fields.accounts.forEach((account, index) => {
      const unit = `Unidad ${index + 1}`;
      lines.push(`${unit} · Correo: ${account.email}`);
      lines.push(`${unit} · Contraseña: ${account.password}`);
      if (account.profile) lines.push(`${unit} · Perfil: ${account.profile}`);
      if (account.cutoffDate) lines.push(`${unit} · Fecha de corte: ${account.cutoffDate}`);
    });
  } else {
    fields.fields.forEach((field) => {
      lines.push(`${field.label}: ${field.value}`);
    });
  }
  return lines.join("\n");
}

/** Filas `{label,value}` para el envelope cifrado de `deliveries`. */
export function deliveryFieldsToRows(
  fields: ChatDeliveryFields,
): DeliveryField[] {
  if (fields.kind === "code_pool") {
    return fields.codes.map((code, index) => ({
      label: `Código ${index + 1}`,
      value: code,
    }));
  }
  if (fields.kind === "fields") {
    return fields.fields.map((field) => ({
      label: field.label,
      value: field.value,
    }));
  }
  const rows: DeliveryField[] = [];
  fields.accounts.forEach((account, index) => {
    const unit = `Unidad ${index + 1}`;
    rows.push({ label: `${unit} · Correo`, value: account.email });
    rows.push({ label: `${unit} · Contraseña`, value: account.password });
    if (account.profile) rows.push({ label: `${unit} · Perfil`, value: account.profile });
    if (account.cutoffDate) {
      rows.push({ label: `${unit} · Fecha de corte`, value: account.cutoffDate });
    }
  });
  return rows;
}

/**
 * Parsea `delivery_fields` jsonb persistido por el servidor (nunca input del
 * cliente en `complete`). Valida forma y cantidad; `null` ⇒ contenido inválido.
 */
export function parseStoredDeliveryFields(
  raw: unknown,
  manualFulfillmentType: "code_pool" | "account_pool",
  quantity: number,
): ChatDeliveryFields | null {
  if (!isRecord(raw)) return null;
  if (raw.kind !== manualFulfillmentType) return null;
  if (manualFulfillmentType === "code_pool") {
    return normalizeCodePool(raw.codes, quantity);
  }
  return normalizeAccountPool(raw.accounts, quantity);
}

export function assertDeliveryBodyFits(body: string): boolean {
  return body.length >= 1 && body.length <= CHAT_DELIVERY_BODY_MAX;
}
