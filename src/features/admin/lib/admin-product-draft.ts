import type { InputSchemaFieldV1 } from "../../product-detail/lib/input-schema";
import type { ProductRowDTO, SlotDTO, VariantRowDTO } from "../data/catalog-admin-ops";

/**
 * Borradores y payloads puros del alta/edición de variantes. El servidor sigue siendo la
 * autoridad de validación (`inputSchemaV1`); esto solo prepara y pre-valida la UI.
 */

/** Espejo de `INPUT_SCHEMA_MAX_FIELDS` (product-detail/input-schema) para no traer zod al cliente. */
export const VARIANT_INPUT_FIELDS_MAX = 10;

/** Mismo patrón que `input_schema` v1 en servidor. */
const FIELD_KEY_RE = /^[a-z][a-z0-9_-]{0,39}$/;

export type InputFieldType = InputSchemaFieldV1["type"];
export type InputFieldDraft = {
  key: string;
  label: string;
  required: boolean;
  type: InputFieldType;
  placeholder: string;
};

export type InputSchemaFieldInput = {
  key: string;
  label: string;
  required: boolean;
  type: InputFieldType;
  placeholder?: string;
};

export type SlotKey = keyof VariantRowDTO["slots"];

export const SLOT_KEYS: { key: SlotKey; label: string }[] = [
  { key: "clientBob", label: "Bolivia (BOB) — Cliente" },
  { key: "clientUsd", label: "Internacional (USD) — Cliente" },
  { key: "resellerBob", label: "Bolivia (BOB) — Revendedor" },
  { key: "resellerUsd", label: "Internacional (USD) — Revendedor" },
];

export const INPUT_FIELD_TYPES: ReadonlyArray<{ value: InputFieldType; label: string }> = [
  { value: "text", label: "Texto" },
  { value: "number", label: "Número" },
  { value: "email", label: "Email" },
  { value: "textarea", label: "Texto largo" },
];

export function inputFieldTypeLabel(type: InputFieldType): string {
  return INPUT_FIELD_TYPES.find((option) => option.value === type)?.label ?? "Texto";
}

export type SlotDraft = { mode: "none" | "manual" | "derived"; amount: string; marginPct: string };

export type VariantDraft = {
  name: string;
  fulfillmentType: "own_stock" | "manual_chat";
  isEnabled: boolean;
  position: string;
  costAmount: string;
  costCurrency: "" | "BOB" | "USD";
  /** Solo manual_chat; vacío = null (sin tope). */
  stockQuantity: string;
  slots: Record<SlotKey, SlotDraft>;
  inputSchema: InputFieldDraft[];
};

export type VariantPayload = {
  name: string;
  fulfillmentType: VariantDraft["fulfillmentType"];
  isEnabled: boolean;
  position: number;
  slots?: Record<string, unknown>;
  costAmount: string | null;
  costCurrency: "BOB" | "USD" | null;
  stockQuantity?: number | null;
  inputSchema: InputSchemaFieldInput[];
};

const EMPTY_SLOT: SlotDraft = { mode: "none", amount: "", marginPct: "" };

function emptySlot(): SlotDraft {
  return { ...EMPTY_SLOT };
}

export function emptyVariantDraft(): VariantDraft {
  return {
    name: "",
    fulfillmentType: "own_stock",
    isEnabled: false,
    position: "0",
    costAmount: "",
    costCurrency: "",
    stockQuantity: "",
    slots: {
      clientBob: emptySlot(),
      clientUsd: emptySlot(),
      resellerBob: emptySlot(),
      resellerUsd: emptySlot(),
    },
    inputSchema: [],
  };
}

function slotDraftOf(slot: SlotDTO | null): SlotDraft {
  if (!slot) return emptySlot();
  return slot.mode === "manual"
    ? { mode: "manual", amount: slot.amount, marginPct: "" }
    : { mode: "derived", amount: "", marginPct: slot.marginPct };
}

function inputFieldDraftOf(field: InputSchemaFieldV1): InputFieldDraft {
  return {
    key: field.key,
    label: field.label,
    required: field.required,
    type: field.type,
    placeholder: field.placeholder ?? "",
  };
}

export function variantDraftFromRow(variant: VariantRowDTO): VariantDraft {
  return {
    name: variant.name,
    fulfillmentType: variant.fulfillmentType === "manual_chat" ? "manual_chat" : "own_stock",
    isEnabled: variant.isEnabled,
    position: String(variant.position),
    costAmount: variant.costAmount ?? "",
    costCurrency: variant.costCurrency ?? "",
    stockQuantity:
      variant.fulfillmentType === "manual_chat" && variant.stockQuantity !== null
        ? String(variant.stockQuantity)
        : "",
    slots: {
      clientBob: slotDraftOf(variant.slots.clientBob),
      clientUsd: slotDraftOf(variant.slots.clientUsd),
      resellerBob: slotDraftOf(variant.slots.resellerBob),
      resellerUsd: slotDraftOf(variant.slots.resellerUsd),
    },
    inputSchema: variant.inputSchema.map(inputFieldDraftOf),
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
    if (keys.has(key)) return "Las claves de los campos no pueden repetirse.";
    keys.add(key);
  }
  return null;
}

function normalizedInputSchema(fields: InputFieldDraft[]): InputSchemaFieldInput[] {
  return fields.map((field) => {
    const placeholder = field.placeholder.trim();
    return {
      key: field.key.trim(),
      label: field.label.trim(),
      required: field.required,
      type: field.type,
      ...(placeholder === "" ? {} : { placeholder }),
    };
  });
}

export function buildVariantPayload(draft: VariantDraft): { ok: true; payload: VariantPayload } | { ok: false; message: string } {
  const costAmount = draft.costAmount.trim();
  const costCurrency = draft.costCurrency;
  if ((costAmount === "") !== (costCurrency === "")) {
    return { ok: false, message: "Costo y moneda van juntos o ambos vacíos." };
  }
  const fieldsError = inputSchemaClientError(draft.inputSchema);
  if (fieldsError) return { ok: false, message: fieldsError };

  let stockQuantity: number | null | undefined;
  if (draft.fulfillmentType === "manual_chat") {
    const raw = draft.stockQuantity.trim();
    if (raw === "") {
      stockQuantity = null;
    } else {
      const parsed = Number(raw);
      if (!Number.isInteger(parsed) || parsed < 0) {
        return { ok: false, message: "Stock debe ser un entero ≥ 0 o vacío (sin tope)." };
      }
      stockQuantity = parsed;
    }
  }

  const slots: Record<string, unknown> = {};
  for (const { key } of SLOT_KEYS) {
    const slot = draft.slots[key];
    if (slot.mode === "manual") slots[key] = { mode: "manual", amount: slot.amount.trim() };
    if (slot.mode === "derived") slots[key] = { mode: "derived", marginPct: slot.marginPct.trim() };
  }

  return {
    ok: true,
    payload: {
      name: draft.name.trim(),
      fulfillmentType: draft.fulfillmentType,
      isEnabled: draft.isEnabled,
      position: Number(draft.position),
      ...(Object.keys(slots).length > 0 ? { slots } : {}),
      costAmount: costAmount === "" ? null : costAmount,
      costCurrency: costCurrency === "" ? null : costCurrency,
      ...(stockQuantity !== undefined ? { stockQuantity } : {}),
      inputSchema: normalizedInputSchema(draft.inputSchema),
    },
  };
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

/** `code_pool` cuenta líneas no vacías: una línea es un código. */
export function countCodePoolLines(text: string): number {
  return text.split(/\r?\n/).filter((line) => line.trim() !== "").length;
}

export type ProviderImageCoverState = { isCover: boolean; isEffectiveCover: boolean };

export function providerImageCoverLabel(image: ProviderImageCoverState): string {
  if (image.isCover) return "Portada actual";
  if (image.isEffectiveCover) return "Portada por defecto";
  return "Usar como portada";
}

/**
 * Convierte la fila `products` devuelta por `createProduct` (snake_case) al DTO editable del
 * drawer. Devuelve `null` si la respuesta no tiene la forma esperada (fallback: cerrar drawer).
 */
export function productRowFromCreatedData(
  raw: Record<string, unknown>,
  options: { categoryName: string | null; now?: string },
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

  return {
    id,
    title,
    slug,
    status,
    manualFulfillmentType,
    categoryId: typeof raw.category_id === "string" ? raw.category_id : null,
    categoryName: options.categoryName,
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
    variantCount: 0,
    stockAvailable: null,
    coverSrc: null,
    updatedAt: options.now ?? new Date().toISOString(),
  };
}
