import type { Queryable } from "../data/db";
import { claimItem } from "../data/order-items";

/** `manual_chat` → `awaiting_manual` (claim guardado; 0 filas ⇒ ya terminal). */
export async function markAwaitingManual(db: Queryable, itemId: string): Promise<boolean> {
  return claimItem(db, itemId, ["pending", "reserved"], "awaiting_manual");
}
