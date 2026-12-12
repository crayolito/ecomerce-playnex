#!/usr/bin/env node
/**
 * Registro del webhook de Vemper — lee el secreto de la variable y nunca lo imprime.
 *
 * Endpoint (docs/proveedores/vemper-api.md §7, la doc manda): `POST /webhooks` con
 * `{ url, events, secret }` sobre la base `https://api.vemper.games/api/v2`; auth por
 * par `X-API-Key` + `X-Secret-Key`. El `secret` es obligatorio enviarlo: si se omite,
 * el proveedor genera uno aleatorio que no conocemos.
 *
 * Uso:
 *   node --env-file=.env.local scripts/vemper-webhook-register.mjs --list
 *   node --env-file=.env.local scripts/vemper-webhook-register.mjs --register \
 *     --url=https://playnexstore.com/api/webhooks/vemper \
 *     --events=order.completed,order.failed
 *   node scripts/vemper-webhook-register.mjs --selftest
 *
 * Imprime solo status HTTP, ids, URL y eventos. Cualquier eco del secreto se tacha
 * antes de escribir: el cuerpo de la respuesta del proveedor no se imprime nunca.
 */

const HEX64 = /^[0-9a-f]{64}$/;

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name) => {
  const hit = args.find((a) => a.startsWith(`${name}=`));
  return hit ? hit.slice(name.length + 1) : undefined;
};

/** Reemplaza cualquier aparición del secreto en un texto (defensa contra eco). */
export function scrub(text, secret) {
  if (!secret) return text;
  return text.split(secret).join("<secreto>");
}

/** Valida y arma el payload del registro; error de uso si falta algo. */
export function buildRegisterPayload({ url, events, secret }) {
  const problems = [];
  let parsed = null;
  try {
    parsed = new URL(url);
  } catch {
    problems.push("--url no es una URL");
  }
  if (parsed && parsed.protocol !== "https:") problems.push("--url debe ser https");
  const list = String(events ?? "")
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);
  if (!list.length) problems.push("--events vacío");
  if (!HEX64.test(secret ?? "")) problems.push("VEMPER_WEBHOOK_SECRET no es 64 hex");
  if (problems.length) throw new Error(problems.join("; "));
  return { url: parsed.href, events: list, secret };
}

function selftest() {
  const eq = (a, b, what) => {
    if (a !== b) {
      console.error(`✖ selftest ${what}`);
      process.exit(1);
    }
  };
  const s = "a".repeat(64);
  eq(scrub(`hola ${s} chau`, s), "hola <secreto> chau", "tacha el secreto");
  const p = buildRegisterPayload({
    url: "https://playnexstore.com/api/webhooks/vemper",
    events: "order.completed, order.failed",
    secret: s,
  });
  eq(p.events.join("|"), "order.completed|order.failed", "normaliza eventos");
  let threw = false;
  try {
    buildRegisterPayload({ url: "http://x.test/h", events: "order.completed", secret: s });
  } catch {
    threw = true;
  }
  eq(threw, true, "rechaza http");
  threw = false;
  try {
    buildRegisterPayload({ url: "https://x.test/h", events: "order.completed", secret: "corto" });
  } catch {
    threw = true;
  }
  eq(threw, true, "rechaza secreto inválido");
  console.log("✓ selftest: payload validado y ningún eco del secreto sale");
}

function env() {
  const baseUrl = (process.env.VEMPER_API_BASE_URL ?? "").trim().replace(/\/+$/, "");
  const apiKey = (process.env.VEMPER_API_KEY ?? "").trim();
  const secretKey = (process.env.VEMPER_SECRET_KEY ?? "").trim();
  const webhookSecret = (process.env.VEMPER_WEBHOOK_SECRET ?? "").trim();
  if (!baseUrl.startsWith("https://") || !apiKey || !secretKey) {
    console.error("faltan VEMPER_API_BASE_URL (https) / VEMPER_API_KEY / VEMPER_SECRET_KEY");
    process.exit(2);
  }
  return { baseUrl, apiKey, secretKey, webhookSecret };
}

function describeWebhook(item) {
  if (!item || typeof item !== "object") return "-";
  const id = item.id ?? item.webhook_id ?? null;
  const url = typeof item.url === "string" ? item.url : null;
  const events = Array.isArray(item.events) ? item.events.join(",") : (item.event ?? null);
  return `id=${id ?? "-"} url=${url ?? "-"} events=${events ?? "-"}`;
}

async function main() {
  if (flag("--selftest")) return selftest();
  const cfg = env();
  const endpoint = `${cfg.baseUrl}/webhooks`;
  const headers = {
    Accept: "application/json",
    "X-API-Key": cfg.apiKey,
    "X-Secret-Key": cfg.secretKey,
  };

  const send = async (method, body) => {
    const res = await fetch(endpoint, {
      method,
      headers: body ? { ...headers, "Content-Type": "application/json" } : headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    let json = null;
    try {
      json = text.trim() ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, json, raw: text };
  };

  if (flag("--list")) {
    const r = await send("GET");
    console.log(`GET ${endpoint} → ${r.status}`);
    const data = r.json?.data ?? r.json;
    const items = Array.isArray(data) ? data : (data?.webhooks ?? null);
    if (Array.isArray(items)) {
      console.log(`webhooks: ${items.length}`);
      for (const item of items) console.log(`  ${scrub(describeWebhook(item), cfg.webhookSecret)}`);
    } else if (r.status === 404 || r.status === 405) {
      console.log("el proveedor no expone lectura de webhooks; el registro se verifica con POST");
    } else {
      console.log(`respuesta sin lista de webhooks (status ${r.status}); cuerpo no impreso`);
    }
    return;
  }

  if (!flag("--register")) {
    console.error("elegí --list o --register (o --selftest)");
    process.exit(2);
  }

  const payload = buildRegisterPayload({
    url: opt("--url"),
    events: opt("--events"),
    secret: cfg.webhookSecret,
  });

  if (flag("--dry-run")) {
    console.log(`POST ${endpoint} (dry-run, sin red)`);
    console.log(`  url=${payload.url}`);
    console.log(`  events=${payload.events.join(",")}`);
    console.log(`  secret=<secreto ${payload.secret.length} hex>`);
    return;
  }

  const r = await send("POST", payload);
  console.log(`POST ${endpoint} → ${r.status}`);
  if (r.json) {
    const data = r.json.data ?? r.json;
    const id = data?.id ?? data?.webhook_id ?? null;
    if (id !== null) console.log(`id=${id}`);
    const url = typeof data?.url === "string" ? data.url : payload.url;
    console.log(`url=${scrub(url, cfg.webhookSecret)}`);
    const events = Array.isArray(data?.events) ? data.events.join(",") : payload.events.join(",");
    console.log(`events=${events}`);
  } else {
    console.log("respuesta sin JSON; cuerpo no impreso (puede contener el secreto)");
  }
  if (r.status < 200 || r.status >= 300) {
    console.error(`✖ el proveedor rechazó el registro (status ${r.status}); no reintentar en loop`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(`fallo: ${err instanceof Error ? err.message : "error desconocido"}`);
  process.exit(1);
});
