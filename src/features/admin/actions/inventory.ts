"use server";

import { listInventory, listStockUnits } from "../application/list-inventory";
import { adminDeps } from "../data/admin-runtime";

/** Lecturas del inventario admin (AC-INV-10/11): authz admin, sin rate limit ni audit. */
export async function listInventoryAction(raw: unknown = {}) {
  return listInventory(adminDeps(), raw);
}

export async function listStockUnitsAction(raw: unknown) {
  return listStockUnits(adminDeps(), raw);
}
