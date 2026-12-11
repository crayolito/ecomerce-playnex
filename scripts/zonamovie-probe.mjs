#!/usr/bin/env node
/**
 * Probe de SOLO LECTURA contra la API pública de ZonaMovie.
 *
 * Uso (Node carga el archivo de env; el script nunca lee `.env`):
 *   node --env-file=/root/proyectos/ecommerce/.env scripts/zonamovie-probe.mjs
 *
 * Qué hace: GET de la lista blanca (`/me`, `/plans`, `/credits`, `/lines` con
 * página chica, `GET /lines/{id}?credentials=false` y UNA lectura con
 * credenciales), máx. 1 request/s y respeto de `429`/`Retry-After`. Escribe
 * `docs/proveedores/zonamovie-samples.md` con los cuerpos ENMASCARADOS.
 *
 * Qué NUNCA hace: POST/PATCH/DELETE (no gasta créditos), imprimir cabeceras ni
 * la clave, ni volcar valores sensibles en la salida.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertNoLeak,
  describeShape,
  maskDeep,
  trimForReport,
} from "./lib/zonamovie-mask.mjs";

export const DEFAULT_BASE_URL = "https://zone593.com:2096/api/v1/public";
export const MIN_INTERVAL_MS = 1000;
export const REQUEST_TIMEOUT_MS = 15_000;
export const MAX_429_RETRIES = 2;
export const MAX_RETRY_WAIT_MS = 120_000;
/** Página chica: el reporte es una muestra, no un volcado del catálogo. */
export const LINES_PER_PAGE = 5;

/**
 * Lista blanca de requests: cualquier método/ruta fuera de acá aborta antes de
 * tocar la red. No hay forma de gastar créditos desde este script.
 */
const ALLOWED = [
  { method: "GET", pattern: /^\/me$/, keys: [] },
  { method: "GET", pattern: /^\/plans$/, keys: [] },
  { method: "GET", pattern: /^\/credits$/, keys: [] },
  { method: "GET", pattern: /^\/lines$/, keys: ["page", "per_page"] },
  { method: "GET", pattern: /^\/lines\/[A-Za-z0-9_-]{1,64}$/, keys: ["credentials"] },
];

export class ProbeRefused extends Error {
  constructor(message) {
    super(message);
    this.name = "ProbeRefused";
  }
}

/** Valida método + ruta + query contra la lista blanca (`POST /lines` no existe acá). */
export function assertAllowedRequest(method, path, query = {}) {
  const upper = String(method).toUpperCase();
  const entry = ALLOWED.find((rule) => rule.method === upper && rule.pattern.test(path));
  if (!entry) throw new ProbeRefused(`request fuera de la lista blanca: ${upper} ${path}`);
  for (const key of Object.keys(query)) {
    if (!entry.keys.includes(key)) {
      throw new ProbeRefused(`query no permitida en ${upper} ${path}: ${key}`);
    }
  }
}

export function parseRetryAfterMs(raw, nowMs = Date.now()) {
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  const at = Date.parse(raw);
  return Number.isNaN(at) ? null : Math.max(0, at - nowMs);
}

export function buildUrl(baseUrl, path, query = {}) {
  const url = new URL(baseUrl.replace(/\/+$/, "") + path);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value));
  return url.toString();
}

/**
 * UN GET permitido con throttle mínimo entre inicios, timeout y respeto de
 * 429/Retry-After. Devuelve `{ status, json, note }`.
 */
export async function probeRequest({
  baseUrl,
  apiKey,
  path,
  query = {},
  fetchImpl = globalThis.fetch,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  now = Date.now,
  lastStartedAt = { value: 0 },
}) {
  assertAllowedRequest("GET", path, query);
  let attempt = 0;
  for (;;) {
    // `lastStartedAt.value === 0` = primer request del proceso: no hay nada que esperar.
    const elapsed = lastStartedAt.value === 0 ? MIN_INTERVAL_MS : now() - lastStartedAt.value;
    const wait = Math.max(0, MIN_INTERVAL_MS - elapsed);
    if (wait > 0) await sleep(wait);
    lastStartedAt.value = now();

    let response;
    try {
      response = await fetchImpl(buildUrl(baseUrl, path, query), {
        method: "GET",
        headers: { Accept: "application/json", "X-API-Key": apiKey },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        redirect: "error",
        cache: "no-store",
      });
    } catch (error) {
      return {
        status: null,
        json: null,
        note: `fallo de transporte (${error instanceof Error ? error.name : "error"})`,
      };
    }

    if (response.status === 429 && attempt < MAX_429_RETRIES) {
      const retryAfterMs = parseRetryAfterMs(response.headers.get("retry-after"), now());
      if (retryAfterMs !== null && retryAfterMs > MAX_RETRY_WAIT_MS) {
        return { status: 429, json: null, note: "429 con Retry-After mayor al tope; no se insiste" };
      }
      attempt += 1;
      await sleep(retryAfterMs ?? MIN_INTERVAL_MS * attempt);
      continue;
    }

    const text = await response.text();
    let json = null;
    if (text.trim()) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    return {
      status: response.status,
      json,
      note: json === null && text.trim() ? "respuesta no JSON (cuerpo omitido)" : null,
    };
  }
}

function fence(value) {
  return "```json\n" + JSON.stringify(value, null, 2) + "\n```";
}

export function renderMarkdown({ generatedAt, baseUrl, results, extraNotes = [] }) {
  const lines = [
    "# ZonaMovie — muestras del probe (solo lectura)",
    "",
    `> Generado por \`scripts/zonamovie-probe.mjs\` el ${generatedAt}.`,
    `> Base: \`${baseUrl}\` · sólo \`GET\` de la lista blanca · máx. 1 request/s.`,
    "> **Valores sensibles enmascarados**: usuarios, contraseñas, emails, teléfonos, servidores,",
    "> URLs M3U/EPG y cualquier URL/host. Se conservan nombres de campos, tipos y paginación.",
    "",
  ];
  if (extraNotes.length) {
    lines.push("## Notas de la corrida", "");
    for (const note of extraNotes) lines.push(`- ${note}`);
    lines.push("");
  }
  for (const result of results) {
    lines.push(`## \`${result.label}\``, "");
    const status = result.status === null ? "sin respuesta" : `HTTP ${result.status}`;
    lines.push(`- ${result.method} ${result.path} → **${status}**`);
    if (result.note) lines.push(`- Nota: ${result.note}`);
    if (result.json !== null) {
      const shape = describeShape(result.json);
      lines.push(
        `- Campos observados (${Object.keys(shape).length}): ` +
          Object.entries(shape)
            .map(([field, type]) => `\`${field}\` ${type}`)
            .join(" · "),
      );
    }
    lines.push("");
    if (result.json !== null) lines.push(fence(trimForReport(maskDeep(result.json))), "");
  }
  return lines.join("\n");
}

/** Primer id de línea de un body de `GET /lines` en cualquiera de las formas habituales. */
export function findFirstLineId(body) {
  if (body === null || typeof body !== "object") return null;
  const candidates = Array.isArray(body)
    ? body
    : Array.isArray(body.data)
      ? body.data
      : Array.isArray(body.lines)
        ? body.lines
        : Array.isArray(body.items)
          ? body.items
          : [];
  for (const item of candidates) {
    if (item !== null && typeof item === "object" && item.id !== undefined && item.id !== null) {
      return String(item.id);
    }
  }
  return null;
}

async function main() {
  const apiKey = (process.env.ZONAMOVIE_API_KEY ?? "").trim();
  const baseUrl = (process.env.ZONAMOVIE_API_BASE_URL ?? "").trim() || DEFAULT_BASE_URL;
  if (!apiKey) {
    console.error("falta ZONAMOVIE_API_KEY (usá --env-file apuntando al .env del dev)");
    process.exit(2);
  }
  if (new URL(baseUrl).protocol !== "https:") {
    console.error("ZONAMOVIE_API_BASE_URL debe ser https");
    process.exit(2);
  }

  const notes = [];
  const results = [];
  const lastStartedAt = { value: 0 };
  const run = async (label, path, query) => {
    process.stdout.write(`GET ${path}${query ? ` ${JSON.stringify(query)}` : ""} … `);
    const result = await probeRequest({ baseUrl, apiKey, path, query, lastStartedAt });
    console.log(result.status === null ? "sin respuesta" : String(result.status));
    results.push({ label, method: "GET", path, ...result });
    return result;
  };

  await run("GET /me", "/me");
  await run("GET /credits", "/credits");
  await run("GET /plans", "/plans");
  const linesPage = await run("GET /lines (muestra)", "/lines", {
    per_page: LINES_PER_PAGE,
    page: 1,
  });

  const firstLineId = findFirstLineId(linesPage.json);
  if (!firstLineId) {
    notes.push(
      "La cuenta no devolvió líneas existentes: falta `GET /lines/{id}` y la lectura con credenciales. Pedí al dev crear UNA línea de prueba desde el panel.",
    );
  } else {
    await run(`GET /lines/${firstLineId}?credentials=false`, `/lines/${firstLineId}`, {
      credentials: "false",
    });
    notes.push(
      `Lectura con credenciales: UNA sola llamada a \`GET /lines/${firstLineId}\` (consume el tope horario).`,
    );
    await run(`GET /lines/${firstLineId} (con credenciales)`, `/lines/${firstLineId}`);
  }

  const markdown = renderMarkdown({
    generatedAt: new Date().toISOString(),
    baseUrl,
    results,
    extraNotes: notes,
  });
  try {
    assertNoLeak(markdown, [apiKey], baseUrl);
  } catch (error) {
    console.error(`probe abortado: ${error instanceof Error ? error.message : "fuga detectada"}`);
    process.exit(1);
  }

  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const target = join(root, "docs/proveedores/zonamovie-samples.md");
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, markdown + "\n", "utf8");
  console.log(`escrito ${target}`);
}

const isMain =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  main().catch((error) => {
    console.error(error instanceof ProbeRefused ? `probe abortado: ${error.message}` : "probe falló");
    process.exit(1);
  });
}
