"use server";

import { adminDeps } from "../data/admin-runtime";
import { catalogCommands } from "../data/catalog-admin-commands";

export async function createVariantAction(raw: unknown) {
  return catalogCommands(adminDeps()).createVariant(raw);
}

export async function updateVariantAction(raw: unknown) {
  return catalogCommands(adminDeps()).updateVariant(raw);
}

export async function listVariantsAction(raw: unknown) {
  return catalogCommands(adminDeps()).listVariants(raw);
}

