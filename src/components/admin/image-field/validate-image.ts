import {
  IMAGE_ALT_REQUIRED,
  IMAGE_ALT_TOO_LONG,
  IMAGE_DIMENSIONS_INVALID,
  IMAGE_EMPTY,
  IMAGE_SERVER_ERROR,
  IMAGE_SIGNATURE_INVALID,
  IMAGE_TOO_LARGE,
  IMAGE_TYPE_NOT_ALLOWED,
  IMAGE_UPLOAD_FAILED,
  IMAGE_URL_INVALID,
  IMAGE_URL_NOT_ALLOWED,
} from "./codes";
import type { ImageFieldErrorCode } from "./codes";
import type {
  CloudinaryImageValue,
  ImageFieldConstraints,
  ImageFieldMode,
  ImageFieldValue,
  UploadSignature,
} from "./types";

export const DEFAULT_ALLOWED_FORMATS = ["jpg", "jpeg", "png", "webp"] as const;
export const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;
export const DEFAULT_MAX_URL_LENGTH = 2048;

const CLOUD_NAME_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const MIME_TO_FORMAT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/svg+xml": "svg",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeFormats(formats?: readonly string[]): string[] {
  const source = formats ?? DEFAULT_ALLOWED_FORMATS;
  const out: string[] = [];
  for (const raw of source) {
    const f = raw.trim().toLowerCase();
    if (f && !out.includes(f)) out.push(f);
  }
  return out;
}

function formatAllowed(format: string, allowed: readonly string[]): boolean {
  return allowed.includes(format) || (format === "jpg" && allowed.includes("jpeg"));
}

function normalizeDimension(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

type Result<T> =
  | { ok: true; value: T }
  | { ok: false; code: ImageFieldErrorCode };

function fail<T>(code: ImageFieldErrorCode): Result<T> {
  return { ok: false, code };
}

/** Valida una URL externa con reglas léxicas puras; nunca descarga ni resuelve. */
export function validateExternalImageUrl(
  raw: string,
  opts?: { maxUrlLength?: number; mode?: ImageFieldMode },
): Result<string> {
  if (opts?.mode === "cloudinary-only") return fail(IMAGE_URL_NOT_ALLOWED);
  if (typeof raw !== "string") return fail(IMAGE_URL_INVALID);
  const maxLength = opts?.maxUrlLength ?? DEFAULT_MAX_URL_LENGTH;
  if (raw.length === 0 || raw.length > maxLength) return fail(IMAGE_URL_INVALID);
  if (/[\s\u0000-\u001F\u007F]/.test(raw)) return fail(IMAGE_URL_INVALID);
  if (!raw.slice(0, 8).toLowerCase().startsWith("https://")) return fail(IMAGE_URL_INVALID);

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return fail(IMAGE_URL_INVALID);
  }
  if (url.protocol !== "https:") return fail(IMAGE_URL_INVALID);
  if (url.username !== "" || url.password !== "") return fail(IMAGE_URL_INVALID);

  let host = url.hostname.toLowerCase();
  let ipv6Literal = false;
  if (host.startsWith("[") && host.endsWith("]")) {
    host = host.slice(1, -1);
    ipv6Literal = true;
  }
  if (host.length === 0) return fail(IMAGE_URL_INVALID);
  if (host.endsWith(".") || host.includes("..") || host.includes("%") || host.includes("\\")) {
    return fail(IMAGE_URL_INVALID);
  }

  const ipv4 = parseIpv4(host);
  if (ipv4) {
    if (isBlockedIpv4(ipv4)) return fail(IMAGE_URL_INVALID);
    return { ok: true, value: raw };
  }

  if (ipv6Literal || host.includes(":")) {
    const hextets = parseIpv6(host);
    if (!hextets || isBlockedIpv6(hextets)) return fail(IMAGE_URL_INVALID);
    return { ok: true, value: raw };
  }

  if (host === "localhost") return fail(IMAGE_URL_INVALID);
  const blockedSuffixes = [
    ".localhost",
    ".local",
    ".internal",
    ".home.arpa",
    ".lan",
    ".intranet",
    ".test",
    ".invalid",
  ];
  if (!host.includes(".")) return fail(IMAGE_URL_INVALID);
  for (const suffix of blockedSuffixes) {
    if (host.endsWith(suffix)) return fail(IMAGE_URL_INVALID);
  }
  const labels = host.split(".");
  for (const label of labels) {
    if (!/^[a-z0-9-]+$/.test(label) || label.startsWith("-") || label.endsWith("-")) {
      return fail(IMAGE_URL_INVALID);
    }
  }
  return { ok: true, value: raw };
}

function parseIpv4(host: string): [number, number, number, number] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    nums.push(n);
  }
  return [nums[0], nums[1], nums[2], nums[3]];
}

function isBlockedIpv4([a, b, c]: [number, number, number, number]): boolean {
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}

function parseIpv6(input: string): number[] | null {
  const raw = input.toLowerCase();
  if (raw.length === 0 || raw.includes("%")) return null;
  const doubleColon = raw.split("::");
  if (doubleColon.length > 2) return null;
  const leftRaw = doubleColon[0] ? doubleColon[0].split(":") : [];
  const rightRaw = doubleColon.length === 2 && doubleColon[1] ? doubleColon[1].split(":") : [];

  const toHextets = (parts: string[]): number[] | null => {
    const out: number[] = [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (part === "") return null;
      if (part.includes(".")) {
        if (i !== parts.length - 1) return null;
        const ipv4 = parseIpv4(part);
        if (!ipv4) return null;
        out.push((ipv4[0] << 8) | ipv4[1], (ipv4[2] << 8) | ipv4[3]);
        continue;
      }
      if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
      out.push(parseInt(part, 16));
    }
    return out;
  };

  const left = toHextets(leftRaw);
  const right = toHextets(rightRaw);
  if (!left || !right) return null;
  if (doubleColon.length === 1) {
    return left.length === 8 ? left : null;
  }
  const explicit = left.length + right.length;
  if (explicit > 7) return null;
  return [...left, ...new Array<number>(8 - explicit).fill(0), ...right];
}

function isBlockedIpv6(h: number[]): boolean {
  if (h.length !== 8) return true;
  if (h.every((x) => x === 0)) return true;
  if (h.slice(0, 7).every((x) => x === 0) && h[7] === 1) return true;
  if ((h[0] & 0xfe00) === 0xfc00) return true;
  if ((h[0] & 0xffc0) === 0xfe80) return true;
  if ((h[0] & 0xff00) === 0xff00) return true;
  if (h[0] === 0x2001 && h[1] === 0x0db8) return true;
  if (h[0] === 0x2001 && (h[1] & 0xfff0) === 0x0010) return true;
  if (
    h[0] === 0x0064 &&
    h[1] === 0xff9b &&
    h[2] === 0 &&
    h[3] === 0 &&
    h[4] === 0 &&
    h[5] === 0
  ) {
    return true;
  }
  if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0xffff) {
    return true;
  }
  return false;
}

export function isValueAllowedForMode(value: ImageFieldValue, mode: ImageFieldMode): boolean {
  return !(mode === "cloudinary-only" && value.kind === "external");
}

export function validateAlt(
  alt: string,
  opts: { hasImage: boolean; requireAlt: boolean },
): Result<string> {
  if (!opts.hasImage) return { ok: true, value: alt };
  if (opts.requireAlt && alt.trim().length === 0) return fail(IMAGE_ALT_REQUIRED);
  if (alt.length > 160) return fail(IMAGE_ALT_TOO_LONG);
  return { ok: true, value: alt };
}

export function validateImageFileMetadata(
  file: { mimeType: string; byteSize: number },
  constraints?: ImageFieldConstraints,
): Result<{ format: string }> {
  const allowed = normalizeFormats(constraints?.allowedFormats);
  const mimeType = typeof file.mimeType === "string" ? file.mimeType.trim().toLowerCase() : "";
  const format = MIME_TO_FORMAT[mimeType];
  if (!format || !formatAllowed(format, allowed)) return fail(IMAGE_TYPE_NOT_ALLOWED);
  const maxBytes = constraints?.maxBytes ?? DEFAULT_MAX_BYTES;
  const size = file.byteSize;
  if (typeof size !== "number" || !Number.isInteger(size) || size < 1) return fail(IMAGE_EMPTY);
  if (size > maxBytes) return fail(IMAGE_TOO_LARGE);
  return { ok: true, value: { format } };
}

export function validateDimensions(
  dims: { width: number | null; height: number | null },
  constraints?: ImageFieldConstraints,
): Result<{ width: number | null; height: number | null }> {
  const { width, height } = dims;
  if (width !== null && (typeof width !== "number" || !Number.isInteger(width) || width <= 0)) {
    return fail(IMAGE_DIMENSIONS_INVALID);
  }
  if (height !== null && (typeof height !== "number" || !Number.isInteger(height) || height <= 0)) {
    return fail(IMAGE_DIMENSIONS_INVALID);
  }
  if (width !== null) {
    if (constraints?.minWidth !== undefined && width < constraints.minWidth) {
      return fail(IMAGE_DIMENSIONS_INVALID);
    }
    if (constraints?.maxWidth !== undefined && width > constraints.maxWidth) {
      return fail(IMAGE_DIMENSIONS_INVALID);
    }
  }
  if (height !== null) {
    if (constraints?.minHeight !== undefined && height < constraints.minHeight) {
      return fail(IMAGE_DIMENSIONS_INVALID);
    }
    if (constraints?.maxHeight !== undefined && height > constraints.maxHeight) {
      return fail(IMAGE_DIMENSIONS_INVALID);
    }
  }
  if (
    width !== null &&
    height !== null &&
    constraints?.maxPixels !== undefined &&
    width * height > constraints.maxPixels
  ) {
    return fail(IMAGE_DIMENSIONS_INVALID);
  }
  return { ok: true, value: { width, height } };
}

export function validateUploadSignature(
  result: unknown,
  constraints?: ImageFieldConstraints,
): Result<UploadSignature> {
  if (!isRecord(result)) return fail(IMAGE_SIGNATURE_INVALID);
  if (result.ok === false) {
    const error = result.error;
    if (!isRecord(error)) return fail(IMAGE_SERVER_ERROR);
    const code = error.code;
    if (typeof code === "string" && code.trim().length > 0) {
      return { ok: false, code: code.trim() };
    }
    return fail(IMAGE_SERVER_ERROR);
  }
  if (result.ok !== true) return fail(IMAGE_SIGNATURE_INVALID);
  const data = result.data;
  if (!isRecord(data)) return fail(IMAGE_SIGNATURE_INVALID);

  const allowedKeys = new Set([
    "cloudName",
    "apiKey",
    "timestamp",
    "signature",
    "folder",
    "allowedFormats",
    "maxFileSize",
    "transformation",
  ]);
  for (const key of Object.keys(data)) {
    if (!allowedKeys.has(key)) return fail(IMAGE_SIGNATURE_INVALID);
  }
  const required = [
    "cloudName",
    "apiKey",
    "timestamp",
    "signature",
    "folder",
    "allowedFormats",
    "maxFileSize",
  ];
  for (const key of required) {
    if (!(key in data) || data[key] === undefined) return fail(IMAGE_SIGNATURE_INVALID);
  }

  const { cloudName, apiKey, timestamp, signature, folder, allowedFormats, maxFileSize } = data;
  if (typeof cloudName !== "string" || !CLOUD_NAME_RE.test(cloudName)) {
    return fail(IMAGE_SIGNATURE_INVALID);
  }
  if (typeof apiKey !== "string" || apiKey.length < 1 || apiKey.length > 128 || /\s/.test(apiKey)) {
    return fail(IMAGE_SIGNATURE_INVALID);
  }
  if (typeof timestamp !== "number" || !Number.isInteger(timestamp) || timestamp <= 0) {
    return fail(IMAGE_SIGNATURE_INVALID);
  }
  if (typeof signature !== "string" || !/^[0-9a-f]{40}$/i.test(signature)) {
    return fail(IMAGE_SIGNATURE_INVALID);
  }
  if (
    typeof folder !== "string" ||
    folder.length === 0 ||
    folder.includes("..") ||
    folder.includes("//") ||
    folder.startsWith("/") ||
    folder.endsWith("/") ||
    /[\u0000-\u001F\u007F\\]/.test(folder)
  ) {
    return fail(IMAGE_SIGNATURE_INVALID);
  }
  if (typeof allowedFormats !== "string" || !/^[a-z0-9]+(,[a-z0-9]+)*$/.test(allowedFormats)) {
    return fail(IMAGE_SIGNATURE_INVALID);
  }
  const formats = allowedFormats.split(",");
  if (new Set(formats).size !== formats.length) return fail(IMAGE_SIGNATURE_INVALID);
  const allowed = normalizeFormats(constraints?.allowedFormats);
  for (const format of formats) {
    if (!formatAllowed(format, allowed)) return fail(IMAGE_SIGNATURE_INVALID);
  }
  if (typeof maxFileSize !== "number" || !Number.isInteger(maxFileSize) || maxFileSize <= 0) {
    return fail(IMAGE_SIGNATURE_INVALID);
  }
  const maxBytes = constraints?.maxBytes ?? DEFAULT_MAX_BYTES;
  if (maxFileSize > maxBytes) return fail(IMAGE_SIGNATURE_INVALID);

  let transformation: string | undefined;
  if ("transformation" in data) {
    const t = data.transformation;
    if (typeof t !== "string" || t.length < 1 || t.length > 500 || /[\u0000-\u001F\u007F]/.test(t)) {
      return fail(IMAGE_SIGNATURE_INVALID);
    }
    transformation = t;
  }

  return {
    ok: true,
    value: {
      cloudName,
      apiKey,
      timestamp,
      signature,
      folder,
      allowedFormats,
      maxFileSize,
      ...(transformation !== undefined ? { transformation } : {}),
    },
  };
}

export function validateUploadedImage(
  raw: unknown,
  opts: { cloudName: string; expectedFolder: string; constraints?: ImageFieldConstraints },
): Result<CloudinaryImageValue> {
  if (!isRecord(raw)) return fail(IMAGE_UPLOAD_FAILED);
  if (typeof opts.cloudName !== "string" || !CLOUD_NAME_RE.test(opts.cloudName)) {
    return fail(IMAGE_UPLOAD_FAILED);
  }
  if (
    typeof opts.expectedFolder !== "string" ||
    opts.expectedFolder.length === 0 ||
    opts.expectedFolder.includes("..")
  ) {
    return fail(IMAGE_UPLOAD_FAILED);
  }
  if (raw.resource_type !== "image") return fail(IMAGE_UPLOAD_FAILED);
  const secureUrl = raw.secure_url;
  const prefix = `https://res.cloudinary.com/${opts.cloudName}/image/upload/`;
  if (
    typeof secureUrl !== "string" ||
    !secureUrl.startsWith(prefix) ||
    secureUrl.length <= prefix.length
  ) {
    return fail(IMAGE_UPLOAD_FAILED);
  }
  const publicId = raw.public_id;
  if (
    typeof publicId !== "string" ||
    publicId.length === 0 ||
    publicId.length > 200 ||
    publicId.includes("..") ||
    publicId.includes("\\") ||
    publicId.startsWith("/") ||
    /[\u0000-\u001F\u007F?#]/.test(publicId)
  ) {
    return fail(IMAGE_UPLOAD_FAILED);
  }
  const folderPrefix = `${opts.expectedFolder.replace(/\/+$/, "")}/`;
  if (!publicId.startsWith(folderPrefix) || publicId.length <= folderPrefix.length) {
    return fail(IMAGE_UPLOAD_FAILED);
  }
  if (typeof raw.format !== "string") return fail(IMAGE_UPLOAD_FAILED);
  const format = raw.format.toLowerCase();
  const allowed = normalizeFormats(opts.constraints?.allowedFormats);
  if (!formatAllowed(format, allowed)) return fail(IMAGE_TYPE_NOT_ALLOWED);
  const bytes = raw.bytes;
  if (typeof bytes !== "number" || !Number.isInteger(bytes) || bytes < 1) {
    return fail(IMAGE_UPLOAD_FAILED);
  }
  const maxBytes = opts.constraints?.maxBytes ?? DEFAULT_MAX_BYTES;
  if (bytes > maxBytes) return fail(IMAGE_TOO_LARGE);
  const width = raw.width;
  const height = raw.height;
  if (
    typeof width !== "number" ||
    typeof height !== "number" ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return fail(IMAGE_DIMENSIONS_INVALID);
  }
  const dims = validateDimensions({ width, height }, opts.constraints);
  if (!dims.ok) return dims;
  return {
    ok: true,
    value: {
      kind: "cloudinary",
      publicId,
      secureUrl,
      format,
      width: dims.value.width ?? width,
      height: dims.value.height ?? height,
      bytes,
    },
  };
}

export function validateImageReference(
  value: Pick<ImageFieldValue, "kind"> & Record<string, unknown>,
  opts: {
    mode: ImageFieldMode;
    constraints?: ImageFieldConstraints;
    cloudName?: string;
    expectedFolder?: string;
  },
): Result<ImageFieldValue> {
  if (!isRecord(value)) return fail(IMAGE_UPLOAD_FAILED);
  const kind: unknown = value.kind;
  if (kind === "external") {
    if (opts.mode === "cloudinary-only") return fail(IMAGE_URL_NOT_ALLOWED);
    const url = value.url;
    if (typeof url !== "string") return fail(IMAGE_URL_INVALID);
    const checked = validateExternalImageUrl(url, {
      mode: opts.mode,
      maxUrlLength: opts.constraints?.maxUrlLength,
    });
    if (!checked.ok) return checked;
    const width = normalizeDimension(value.width);
    const height = normalizeDimension(value.height);
    if (opts.constraints && (width !== null || height !== null)) {
      const dims = validateDimensions({ width, height }, opts.constraints);
      if (!dims.ok) return fail(dims.code);
    }
    return { ok: true, value: { kind: "external", url: checked.value, width, height } };
  }
  if (kind === "cloudinary") {
    const publicId = value.publicId;
    if (
      typeof publicId !== "string" ||
      publicId.length === 0 ||
      publicId.length > 200 ||
      publicId.includes("..") ||
      publicId.includes("\\") ||
      publicId.startsWith("/") ||
      /[\u0000-\u001F\u007F?#]/.test(publicId)
    ) {
      return fail(IMAGE_UPLOAD_FAILED);
    }
    if (opts.expectedFolder) {
      const folder = opts.expectedFolder.replace(/\/+$/, "");
      if (!folder || !publicId.startsWith(`${folder}/`) || publicId.length <= folder.length + 1) {
        return fail(IMAGE_UPLOAD_FAILED);
      }
    }
    if (typeof value.format !== "string") return fail(IMAGE_UPLOAD_FAILED);
    const format = value.format.toLowerCase();
    const allowed = normalizeFormats(opts.constraints?.allowedFormats);
    if (!formatAllowed(format, allowed)) return fail(IMAGE_TYPE_NOT_ALLOWED);
    let bytes: number | null = null;
    if (value.bytes !== undefined && value.bytes !== null) {
      if (typeof value.bytes !== "number" || !Number.isInteger(value.bytes) || value.bytes < 1) {
        return fail(IMAGE_UPLOAD_FAILED);
      }
      const maxBytes = opts.constraints?.maxBytes ?? DEFAULT_MAX_BYTES;
      if (value.bytes > maxBytes) return fail(IMAGE_TOO_LARGE);
      bytes = value.bytes;
    }
    let secureUrl = "";
    if (value.secureUrl !== undefined && value.secureUrl !== null) {
      if (typeof value.secureUrl !== "string") return fail(IMAGE_UPLOAD_FAILED);
      if (opts.cloudName !== undefined) {
        if (typeof opts.cloudName !== "string" || !CLOUD_NAME_RE.test(opts.cloudName)) {
          return fail(IMAGE_UPLOAD_FAILED);
        }
        const prefix = `https://res.cloudinary.com/${opts.cloudName}/`;
        if (!value.secureUrl.startsWith(prefix) || value.secureUrl.length <= prefix.length) {
          return fail(IMAGE_UPLOAD_FAILED);
        }
      } else if (!/^https:\/\/res\.cloudinary\.com\/[^/]+\/.+/.test(value.secureUrl)) {
        return fail(IMAGE_UPLOAD_FAILED);
      }
      secureUrl = value.secureUrl;
    }
    const width = normalizeDimension(value.width);
    const height = normalizeDimension(value.height);
    if (opts.constraints && (width !== null || height !== null)) {
      const dims = validateDimensions({ width, height }, opts.constraints);
      if (!dims.ok) return fail(dims.code);
    }
    return {
      ok: true,
      value: { kind: "cloudinary", publicId, secureUrl, format, width, height, bytes },
    };
  }
  return fail(IMAGE_UPLOAD_FAILED);
}
