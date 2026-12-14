import {
  IMAGE_ALT_REQUIRED,
  IMAGE_ALT_TOO_LONG,
  IMAGE_URL_INVALID,
  IMAGE_URL_NOT_ALLOWED,
} from "./codes";
import type { ImageFieldErrorCode } from "./codes";
import type { ImageFieldMode, ImageFieldValue } from "./types";

export const DEFAULT_ALLOWED_FORMATS = ["jpg", "jpeg", "png", "webp"] as const;
export const DEFAULT_MAX_URL_LENGTH = 2048;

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
