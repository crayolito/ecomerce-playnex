import "server-only";
import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import {
  IMAGE_DOWNLOAD_FAILED,
  IMAGE_TOO_LARGE,
  IMAGE_TYPE_NOT_ALLOWED,
  VALIDATION_FAILED,
} from "../errors/codes";
import { BusinessError } from "../errors/problem";

export type ImageFormat = "jpeg" | "png" | "webp" | "avif";

export type ResolvedAddress = {
  address: string;
  family: number;
};

export type OpenedImageResponse = {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  body: AsyncIterable<Uint8Array>;
  destroy?: () => void;
};

export type OpenImageRequest = (input: {
  url: URL;
  lookup: (hostname: string, options: { all: true }) => Promise<ResolvedAddress[]>;
  timeoutMs: number;
}) => Promise<OpenedImageResponse>;

export type DownloadSafeImageDeps = {
  lookup?: (hostname: string) => Promise<ResolvedAddress[]>;
  open?: OpenImageRequest;
  timeoutMs?: number;
  maxBytes?: number;
};

export type SafeImage = {
  buffer: Buffer;
  contentType: string;
  format: ImageFormat;
};

/** Tope de descarga alineado con el límite de Cloudinary (5 MB). */
export const SAFE_IMAGE_MAX_BYTES = 5_242_880;
export const SAFE_IMAGE_TIMEOUT_MS = 10_000;

const ALLOWED_IMAGE_CONTENT_TYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/avif",
]);

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return true;
  }
  const [a, b, c] = parts as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 88 && c === 99) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  return false;
}

function parseIpv6Groups(raw: string): number[] | null {
  let value = raw.toLowerCase();
  const zoneIndex = value.indexOf("%");
  if (zoneIndex >= 0) value = value.slice(0, zoneIndex);

  const lastColon = value.lastIndexOf(":");
  if (lastColon >= 0) {
    const tail = value.slice(lastColon + 1);
    if (tail.includes(".")) {
      const octets = tail.split(".").map(Number);
      if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
      const high = (((octets[0] ?? 0) << 8) | (octets[1] ?? 0)).toString(16);
      const low = (((octets[2] ?? 0) << 8) | (octets[3] ?? 0)).toString(16);
      value = `${value.slice(0, lastColon + 1)}${high}:${low}`;
    }
  }

  const halves = value.split("::");
  if (halves.length > 2) return null;
  const parseGroups = (part: string): string[] => (part === "" ? [] : part.split(":"));
  const head = parseGroups(halves[0] ?? "");
  const tail = halves.length === 2 ? parseGroups(halves[1] ?? "") : [];
  const groups =
    halves.length === 2
      ? [...head, ...Array.from({ length: 8 - head.length - tail.length }, () => "0"), ...tail]
      : head;
  if (groups.length !== 8) return null;

  const out: number[] = [];
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    out.push(Number.parseInt(group, 16));
  }
  return out;
}

function ipv4FromLastTwoGroups(high: number, low: number): string {
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
}

function isBlockedIpv6(ip: string): boolean {
  const groups = parseIpv6Groups(ip);
  if (groups === null) return true;
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups as [
    number, number, number, number, number, number, number, number,
  ];
  // ::/96 (::, ::1, IPv4-compatible) y ::ffff:0:0/96 (IPv4-mapped).
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0) {
    if (g5 === 0xffff) return isBlockedIpv4(ipv4FromLastTwoGroups(g6, g7));
    return true;
  }
  if ((g0 & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((g0 & 0xffc0) === 0xfe80) return true; // fe80::/10 link local
  if ((g0 & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local (deprecado)
  if ((g0 & 0xff00) === 0xff00) return true; // multicast
  if (g0 === 0x2001 && g1 === 0x0db8) return true; // documentación 2001:db8::/32
  if (g0 === 0x2002) return true; // 6to4 2002::/16
  if (g0 === 0x2001 && g1 === 0) return true; // teredo 2001::/32
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) return true; // 64:ff9b::/96
  return false;
}

/** true si la IP no es válida o cae en un rango privado/reservado/loopback/link-local/metadata. */
export function isBlockedIp(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return isBlockedIpv4(ip);
  if (family === 6) return isBlockedIpv6(ip);
  return true;
}

/**
 * Valida forma de la URL: solo https, sin credenciales ni espacios y con host.
 * Los hosts bloqueados (localhost/IP privada literal) se rechazan al resolver.
 */
export function parseSafeImageUrl(raw: string): URL {
  if (raw.trim() === "" || /\s/.test(raw)) throw new BusinessError(VALIDATION_FAILED);
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new BusinessError(VALIDATION_FAILED);
  }
  if (parsed.protocol !== "https:" || parsed.username !== "" || parsed.password !== "") {
    throw new BusinessError(VALIDATION_FAILED);
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, "");
  if (hostname === "") throw new BusinessError(VALIDATION_FAILED);
  const lower = hostname.toLowerCase();
  if (
    lower === "localhost" ||
    lower.endsWith(".localhost") ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal")
  ) {
    throw new BusinessError(IMAGE_DOWNLOAD_FAILED);
  }
  if (isIP(hostname) !== 0 && isBlockedIp(hostname)) {
    throw new BusinessError(IMAGE_DOWNLOAD_FAILED);
  }
  return parsed;
}

/** Detecta el formato real por magic bytes (no confía en content-type ni extensión). */
export function sniffImageFormat(buffer: Buffer): ImageFormat | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "jpeg";
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "png";
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "webp";
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(4, 8).toString("ascii") === "ftyp" &&
    buffer.subarray(8, Math.min(buffer.length, 32)).toString("ascii").includes("avi")
  ) {
    return "avif";
  }
  return null;
}

async function defaultLookup(hostname: string): Promise<ResolvedAddress[]> {
  const results = await dnsLookup(hostname, { all: true, verbatim: true });
  return results.map((entry) => ({ address: entry.address, family: entry.family }));
}

const defaultOpen: OpenImageRequest = ({ url, lookup, timeoutMs }) =>
  new Promise<OpenedImageResponse>((resolve, reject) => {
    const lookupFn: LookupFunction = (hostname, options, callback) => {
      void lookup(hostname, { all: true })
        .then((addresses) => {
          const first = addresses[0];
          if (!first) {
            callback(new Error("sin direcciones resueltas"), "");
            return;
          }
          if (options.all) callback(null, addresses);
          else callback(null, first.address, first.family);
        })
        .catch((error: unknown) => {
          callback(error instanceof Error ? error : new Error("dns lookup failed"), "");
        });
    };

    const request = httpsRequest(
      url,
      {
        method: "GET",
        headers: {
          Accept: "image/avif,image/webp,image/png,image/jpeg;q=0.9,*/*;q=0.1",
          "User-Agent": "PlayNexStore-image-import/1.0",
        },
        lookup: lookupFn,
        timeout: timeoutMs,
      },
      (response) => {
        resolve({
          statusCode: response.statusCode ?? 0,
          headers: response.headers,
          body: response,
          destroy: () => response.destroy(),
        });
      },
    );
    request.on("timeout", () => {
      request.destroy(Object.assign(new Error("image download timeout"), { code: "ETIMEDOUT" }));
    });
    request.on("error", (error) => reject(error));
    request.end();
  });

/**
 * Descarga una imagen https de forma segura contra SSRF: valida URL, resuelve y
 * valida TODAS las direcciones DNS antes de conectar (la conexión revalida la IP),
 * no sigue redirects (3xx falla), aplica timeout, límite de bytes por header y
 * streaming, allowlist de content-type y magic bytes.
 */
export async function downloadSafeImage(
  rawUrl: string,
  deps: DownloadSafeImageDeps = {},
): Promise<SafeImage> {
  const url = parseSafeImageUrl(rawUrl);
  const timeoutMs = deps.timeoutMs ?? SAFE_IMAGE_TIMEOUT_MS;
  const maxBytes = deps.maxBytes ?? SAFE_IMAGE_MAX_BYTES;
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const startedAt = performance.now();
  const remainingTimeoutMs = (): number => timeoutMs - (performance.now() - startedAt);

  let resolved: ResolvedAddress[];
  const literalFamily = isIP(hostname);
  if (literalFamily !== 0) {
    resolved = [{ address: hostname, family: literalFamily }];
  } else {
    const lookup = deps.lookup ?? defaultLookup;
    let dnsTimeout: ReturnType<typeof setTimeout> | undefined;
    try {
      resolved = await Promise.race([
        lookup(hostname),
        new Promise<never>((_, reject) => {
          dnsTimeout = setTimeout(
            () => reject(new BusinessError(IMAGE_DOWNLOAD_FAILED)),
            Math.max(0, Math.ceil(remainingTimeoutMs())),
          );
        }),
      ]);
    } catch {
      throw new BusinessError(IMAGE_DOWNLOAD_FAILED);
    } finally {
      if (dnsTimeout !== undefined) clearTimeout(dnsTimeout);
    }
    if (!Array.isArray(resolved) || resolved.length === 0) {
      throw new BusinessError(IMAGE_DOWNLOAD_FAILED);
    }
  }
  for (const entry of resolved) {
    if (typeof entry.address !== "string" || isIP(entry.address) === 0 || isBlockedIp(entry.address)) {
      throw new BusinessError(IMAGE_DOWNLOAD_FAILED);
    }
  }

  const safeLookup = async (_host: string, _options: { all: true }): Promise<ResolvedAddress[]> => {
    return resolved.map((entry) => {
      if (isBlockedIp(entry.address)) throw new BusinessError(IMAGE_DOWNLOAD_FAILED);
      return { address: entry.address, family: entry.family };
    });
  };

  const open = deps.open ?? defaultOpen;
  let response: OpenedImageResponse;
  try {
    const openTimeoutMs = Math.ceil(remainingTimeoutMs());
    if (openTimeoutMs <= 0) throw new BusinessError(IMAGE_DOWNLOAD_FAILED);
    response = await open({ url, lookup: safeLookup, timeoutMs: openTimeoutMs });
  } catch (error) {
    if (error instanceof BusinessError) throw error;
    throw new BusinessError(IMAGE_DOWNLOAD_FAILED);
  }

  if (response.statusCode < 200 || response.statusCode >= 300) {
    response.destroy?.();
    throw new BusinessError(IMAGE_DOWNLOAD_FAILED);
  }

  const rawContentType = response.headers["content-type"];
  const contentTypeRaw = Array.isArray(rawContentType) ? (rawContentType[0] ?? "") : (rawContentType ?? "");
  const contentType = contentTypeRaw.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!ALLOWED_IMAGE_CONTENT_TYPES.has(contentType)) {
    response.destroy?.();
    throw new BusinessError(IMAGE_TYPE_NOT_ALLOWED);
  }

  const rawContentLength = response.headers["content-length"];
  const contentLengthRaw = Array.isArray(rawContentLength) ? rawContentLength[0] : rawContentLength;
  const declaredLength = Number(contentLengthRaw ?? Number.NaN);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    response.destroy?.();
    throw new BusinessError(IMAGE_TOO_LARGE);
  }

  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for await (const chunk of response.body) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buffer.length;
      if (total > maxBytes) {
        response.destroy?.();
        throw new BusinessError(IMAGE_TOO_LARGE);
      }
      chunks.push(buffer);
    }
  } catch (error) {
    response.destroy?.();
    if (error instanceof BusinessError) throw error;
    throw new BusinessError(IMAGE_DOWNLOAD_FAILED);
  }

  if (total === 0) throw new BusinessError(IMAGE_DOWNLOAD_FAILED);
  const buffer = Buffer.concat(chunks, total);
  const format = sniffImageFormat(buffer);
  if (format === null) throw new BusinessError(IMAGE_TYPE_NOT_ALLOWED);

  return {
    buffer,
    contentType: contentType === "image/jpg" ? "image/jpeg" : contentType,
    format,
  };
}
