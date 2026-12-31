"use server";
import { adminDeps } from "../data/admin-runtime";
import type { ActionResult } from "../data/admin-mutation";
import {
  getHomeEditorData as getHomeEditorDataAction,
  getHomePromoProductIds as getHomePromoProductIdsAction,
  publishHome as publishHomeAction,
  restoreHomeVersion as restoreHomeVersionAction,
  saveHomeDraft as saveHomeDraftAction,
  searchHomeProducts as searchHomeProductsAction,
  toggleHomePromoProduct as toggleHomePromoProductAction,
} from "../data/home";
import type {
  HomeEditorData,
  HomeSearchProduct,
} from "../data/home";
import {
  signHomeImageUpload as signHomeImageUploadAction,
  type HomeImageSignature,
} from "../data/home-image";

export async function getHomeEditorData(): Promise<ActionResult<HomeEditorData>> {
  return getHomeEditorDataAction(adminDeps());
}

export async function searchHomeProducts(
  raw: unknown,
): Promise<ActionResult<HomeSearchProduct[]>> {
  return searchHomeProductsAction(adminDeps(), raw);
}

export async function saveHomeDraft(
  raw: unknown,
): Promise<ActionResult<{ revision: number; savedAt: string }>> {
  return saveHomeDraftAction(adminDeps(), raw);
}

export async function publishHome(
  raw: unknown,
): Promise<ActionResult<{ publishedVersion: number; newDraftVersion: number }>> {
  return publishHomeAction(adminDeps(), raw);
}

export async function restoreHomeVersion(
  raw: unknown,
): Promise<ActionResult<{ draftVersion: number; restoredFrom: number }>> {
  return restoreHomeVersionAction(adminDeps(), raw);
}

export async function signHomeImageUpload(): Promise<ActionResult<HomeImageSignature>> {
  return signHomeImageUploadAction(adminDeps());
}

export async function getHomePromoProductIds(): Promise<ActionResult<string[]>> {
  return getHomePromoProductIdsAction(adminDeps());
}

export async function toggleHomePromoProduct(
  raw: unknown,
): Promise<ActionResult<{ featured: boolean; productIds: string[] }>> {
  return toggleHomePromoProductAction(adminDeps(), raw);
}
