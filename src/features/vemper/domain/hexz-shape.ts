import {
  additionalFieldsFromTarget,
  asArray,
  asRecord,
  bool,
  extractCodesList,
  normalizeDecimal4,
  normalizeUsdBalance,
  num,
  str,
  type NormalizedProviderBalance,
  type NormalizedProviderCatalogItem,
  type NormalizedProviderCatalogPage,
  type NormalizedProviderOrder,
  type NormalizedProviderOrderItem,
  type Rec,
} from "./provider-shape";

export type NormalizedHexzBalance = NormalizedProviderBalance;
export type NormalizedHexzCatalogItem = NormalizedProviderCatalogItem;
export type NormalizedHexzOrder = NormalizedProviderOrder;

export function normalizeHexzBalance(body: unknown): NormalizedHexzBalance {
  return normalizeUsdBalance(body);
}

/**
 * Hexz repite `name` entre regiones (p. ej. "Roblox 10 EUR · PIN" en AT/FR).
 * Sin la región el título local choca con `uq_products_title_active`.
 */
function hexzTitle(record: Rec): string | null {
  const base = str(record.name) ?? str(record.family_name);
  if (!base) return null;
  const region = str(record.region);
  if (!region || new RegExp(`\\(${region.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\)`, "i").test(base)) {
    return base;
  }
  return `${base} (${region})`;
}

function normalizeHexzItem(record: Rec): NormalizedProviderCatalogItem | null {
  const productId = str(record.product_id);
  if (!productId) return null;
  const stock = num(record.available_stock);
  const inStock = bool(record.in_stock);
  const status = str(record.status);
  const activeByFlag =
    inStock === true || (inStock === null && status !== "out_of_stock" && status === "active");
  const isActive = activeByFlag && (stock === null || stock > 0);
  const section = str(record.section);
  const familyKind = str(record.family_kind);
  const categoryIds: string[] = [];
  if (section) categoryIds.push(section);
  if (familyKind && !categoryIds.includes(familyKind)) categoryIds.push(familyKind);
  const logo = str(record.logo_url);
  return {
    externalPriceId: productId,
    externalProductId: productId,
    title: hexzTitle(record),
    externalName: str(record.name),
    cost: normalizeDecimal4(record.price),
    stock,
    isActive,
    imageUrl: logo,
    categoryExternalIds: categoryIds,
    categoryName: section,
    additionalFields: additionalFieldsFromTarget(record.target_schema, record.target_fields),
    raw: record,
  };
}

/** `GET /catalog` de Hexz → página normalizada con `pagination.next_cursor`. */
export function normalizeHexzCatalog(body: unknown): NormalizedProviderCatalogPage {
  const record = asRecord(body);
  const list = Array.isArray(record?.items)
    ? (record!.items as unknown[])
    : Array.isArray(body)
      ? body
      : [];
  const items: NormalizedProviderCatalogItem[] = [];
  for (const rawItem of list) {
    const item = asRecord(rawItem);
    if (!item) continue;
    const normalized = normalizeHexzItem(item);
    if (normalized) items.push(normalized);
  }
  const pagination = asRecord(record?.pagination);
  const nextCursor = str(pagination?.next_cursor) ?? str(record?.next_cursor);
  return { items, nextCursor };
}

function normalizeHexzOrderLine(record: Rec): NormalizedProviderOrderItem {
  const failure = asRecord(record.failure);
  return {
    externalLineId: str(record.id) ?? str(record.line_id),
    catalogItemId: str(record.product_id) ?? str(record.catalog_item_id),
    status: str(record.status),
    quantity: num(record.quantity),
    deliveredCount: num(record.delivered_count) ?? 0,
    deliveredQuantity: num(record.delivered_quantity),
    remainingQuantity: num(record.remaining_quantity),
    waitingForStock:
      bool(record.waiting_for_stock) === true || bool(record.queued) === true,
    failureCode: str(failure?.code) ?? str(record.failure_code),
    codes: extractCodesList(record.codes),
  };
}

/** `GET /orders/{id}` / POST `/orders` / aviso de webhook de Hexz v1. */
export function normalizeHexzOrder(body: unknown): NormalizedProviderOrder {
  const root = asRecord(body);
  const order = asRecord(root?.order) ?? root;
  if (!order) {
    return {
      id: null,
      referenceCode: null,
      idempotencyKey: null,
      status: null,
      actionRequiredReason: null,
      waitingForStock: false,
      priceConfirmationRequired: false,
      failureCode: null,
      total: null,
      items: [],
      codes: [],
    };
  }
  const failure = asRecord(order.failure);
  const action = asRecord(order.action_required) ?? asRecord(order.action);
  const rawLines = Array.isArray(order.lines)
    ? order.lines
    : Array.isArray(order.items)
      ? order.items
      : [];
  const lines = rawLines
    .map((entry) => asRecord(entry))
    .filter((entry): entry is Rec => entry !== null)
    .map(normalizeHexzOrderLine);
  const priceConfirmationRequired =
    bool(order.price_confirmation_required) === true ||
    rawLines.some((entry) => {
      const line = asRecord(entry);
      const confirmation = asRecord(line?.price_confirmation);
      return str(confirmation?.status) === "pending";
    });
  const actionRequiredReason =
    str(action?.reason) ?? (priceConfirmationRequired ? "price_changed" : null);

  const codes = extractCodesList(order.codes);
  for (const line of lines) {
    for (const code of line.codes) {
      if (!codes.includes(code)) codes.push(code);
    }
  }

  return {
    id: str(order.id),
    referenceCode: str(order.reference_code),
    idempotencyKey: str(order.idempotency_key),
    status: str(order.status),
    actionRequiredReason,
    waitingForStock: bool(order.waiting_for_stock) === true,
    priceConfirmationRequired,
    failureCode: str(failure?.code) ?? str(order.failure_code),
    total: normalizeDecimal4(order.total_amount ?? order.total_sale_amount),
    items: lines,
    codes,
  };
}

/** `GET /orders/{id}/codes` de Hexz → lista plana de códigos. */
export function extractHexzCodes(body: unknown): string[] {
  const root = asRecord(body);
  const order = asRecord(root?.order) ?? root;
  if (!order) return [];
  const codes: string[] = [];
  for (const rawItem of asArray(order.items)) {
    const item = asRecord(rawItem);
    if (!item) continue;
    for (const code of extractCodesList(item.codes)) {
      if (!codes.includes(code)) codes.push(code);
    }
  }
  for (const code of extractCodesList(order.codes)) {
    if (!codes.includes(code)) codes.push(code);
  }
  return codes;
}
