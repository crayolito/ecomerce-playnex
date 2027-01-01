import type {
  InputSchemaFieldOptionV1,
  InputSchemaFieldV1,
} from "../../product-detail/lib/input-schema";
import type { ProductRowDTO, VariantRowDTO } from "../data/catalog-admin-ops";
import { bobEquivalentFromUsd } from "../../../lib/currency/bob-equivalent";
import {
  MARKUP_KEYS,
  MARKUP_LABELS,
  applyMarkupUsd,
  emptyMarkups,
  isValidMarkupPct,
  type MarkupKey,
  type PriceMarkups,
} from "../../../lib/currency/region-pricing";

/**
 * Borradores y payloads puros del alta/edición de variantes. El servidor sigue siendo la
 * autoridad de validación (`inputSchemaV1`); esto solo prepara y pre-valida la UI.
 */

/** Espejo de `INPUT_SCHEMA_MAX_FIELDS` / `INPUT_SCHEMA_MAX_OPTIONS` (product-detail/input-schema) para no traer zod al cliente. */
export const VARIANT_INPUT_FIELDS_MAX = 10;
export const VARIANT_INPUT_OPTIONS_MAX = 100;
const OPTION_VALUE_MAX = 120;
const OPTION_LABEL_MAX = 120;

/** Mismo patrón que `input_schema` v1 en servidor. */
const FIELD_KEY_RE = /^[a-z][a-z0-9_-]{0,39}$/;

export type InputFieldType = InputSchemaFieldV1["type"];
/** Par valor/etiqueta de un campo `select`; `value` es lo que viaja en `input_data`. */
export type InputFieldOptionDraft = { value: string; label: string };

export type InputFieldDraft = {
  key: string;
  label: string;
  required: boolean;
  type: InputFieldType;
  placeholder: string;
  /** Solo aplica cuando `type === "select"`; el payload lo incluye únicamente en ese caso. */
  options?: InputFieldOptionDraft[];
};

export type InputSchemaFieldInput = {
  key: string;
  label: string;
  required: boolean;
  type: InputFieldType;
  placeholder?: string;
  options?: InputSchemaFieldOptionV1[];
};

export const PRICING_FIELDS: { key: MarkupKey; label: string }[] = MARKUP_KEYS.map((key) => ({
  key,
  label: MARKUP_LABELS[key],
}));

export const INPUT_FIELD_TYPES: ReadonlyArray<{ value: InputFieldType; label: string }> = [
  { value: "text", label: "Texto" },
  { value: "number", label: "Número" },
  { value: "email", label: "Email" },
  { value: "textarea", label: "Texto largo" },
  { value: "select", label: "Selección" },
];

export function inputFieldTypeLabel(type: InputFieldType): string {
  return INPUT_FIELD_TYPES.find((option) => option.value === type)?.label ?? "Texto";
}

export const SINGLE_VARIANT_NAME = "Estándar";

/** Códigos y Cuentas Streaming usan una única variante interna automática «Estándar». */
export function isSingleAutomaticManualType(value: string | null | undefined): boolean {
  return value === "account_pool" || value === "code_pool";
}

export type DeliveryMode = "manual_chat" | "own_stock";

/** Modo de entrega de Códigos/Cuentas: se elige en el alta y queda fijo. */
export const DELIVERY_MODE_OPTIONS: ReadonlyArray<{ value: DeliveryMode; label: string; hint: string }> = [
  { value: "manual_chat", label: "Manual", hint: "Entregás vos por chat. El stock es ilimitado." },
  {
    value: "own_stock",
    label: "Inmediata",
    hint: "Se entrega sola tras el pago. Cada variante es 1 unidad de stock con su credencial.",
  },
];

/** Recargas: siempre. Códigos/Cuentas: solo el tope que ya traía un producto manual anterior. */
export function editsStockQuantity(
  manualType: ProductRowDTO["manualFulfillmentType"],
  variant: VariantRowDTO | "new" | null,
): boolean {
  if (manualType === "manual_topup") return true;
  if (!isSingleAutomaticManualType(manualType) || variant === null || variant === "new") return false;
  return variant.fulfillmentType === "manual_chat" && variant.stockQuantity !== null;
}

/** `null` = producto sin variante automática. */
export function createdProductTab(mode: DeliveryMode | null): "product" | "variants" {
  return mode === "manual_chat" ? "product" : "variants";
}

export function productStockLabel(
  stockAvailable: number | null,
  row: Pick<ProductRowDTO, "manualFulfillmentType" | "variantCount">,
): string | number {
  if (stockAvailable !== null) return stockAvailable;
  // El servidor solo manda `null` con variante cuando el producto manual de Códigos/Cuentas no tiene tope.
  return isSingleAutomaticManualType(row.manualFulfillmentType) && row.variantCount > 0 ? "Ilimitado" : "—";
}

/** `syncedCost`: the provider sync owns the cost base, so it is shown but never sent. */
export type PricingDraft = { syncedCost: boolean; baseUsd: string; markups: PriceMarkups };

type CostBasePricingPayload = { baseUsd: string; markups: PriceMarkups };
export type PricingPayload = CostBasePricingPayload | { baseMode: "derived"; markups: PriceMarkups };

export type SingleCredentialDraft = {
  code: string;
  email: string;
  password: string;
};

export function emptySingleCredential(): SingleCredentialDraft {
  return { code: "", email: "", password: "" };
}

export function singleCredentialHasValue(credential: SingleCredentialDraft): boolean {
  return credential.code.trim() !== "" || credential.email.trim() !== "" || credential.password.trim() !== "";
}

/**
 * Exactly one credential for an `own_stock` variant of `account_pool`/`code_pool`.
 * Returns the import text expected by the server importer.
 */
export function serializeSingleCredential(
  manualType: ProductRowDTO["manualFulfillmentType"],
  credential: SingleCredentialDraft,
): { ok: true; text: string } | { ok: false; message: string } {
  if (manualType === "account_pool") {
    const email = credential.email.trim();
    const password = credential.password.trim();
    if (email === "" || password === "") {
      return { ok: false, message: "Completá correo y contraseña de la cuenta." };
    }
    return {
      ok: true,
      text: ["Correo,Contraseña", `${csvField(email)},${csvField(password)}`].join("\n"),
    };
  }
  const code = credential.code.trim();
  if (code === "") return { ok: false, message: "Cargá un código." };
  if (/[\r\n]/.test(code)) return { ok: false, message: "Cargá un solo código." };
  if (/[,;\t]/.test(code)) {
    return { ok: false, message: "El código no puede tener coma, punto y coma ni tabulador." };
  }
  return { ok: true, text: code };
}

export type VariantDraft = {
  name: string;
  isEnabled: boolean;
  /** Solo recargas manuales (`manual_topup`); vacío = null (sin tope). */
  stockQuantity: string;
  pricing: PricingDraft;
  /** Solo alta/duplicado de variante `own_stock` en Códigos/Cuentas. */
  credential: SingleCredentialDraft;
};

export type VariantPayload = {
  name: string;
  isEnabled: boolean;
  pricing?: PricingPayload;
  stockQuantity?: number | null;
  stockText?: string;
};

export function emptyVariantDraft(): VariantDraft {
  return {
    name: "",
    isEnabled: false,
    stockQuantity: "",
    pricing: { syncedCost: false, baseUsd: "", markups: emptyMarkups() },
    credential: emptySingleCredential(),
  };
}

export function inputFieldDraftOf(field: InputSchemaFieldV1): InputFieldDraft {
  return {
    key: field.key,
    label: field.label,
    required: field.required,
    type: field.type,
    placeholder: field.placeholder ?? "",
    options: field.options?.map((option) => ({ value: option.value, label: option.label })) ?? [],
  };
}

export function inputSchemaDraftFromFields(fields: readonly InputSchemaFieldV1[]): InputFieldDraft[] {
  return fields.map(inputFieldDraftOf);
}

/** Provider variants show the synced cost even when they still sell with an older fixed base. */
function costBaseOf(variant: VariantRowDTO): string {
  if (variant.isProvider && variant.costCurrency === "USD") return variant.costAmount ?? "";
  if (variant.isProvider && variant.pricing?.baseMode !== "derived") return "";
  return variant.pricing?.baseUsd ?? "";
}

export function variantDraftFromRow(variant: VariantRowDTO): VariantDraft {
  return {
    name: variant.name,
    isEnabled: variant.isEnabled,
    stockQuantity: variant.stockQuantity !== null ? String(variant.stockQuantity) : "",
    pricing: {
      syncedCost: variant.isProvider,
      baseUsd: costBaseOf(variant),
      markups: variant.pricing ? { ...variant.pricing.markups } : emptyMarkups(),
    },
    credential: emptySingleCredential(),
  };
}

/** Duplicar: precarga nombre y precios; nunca copia credenciales y nace deshabilitada. */
export function duplicateVariantDraft(variant: VariantRowDTO): VariantDraft {
  const source = variantDraftFromRow(variant);
  return {
    ...source,
    isEnabled: false,
    credential: emptySingleCredential(),
  };
}

/** Pre-validación de UX; el servidor valida de nuevo con `inputSchemaV1`. */
export function inputSchemaClientError(fields: InputFieldDraft[]): string | null {
  if (fields.length > VARIANT_INPUT_FIELDS_MAX) {
    return `Hasta ${VARIANT_INPUT_FIELDS_MAX} campos por variante.`;
  }
  const keys = new Set<string>();
  for (const field of fields) {
    const key = field.key.trim();
    const label = field.label.trim();
    if (key === "" || label === "") return "Cada campo requiere clave y etiqueta.";
    if (!FIELD_KEY_RE.test(key)) {
      return "Claves: minúsculas, números, guion o guion bajo; deben empezar con letra.";
    }
    if (label.length > 80) return "La etiqueta admite hasta 80 caracteres.";
    if (field.placeholder.trim().length > 120) return "El placeholder admite hasta 120 caracteres.";
    const options = field.options ?? [];
    if (field.type === "select") {
      if (options.length === 0) return "Un campo de selección necesita al menos una opción.";
      if (options.length > VARIANT_INPUT_OPTIONS_MAX) {
        return `Cada campo de selección admite hasta ${VARIANT_INPUT_OPTIONS_MAX} opciones.`;
      }
      const optionValues = new Set<string>();
      for (const option of options) {
        const optionValue = option.value.trim();
        const optionLabel = option.label.trim();
        if (optionValue === "" || optionLabel === "") {
          return "Completá valor y etiqueta de cada opción.";
        }
        if (optionValue.length > OPTION_VALUE_MAX) {
          return `El valor de una opción admite hasta ${OPTION_VALUE_MAX} caracteres.`;
        }
        if (optionLabel.length > OPTION_LABEL_MAX) {
          return `La etiqueta de una opción admite hasta ${OPTION_LABEL_MAX} caracteres.`;
        }
        if (optionValues.has(optionValue)) {
          return "Los valores de las opciones no pueden repetirse.";
        }
        optionValues.add(optionValue);
      }
    } else if (options.some((option) => option.value.trim() !== "" || option.label.trim() !== "")) {
      return "Las opciones solo aplican a campos de selección.";
    }
    if (keys.has(key)) return "Las claves de los campos no pueden repetirse.";
    keys.add(key);
  }
  return null;
}

export function normalizedInputSchema(fields: InputFieldDraft[]): InputSchemaFieldInput[] {
  return fields.map((field) => {
    const placeholder = field.placeholder.trim();
    return {
      key: field.key.trim(),
      label: field.label.trim(),
      required: field.required,
      type: field.type,
      ...(placeholder === "" ? {} : { placeholder }),
      ...(field.type === "select"
        ? {
            options: (field.options ?? []).map((option) => ({
              value: option.value.trim(),
              label: option.label.trim(),
            })),
          }
        : {}),
    };
  });
}

const COST_BASE_INPUT_RE = /^\d{1,10}(?:\.\d{1,2})?$/;

function trimmedMarkups(markups: PriceMarkups): PriceMarkups {
  const result = emptyMarkups();
  for (const key of MARKUP_KEYS) result[key] = markups[key].trim();
  return result;
}

/**
 * Payload de variante para el flujo admin: sin `fulfillmentType`/`inputSchema`/`position`
 * (el servidor deriva el tipo del producto y ubica la variante al final). `keepPricing` omite
 * los precios: guardar otro campo no debe reescribir el costo base ni mover el precio de venta.
 */
export function buildVariantPayload(
  draft: VariantDraft,
  options?: {
    withStockQuantity?: boolean;
    requireStockQuantity?: boolean;
    keepPricing?: boolean;
    singleCredential?: "account" | "code";
  },
): { ok: true; payload: VariantPayload } | { ok: false; message: string } {
  let stockText: string | undefined;
  if (options?.singleCredential) {
    const credential = serializeSingleCredential(
      options.singleCredential === "account" ? "account_pool" : "code_pool",
      draft.credential,
    );
    if (!credential.ok) return credential;
    stockText = credential.text;
  }
  let stockQuantity: number | null | undefined;
  if (options?.withStockQuantity) {
    const raw = draft.stockQuantity.trim();
    if (raw === "") {
      if (options.requireStockQuantity) {
        return { ok: false, message: "Stock obligatorio: ingresá un entero ≥ 0." };
      }
      stockQuantity = null;
    } else {
      const parsed = Number(raw);
      if (!Number.isInteger(parsed) || parsed < 0) {
        return {
          ok: false,
          message: options.requireStockQuantity
            ? "Stock obligatorio: ingresá un entero ≥ 0."
            : "Stock debe ser un entero ≥ 0 o vacío (sin tope).",
        };
      }
      stockQuantity = parsed;
    }
  }

  const baseUsd = draft.pricing.baseUsd.trim();
  const markups = trimmedMarkups(draft.pricing.markups);
  const invalid = PRICING_FIELDS.find(({ key }) => markups[key] !== "" && !isValidMarkupPct(markups[key]));
  if (invalid) {
    return { ok: false, message: `${invalid.label}: usá un % entre 0 y 1000, con hasta 4 decimales.` };
  }
  let pricing: PricingPayload | undefined;
  if (options?.keepPricing) {
    pricing = undefined;
  } else if (draft.pricing.syncedCost) {
    if (baseUsd === "") return { ok: false, message: "El proveedor todavía no informó el costo de esta variante." };
    pricing = { baseMode: "derived", markups };
  } else {
    if (!COST_BASE_INPUT_RE.test(baseUsd) || !/[1-9]/.test(baseUsd)) {
      return { ok: false, message: "Costo base obligatorio: usá un monto en dólares mayor a 0, con hasta 2 decimales." };
    }
    pricing = { baseUsd, markups };
  }

  return {
    ok: true,
    payload: {
      name: draft.name.trim(),
      isEnabled: draft.isEnabled,
      ...(pricing ? { pricing } : {}),
      ...(stockQuantity !== undefined ? { stockQuantity } : {}),
      ...(stockText !== undefined ? { stockText } : {}),
    },
  };
}

export type InitialVariantPayload = {
  fulfillmentType: DeliveryMode;
  pricing: CostBasePricingPayload;
  /** Solo inmediata: las credenciales con las que nace el producto. */
  stockText?: string;
};

/**
 * Variante única automática de `account_pool`/`code_pool`: modo de entrega explícito (después no
 * se cambia) y precios como en el alta de variante. Nombre, `is_enabled` y stock los fija el servidor.
 */
export function buildInitialVariantPayload(
  draft: VariantDraft,
  mode: DeliveryMode | "",
  stockText?: string,
):
  | { ok: true; payload: InitialVariantPayload }
  | { ok: false; message: string } {
  if (mode === "") return { ok: false, message: "Elegí el modo de entrega: Manual o Inmediata." };
  const built = buildVariantPayload({
    ...draft,
    name: SINGLE_VARIANT_NAME,
    isEnabled: false,
  });
  if (!built.ok) return built;
  return {
    ok: true,
    payload: {
      fulfillmentType: mode,
      pricing: { baseUsd: draft.pricing.baseUsd.trim(), markups: trimmedMarkups(draft.pricing.markups) },
      ...(mode === "own_stock" && stockText !== undefined ? { stockText } : {}),
    },
  };
}

// ---------------------------------------------------------------------------
// Vista previa de precio derivado (misma math que el resolvedor SQL)
// ---------------------------------------------------------------------------

type ExactDecimal = { units: bigint; scale: number };

function parseUnsignedDecimal(raw: string): ExactDecimal | null {
  const trimmed = raw.trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) return null;
  const frac = match[2] ?? "";
  return { units: BigInt(`${match[1]}${frac}`), scale: frac.length };
}

function pow10(exp: number): bigint {
  return BigInt(`1${"0".repeat(exp)}`);
}

function formatScaled(units: bigint, scale: number): string {
  const digits = units.toString().padStart(scale + 1, "0");
  return `${digits.slice(0, digits.length - scale)}.${digits.slice(-scale)}`;
}

/** Redondeo half-up a 2 decimales (equivalente a `round(numeric, 2)` de PG). */
function roundHalfUpToCents(numerator: bigint, scale: number): string {
  if (scale <= 2) return formatScaled(numerator * pow10(2 - scale), 2);
  const divisor = pow10(scale - 2);
  const quotient = numerator / divisor;
  const remainder = numerator % divisor;
  return formatScaled(remainder * BigInt(2) >= divisor ? quotient + BigInt(1) : quotient, 2);
}

export type DerivedPricePreview =
  | { ok: true; amount: string }
  | { ok: false; reason: "missing_cost" | "invalid_margin" | "missing_rate" };

/**
 * Calcula en vivo el precio de un slot `derived` sin tocar la BD.
 * La base es siempre USD: `round(costoUsd * (1 + margen/100), 2)` half-up.
 * Para la vista BOB se aplica la regla única `bobEquivalentFromUsd` con la tasa vigente.
 * Aritmética exacta con BigInt (sin floats) para que el preview coincida con el resolvedor.
 */
export function previewDerivedPrice(input: {
  costUsd: string;
  marginPct: string;
  currency: "USD" | "BOB";
  usdToBobRate?: string | null;
  /** Legado: la vista Bs derivada de USD ya no usa paso de redondeo. */
  roundingStep?: string | null;
}): DerivedPricePreview {
  const cost = parseUnsignedDecimal(input.costUsd);
  if (!cost || cost.units === BigInt(0)) return { ok: false, reason: "missing_cost" };

  const marginRaw = input.marginPct.trim();
  if (marginRaw === "") return { ok: false, reason: "invalid_margin" };
  const margin = parseUnsignedDecimal(marginRaw);
  if (!margin) return { ok: false, reason: "invalid_margin" };

  // (100 + margen) con la escala del margen: factorNumerator / 10^margin.scale.
  const hundredScaled = BigInt(100) * pow10(margin.scale);
  const factorNumerator = hundredScaled + margin.units;
  const marginDenominatorScale = margin.scale + 2; // /100

  const numerator = cost.units * factorNumerator;
  const scale = cost.scale + marginDenominatorScale;
  const amountUsd = roundHalfUpToCents(numerator, scale);

  if (input.currency === "USD") return { ok: true, amount: amountUsd };

  const bob = previewBobEquivalent(amountUsd, input.usdToBobRate);
  if (bob === null) return { ok: false, reason: "missing_rate" };
  return { ok: true, amount: bob };
}

/** Equivalente Bs de un monto USD con la tasa vigente, o `null` si falta/es inválida. */
export function previewBobEquivalent(
  amountUsd: string,
  usdToBobRate?: string | null,
): string | null {
  const rateRaw = (usdToBobRate ?? "").trim();
  if (rateRaw === "") return null;
  const rate = parseUnsignedDecimal(rateRaw);
  if (!rate || rate.units === BigInt(0)) return null;
  const amount = parseUnsignedDecimal(amountUsd);
  if (!amount || amount.units <= BigInt(0)) return null;
  try {
    return bobEquivalentFromUsd(amountUsd.trim(), rateRaw);
  } catch {
    return null;
  }
}

export type FinalPricePreview =
  | { ok: false; reason: "invalid_markup" | "invalid_amount" }
  | { ok: true; usd: string; bob: string | null };

/** Live final price for one markup; `null` while there is no base. Cost-tied bases may carry 4+ decimals. */
export function previewFinalPrice(input: {
  base: string;
  markupPct: string;
  usdToBobRate?: string | null;
}): FinalPricePreview | null {
  const base = input.base.trim();
  if (base === "") return null;
  if (!parseUnsignedDecimal(base)) return { ok: false, reason: "invalid_amount" };
  const pct = input.markupPct.trim() || "0";
  if (!isValidMarkupPct(pct)) return { ok: false, reason: "invalid_markup" };
  const usd = applyMarkupUsd(base, pct);
  return { ok: true, usd, bob: previewBobEquivalent(usd, input.usdToBobRate) };
}

/** Formato de dinero del preview admin: `US$ 12.00` / `Bs 83.50`. */
export function formatPreviewMoney(amount: string, currency: "USD" | "BOB"): string {
  return currency === "USD" ? `US$ ${amount}` : `Bs ${amount}`;
}

export type AccountPoolRow = {
  correo: string;
  contrasena: string;
};

export const ACCOUNT_POOL_PARTIAL_ROW_MESSAGE =
  "Completá correo y contraseña en cada fila, o quitá la fila incompleta.";

export function emptyAccountPoolRow(): AccountPoolRow {
  return { correo: "", contrasena: "" };
}

export function accountPoolRowState(row: AccountPoolRow): "empty" | "partial" | "ready" {
  const hasCorreo = row.correo.trim() !== "";
  const hasContrasena = row.contrasena.trim() !== "";
  if (!hasCorreo && !hasContrasena) return "empty";
  if (!hasCorreo || !hasContrasena) return "partial";
  return "ready";
}

export function accountPoolReadyCount(rows: AccountPoolRow[]): number {
  return rows.filter((row) => accountPoolRowState(row) === "ready").length;
}

export function accountPoolHasPartialRow(rows: AccountPoolRow[]): boolean {
  return rows.some((row) => accountPoolRowState(row) === "partial");
}

const CSV_SPECIAL_FIELD_RE = /[",\r\n]/;

/** RFC 4180 field: quote and double inner quotes only when the value needs it. */
function csvField(value: string): string {
  return CSV_SPECIAL_FIELD_RE.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * Serializa las filas del formulario de cuentas al contrato CSV que espera el importador:
 * la primera línea es la cabecera (el parser existente la toma como labels) y cada unidad
 * válida va como `correo,contraseña` en su propia línea, recortada.
 */
export function serializeAccountPoolRows(
  rows: AccountPoolRow[],
): { ok: true; text: string; units: number } | { ok: false; message: string } {
  if (accountPoolHasPartialRow(rows)) {
    return { ok: false, message: ACCOUNT_POOL_PARTIAL_ROW_MESSAGE };
  }
  const readyRows = rows
    .map((row) => ({ correo: row.correo.trim(), contrasena: row.contrasena.trim() }))
    .filter((row) => row.correo !== "" && row.contrasena !== "");
  if (readyRows.length === 0) {
    return { ok: false, message: "Agregá al menos una cuenta con correo y contraseña." };
  }
  return {
    ok: true,
    text: [
      "Correo,Contraseña",
      ...readyRows.map((row) => `${csvField(row.correo)},${csvField(row.contrasena)}`),
    ].join("\n"),
    units: readyRows.length,
  };
}

function codePoolLines(text: string): string[] {
  return text.split(/\r?\n/).filter((line) => line.trim() !== "");
}

/** `code_pool` cuenta líneas no vacías: una línea es un código. */
export function countCodePoolLines(text: string): number {
  return codePoolLines(text).length;
}

export type InitialStockDraft = { accounts: AccountPoolRow[]; codes: string };

export function emptyInitialStock(): InitialStockDraft {
  return { accounts: [emptyAccountPoolRow()], codes: "" };
}

/** Credenciales del alta inmediata, en el mismo texto que espera el importador. Mínimo una. */
export function initialStockText(
  manualType: ProductRowDTO["manualFulfillmentType"],
  stock: InitialStockDraft,
): { ok: true; text: string } | { ok: false; message: string } {
  if (manualType === "account_pool") {
    const built = serializeAccountPoolRows(stock.accounts);
    return built.ok ? { ok: true, text: built.text } : built;
  }
  const codes = codePoolLines(stock.codes);
  if (codes.length === 0) return { ok: false, message: "Agregá al menos un código." };
  // The importer rejects these lines, so creation stops before a split code is stored.
  const splitIndex = codes.findIndex((code) => /[,;\t]/.test(code.trim()));
  if (splitIndex !== -1) {
    return {
      ok: false,
      message: `Código ${splitIndex + 1}: tiene coma, punto y coma o tabulador. Poné un solo código por línea.`,
    };
  }
  return { ok: true, text: stock.codes };
}

/** Traduce los `fila:motivo` del servidor a la cuenta o código que el admin ve en pantalla. */
export function stockRejectionLines(
  manualType: ProductRowDTO["manualFulfillmentType"],
  stock: InitialStockDraft,
  rejections: readonly string[],
): string[] {
  const isAccounts = manualType === "account_pool";
  // The first line is the CSV header and empty rows are never sent.
  const sentAccounts = stock.accounts.flatMap((row, index) => (accountPoolRowState(row) === "ready" ? [index + 1] : []));
  return rejections.flatMap((rejection) => {
    const [row, reason] = rejection.split(":");
    if (!reason) return [];
    const position = isAccounts ? (sentAccounts[Number(row) - 2] ?? Number(row) - 1) : Number(row);
    return `${isAccounts ? "Cuenta" : "Código"} ${position}: ${reason === "DUPLICATE" ? "está repetid" + (isAccounts ? "a" : "o") : "no es " + (isAccounts ? "válida" : "válido")}.`;
  });
}

export type ProviderImageCoverState = { isCover: boolean; isEffectiveCover: boolean };

export function providerImageCoverLabel(image: ProviderImageCoverState): string {
  if (image.isCover) return "Portada actual";
  if (image.isEffectiveCover) return "Portada por defecto";
  return "Usar como portada";
}

export type ProductRowCategory = {
  id: string;
  name: string;
  slug: string;
  imageUrl: string | null;
};

export type ProductRowFromCreatedOptions = {
  categoryName: string | null;
  /** Vínculos del producto (los arma el editor a partir de `categoryIds` + catálogo). */
  categoryIds?: string[];
  categories?: ProductRowCategory[];
  coverCategoryId?: string | null;
  inputSchema?: InputSchemaFieldV1[];
  provider?: string | null;
  variantCount?: number;
  stockAvailable?: number | null;
  now?: string;
};

/**
 * Convierte la fila `products` devuelta por `createProduct` (snake_case) al DTO editable del
 * drawer. El INSERT devuelve columnas base; los vínculos (`categoryIds`/`categories`),
 * `coverCategoryId` y `inputSchema` llegan por `options` cuando el editor ya los conoce.
 * Devuelve `null` si la respuesta no tiene la forma esperada.
 */
export function productRowFromCreatedData(
  raw: Record<string, unknown>,
  options: ProductRowFromCreatedOptions,
): ProductRowDTO | null {
  const id = raw.id;
  const title = raw.title;
  const slug = raw.slug;
  const status = raw.status;
  if (typeof id !== "string" || typeof title !== "string" || typeof slug !== "string") return null;
  if (status !== "active" && status !== "hidden") return null;
  const manualFulfillmentType =
    raw.manual_fulfillment_type === "account_pool" ||
    raw.manual_fulfillment_type === "code_pool" ||
    raw.manual_fulfillment_type === "manual_topup"
      ? raw.manual_fulfillment_type
      : null;
  const position = typeof raw.position === "number" ? raw.position : Number(raw.position);
  if (!Number.isFinite(position)) return null;
  const nullableString = (value: unknown): string | null => (typeof value === "string" ? value : null);
  const categoryId = typeof raw.category_id === "string" ? raw.category_id : null;
  const categoryIds =
    options.categoryIds ?? (categoryId !== null ? [categoryId] : []);
  const categories = options.categories ?? [];
  const rawCover = typeof raw.cover_category_id === "string" ? raw.cover_category_id : null;
  const coverCategoryId =
    options.coverCategoryId !== undefined
      ? options.coverCategoryId
      : rawCover ?? categoryIds[0] ?? null;
  const provider = options.provider ?? (typeof raw.provider === "string" ? raw.provider : null);
  const buyerFieldsMode: ProductRowDTO["buyerFieldsMode"] =
    manualFulfillmentType === "manual_topup"
      ? "manual_topup"
      : provider !== null
        ? "provider"
        : "none";

  return {
    id,
    title,
    slug,
    status,
    manualFulfillmentType,
    categoryId: categoryIds[0] ?? categoryId,
    categoryName: options.categoryName,
    categoryIds,
    categories,
    coverCategoryId,
    inputSchema: options.inputSchema ?? [],
    provider,
    buyerFieldsMode,
    isFeatured: raw.is_featured === true,
    position,
    description: nullableString(raw.description),
    descriptionHtml: nullableString(raw.description_html),
    requirements: nullableString(raw.requirements),
    requirementsHtml: nullableString(raw.requirements_html),
    requirementsTitle: nullableString(raw.requirements_title),
    instructions: nullableString(raw.instructions),
    instructionsHtml: nullableString(raw.instructions_html),
    instructionsTitle: nullableString(raw.instructions_title),
    variantCount: options.variantCount ?? 0,
    stockAvailable: options.stockAvailable ?? null,
    coverSrc: null,
    productImageSrc: null,
    updatedAt: options.now ?? new Date().toISOString(),
  };
}
