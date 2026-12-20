"use server";

import { adminDeps } from "../data/admin-runtime";
import { catalogCommands } from "../data/catalog-admin-commands";

export async function createProductAction(raw: unknown) {
  return catalogCommands(adminDeps()).createProduct(raw);
}

export async function updateProductAction(raw: unknown) {
  return catalogCommands(adminDeps()).updateProduct(raw);
}

export async function deleteProductAction(raw: unknown) {
  return catalogCommands(adminDeps()).deleteProduct(raw);
}

export async function setProductCoverAction(raw: unknown) {
  return catalogCommands(adminDeps()).setProductCover(raw);
}

export async function selectProductProviderImageAction(raw: unknown) {
  return catalogCommands(adminDeps()).selectProductProviderImage(raw);
}

export async function signProductCoverUploadAction(raw: unknown) {
  return catalogCommands(adminDeps()).signProductCoverUpload(raw);
}

export async function importProductCoverFromUrlAction(raw: unknown) {
  return catalogCommands(adminDeps()).importProductCoverFromUrl(raw);
}

export async function listProductsAction(raw: unknown) {
  return catalogCommands(adminDeps()).listProducts(raw);
}

export async function getProductAction(raw: unknown) {
  return catalogCommands(adminDeps()).getProduct(raw);
}

export async function listProductProviderImagesAction(raw: unknown) {
  return catalogCommands(adminDeps()).listProductProviderImages(raw);
}

