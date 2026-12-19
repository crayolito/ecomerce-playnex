"use server";

import { adminDeps } from "../data/admin-runtime";
import { catalogCommands } from "../data/catalog-admin-commands";

export async function createCategoryAction(raw: unknown) {
  return catalogCommands(adminDeps()).createCategory(raw);
}

export async function updateCategoryAction(raw: unknown) {
  return catalogCommands(adminDeps()).updateCategory(raw);
}

export async function deleteCategoryAction(raw: unknown) {
  return catalogCommands(adminDeps()).deleteCategory(raw);
}

export async function listCategoriesAction(raw: unknown) {
  return catalogCommands(adminDeps()).listCategories(raw);
}

export async function listCategoryOptionsAction() {
  return catalogCommands(adminDeps()).listCategoryOptions(undefined);
}

