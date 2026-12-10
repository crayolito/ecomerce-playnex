"use server";

import {
  updateLowStockThreshold,
  updateSupportContact,
} from "../application/config";
import { adminDeps } from "../data/admin-runtime";

export async function updateLowStockThresholdAction(raw: unknown) {
  return updateLowStockThreshold(adminDeps(), raw);
}

export async function updateSupportContactAction(raw: unknown) {
  return updateSupportContact(adminDeps(), raw);
}
