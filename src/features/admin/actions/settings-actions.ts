"use server";

import { adminDeps } from "../data/admin-runtime";
import { catalogCommands } from "../data/catalog-admin-commands";

export async function updateSettingsAction(raw: unknown) {
  return catalogCommands(adminDeps()).updateSettings(raw);
}

export async function readSettingsAction() {
  return catalogCommands(adminDeps()).readSettings();
}

