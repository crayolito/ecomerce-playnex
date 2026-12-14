"use server";

import { adminDeps } from "../data/admin-runtime";
import { signContentImageUpload } from "../data/content-pages-commands";

/** Firma de subida a Cloudinary para imágenes del editor HTML (U-15). */
export async function signContentImageUploadAction(raw: unknown) {
  return signContentImageUpload(adminDeps(), raw);
}
