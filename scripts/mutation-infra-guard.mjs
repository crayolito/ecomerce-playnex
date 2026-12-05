#!/usr/bin/env node
/**
 * Guard anti-remoto + INFRA_FAIL para suites de mutación catálogo.
 * - Rechaza DSN no-loopback y puerto túnel :15437 (salvo ALLOW_TUNNEL_MUTATION=1).
 * - Si la suite falla por caídas de red/PG, escribe reports/mutation/INFRA_FAIL
 *   para que el pipeline invalide el paso (no contar como mutante killed).
 */
import { mkdirSync, writeFileSync, unlinkSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const INFRA_FAIL_PATH = resolve(ROOT, "reports/mutation/INFRA_FAIL");

const INFRA_RE =
  /ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|connect\s+ECONN|connectex|dial tcp|Connection\s+terminated|timeout\s+expired|could not connect|Connection refused|deneg[oó] expresamente dicha conexi[oó]n|no se puede establecer una conexi[oó]n|no pg_hba|FATAL:\s+password authentication/i;

export function clearInfraFail() {
  if (existsSync(INFRA_FAIL_PATH)) unlinkSync(INFRA_FAIL_PATH);
}

/**
 * @param {string | undefined | null} url
 * @param {string} [label]
 */
export function assertMutationDbUrl(url, label = "mutation-db") {
  if (!url || typeof url !== "string") {
    throw new Error(`[${label}] falta DATABASE_URL_TEST / DATABASE_URL`);
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`[${label}] DSN no parseable`);
  }
  const host = parsed.hostname;
  const port = parsed.port || "5432";
  const db = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  const local =
    host === "127.0.0.1" || host === "localhost" || host === "::1";
  if (!local) {
    throw new Error(`[${label}] ABORT anti-remoto: host ${host} no es loopback`);
  }
  if (port === "15437" && process.env.ALLOW_TUNNEL_MUTATION !== "1") {
    throw new Error(
      `[${label}] ABORT anti-remoto: puerto 15437 es túnel VPS — usá PG local :5433 (o ALLOW_TUNNEL_MUTATION=1)`,
    );
  }
  if (db && db !== "playnex_test" && !db.endsWith("_test")) {
    throw new Error(`[${label}] ABORT: db=${db} no es *_test`);
  }
  console.log(`[guard] ${label} host=${host} port=${port} db=${db}`);
  return { host, port, db };
}

/**
 * @param {string} text
 */
export function looksLikeInfraFailure(text) {
  return INFRA_RE.test(text || "");
}

/**
 * @param {{ reason: string, detail?: string, exitCode?: number | null }} info
 */
export function writeInfraFail(info) {
  mkdirSync(dirname(INFRA_FAIL_PATH), { recursive: true });
  const body = [
    `INFRA_FAIL ${new Date().toISOString()}`,
    `reason=${info.reason}`,
    `exitCode=${info.exitCode ?? ""}`,
    info.detail ? `detail=${info.detail.slice(0, 2000)}` : "",
    "",
  ]
    .filter(Boolean)
    .join("\n");
  writeFileSync(INFRA_FAIL_PATH, body, "utf8");
  console.error(`[INFRA_FAIL] wrote ${INFRA_FAIL_PATH}: ${info.reason}`);
}

/** Exit code distinto para que el orquestador no trate el fallo como suite “normal”. */
export const INFRA_FAIL_EXIT = 75;

/**
 * @param {import('node:child_process').SpawnSyncReturns<string | Buffer> | { status?: number | null, stdout?: string | Buffer | null, stderr?: string | Buffer | null }} result
 */
export function handleSuiteResult(result) {
  const status = result.status ?? 1;
  const out = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  if (status !== 0 && looksLikeInfraFailure(out)) {
    writeInfraFail({
      reason: "connection/network failure during mutation suite",
      detail: out.slice(-1500),
      exitCode: status,
    });
    process.exit(INFRA_FAIL_EXIT);
  }
  process.exit(status);
}
