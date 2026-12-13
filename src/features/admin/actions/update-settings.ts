"use server";

import {
  updateDefaultCurrency,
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

export async function updateDefaultCurrencyAction(raw: unknown) {
  return updateDefaultCurrency(adminDeps(), raw);
}
