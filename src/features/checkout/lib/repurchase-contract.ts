/**
 * Contrato de `GET /api/orders/[token]/repurchase` (triage de contrato).
 * Allowlist exacta compartida por el Route Handler y la UI que la consume.
 */
export type RepurchaseDisplay = {
  productId: string | null;
  productTitle: string;
  variantName: string;
  /** Admin Accounts/Codes: the UI omits the variant. */
  hideVariant?: boolean;
  imageUrl: string;
  unitPriceAmount: string;
};

export type RepurchaseLine = {
  variantId: string;
  quantity: number;
  inputData: Record<string, string>;
  display: RepurchaseDisplay;
};

export type RepurchaseResponse = {
  lines: RepurchaseLine[];
  skippedCount: number;
};

function isRecordOfStrings(value: unknown): value is Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((entry) => typeof entry === "string");
}

export function isRepurchaseLine(value: unknown): value is RepurchaseLine {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const line = value as Record<string, unknown>;
  if (typeof line.variantId !== "string" || line.variantId.length === 0) return false;
  if (
    typeof line.quantity !== "number" ||
    !Number.isInteger(line.quantity) ||
    line.quantity < 1
  ) {
    return false;
  }
  if (!isRecordOfStrings(line.inputData)) return false;
  if (typeof line.display !== "object" || line.display === null || Array.isArray(line.display)) {
    return false;
  }
  const display = line.display as Record<string, unknown>;
  if (
    !(typeof display.productId === "string" || display.productId === null) ||
    typeof display.productTitle !== "string" ||
    typeof display.variantName !== "string" ||
    !(typeof display.hideVariant === "boolean" || display.hideVariant === undefined) ||
    typeof display.imageUrl !== "string" ||
    typeof display.unitPriceAmount !== "string"
  ) {
    return false;
  }
  return true;
}

export function parseRepurchaseResponse(body: unknown): RepurchaseResponse | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const data = (body as { data?: unknown }).data;
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  if (
    typeof record.skippedCount !== "number" ||
    !Number.isInteger(record.skippedCount) ||
    record.skippedCount < 0
  ) {
    return null;
  }
  if (!Array.isArray(record.lines) || !record.lines.every(isRepurchaseLine)) return null;
  return {
    lines: record.lines.map((line) => ({
      variantId: line.variantId,
      quantity: line.quantity,
      inputData: { ...line.inputData },
      display: { ...line.display },
    })),
    skippedCount: record.skippedCount,
  };
}
