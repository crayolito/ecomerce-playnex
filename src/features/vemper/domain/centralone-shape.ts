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

export type NormalizedCentralOneBalance = NormalizedProviderBalance;
export type NormalizedCentralOneCatalogItem = NormalizedProviderCatalogItem;
export type NormalizedCentralOneOrder = NormalizedProviderOrder;

export function normalizeCentralOneBalance(body: unknown): NormalizedCentralOneBalance {
  return normalizeUsdBalance(body);
}

/**
 * Central One v1 repite títulos genéricos de gift cards (p. ej. "1000 EUR")
 * entre familias y regiones distintas. Sin familia/región el título local
 * choca con `uq_products_title_active` en el import masivo.
 */
function centralOneTitle(record: Rec): string | null {
  const base = str(record.display_name) ?? str(record.name) ?? str(record.product_family_name);
  if (!base) return null;
  const family = str(record.product_family_name);
  if (!family || base.toLowerCase().includes(family.toLowerCase())) return base;
  const region = str(record.region);
  const regionSuffix = region && region.toUpperCase() !== "GLOBAL" ? ` (${region})` : "";
  return `${family}${regionSuffix} · ${base}`;
}

function normalizeCentralOneItem(record: Rec): NormalizedProviderCatalogItem | null {
  const productId = str(record.product_id);
  if (!productId) return null;
  const stock = num(record.available_stock);
  const inStock = bool(record.in_stock);
  const status = str(record.status);
  const activeByFlag = inStock === true || (inStock === null && status === "active");
  const isActive = activeByFlag && (stock === null || stock > 0);
  const category = str(record.category);
  return {
    externalPriceId: productId,
    externalProductId: productId,
    title: centralOneTitle(record),
    externalName: str(record.display_name) ?? str(record.name),
    cost: normalizeDecimal4(record.reseller_price),
    stock,
    isActive,
    // Central One v1 no expone imagen de producto en GET /catalog.
    imageUrl: null,
    categoryExternalIds: category ? [category] : [],
    categoryName: category,
    additionalFields: additionalFieldsFromTarget(record.target_schema, record.target_fields),
    raw: record,
  };
}

/**
 * `GET /catalog` de Central One → página normalizada. La respuesta v1 trae
 * `{ items: [...] }` (no hay paginación documentada; `next_cursor` queda null).
 */
export function normalizeCentralOneCatalog(body: unknown): NormalizedProviderCatalogPage {
  const record = asRecord(body);
  const root = record ? record : null;
  const list = Array.isArray(root?.items)
    ? root.items
    : Array.isArray(body)
      ? body
      : asArray(root?.data && asRecord(root.data)?.items);
  const items: NormalizedProviderCatalogItem[] = [];
  for (const rawItem of list) {
    const item = asRecord(rawItem);
    if (!item) continue;
    const normalized = normalizeCentralOneItem(item);
    if (normalized) items.push(normalized);
  }
  const pagination = asRecord(root?.pagination);
  const nextCursor = str(pagination?.next_cursor) ?? str(root?.next_cursor);
  return { items, nextCursor };
}

function normalizeCentralOneOrderItem(record: Rec): NormalizedProviderOrderItem {
  const failure = asRecord(record.failure);
  return {
    externalLineId: str(record.id),
    catalogItemId: str(record.product_id) ?? str(record.catalog_item_id),
    status: str(record.status),
    quantity: num(record.quantity),
    deliveredCount: num(record.delivered_count) ?? 0,
    deliveredQuantity: num(record.delivered_quantity),
    remainingQuantity: num(record.remaining_quantity),
    waitingForStock: bool(record.waiting_for_stock) === true,
    failureCode: str(failure?.code) ?? str(record.failure_code),
    codes: extractCodesList(record.codes),
  };
}

/**
 * `GET /orders/{id}` / POST `/orders` / aviso de webhook de Central One.
 * Acepta `{ order: {...} }` o la orden en la raíz; nunca inventa campos.
 */
export function normalizeCentralOneOrder(body: unknown): NormalizedProviderOrder {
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
  const rawItems = Array.isArray(order.items) ? order.items : [];
  const items = rawItems
    .map((entry) => asRecord(entry))
    .filter((entry): entry is Rec => entry !== null)
    .map(normalizeCentralOneOrderItem);

  return {
    id: str(order.id),
    referenceCode: str(order.reference_code),
    idempotencyKey: str(order.idempotency_key),
    status: str(order.status),
    actionRequiredReason: str(order.action_required && asRecord(order.action_required)?.reason),
    waitingForStock: bool(order.waiting_for_stock) === true,
    priceConfirmationRequired: bool(order.price_confirmation_required) === true,
    failureCode: str(failure?.code) ?? str(order.failure_code),
    total: normalizeDecimal4(order.total_sale_amount ?? order.total_amount),
    items,
    codes: extractCodesList(order.codes),
  };
}

/** `GET /orders/{id}/codes` → mapa línea → códigos (o lista plana). */
export function extractCentralOneCodes(body: unknown): string[] {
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
