import { ABORTED, IMAGE_UPLOAD_FAILED, ImageFieldFailure } from "./codes";
import type {
  CloudinaryImageValue,
  ImageFieldConstraints,
  UploadSignature,
} from "./types";
import { validateUploadedImage } from "./validate-image";

export type CloudinaryChatUploadResult = CloudinaryImageValue & { version: number };

type UploadArgs = {
  file: File;
  signature: UploadSignature;
  constraints?: ImageFieldConstraints;
  signal?: AbortSignal;
  onProgress?: (percent: number | null) => void;
};

type RawUploadResult = {
  value: CloudinaryImageValue;
  version: number | null;
};

function readVersion(parsed: unknown): number | null {
  if (typeof parsed !== "object" || parsed === null) return null;
  const value = (parsed as { version?: unknown }).version;
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

function runUpload(args: UploadArgs): Promise<RawUploadResult> {
  const { file, signature, constraints, signal, onProgress } = args;
  if (signal?.aborted) return Promise.reject(new ImageFieldFailure(ABORTED));

  return new Promise<RawUploadResult>((resolve, reject) => {
    let settled = false;
    let abortHandler: (() => void) | null = null;
    const cleanup = () => {
      if (signal && abortHandler) {
        signal.removeEventListener("abort", abortHandler);
        abortHandler = null;
      }
    };
    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      fn();
    };
    const fail = (code: string) => settle(() => reject(new ImageFieldFailure(code)));

    const xhr = new XMLHttpRequest();
    const onAbort = () => {
      xhr.abort();
      fail(ABORTED);
    };
    if (signal) {
      abortHandler = onAbort;
      signal.addEventListener("abort", abortHandler, { once: true });
    }

    const url = `https://api.cloudinary.com/v1_1/${encodeURIComponent(signature.cloudName)}/image/upload`;
    xhr.open("POST", url, true);
    xhr.upload.onprogress = (event: ProgressEvent) => {
      if (!onProgress) return;
      if (event.lengthComputable && event.total > 0) {
        const percent = Math.min(100, Math.max(0, Math.round((event.loaded / event.total) * 100)));
        onProgress(percent);
      } else {
        onProgress(null);
      }
    };
    xhr.onload = () => {
      if (settled) return;
      if (xhr.status < 200 || xhr.status >= 300) {
        fail(IMAGE_UPLOAD_FAILED);
        return;
      }
      let parsed: unknown;
      try {
        const response: unknown = xhr.response;
        parsed =
          typeof response === "object" && response !== null
            ? response
            : JSON.parse(xhr.responseText);
      } catch {
        fail(IMAGE_UPLOAD_FAILED);
        return;
      }
      const validation = validateUploadedImage(parsed, {
        cloudName: signature.cloudName,
        expectedFolder: signature.folder,
        constraints,
      });
      if (!validation.ok) {
        fail(validation.code);
        return;
      }
      settle(() => resolve({ value: validation.value, version: readVersion(parsed) }));
    };
    xhr.onerror = () => fail(IMAGE_UPLOAD_FAILED);
    xhr.ontimeout = () => fail(IMAGE_UPLOAD_FAILED);
    xhr.onabort = () => fail(ABORTED);

    const form = new FormData();
    form.append("file", file);
    form.append("api_key", signature.apiKey);
    form.append("timestamp", String(signature.timestamp));
    form.append("signature", signature.signature);
    form.append("folder", signature.folder);
    form.append("allowed_formats", signature.allowedFormats);
    form.append("max_file_size", String(signature.maxFileSize));
    if (signature.transformation !== undefined) {
      form.append("transformation", signature.transformation);
    }
    xhr.send(form);
  });
}

export async function uploadToCloudinary(args: UploadArgs): Promise<CloudinaryImageValue> {
  const { value } = await runUpload(args);
  return value;
}

/**
 * Variante para adjuntos del chat: además de validar la imagen, exige el
 * `version` que Cloudinary devuelve en la respuesta para construir la URL y
 * el contrato del mensaje (`image.version`). `uploadToCloudinary` sigue igual.
 */
export async function uploadToCloudinaryWithVersion(
  args: UploadArgs,
): Promise<CloudinaryChatUploadResult> {
  const { value, version } = await runUpload(args);
  if (version === null) throw new ImageFieldFailure(IMAGE_UPLOAD_FAILED);
  return { ...value, version };
}
