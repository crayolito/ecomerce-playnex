/**
 * Normalización de los cuerpos de Vemper (`docs/proveedores/vemper-api.md`).
 * Puro y laxo como `zonamovie-shape`: un campo ausente o de otro tipo queda
 * `null` — nunca se inventa un valor (anti-invención). El envelope `{ data }`
 * ya fue desenvuelto por el adapter: acá llega el payload de `data`.
 */

type Rec = Record<string, unknown>;

function asRecord(value: unknown): Rec | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Rec)
    : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim())) return Number(value);
  return null;
}

function bool(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** `items` puede venir como objeto (1 ítem) o array (varios) — se normaliza (§6). */
export function itemsToArray(value: unknown): Rec[] {
  if (Array.isArray(value)) return value.filter((v): v is Rec => asRecord(v) !== null);
  const record = asRecord(value);
  return record ? [record] : [];
}

export type NormalizedVemperBalance = {
  balance: number | null;
};

/** `GET /balance` → `{ balance: 0.49 }` (USD numérico). */
export function normalizeVemperBalance(body: unknown): NormalizedVemperBalance {
  const record = asRecord(body);
  return { balance: record ? num(record.balance) : null };
}

export type NormalizedVemperPrice = {
  /** `id` del precio: el `price_id` que exige `POST /orders` (§4.3). */
  externalPriceId: string;
  name: string | null;
  /** Costo mayorista en USD. */
  cost: number | null;
  /** `null` = ilimitado; `0` = sin stock. */
  stock: number | null;
};

export type NormalizedVemperCategory = {
  externalCategoryId: string;
  name: string | null;
  slug: string | null;
  state: boolean | null;
  productCount: number | null;
};

/**
 * `GET /categories` → `[{ id, name, slug, state, productCount }]` (payload de `data`).
 * Los campos ausentes quedan `null`: la taxonomía se muestra tal como vino.
 */
export function normalizeVemperCategories(body: unknown): NormalizedVemperCategory[] {
  const list = Array.isArray(body)
    ? body
    : Array.isArray(asRecord(body)?.categories)
      ? (asRecord(body)?.categories as unknown[])
      : [];
  const categories: NormalizedVemperCategory[] = [];
  for (const item of list) {
    const record = asRecord(item);
    if (!record) continue;
    const id = str(record.id);
    if (!id) continue;
    categories.push({
      externalCategoryId: id,
      name: str(record.name),
      slug: str(record.slug),
      state: bool(record.state),
      productCount: num(record.productCount),
    });
  }
  return categories;
}

/** `categories[]` viene como `{ id, name }`; sólo el `id` viaja al espejo (AC-CAT-1). */
function normalizeCategoryIds(product: Rec): string[] {
  const ids: string[] = [];
  for (const item of asArray(product.categories)) {
    const id = str(asRecord(item)?.id);
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

export type NormalizedVemperProduct = {
  /** uuid del producto (`product_id`). */
  externalProductId: string;
  /** IDs de `categories[]` — se copian al espejo para filtrar sin llamar al proveedor. */
  categoryExternalIds: string[];
  title: string | null;
  description: string | null;
  /** Instrucciones de canje: contenido entregable de las gift cards. */
  redeem: string | null;
  /** Primera imagen HTTPS disponible (`images.square|rectangular|smallSquare`). */
  imageUrl: string | null;
  images: {
    square: string | null;
    rectangular: string | null;
    smallSquare: string | null;
  };
  /** Keys reales de `additional_fields_required` (`player_id`, `server_id`), no labels (§9.2). */
  additionalFieldsRequired: Rec;
  hasServerList: boolean | null;
  prices: NormalizedVemperPrice[];
  raw: Rec;
};

function normalizeImageUrl(value: unknown): string | null {
  const url = str(value);
  if (!url) return null;
  if (url.startsWith("https://")) return url;
  // El proveedor documenta `http://`; sólo se reescribe para descargar por HTTPS.
  if (url.startsWith("http://")) return `https://${url.slice("http://".length)}`;
  return null;
}

function normalizeImages(product: Rec): NormalizedVemperProduct["images"] {
  const images = asRecord(product.images);
  return {
    square: normalizeImageUrl(images?.square),
    rectangular: normalizeImageUrl(images?.rectangular),
    smallSquare: normalizeImageUrl(images?.smallSquare),
  };
}

function normalizePrices(product: Rec): NormalizedVemperPrice[] {
  const prices: NormalizedVemperPrice[] = [];
  for (const item of asArray(product.prices)) {
    const record = asRecord(item);
    if (!record) continue;
    const id = str(record.id) ?? (record.id === null || record.id === undefined ? null : String(record.id));
    if (!id) continue;
    prices.push({
      externalPriceId: id,
      name: str(record.name),
      cost: num(record.price),
      stock: num(record.stock),
    });
  }
  return prices;
}

function normalizeAdditionalFields(product: Rec): Rec {
  const required = asRecord(product.additional_fields_required);
  const fields: Rec = {};
  if (required) {
    // Sólo keys y required: el label del proveedor no viaja al input_schema.
    for (const [key, spec] of Object.entries(required)) {
      const specRecord = asRecord(spec);
      fields[key] = {
        required: specRecord ? (bool(specRecord.required) ?? false) : false,
      };
    }
  }
  return fields;
}

/** `GET /products` (una página) → productos normalizados. */
export function normalizeVemperProducts(body: unknown): NormalizedVemperProduct[] {
  const record = asRecord(body);
  const list = record && Array.isArray(record.products)
    ? record.products.filter((v): v is Rec => asRecord(v) !== null)
    : Array.isArray(body)
      ? (body as unknown[]).filter((v): v is Rec => asRecord(v) !== null)
      : [];
  const products: NormalizedVemperProduct[] = [];
  for (const product of list) {
    const id = str(product.id) ?? (product.id === null || product.id === undefined ? null : String(product.id));
    if (!id) continue;
    const images = normalizeImages(product);
    products.push({
      externalProductId: id,
      categoryExternalIds: normalizeCategoryIds(product),
      title: str(product.title),
      description: str(product.description),
      redeem: str(product.redeem),
      imageUrl: images.square ?? images.rectangular ?? images.smallSquare,
      images,
      additionalFieldsRequired: normalizeAdditionalFields(product),
      hasServerList: bool(product.has_server_list),
      prices: normalizePrices(product),
      raw: product,
    });
  }
  return products;
}

export type NormalizedVemperProductsPage = {
  products: NormalizedVemperProduct[];
  total: number | null;
  page: number | null;
  totalPages: number | null;
};

/** `data.pagination = { total, page, limit, totalPages }` cuando se pagina (§4.1). */
export function normalizeVemperProductsPage(body: unknown): NormalizedVemperProductsPage {
  const record = asRecord(body);
  const pagination = record ? asRecord(record.pagination) : null;
  return {
    products: normalizeVemperProducts(body),
    total: pagination ? num(pagination.total) : null,
    page: pagination ? num(pagination.page) : null,
    totalPages: pagination ? num(pagination.totalPages) : null,
  };
}

export type NormalizedVemperOrderStatus =
  | "pending"
  | "processing"
  | "completed"
  | "failed"
  | null;

export type NormalizedVemperGiftCard = {
  code: string | null;
  pin: string | null;
  serialNumber: string | null;
  value: string | null;
  currency: string | null;
};

export type NormalizedVemperOrder = {
  /** uuid interno del proveedor: el que se guarda en `external_order_id` (NV-1). */
  id: string | null;
  /** Nuestro `order_id` (uuid de `provider_orders`). */
  externalOrderId: string | null;
  status: NormalizedVemperOrderStatus;
  totalAmount: string | null;
  errorMessage: string | null;
  giftCards: NormalizedVemperGiftCard[];
  raw: Rec | null;
};

/** `GET /orders/:id` → `data.order`… o `data` plano según endpoint; laxo (§6). */
export function normalizeVemperOrder(body: unknown): NormalizedVemperOrder | null {
  const record = asRecord(body) ?? (asRecord(asRecord(body)?.order) ?? null);
  if (!record) return null;
  const id = str(record.id) ?? (record.id === null || record.id === undefined ? null : String(record.id));
  const giftCards = itemsToArray(record.gift_cards)
    .map((card) => ({
      code: str(card.code),
      pin: str(card.pin),
      serialNumber: str(card.serial_number),
      value: num(card.value) === null ? str(card.value) : String(card.value),
      currency: str(card.currency),
    }))
    .filter(
      (card) =>
        card.code !== null ||
        card.pin !== null ||
        card.serialNumber !== null ||
        (card.value !== null && card.value !== "Recarga Exitosa"),
    );
  const statusRaw = str(record.status);
  const status: NormalizedVemperOrderStatus =
    statusRaw === "pending" || statusRaw === "processing" || statusRaw === "completed" || statusRaw === "failed"
      ? statusRaw
      : null;
  return {
    id,
    externalOrderId: str(record.external_order_id) ?? str(record.order_id),
    status,
    totalAmount: str(record.total_amount),
    errorMessage: str(record.error_message) ?? str(record.error),
    giftCards,
    raw: record,
  };
}
