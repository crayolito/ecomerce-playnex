/**
 * Enmascarado del probe de ZonaMovie (y de cualquier cuerpo de proveedor).
 * Puro: sin red, sin FS. Conserva NOMBRE de campo, TIPO y paginación; nunca
 * deja pasar credenciales, usuarios, emails, teléfonos, hosts ni URLs.
 */

export const REDACTED_STR = "<redacted:str>";
export const REDACTED_NUM = "<redacted:num>";
export const REDACTED_EMAIL = "<redacted:email>";
export const REDACTED_URL = "<redacted:url>";

/** Nombres de campo que jamás se publican (se comparan en minúsculas). */
const SENSITIVE_KEY_PATTERNS = [
  /pass(word)?/,
  /secret/,
  /token/,
  /api[-_]?key/,
  /credential/,
  /^auth/,
  /^authorization$/,
  /user(name)?$/,
  /^user$/,
  /^login$/,
  /^owner_id$/,
  /^user_id$/,
  /^client_id$/,
  /^reseller_id$/,
  /e-?mail/,
  /phone|telefono|tel[eé]fono/,
  /^server/,
  /^host$/,
  /^dns$/,
  /^portal$/,
  /^url$/,
  /[-_]url$/,
  /^m3u/,
  /^epg/,
  /^stream/,
];

/** Claves de paginación: se conservan tal cual (número), no son dato sensible. */
const PAGINATION_KEYS = new Set([
  "page",
  "per_page",
  "total",
  "last_page",
  "current_page",
  "from",
  "to",
  "total_pages",
  "count",
  "limit",
  "offset",
]);

export function isSensitiveKey(key) {
  const normalized = String(key).toLowerCase();
  if (PAGINATION_KEYS.has(normalized)) return false;
  return SENSITIVE_KEY_PATTERNS.some((pattern) => pattern.test(normalized));
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
export const URL_RE = /\b[a-z][a-z0-9+.-]*:\/\//i;
const HOST_PORT_RE = /^[A-Za-z0-9.-]+\.[A-Za-z]{2,}:\d{1,5}$/;
const IP_RE = /\b\d{1,3}(?:\.\d{1,3}){3}\b/;
const M3U_PATH_RE = /\/(?:get|live|playlist|m3u|epg)[^\s]*/i;

/** Un string "público" puede ser dato personal o de infraestructura: se mira la forma. */
export function looksLikeSecretValue(value) {
  if (typeof value !== "string" || value.length === 0) return false;
  return (
    EMAIL_RE.test(value) ||
    URL_RE.test(value) ||
    HOST_PORT_RE.test(value) ||
    IP_RE.test(value) ||
    M3U_PATH_RE.test(value)
  );
}

function maskString(value) {
  if (EMAIL_RE.test(value)) return REDACTED_EMAIL;
  if (looksLikeSecretValue(value)) return REDACTED_URL;
  return value;
}

/** Enmascara preservando nombre de campo, tipo y forma de la respuesta. */
export function maskDeep(value, key = null) {
  if (Array.isArray(value)) return value.map((item) => maskDeep(item, key));
  if (value === null || typeof value !== "object") {
    if (key !== null && isSensitiveKey(key)) {
      if (typeof value === "string") return REDACTED_STR;
      if (typeof value === "number") return REDACTED_NUM;
    }
    return typeof value === "string" ? maskString(value) : value;
  }
  const out = {};
  for (const [childKey, childValue] of Object.entries(value)) {
    out[childKey] = maskDeep(childValue, childKey);
  }
  return out;
}

/** Tope de ítems por lista en el reporte (estructura y paginación se conservan). */
export const MAX_ITEMS_IN_REPORT = 2;

/**
 * Recorta listas largas conservando variedad: primeros `max - 1` + un ítem con
 * `is_trial` distinto del primero (un plan de prueba Y uno de pago en un recorte).
 */
export function sampleArray(value, max = MAX_ITEMS_IN_REPORT) {
  if (value.length <= max) return { kept: value, omitted: 0 };
  const kept = value.slice(0, Math.max(1, max - 1));
  const first = value[0];
  const firstTrial = first !== null && typeof first === "object" ? first.is_trial : undefined;
  const outlier = value
    .slice(kept.length)
    .find(
      (item) =>
        item !== null &&
        typeof item === "object" &&
        "is_trial" in item &&
        item.is_trial !== firstTrial &&
        !kept.includes(item),
    );
  if (outlier !== undefined) kept.push(outlier);
  return { kept, omitted: value.length - kept.length };
}

export function trimForReport(value) {
  if (Array.isArray(value)) {
    const { kept, omitted } = sampleArray(value);
    const trimmed = kept.map((item) => trimForReport(item));
    if (omitted > 0) trimmed.push(`<${omitted} ítem(s) omitido(s)>`);
    return trimmed;
  }
  if (value !== null && typeof value === "object") {
    const out = {};
    for (const [childKey, childValue] of Object.entries(value)) {
      out[childKey] = trimForReport(childValue);
    }
    return out;
  }
  return value;
}

/**
 * Última barrera antes de escribir: si la clave, un valor prohibido o un dato
 * con forma sensible aparece en el texto final, se aborta la escritura.
 * @param {string} text
 * @param {string[]} [forbidden]
 * @param {string|null} [knownBaseUrl] base documentada que sí puede aparecer
 */
export function assertNoLeak(text, forbidden = [], knownBaseUrl = null) {
  for (const secret of forbidden) {
    if (typeof secret === "string" && secret.length > 0 && text.includes(secret)) {
      throw new Error("la salida contiene un valor prohibido; se aborta la escritura");
    }
  }
  let withoutKnown = text;
  if (knownBaseUrl) withoutKnown = withoutKnown.split(knownBaseUrl).join("");
  if (URL_RE.test(withoutKnown) || HOST_PORT_RE.test(withoutKnown)) {
    throw new Error("la salida contiene una URL/host sin enmascarar; se aborta la escritura");
  }
  if (EMAIL_RE.test(text)) {
    throw new Error("la salida contiene un email sin enmascarar; se aborta la escritura");
  }
}

/**
 * Índice campo → tipo observado, sin valores.
 * @param {unknown} value
 * @param {string} [prefix]
 * @param {Record<string, string>} [acc]
 * @returns {Record<string, string>}
 */
export function describeShape(value, prefix = "", acc = {}) {
  if (Array.isArray(value)) {
    for (const item of value) describeShape(item, `${prefix}[]`, acc);
    return acc;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      describeShape(child, prefix ? `${prefix}.${key}` : key, acc);
    }
    return acc;
  }
  const type = value === null ? "null" : typeof value;
  const existing = acc[prefix];
  if (!existing) acc[prefix] = type;
  else if (existing !== type && !String(existing).includes(type)) acc[prefix] = `${existing}|${type}`;
  return acc;
}
