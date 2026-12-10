#!/usr/bin/env node
/**
 * Probe de SOLO LECTURA de la API de Vemper (unidad U0).
 *
 * Cierra con evidencia únicamente lo que se puede ver con GET: el header de auth
 * (NV-5), los headers de rate limit (NV-3, parcial) y la forma de `/balance` y
 * `/products`. NO crea órdenes, NO gasta saldo y NO lleva método distinto de GET
 * (lo impone `assertReadOnly`).
 *
 * Se ejecuta con Node cargando el entorno: `node --env-file=<archivo> scripts/vemper-probe.mjs`.
 * Este proceso nunca lee el archivo de entorno; solo consume `process.env`.
 *
 * Nunca imprime la clave ni las cabeceras de la petición. De las cabeceras de
 * respuesta solo se publica la allowlist de rate limit (`retry-after`, `x-ratelimit-*`),
 * que es el dato que NV-3 pide; el resto se descarta sin mirarlo.
 */
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_OUT = "docs/proveedores/vemper-samples.md";
export const MIN_INTERVAL_MS = 1000;
export const MAX_REQUESTS = 8;
export const MAX_STRING = 160;
/** Tope de elementos por arreglo en el documento publicado (es evidencia de forma, no catálogo). */
export const MAX_ARRAY_ITEMS = 3;

/** Único método permitido: un GET no crea pedidos ni mueve saldo. */
export const READ_ONLY_METHOD = "GET";

/** Cabeceras de respuesta que sí se publican (NV-3). Ninguna de petición. */
export const RATE_LIMIT_HEADER_RE = /^(retry-after|x-ratelimit-.+|ratelimit-.+)$/i;

const SENSITIVE_KEY_RE =
  /(secret|token|password|passwd|authorization|cookie|api[-_]?key|card|cvv|email|phone)/i;

const SECRET_SHAPE_RES = [
  /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, // JWT
  /\b[A-Fa-f0-9]{32,}\b/g, // hex largo (llaves/HMAC)
  /\b(?:sk|ak|pk|vpg)_[A-Za-z0-9_-]{12,}\b/g, // llaves con prefijo (Vemper: vpg_)
];

/**
 * Sustituye apariciones literales de los secretos conocidos. Se aplica al texto
 * final, así también cubre claves dentro de strings anidados.
 */
export function maskSecrets(text, secrets) {
  let out = String(text);
  for (const secret of secrets ?? []) {
    if (typeof secret !== "string" || secret.length < 8) continue;
    out = out.split(secret).join("[REDACTED]");
  }
  return out;
}

/** Enmascara valores con forma de credencial aunque no sepamos cuál es. */
export function maskShapes(text) {
  let out = String(text);
  for (const re of SECRET_SHAPE_RES) out = out.replace(re, "[REDACTED]");
  return out;
}

/**
 * Enmascara recursivamente: claves sensibles por nombre y strings con forma de
 * credencial. Los datos de negocio (precio, stock, nombre) pasan intactos.
 */
export function maskBody(value, depth = 0) {
  if (depth > 8) return "[…]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    const masked = maskShapes(value);
    return masked.length > MAX_STRING ? `${masked.slice(0, MAX_STRING)}…` : masked;
  }
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) {
    const head = value.slice(0, MAX_ARRAY_ITEMS).map((item) => maskBody(item, depth + 1));
    return value.length > MAX_ARRAY_ITEMS ? [...head, `… (${value.length} ítems)`] : head;
  }
  const out = {};
  for (const [key, inner] of Object.entries(value)) {
    out[key] = SENSITIVE_KEY_RE.test(key) ? "[REDACTED]" : maskBody(inner, depth + 1);
  }
  return out;
}

/**
 * Auth documentada (`https://vemper.games/api-docs`, v2.1): par de cabeceras
 * `X-API-Key` + `X-Secret-Key`. Se deja como lista de una sola variante: si el
 * proveedor la rechaza es config, no un header con otro nombre.
 */
export function authCandidates(apiKey, secretKey) {
  return [{ label: "X-API-Key + X-Secret-Key", headers: { "X-API-Key": apiKey, "X-Secret-Key": secretKey } }];
}

export const defaultSleep = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * Espaciado mínimo entre peticiones (1 req/s). Reloj y sleep inyectables para
 * que el test no espere de verdad.
 */
export function createThrottle({ minIntervalMs = MIN_INTERVAL_MS, now = Date.now, sleep = defaultSleep } = {}) {
  let lastAt = Number.NEGATIVE_INFINITY;
  return async function waitTurn() {
    const elapsed = now() - lastAt;
    if (Number.isFinite(elapsed) && elapsed < minIntervalMs) {
      await sleep(minIntervalMs - elapsed);
    }
    lastAt = now();
  };
}

/** Falla cerrado: un método que no sea GET nunca sale de acá. */
export function assertReadOnly(method) {
  if (method !== READ_ONLY_METHOD) {
    throw new Error(`probe_read_only: método no permitido ${method}`);
  }
}

/** Allowlist de endpoints: sin parámetros libres ni POST. */
export function readWhitelist(orderId, search) {
  const paths = [
    { name: "balance", path: "/balance", closes: "saldo (forma del body)" },
    // Paginado explícito: sin page+limit el proveedor devuelve TODO el catálogo.
    { name: "products", path: "/products?page=1&limit=10", closes: "catálogo (campos por producto/precio)" },
    { name: "categories", path: "/categories", closes: "categorías" },
  ];
  if (search) {
    // `search` es texto del catálogo, no una ruta: se codifica y se pagina corto.
    paths.push({
      name: "products-search",
      path: `/products?search=${encodeURIComponent(search)}&page=1&limit=5`,
      closes: "campos adicionales por producto (NV-4)",
    });
  }
  if (orderId) {
    paths.push({ name: "order", path: `/orders/${encodeURIComponent(orderId)}`, closes: "estado de orden (NV-1)" });
  }
  return paths;
}

export function rateLimitEvidence(headers) {
  const found = {};
  if (!headers || typeof headers.forEach !== "function") return found;
  headers.forEach((value, name) => {
    if (RATE_LIMIT_HEADER_RE.test(name)) found[name.toLowerCase()] = value;
  });
  return found;
}

/**
 * Config desde el entorno. `null` = falta la URL o el par de llaves: no se adivina.
 * @param {Record<string, string | undefined>} [env]
 */
export function readConfig(env = process.env) {
  const apiKey = (env.VEMPER_API_KEY ?? "").trim();
  const secretKey = (env.VEMPER_SECRET_KEY ?? "").trim();
  const baseUrl = (env.VEMPER_API_BASE_URL ?? env.VEMPER_API_URL ?? "").trim();
  if (!apiKey || !secretKey || !baseUrl) return null;
  try {
    if (new URL(baseUrl).protocol !== "https:") return null;
  } catch {
    return null;
  }
  return {
    baseUrl: baseUrl.replace(/\/+$/, ""),
    apiKey,
    secretKey,
    secrets: [apiKey, secretKey, (env.VEMPER_WEBHOOK_SECRET ?? "").trim()],
  };
}

function retryAfterMs(raw) {
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  const at = Date.parse(raw);
  return Number.isNaN(at) ? null : Math.max(0, at - Date.now());
}

/**
 * Una petición de lectura. Respeta `429` con `Retry-After` una sola vez: si
 * vuelve a limitar, corta en vez de martillar.
 */
export async function readOnce(ctx, { path, headers, label }) {
  assertReadOnly(READ_ONLY_METHOD);
  if (ctx.count >= MAX_REQUESTS) throw new Error("probe_budget: máximo de peticiones alcanzado");
  await ctx.throttle();
  ctx.count += 1;
  const response = await ctx.fetchImpl(`${ctx.baseUrl}${path}`, {
    method: READ_ONLY_METHOD,
    headers: { Accept: "application/json", ...headers },
    cache: "no-store",
  });
  const text = await response.text();
  let body = null;
  try {
    body = text.trim() ? JSON.parse(text) : null;
  } catch {
    body = text.slice(0, MAX_STRING);
  }
  const result = { label, path, status: response.status, body: maskBody(body), rate: rateLimitEvidence(response.headers) };
  if (response.status === 429) {
    const wait = retryAfterMs(response.headers.get("retry-after"));
    if (wait !== null) {
      await ctx.sleep(wait);
      return { ...result, retriedAfterMs: wait, ...(await readOnce(ctx, { path, headers, label })) };
    }
  }
  return result;
}

/** Elige la primera variante de auth que el proveedor no rechace con 401/403. */
export async function detectAuth(ctx, candidates) {
  const attempts = [];
  for (const candidate of candidates) {
    const result = await readOnce(ctx, { path: "/balance", headers: candidate.headers, label: candidate.label });
    attempts.push({ label: candidate.label, status: result.status });
    if (result.status !== 401 && result.status !== 403) {
      return { winner: candidate, attempts, first: result };
    }
  }
  return { winner: null, attempts, first: null };
}

export function renderMarkdown({ generatedAt, baseUrlHost, auth, reads, orderId }) {
  const lines = [
    "# Vemper — muestras del probe de solo lectura (U0)",
    "",
    `> Generado por \`scripts/vemper-probe.mjs\` el ${generatedAt}.`,
    `> Host: \`${baseUrlHost}\` · método: solo GET · 1 req/s · cuerpos y credenciales enmascarados.`,
    "",
    "## NV-5 — header de autenticación",
    "",
  ];
  if (auth.winner) {
    lines.push(`**VERIFICADO:** el proveedor acepta \`${auth.winner.label}\`.`);
  } else {
    lines.push("**SIN VERIFICAR:** la autenticación fue rechazada (401/403).");
  }
  lines.push("", "| Variante | Status |", "|---|---|");
  for (const attempt of auth.attempts) lines.push(`| \`${attempt.label}\` | ${attempt.status} |`);
  lines.push("");

  lines.push("## NV-3 — rate limit", "");
  for (const read of reads.filter((r) => r.rate && Object.keys(r.rate).length > 0)) {
    lines.push(`- \`GET ${read.path}\` → ${Object.entries(read.rate).map(([k, v]) => `\`${k}: ${v}\``).join(", ")}`);
  }
  if (!reads.some((r) => r.rate && Object.keys(r.rate).length > 0)) {
    lines.push("**SIN EVIDENCIA:** ninguna respuesta trajo cabeceras de rate limit.");
  }
  lines.push("");

  lines.push("## Forma de las respuestas", "");
  for (const read of reads) {
    lines.push(`### \`GET ${read.path}\` → ${read.status}`, "", "```json", JSON.stringify(read.body, null, 2), "```", "");
  }

  lines.push("## NV restantes", "");
  lines.push(
    "| NV | Estado | Qué falta |",
    "|---|---|---|",
    `| NV-1 | ${orderId ? "ver bloque \`orders\`" : "ABIERTA en runtime"} | ${orderId ? "confirmar id devuelto vs aceptado" : "id de una orden existente (`--order <id>`)"} |`,
    "| NV-2 | ABIERTA | payload real de create-order (documento del proveedor) |",
    "| NV-4 | ABIERTA | campo por producto (ver `products` arriba si trae `additional_fields_required`) |",
    "| NV-6 | ABIERTA | esquema y header de firma del webhook |",
    "| NV-7 | ABIERTA | payload de `order.completed` / `order.failed` |",
    "",
  );
  return `${lines.join("\n")}\n`;
}

export async function runProbe(options = {}) {
  const env = options.env ?? process.env;
  const config = options.config ?? readConfig(env);
  const log = options.log ?? console.log;
  if (!config) {
    const missing = [];
    if (!(env.VEMPER_API_KEY ?? "").trim()) missing.push("VEMPER_API_KEY");
    if (!(env.VEMPER_SECRET_KEY ?? "").trim()) missing.push("VEMPER_SECRET_KEY");
    if (!((env.VEMPER_API_BASE_URL ?? env.VEMPER_API_URL) ?? "").trim()) missing.push("VEMPER_API_BASE_URL");
    log(`✖ probe_sin_config: falta ${missing.join(", ")} (o la URL no es https).`);
    return { ok: false, code: "probe_sin_config", missing };
  }

  const sleepPort = options.sleep ?? defaultSleep;
  const ctx = {
    baseUrl: config.baseUrl,
    fetchImpl: options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init)),
    count: 0,
    sleep: sleepPort,
    throttle: createThrottle({ now: options.now, sleep: sleepPort }),
  };

  const candidates = authCandidates(config.apiKey, config.secretKey);
  const auth = await detectAuth(ctx, candidates);
  if (!auth.winner) {
    log("✖ auth_no_verificada: ninguna variante de auth fue aceptada (401/403 en todas).");
    return { ok: false, code: "auth_no_verificada", attempts: auth.attempts };
  }
  log(`✓ auth aceptada con la variante #${auth.attempts.length}: ${auth.winner.label}`);

  const reads = [auth.first];
  for (const entry of readWhitelist(options.orderId, options.search)) {
    // `/balance` ya se leyó al detectar la auth: no se repite (mínimo de peticiones).
    if (reads.some((read) => read.path === entry.path)) continue;
    const result = await readOnce(ctx, { path: entry.path, headers: auth.winner.headers, label: entry.name });
    reads.push(result);
    log(`· GET ${entry.path} → ${result.status}`);
  }

  const markdown = maskSecrets(
    renderMarkdown({
      generatedAt: new Date().toISOString(),
      baseUrlHost: new URL(config.baseUrl).host,
      auth,
      reads,
      orderId: options.orderId ?? null,
    }),
    config.secrets,
  );

  const outPath = resolve(root, options.out ?? DEFAULT_OUT);
  (options.writeFile ?? writeFileSync)(outPath, markdown);
  log(`✓ muestras escritas en ${outPath} (${ctx.count} peticiones)`);
  return { ok: true, code: "ok", outPath, requests: ctx.count };
}

async function main(argv) {
  const argvList = argv;
  const arg = (name) => {
    const prefixed = argvList.find((value) => value.startsWith(`--${name}=`));
    if (prefixed) return prefixed.slice(name.length + 3);
    const index = argvList.indexOf(`--${name}`);
    return index >= 0 ? argvList[index + 1] : undefined;
  };
  const result = await runProbe({ orderId: arg("order"), search: arg("search"), out: arg("out") });
  if (!result.ok) {
    if (result.code === "probe_sin_config") {
      console.error("Necesito VEMPER_API_BASE_URL (https), VEMPER_API_KEY y VEMPER_SECRET_KEY en el entorno del probe.");
      console.error("Exportá la URL y corré: node --env-file=/root/proyectos/ecommerce/.env.local scripts/vemper-probe.mjs");
    }
    process.exit(2);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2));
}
