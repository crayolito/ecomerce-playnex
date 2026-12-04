"use server";

import { adminDeps } from "../data/admin-runtime";
import { catalogCommands } from "../data/catalog-admin-commands";

export async function publishFxRateAction(raw: unknown) {
  return catalogCommands(adminDeps()).publishFxRate(raw);
}

export async function listFxRatesAction() {
  return catalogCommands(adminDeps()).listFxRates();
}

