/**
 * Puntero al pedido pendiente en `sessionStorage` (AC-R4-1/5): vive solo en la
 * pestaña actual, nunca en almacenamiento persistente, y persiste una allowlist exacta.
 */
export const PENDING_ORDER_STORAGE_KEY = "pnx.pending_order.v1";

export const PENDING_ORDER_METHOD_CODES = ["qr_bob", "wallet", "binance_pay"] as const;
export type PendingOrderMethodCode = (typeof PENDING_ORDER_METHOD_CODES)[number];

export type PendingOrderPointer = {
  version: 1;
  token: string;
  expiresAt: string;
  methodCode: PendingOrderMethodCode;
  guestEmail: string | null;
};

export type StorageLike = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

const TOKEN_MAX_LENGTH = 256;
const EMAIL_MAX_LENGTH = 254;

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window === "undefined") return null;
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function asMethodCode(value: unknown): PendingOrderMethodCode | null {
  if (typeof value !== "string") return null;
  return PENDING_ORDER_METHOD_CODES.find((code) => code === value) ?? null;
}

function parsePointer(raw: unknown): PendingOrderPointer | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (record.version !== 1) return null;
  if (
    typeof record.token !== "string" ||
    record.token.length === 0 ||
    record.token.length > TOKEN_MAX_LENGTH
  ) {
    return null;
  }
  const methodCode = asMethodCode(record.methodCode);
  if (methodCode === null) return null;
  if (typeof record.expiresAt !== "string") return null;
  const expiresAt = new Date(record.expiresAt);
  if (Number.isNaN(expiresAt.getTime())) return null;
  const guestEmail = record.guestEmail;
  if (
    guestEmail !== null &&
    (typeof guestEmail !== "string" || guestEmail.length > EMAIL_MAX_LENGTH)
  ) {
    return null;
  }
  return {
    version: 1,
    token: record.token,
    expiresAt: record.expiresAt,
    methodCode,
    guestEmail,
  };
}

export function buildPendingOrderPointer(input: {
  token: string;
  expiresAt: string;
  methodCode: PendingOrderMethodCode;
  guestEmail: string | null;
}): PendingOrderPointer | null {
  return parsePointer({
    version: 1,
    token: input.token,
    expiresAt: input.expiresAt,
    methodCode: input.methodCode,
    guestEmail: input.guestEmail,
  });
}

export function readPendingOrder(
  storage: StorageLike | null = defaultStorage(),
): PendingOrderPointer | null {
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(PENDING_ORDER_STORAGE_KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    removeSafely(storage);
    return null;
  }
  const pointer = parsePointer(parsed);
  if (!pointer) {
    removeSafely(storage);
    return null;
  }
  return pointer;
}

function removeSafely(storage: StorageLike): void {
  try {
    storage.removeItem(PENDING_ORDER_STORAGE_KEY);
  } catch {
    /* storage inaccesible */
  }
}

export function writePendingOrder(
  pointer: PendingOrderPointer,
  storage: StorageLike | null = defaultStorage(),
): boolean {
  if (!storage) return false;
  const normalized = parsePointer(pointer);
  if (!normalized) return false;
  try {
    storage.setItem(PENDING_ORDER_STORAGE_KEY, JSON.stringify(normalized));
    return true;
  } catch {
    return false;
  }
}

export function rememberCreatedOrder(
  input: {
    accessToken: string;
    expiresAt: string;
    methodCode: PendingOrderMethodCode;
    guestEmail: string | null;
  },
  storage: StorageLike | null = defaultStorage(),
): boolean {
  const pointer = buildPendingOrderPointer({
    token: input.accessToken,
    expiresAt: input.expiresAt,
    methodCode: input.methodCode,
    guestEmail: input.guestEmail,
  });
  if (!pointer) return false;
  return writePendingOrder(pointer, storage);
}

export function clearPendingOrderIfToken(
  token: string,
  storage: StorageLike | null = defaultStorage(),
): void {
  if (!storage) return;
  const current = readPendingOrder(storage);
  if (current?.token !== token) return;
  removeSafely(storage);
}
