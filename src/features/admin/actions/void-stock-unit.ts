"use server";

import { voidStockUnit } from "../application/void-stock-unit";
import { adminDeps } from "../data/admin-runtime";

/** Anulación de unidad `available` (AC-INV-12, AC-SEC-1..5). */
export async function voidStockUnitAction(raw: unknown) {
  return voidStockUnit(adminDeps(), raw);
}
