#!/usr/bin/env node
/**
 * Variables de Vemper en la app de Dokploy — lista NOMBRES y mergea sin exponer valores.
 *
 * Existe porque `application.one` devuelve `env` redactado (DOKPLOY_REDACT_ENV) y
 * `application.saveEnvironment` reemplaza el bloque ENTERO: un merge ciego borra
 * DATABASE_URL o CRON_SECRET. Este script lee el env crudo, agrega/reemplaza solo
 * las claves pedidas, respalda el original fuera del repo y devuelve el bloque tal
 * cual, preservando cada línea que no le toca.
 *
 * Uso:
 *   node --env-file=.env.local scripts/vemper-webhook-dokploy-env.mjs --application-id=<id> --list
 *   node --env-file=.env.local scripts/vemper-webhook-dokploy-env.mjs --application-id=<id> --apply \
 *     [--rotate-webhook-secret] [--webhook-secret-file=/tmp/vemper-webhook-dokploy.env]
 *   node scripts/vemper-webhook-dokploy-env.mjs --selftest
 *
 * Nunca imprime valores: solo nombres, conteos y estado (definida/vacia/ausente).
 */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";

const VEMPER_KEYS = [
  "VEMPER_API_BASE_URL",
  "VEMPER_API_KEY",
  "VEMPER_SECRET_KEY",
  "VEMPER_WEBHOOK_SECRET",
];

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name) => {
  const hit = args.find((a) => a.startsWith(`${name}=`));
  return hit ? hit.slice(name.length + 1) : undefined;
};

/** Nombres de clave de un bloque env (ignora vacías y comentarios). */
export function envNames(text) {
  const names = [];
  for (const line of text.split("\n")) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(line);
    if (m) names.push(m[1]);
  }
  return names;
}

/** Estado de una clave sin revelar el valor. */
export function presence(text, key) {
  const m = new RegExp(`^${key}=(.*)$`, "m").exec(text);
  if (!m) return "ausente";
  return m[1].trim() === "" ? "vacia" : "definida";
}

/**
 * Reemplaza/agrega solo las claves de `vars`. Toda otra línea queda byte a byte.
 * Devuelve el bloque nuevo y qué pasó con cada clave (sin valores).
 */
export function mergeVars(text, vars) {
  const lines = text.split("\n");
  const added = [];
  const replaced = [];
  const kept = [];
  for (const [key, value] of Object.entries(vars)) {
    const idx = lines.findIndex((l) => new RegExp(`^${key}=`).test(l));
    if (idx === -1) {
      lines.push(`${key}=${value}`);
      added.push(key);
      continue;
    }
    const current = lines[idx].slice(key.length + 1).trim();
    if (current === value) {
      kept.push(key);
      continue;
    }
    lines[idx] = `${key}=${value}`;
    replaced.push(key);
  }
  let next = lines.join("\n");
  if (!next.endsWith("\n")) next += "\n";
  return { next, added, replaced, kept };
}

// ---------- selftest (el merge es la parte que puede borrar secretos) ----------
function selftest() {
  const eq = (a, b, what) => {
    if (a !== b) {
      console.error(`✖ selftest ${what}`);
      process.exit(1);
    }
  };
  const base =
    "DATABASE_URL=postgres://x\nCRON_SECRET=abc\nVEMPER_WEBHOOK_SECRET=viejo\n\n# comentario\n";
  const r = mergeVars(base, { VEMPER_WEBHOOK_SECRET: "nuevo", VEMPER_API_KEY: "k" });
  eq(r.replaced.join(","), "VEMPER_WEBHOOK_SECRET", "reemplaza la clave existente");
  eq(r.added.join(","), "VEMPER_API_KEY", "agrega la faltante");
  eq(r.next.includes("DATABASE_URL=postgres://x"), true, "conserva DATABASE_URL");
  eq(r.next.includes("CRON_SECRET=abc"), true, "conserva CRON_SECRET");
  eq(r.next.includes("# comentario"), true, "conserva comentarios");
  eq(r.next.split("\n").filter(Boolean).length, 5, "no duplica líneas");
  eq(mergeVars(base, { CRON_SECRET: "abc" }).kept.join(","), "CRON_SECRET", "no reescribe lo idéntico");
  eq(presence("A=1\nB=\n", "B"), "vacia", "detecta vacía");
  eq(presence("A=1\n", "C"), "ausente", "detecta ausente");
  eq(envNames("A=1\n#x\nB=2\n").join(","), "A,B", "lista nombres");
  console.log("✓ selftest: el merge conserva líneas ajenas y solo toca las claves pedidas");
}

// ---------- API de Dokploy (mismos endpoints y header que el MCP) ----------
function client() {
  const url = (process.env.DOKPLOY_URL ?? "").trim().replace(/\/+$/, "");
  const key = (process.env.DOKPLOY_API_KEY ?? "").trim();
  if (!url || !key) {
    console.error("faltan DOKPLOY_URL / DOKPLOY_API_KEY en el entorno (usá --env-file)");
    process.exit(2);
  }
  const call = async (path, init = {}) => {
    const res = await fetch(`${url}/api${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "x-api-key": key,
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(20_000),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      console.error(`Dokploy ${path} → HTTP ${res.status}`);
      process.exit(1);
    }
    return body;
  };
  return { call };
}

function readWebhookSecretFromFile(path) {
  const text = readFileSync(path, "utf8");
  const m = /^VEMPER_WEBHOOK_SECRET=([0-9a-f]{64})\s*$/m.exec(text);
  if (!m) {
    console.error(`el archivo ${path} no trae VEMPER_WEBHOOK_SECRET=<64 hex>`);
    process.exit(2);
  }
  return m[1];
}

function wantedVars({ rotate, secretFile }) {
  const vars = {};
  const missing = [];
  const baseUrl = (process.env.VEMPER_API_BASE_URL ?? "").trim();
  const apiKey = (process.env.VEMPER_API_KEY ?? "").trim();
  const secretKey = (process.env.VEMPER_SECRET_KEY ?? "").trim();
  if (baseUrl.startsWith("https://")) vars.VEMPER_API_BASE_URL = baseUrl;
  else missing.push("VEMPER_API_BASE_URL (https)");
  if (apiKey) vars.VEMPER_API_KEY = apiKey;
  else missing.push("VEMPER_API_KEY");
  if (secretKey) vars.VEMPER_SECRET_KEY = secretKey;
  else missing.push("VEMPER_SECRET_KEY");
  if (rotate) {
    const fromEnv = (process.env.VEMPER_WEBHOOK_SECRET ?? "").trim();
    const secret = secretFile ? readWebhookSecretFromFile(secretFile) : fromEnv;
    if (/^[0-9a-f]{64}$/.test(secret)) vars.VEMPER_WEBHOOK_SECRET = secret;
    else missing.push("VEMPER_WEBHOOK_SECRET (64 hex; usá --webhook-secret-file)");
  }
  return { vars, missing };
}

async function main() {
  if (flag("--selftest")) return selftest();

  const applicationId = opt("--application-id");
  if (!applicationId) {
    console.error("falta --application-id=<id> (sale de application-search)");
    process.exit(2);
  }
  const { call } = client();
  const app = await call(`/application.one?applicationId=${encodeURIComponent(applicationId)}`);
  const current = typeof app?.env === "string" ? app.env : "";

  if (flag("--list")) {
    const names = envNames(current);
    console.log(`app=${app.appName} appId=${applicationId}`);
    console.log(`variables definidas: ${names.length}`);
    for (const name of [...names].sort()) console.log(`  ${name}`);
    console.log("estado de las claves de Vemper en Dokploy:");
    for (const key of VEMPER_KEYS) console.log(`  ${key}: ${presence(current, key)}`);
    console.log("valores disponibles localmente (para --apply):");
    for (const key of VEMPER_KEYS.slice(0, 3)) {
      const v = (process.env[key] ?? "").trim();
      console.log(`  ${key}: ${v ? "definida" : "ausente"}`);
    }
    return;
  }

  if (!flag("--apply")) {
    console.error("elegí --list o --apply (o --selftest)");
    process.exit(2);
  }

  const { vars, missing } = wantedVars({
    rotate: flag("--rotate-webhook-secret"),
    secretFile: opt("--webhook-secret-file"),
  });
  if (missing.length) {
    console.error(`faltan valores para aplicar: ${missing.join(", ")}. Nada se envió.`);
    process.exit(2);
  }

  const backupDir = opt("--backup-dir") ?? "/tmp";
  mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = `${backupDir}/dokploy-env-${app.appName}-${stamp}.env`;
  writeFileSync(backupPath, current, { mode: 0o600 });
  const digest = createHash("sha256").update(current).digest("hex").slice(0, 8);
  console.log(`respaldo del env actual: ${backupPath} (sha256 ${digest}…)`);

  const before = new Set(envNames(current));
  const { next, added, replaced, kept } = mergeVars(current, vars);
  if (!added.length && !replaced.length) {
    console.log(`sin cambios: ${kept.join(", ")} ya estaban con ese valor. No se llama a saveEnvironment.`);
    return;
  }

  await call("/application.saveEnvironment", {
    method: "POST",
    body: JSON.stringify({
      applicationId,
      env: next,
      buildArgs: app.buildArgs ?? null,
      buildSecrets: app.buildSecrets ?? null,
      createEnvFile: app.createEnvFile ?? false,
    }),
  });

  const after = await call(`/application.one?applicationId=${encodeURIComponent(applicationId)}`);
  const afterText = typeof after?.env === "string" ? after.env : "";
  const afterNames = envNames(afterText);
  const lost = [...before].filter((n) => !afterNames.includes(n));
  console.log(`agregadas: ${added.join(", ") || "ninguna"}`);
  console.log(`reemplazadas: ${replaced.join(", ") || "ninguna"}`);
  console.log(`sin tocar: ${kept.join(", ") || "ninguna"}`);
  console.log(`variables antes ${before.size} → después ${afterNames.length}`);
  for (const key of VEMPER_KEYS) console.log(`  ${key}: ${presence(afterText, key)}`);
  if (lost.length) {
    console.error(`✖ se perdieron variables: ${lost.join(", ")} — restaurá desde ${backupPath}`);
    process.exit(1);
  }
  console.log("✓ merge verificado: no se perdió ninguna variable que existía");
}

main().catch((err) => {
  console.error(`fallo: ${err instanceof Error ? err.message : "error desconocido"}`);
  process.exit(1);
});
