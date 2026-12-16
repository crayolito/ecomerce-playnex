/**
 * Normaliza un reporte CSP a campos acotados. La query y el secreto de la
 * puerta admin no se loguean: un `document-uri` con `/_admin-gate/<secreto>`
 * queda en `/_admin-gate`.
 */

export const CSP_REPORT_MAX_BYTES = 64 * 1024;
export const CSP_REPORT_LIMIT = 60;
export const CSP_REPORT_WINDOW_MS = 60_000;

const FIELD_MAX = 200;

export type CspViolationLog = {
  effectiveDirective: string;
  blockedUri: string;
  disposition: string;
  documentPath: string;
};

export function cspReportRateKey(ip: string): string {
  return `csp-report:ip:${ip}`;
}

export function cspReportMediaType(contentType: string | null): string | null {
  if (!contentType) return null;
  const media = contentType.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  if (media === "application/csp-report" || media === "application/reports+json") return media;
  return null;
}

function clip(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\r\n]/g, " ").slice(0, FIELD_MAX);
}

/** Pathname sin query. La entrada de la puerta nunca conserva el segmento secreto. */
export function cspDocumentPath(raw: unknown): string {
  if (typeof raw !== "string" || raw.length === 0) return "";
  let path = raw.split("?")[0] ?? "";
  try {
    path = new URL(raw).pathname;
  } catch {
    if (!path.startsWith("/")) path = "";
  }
  if (path === "/_admin-gate" || path.startsWith("/_admin-gate/")) return "/_admin-gate";
  return path.slice(0, FIELD_MAX);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fromLegacy(report: Record<string, unknown>): CspViolationLog {
  return {
    effectiveDirective: clip(report["effective-directive"] ?? report.effectiveDirective),
    blockedUri: clip(report["blocked-uri"] ?? report.blockedURL ?? report.blockedUri),
    disposition: clip(report.disposition),
    documentPath: cspDocumentPath(report["document-uri"] ?? report.documentURL ?? report["document-url"]),
  };
}

/** Acepta el cuerpo legacy `{ "csp-report": ... }` y el array de Reporting API. */
export function extractCspViolations(body: unknown): CspViolationLog[] {
  const out: CspViolationLog[] = [];
  if (Array.isArray(body)) {
    for (const item of body.slice(0, 20)) {
      if (!isRecord(item)) continue;
      const inner = isRecord(item.body) ? item.body : item;
      out.push(fromLegacy(inner));
    }
    return out;
  }
  if (!isRecord(body)) return [];
  const legacy = body["csp-report"];
  if (isRecord(legacy)) return [fromLegacy(legacy)];
  return [fromLegacy(body)];
}

export async function readBodyLimited(
  request: Request,
  maxBytes: number,
): Promise<Uint8Array | "too-big"> {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return "too-big";
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}
