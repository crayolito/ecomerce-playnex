export type CentralOneConfig = {
  baseUrl: string;
  apiKey: string;
  timeoutMs: number;
};

export type HexzConfig = {
  baseUrl: string;
  apiKey: string;
  keyId: string;
  secret: string;
  timeoutMs: number;
};

const DEFAULT_TIMEOUT_MS = 10_000;

function parseTimeout(raw: string | undefined): number {
  if (!raw) return DEFAULT_TIMEOUT_MS;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : DEFAULT_TIMEOUT_MS;
}

function validHttpsUrl(raw: string | undefined): string | null {
  const candidate = (raw ?? "").trim();
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "https:") return null;
    return candidate.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

function nonEmpty(raw: string | undefined): string | null {
  const value = (raw ?? "").trim();
  return value.length > 0 ? value : null;
}

/**
 * Lee la configuración de Central One v1 desde entorno. Fail-closed: si falta
 * la API key o la URL no es https, devuelve `null` (sin valores inventados).
 */
export function readCentralOneConfig(
  env: Record<string, string | undefined> = process.env,
): CentralOneConfig | null {
  const apiKey = nonEmpty(env.CENTRALONE_API_KEY);
  if (!apiKey) return null;
  const baseUrl = validHttpsUrl(env.CENTRALONE_API_BASE_URL);
  if (!baseUrl) return null;
  return {
    baseUrl,
    apiKey,
    timeoutMs: parseTimeout(env.CENTRALONE_HTTP_TIMEOUT_MS),
  };
}

export type ParsedHexzApiKey = {
  keyId: string;
  secret: string;
};

/**
 * La API key de Hexz tiene forma `hxd_{live|test}_<key_id>_<secret>` donde
 * `<secret>` tiene 43 caracteres URL-safe y el separador anterior es `_`.
 */
export function parseHexzApiKey(raw: string | undefined): ParsedHexzApiKey | null {
  const key = (raw ?? "").trim();
  if (!key.startsWith("hxd_live_") && !key.startsWith("hxd_test_")) return null;
  if (key.length < 60) return null;
  const separatorIndex = key.length - 44;
  if (separatorIndex <= 8 || key[separatorIndex] !== "_") return null;
  const keyId = key.slice(0, separatorIndex);
  const secret = key.slice(separatorIndex + 1);
  if (!/^[A-Za-z0-9_-]{43}$/.test(secret)) return null;
  return { keyId, secret };
}

export function readHexzConfig(
  env: Record<string, string | undefined> = process.env,
): HexzConfig | null {
  const apiKey = nonEmpty(env.HEXZ_API_KEY);
  if (!apiKey) return null;
  const parsed = parseHexzApiKey(apiKey);
  if (!parsed) return null;
  const baseUrl = validHttpsUrl(env.HEXZ_API_BASE_URL);
  if (!baseUrl) return null;
  return {
    baseUrl,
    apiKey,
    keyId: parsed.keyId,
    secret: parsed.secret,
    timeoutMs: parseTimeout(env.HEXZ_HTTP_TIMEOUT_MS),
  };
}
