#!/usr/bin/env node
/**
 * Smoke MANUAL de creación de orden en Vemper (gasta saldo real, mínimo un gift card).
 *
 * Uso:
 *   node --env-file=/root/proyectos/ecommerce/.env \
 *     scripts/vemper-smoke-create.mjs --price-id <uuid> --player-id <id> [--server-id <id>] \
 *       --yes-gastar-saldo
 *
 * Sin `--yes-gastar-saldo` hace un PREFLIGHT de solo lectura (`GET /balance`,
 * `GET /products/:id` para resolver `additional_fields_required`) y sale 2 sin
 * crear nada. Nunca imprime la clave, secreto, códigos de gift cards ni hosts:
 * todo pasa por `lib/zonamovie-mask.mjs` (enmascarado agnóstico).
 *
 * Este script NO se corre desde tests ni CI: es el paso humano del runbook para
 * cerrar NV-1 (id de sondeo) y NV-6 (firma del webhook) con evidencia real.
 */

import { assertNoLeak, maskDeep } from "./lib/zonamovie-mask.mjs";

export const DEFAULT_BASE_URL = "https://api.vemper.games/api/v2";
export const MIN_INTERVAL_MS = 1000;

const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const valueOf = (flag) => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
};

const priceId = (valueOf("--price-id") ?? "").trim();
const playerId = (valueOf("--player-id") ?? "").trim();
const serverId = (valueOf("--server-id") ?? "").trim();
const confirmed = has("--yes-gastar-saldo");
const baseUrl = (process.env.VEMPER_API_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
const apiKey = (process.env.VEMPER_API_KEY ?? "").trim();
const secretKey = (process.env.VEMPER_SECRET_KEY ?? "").trim();

function fail(message, exitCode = 1) {
  console.error(`✖ ${message}`);
  process.exit(exitCode);
}

if (!apiKey || !secretKey) fail("faltan VEMPER_API_KEY / VEMPER_SECRET_KEY en el entorno (usá --env-file)", 2);
if (!priceId) fail("falta --price-id <price_id del catálogo sincronizado>", 2);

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
        "X-API-Key": apiKey,
        "X-Secret-Key": secretKey,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const text = await response.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text.slice(0, 200) };
    }
    return { status: response.status, headers: response.headers, body: json };
  } finally {
    clearTimeout(timer);
  }
}

function print(label, result) {
  const masked = maskDeep(result.body);
  assertNoLeak(JSON.stringify(masked));
  console.log(`\n${label}: HTTP ${result.status}`);
  console.log(JSON.stringify(masked, null, 2).slice(0, 1200));
}

async function callSafe(label, method, path, body) {
  try {
    const result = await call(method, path, body);
    print(label, result);
    return result;
  } catch (error) {
    fail(`red/timeout en ${method} ${path}: ${error.cause?.code ?? error.message}`, 3);
  }
}

// 1) Saldo: sin esto no hay orden que valga.
const balance = await callSafe("GET /balance", "GET", "/balance");
if (balance.status !== 200) {
  fail("balance no disponible: revisar claves/red antes de gastar", 3);
}
const balanceAmount = Number(balance.body?.data?.balance ?? balance.body?.balance ?? NaN);
if (Number.isFinite(balanceAmount) && balanceAmount <= 0) {
  fail(`saldo insuficiente (${balanceAmount}): recargar antes del smoke`, 3);
}

// 2) Producto: keys reales de additional_fields (NV-4) desde el catálogo.
const products = await callSafe("GET /products/:id", "GET", `/products/${encodeURIComponent(priceId)}`);
const required = products.body?.data?.additional_fields_required ?? products.body?.data?.product?.additional_fields_required ?? [];
console.log("\nadditional_fields_required:", JSON.stringify(required));

if (!confirmed) {
  console.error("\n⚠ PREFLIGHT OK — sin --yes-gastar-saldo no se crea ninguna orden (salida 2).");
  process.exit(2);
}

// 3) Create con order_id nuestro (idempotencia sin ventana documentada).
const additionalFields = { player_id: playerId };
if (serverId) additionalFields.server_id = serverId;
const orderId = `smoke-${Date.now()}`;
const create = await callSafe("POST /orders", "POST", "/orders", {
  order_id: orderId,
  products: [{ price_id: priceId, quantity: 1, additional_fields: additionalFields }],
});
if (create.status !== 200 && create.status !== 201) {
  fail("create falló: no se consumió saldo si el proveedor lo devolvió; revisar respuesta", 4);
}

const externalOrderId = create.body?.data?.order?.external_order_id ?? orderId;

// 4) Sondeo del estado: confirma NV-1 (id vs external_order_id) con evidencia real.
const poll = await callSafe(`GET /orders/:id`, "GET", `/orders/${encodeURIComponent(externalOrderId)}`);

console.error("\n✔ Smoke completo. Registrá el resultado en docs/proveedores/vemper-samples.md");
