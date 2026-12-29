import { amountToCents } from "../../../lib/currency/money";

/**
 * Estado del carrito en el cliente (`localStorage`), versión 1.
 *
 * Sin moneda por diseño: la moneda se resuelve en el servidor al cotizar/crear
 * (cookie del selector) y cambiarla re-cotiza sin vaciar el carrito (AC-SF-01).
 * `unitPriceAmount` es un string decimal del servidor y sirve SOLO para display:
 * el precio real lo recalcula `createOrder` (AC-SF-03).
 */

export const CART_STORAGE_KEY = "pnx.cart.v1";
export const MAX_LINES = 20;
export const MAX_QTY_PER_LINE = 10;

export type CartDisplay = {
  productId: string | null;
  /** Slug del PDP para "Editar"; opcional para carritos guardados antes de UI-015. */
  productSlug?: string | null;
  productTitle: string;
  variantName: string;
  /** Admin Accounts/Codes: the UI omits the variant. */
  hideVariant?: boolean;
  imageUrl: string;
  /** Decimal string del servidor; SOLO display, nunca cruza la frontera. */
  unitPriceAmount: string;
};

export type CartLine = {
  variantId: string;
  quantity: number;
  inputData: Record<string, string>;
  display: CartDisplay;
};

export type CartState = {
  version: 1;
  lines: CartLine[];
  updatedAt: string;
};

/** Input para agregar una línea desde el PDP (mismo shape, cantidad normalizada acá). */
export type CartLineInput = Omit<CartLine, "quantity"> & { quantity: number };

export type CreateOrderLineInput = {
  variantId: string;
  quantity: number;
  inputData: Record<string, string>;
};

export type CartEstimate = {
  subtotalCentavos: number;
  itemCount: number;
  lineCount: number;
};

export function emptyCart(now: Date = new Date()): CartState {
  return { version: 1, lines: [], updatedAt: now.toISOString() };
}

/**
 * Clave estable de una línea: `variantId` + `inputData`. La misma variante con
 * datos de entrega distintos (p. ej. dos emails de gift card) son líneas distintas.
 */
export function lineKey(line: Pick<CartLine, "variantId" | "inputData">): string {
  return `${line.variantId}::${JSON.stringify(sortedEntries(line.inputData))}`;
}

function sortedEntries(inputData: Record<string, string>): [string, string][] {
  return Object.entries(inputData).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

const AMOUNT_RE = /^(\d+)(?:\.(\d{1,2}))?$/;

function isRecordOfStrings(value: unknown): value is Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  return Object.values(value).every((entry) => typeof entry === "string");
}

function parseDisplay(value: unknown): CartDisplay | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const raw = value as Record<string, unknown>;
  const { productId, productSlug, productTitle, variantName, imageUrl, unitPriceAmount } = raw;
  if (
    typeof productTitle !== "string" ||
    typeof variantName !== "string" ||
    typeof imageUrl !== "string" ||
    typeof unitPriceAmount !== "string" ||
    !AMOUNT_RE.test(unitPriceAmount) ||
    !(typeof productId === "string" || productId === null || productId === undefined)
  ) {
    return null;
  }
  const parsedSlug =
    typeof productSlug === "string" && productSlug.trim() !== ""
      ? productSlug.trim()
      : null;
  return {
    productId: typeof productId === "string" ? productId : null,
    ...(parsedSlug !== null ? { productSlug: parsedSlug } : {}),
    productTitle,
    variantName,
    ...(raw.hideVariant === true ? { hideVariant: true } : {}),
    imageUrl,
    unitPriceAmount,
  };
}

function parseQuantity(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  if (value < 1 || value > MAX_QTY_PER_LINE) return null;
  return value;
}

function parseLine(value: unknown): CartLine | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const raw = value as Record<string, unknown>;
  if (typeof raw.variantId !== "string" || raw.variantId.trim() === "") return null;
  const quantity = parseQuantity(raw.quantity);
  if (quantity === null) return null;
  if (!isRecordOfStrings(raw.inputData)) return null;
  const display = parseDisplay(raw.display);
  if (display === null) return null;
  return { variantId: raw.variantId, quantity, inputData: { ...raw.inputData }, display };
}

/**
 * Lee el estado crudo del storage. Nunca lanza (AC-SF-02): JSON inválido,
 * versión desconocida, línea inválida o `localStorage` inaccesible → carrito vacío.
 * Una v1 vieja con `currency` se migra descartando ese campo (no rompe el carrito).
 */
export function readCartState(raw: string | null): CartState {
  if (typeof raw !== "string" || raw.trim() === "") return emptyCart();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return emptyCart();
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return emptyCart();
  }
  const record = parsed as Record<string, unknown>;
  if (record.version !== 1) return emptyCart();
  const rawLines = record.lines;
  if (!Array.isArray(rawLines) || rawLines.length > MAX_LINES) return emptyCart();
  const lines: CartLine[] = [];
  for (const rawLine of rawLines) {
    const line = parseLine(rawLine);
    if (line === null) return emptyCart();
    lines.push(line);
  }
  const updatedAt =
    typeof record.updatedAt === "string" && record.updatedAt !== ""
      ? record.updatedAt
      : new Date(0).toISOString();
  return { version: 1, lines, updatedAt };
}

function withLines(state: CartState, lines: CartLine[], now: Date): CartState {
  return { version: 1, lines, updatedAt: now.toISOString() };
}

/**
 * Agrega una línea. Si ya existe la misma variante con el mismo `inputData`,
 * suma cantidades con tope `MAX_QTY_PER_LINE`; si el carrito está lleno, no-op.
 */
export function addLine(
  state: CartState,
  input: CartLineInput,
  now: Date = new Date(),
): CartState {
  const quantity = Math.min(
    MAX_QTY_PER_LINE,
    Math.max(1, Math.trunc(Number(input.quantity) || 1)),
  );
  const key = lineKey(input);
  const existing = state.lines.findIndex((line) => lineKey(line) === key);
  if (existing >= 0) {
    const lines = state.lines.map((line, index) =>
      index === existing
        ? {
            ...line,
            quantity: Math.min(MAX_QTY_PER_LINE, line.quantity + quantity),
            display: input.display,
          }
        : line,
    );
    return withLines(state, lines, now);
  }
  if (state.lines.length >= MAX_LINES) return state;
  const line: CartLine = {
    variantId: input.variantId,
    quantity,
    inputData: { ...input.inputData },
    display: { ...input.display },
  };
  return withLines(state, [...state.lines, line], now);
}

export function removeLine(
  state: CartState,
  key: string,
  now: Date = new Date(),
): CartState {
  const lines = state.lines.filter((line) => lineKey(line) !== key);
  if (lines.length === state.lines.length) return state;
  return withLines(state, lines, now);
}

/** Cantidad acotada a [1, `MAX_QTY_PER_LINE`]; una clave inexistente es no-op. */
export function setQuantity(
  state: CartState,
  key: string,
  quantity: number,
  now: Date = new Date(),
): CartState {
  if (!Number.isFinite(quantity)) return state;
  const next = Math.min(
    MAX_QTY_PER_LINE,
    Math.max(1, Math.trunc(quantity)),
  );
  let changed = false;
  const lines = state.lines.map((line) => {
    if (lineKey(line) !== key) return line;
    if (line.quantity === next) return line;
    changed = true;
    return { ...line, quantity: next };
  });
  if (!changed) return state;
  return withLines(state, lines, now);
}

export function clearCart(state: CartState, now: Date = new Date()): CartState {
  if (state.lines.length === 0) return state;
  return withLines(state, [], now);
}

/** Payload de `POST /api/orders`: solo identidad y cantidad; el precio NO cruza. */
export function toCreateOrderLines(state: CartState): CreateOrderLineInput[] {
  return state.lines.map((line) => ({
    variantId: line.variantId,
    quantity: line.quantity,
    inputData: { ...line.inputData },
  }));
}

/** Aritmética de display en centavos desde `unitPriceAmount` (no es el total del servidor). */
export function estimateTotals(state: CartState): CartEstimate {
  let subtotalCentavos = 0;
  let itemCount = 0;
  for (const line of state.lines) {
    let unit: number;
    try {
      unit = amountToCents(line.display.unitPriceAmount);
    } catch {
      unit = 0;
    }
    subtotalCentavos += unit * line.quantity;
    itemCount += line.quantity;
  }
  return { subtotalCentavos, itemCount, lineCount: state.lines.length };
}
