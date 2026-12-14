import type { ImageFieldConstraints } from "./types";

export type ImageFieldStatus =
  | "idle"
  | "validating"
  | "signing"
  | "uploading"
  | "previewing"
  | "committed"
  | "error";

export type ImageFieldFieldError = { code: string; correlationId?: string };

const DEFAULT_FORMATS = ["jpg", "jpeg", "png", "webp"] as const;
const FORMAT_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  heic: "image/heic",
};

export const BUSY_COPY: Partial<Record<ImageFieldStatus, string>> = {
  validating: "Validando imagen…",
  signing: "Preparando subida…",
  uploading: "Subiendo imagen…",
  previewing: "Cargando vista previa…",
};

export function buildAccept(constraints?: ImageFieldConstraints): string {
  const formats = constraints?.allowedFormats ?? DEFAULT_FORMATS;
  const parts = new Set<string>();
  for (const raw of formats) {
    const format = raw.trim().toLowerCase();
    if (!format) continue;
    const mime = FORMAT_MIME[format];
    if (mime) parts.add(mime);
    parts.add(`.${format}`);
  }
  return [...parts].join(",");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function extractCorrelationId(result: unknown): string | undefined {
  if (!isRecord(result) || !isRecord(result.error)) return undefined;
  const correlationId = result.error.correlationId;
  return typeof correlationId === "string" && correlationId.length > 0 ? correlationId : undefined;
}

export function readImageDimensions(
  src: string,
): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const image = new Image();
    const finish = (result: { width: number; height: number } | null) => {
      image.onload = null;
      image.onerror = null;
      resolve(result);
    };
    image.onload = () => finish({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => finish(null);
    image.src = src;
  });
}
