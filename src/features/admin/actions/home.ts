"use server";
import { adminDeps } from "../data/admin-runtime";
import {
  signHomeImageUpload as signHomeImageUploadData,
  type HomeImageSignature,
} from "../data/home-image";
import type { ActionResult } from "../data/admin-mutation";

export async function signHomeImageUpload(): Promise<ActionResult<HomeImageSignature>> {
  return signHomeImageUploadData(adminDeps());
}
