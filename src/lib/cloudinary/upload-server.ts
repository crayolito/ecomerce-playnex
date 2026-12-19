import "server-only";
import { IMAGE_DOWNLOAD_FAILED, IMAGE_UPLOAD_NOT_CONFIGURED } from "../errors/codes";
import { BusinessError } from "../errors/problem";
import { CLOUDINARY_IMAGE_MAX_BYTES, CLOUDINARY_PRODUCT_FORMATS } from "../html/constants";
import { signCloudinaryUpload } from "./sign-upload";

const UPLOAD_TIMEOUT_MS = 15_000;

export type UploadImageDeps = {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  env?: Record<string, string | undefined>;
};

export type UploadedCloudinaryImage = {
  publicId: string;
  version: number | null;
  width: number | null;
  height: number | null;
  format: string | null;
  secureUrl: string;
};

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function finiteInt(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

/**
 * Sube un buffer de imagen ya validado a Cloudinary desde el servidor con firma
 * HMAC propia (misma cuenta/credenciales que las firmas cliente), timeout y
 * validación estricta de `secure_url` https + metadatos de respuesta.
 */
export async function uploadImageBufferToCloudinary(
  input: { buffer: Buffer; contentType: string; format: string; filename?: string; publicId?: string },
  deps: UploadImageDeps = {},
): Promise<UploadedCloudinaryImage> {
  const signed = signCloudinaryUpload(
    {
      folderSuffix: "products",
      allowedFormats: CLOUDINARY_PRODUCT_FORMATS,
      maxFileSize: CLOUDINARY_IMAGE_MAX_BYTES,
      ...(input.publicId !== undefined ? { publicId: input.publicId } : {}),
    },
    deps.env ?? process.env,
  );
  if (!signed) throw new BusinessError(IMAGE_UPLOAD_NOT_CONFIGURED);

  const form = new FormData();
  form.set("file", new Blob([new Uint8Array(input.buffer)], { type: input.contentType }), input.filename ?? `cover.${input.format}`);
  form.set("api_key", signed.apiKey);
  form.set("timestamp", String(signed.timestamp));
  form.set("signature", signed.signature);
  form.set("folder", signed.folder);
  if (signed.publicId !== undefined) form.set("public_id", signed.publicId);
  form.set("allowed_formats", signed.allowedFormats);
  form.set("max_file_size", String(signed.maxFileSize));

  const fetchImpl = deps.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(signed.cloudName)}/image/upload`,
      {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(deps.timeoutMs ?? UPLOAD_TIMEOUT_MS),
      },
    );
    if (!response.ok) throw new BusinessError(IMAGE_DOWNLOAD_FAILED);
    const payload: unknown = await response.json();
    if (typeof payload !== "object" || payload === null) throw new BusinessError(IMAGE_DOWNLOAD_FAILED);
    const record = payload as Record<string, unknown>;
    const secureUrl = record.secure_url;
    const publicId = record.public_id;
    if (typeof secureUrl !== "string" || !isHttpsUrl(secureUrl) || typeof publicId !== "string" || publicId === "") {
      throw new BusinessError(IMAGE_DOWNLOAD_FAILED);
    }
    const format = typeof record.format === "string" && /^[a-z0-9]{2,5}$/.test(record.format) ? record.format : input.format;
    return {
      publicId,
      version: typeof record.version === "number" && Number.isInteger(record.version) ? record.version : null,
      width: finiteInt(record.width),
      height: finiteInt(record.height),
      format,
      secureUrl,
    };
  } catch (error) {
    if (error instanceof BusinessError) throw error;
    throw new BusinessError(IMAGE_DOWNLOAD_FAILED);
  }
}
