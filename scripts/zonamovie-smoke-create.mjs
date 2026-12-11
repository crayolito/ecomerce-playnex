#!/usr/bin/env node
/**
 * Smoke MANUAL de creación de línea en ZonaMovie (gasta un crédito real).
 *
 * Uso:
 *   node --env-file=/root/proyectos/ecommerce/.env \
 *     scripts/zonamovie-smoke-create.mjs --plan-id 132 --yes-gastar-creditos
 *
 * Sin `--yes-gastar-creditos` hace un PREFLIGHT de solo lectura (`/me`,
 * `/credits`, `/plans`) y sale 2 sin crear nada. Nunca imprime la clave, ni
 * credenciales, ni hosts: todo pasa por `lib/zonamovie-mask.mjs`.
 *
 * Este script NO se ejecuta desde tests ni CI: es el paso humano del runbook
 * (`docs/proveedores/zonamovie-runbook.md`).
 */

import { assertNoLeak, maskDeep, trimForReport } from "./lib/zonamovie-mask.mjs";

export const DEFAULT_BASE_URL = "https://zone593.com:2096/api/v1/public";
export const MIN_INTERVAL_MS = 1000;

const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const valueOf = (flag) => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
};

const planIdRaw = valueOf("--plan-id");
const planId = planIdRaw === undefined ? NaN : Number(planIdRaw);
const confirmed = has("--yes-gastar-creditos");
const baseUrl = (process.env.ZONAMOVIE_API_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
const apiKey = (process.env.ZONAMOVIE_API_KEY ?? "").trim();

function fail(message, exitCode = 1) {
  console.error(`✖ ${message}`);
  process.exit(exitCode);
}

if (!apiKey) fail("falta ZONAMOVIE_API_KEY en el entorno (usá --env-file)", 2);
if (!Number.isInteger(planId) || planId <= 0) fail("falta --plan-id <entero>", 2);

let lastCall = 0;
async function call(method, path, body) {
  const wait = MIN_INTERVAL_MS - (Date.now() - lastCall);
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastCall = Date.now();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        Accept: "application/json",
        "X-API-Key": apiKey,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
      cache: "no-store",
    });
    const text = await response.text();
    let parsed = null;
    try {
      parsed = text.trim() ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    return { status: response.status, body: parsed };
  } finally {
    clearTimeout(timer);
  }
}

function print(label, value) {
  console.log(`${label}:`);
  console.log(JSON.stringify(trimForReport(maskDeep(value)), null, 2));
}

const me = await call("GET", "/me");
if (me.status !== 200) fail(`GET /me respondió ${me.status} (revisá clave/permisos)`);
const credits = await call("GET", "/credits");
if (credits.status !== 200) fail(`GET /credits respondió ${credits.status}`);
print("GET /me", me.body);
print("GET /credits", credits.body);

if (!confirmed) {
  console.log("\n⏸  Modo preflight: no se creó nada (falta --yes-gastar-creditos).");
  console.log("   Ejecutá de nuevo con el flag para gastar 1 crédito real.");
  process.exit(2);
}

const notes = `playnex:smoke-${Date.now()}`;
console.log(`\n▶ POST /lines plan_id=${planId} notes=${notes}`);
const created = await call("POST", "/lines", { plan_id: planId, notes });
if (created.status !== 200 && created.status !== 201) {
  print("POST /lines (error)", created.body);
  fail(`la creación respondió ${created.status}`);
}
print("POST /lines", created.body);

const createdId = created.body?.id;
if (createdId !== undefined && createdId !== null) {
  const line = await call("GET", `/lines/${encodeURIComponent(String(createdId))}`);
  print(`GET /lines/${createdId}`, line.body);
  const rendered = JSON.stringify(maskDeep(line.body));
  assertNoLeak(rendered, [apiKey], baseUrl);
}

console.log("\n✅ Smoke terminado. Verificá la línea en el panel del proveedor.");
console.log("   Recordá borrarla a mano si era de prueba (el script no borra).");
