/**
 * Estado de una unidad de stock (AC-INV-12): anular es una transición, nunca un
 * borrado. Solo `available` puede pasar a `void` y el motivo es obligatorio.
 */
export type StockUnitStatus = "available" | "reserved" | "delivered" | "void";

export const MAX_VOID_REASON_LENGTH = 500;

export type VoidPlan =
  | { ok: true; status: "void"; reason: string }
  | { ok: false; code: "STOCK_UNIT_NOT_VOIDABLE" | "STOCK_VOID_REASON_REQUIRED" };

/** `reserved`/`delivered` pertenecen a un pedido: anularlas rompería el vínculo. */
export function canVoid(status: StockUnitStatus): boolean {
  return status === "available";
}

export function planVoidUnit(input: {
  status: StockUnitStatus;
  reason: string;
}): VoidPlan {
  if (!canVoid(input.status)) return { ok: false, code: "STOCK_UNIT_NOT_VOIDABLE" };
  const reason = input.reason.trim();
  if (!reason || reason.length > MAX_VOID_REASON_LENGTH) {
    return { ok: false, code: "STOCK_VOID_REASON_REQUIRED" };
  }
  return { ok: true, status: "void", reason };
}
