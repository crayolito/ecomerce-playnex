/**
 * U1 — integridad del registro canónico (AC-OPS1…7, 41 y IM-1…IM-8).
 *
 * El registro no tiene imports: se transpila aislado con el `typescript` del
 * proyecto (mismo patrón que `filter-sort-products.smoke.mjs`). Las constantes
 * de lote se leen del fuente por regex: importar los workers arrastraría
 * `server-only` y el pool.
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(import.meta.url);
const ts = require("typescript");

const tempDir = mkdtempSync(join(tmpdir(), "pns-ops-registry-"));
const registryPath = join(root, "src/lib/ops/tick-registry.ts");
const { outputText } = ts.transpileModule(readFileSync(registryPath, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  fileName: registryPath,
});
const compiled = join(tempDir, "tick-registry.mjs");
writeFileSync(compiled, outputText);

const { TICK_REGISTRY, advisoryLockKey } = await import(pathToFileURL(compiled).href);

const read = (relativePath) => readFileSync(join(root, relativePath), "utf8");
const readNumberConst = (relativePath, name) => {
  const match = new RegExp(`export const ${name} = (\\d+)`).exec(read(relativePath));
  assert.ok(match, `constante ${name} no encontrada en ${relativePath}`);
  return Number(match[1]);
};

const active = TICK_REGISTRY.filter((tick) => tick.status === "active");
const reserved = TICK_REGISTRY.filter((tick) => tick.status === "reserved");
const byId = Object.fromEntries(active.map((tick) => [tick.id, tick]));

const EXPECTED_IDS = [
  "chat-auto-close-tick",
  "email-tick",
  "fraud-tick",
  "fulfillment-tick",
  "pagos-tick",
  "purge-tick",
  "provider-sync",
  "provider-tick",
];

// IM-1 — ocho activos completos; batchLimit vacío sólo con batchMode.
test("IM-1: ocho ticks active, con todos los campos poblados", () => {
  assert.deepEqual(active.map((tick) => tick.id).sort(), [...EXPECTED_IDS].sort());
  const required = [
    "status", "id", "title", "owner", "route", "method", "auth", "cadence",
    "timeoutSeconds", "durationBudgetSeconds", "batchLimit", "queryBudget",
    "overlap", "onOverlap", "failurePolicy", "successShape", "heartbeat",
  ];
  for (const tick of active) {
    for (const key of required) {
      assert.notEqual(tick[key], undefined, `${tick.id} sin ${key}`);
    }
    assert.ok(tick.title.length > 0 && tick.title.length <= 80, `${tick.id} title`);
    assert.ok(tick.batchLimit.length > 0 || tick.batchMode === "retention-window", `${tick.id} batchLimit vacío sin batchMode`);
    assert.ok(tick.batchMode === undefined || tick.batchMode === "retention-window");
    assert.ok(Number.isInteger(tick.timeoutSeconds) && tick.timeoutSeconds >= 1 && tick.timeoutSeconds <= 30);
    assert.ok(tick.durationBudgetSeconds <= tick.timeoutSeconds, `${tick.id} budget > timeout`);
    assert.equal(tick.failurePolicy.retry, "next-cadence");
    assert.deepEqual(tick.failurePolicy.ok, [200]);
    assert.deepEqual(tick.failurePolicy.noRetryOn, [401, 403]);
    assert.equal(tick.failurePolicy.alertAfterMisses, 2);
    assert.ok(["jobs", "provider_orders", "provider_sync_runs"].includes(tick.heartbeat.source));
  }
});

// IM-2 — ids y rutas únicos.
test("IM-2: id y route únicos (y kebab-case)", () => {
  assert.equal(new Set(active.map((tick) => tick.id)).size, active.length);
  assert.equal(new Set(active.map((tick) => tick.route)).size, active.length);
  for (const tick of active) assert.match(tick.id, /^[a-z]+(-[a-z]+)*$/);
});

// IM-3 — literales del contrato.
test("IM-3: method/auth/onOverlap son los literales del contrato", () => {
  for (const tick of active) {
    assert.equal(tick.method, "POST");
    assert.equal(tick.auth, "bearer:cron_secret");
    assert.ok(["200:skipped-locked", "200:skipped"].includes(tick.onOverlap));
  }
  assert.equal(byId["provider-sync"].onOverlap, "200:skipped");
  assert.equal(byId["provider-tick"].onOverlap, "200:skipped-locked");
});

// IM-4 — lock advisory en los 8: 6 fijos + 2 por proveedor.
test("IM-4: advisory lock en los 8 (6 fixed + 2 per-provider) y claves únicas", () => {
  for (const tick of active) assert.equal(tick.overlap.mode, "advisory-lock");
  const fixed = active.filter((tick) => tick.overlap.scope === "fixed");
  const perProvider = active.filter((tick) => tick.overlap.scope === "per-provider");
  assert.equal(fixed.length, 6);
  assert.equal(perProvider.map((tick) => tick.id).sort().join(","), "provider-sync,provider-tick");
  const keys = fixed.map((tick) => tick.overlap.key);
  assert.equal(new Set(keys).size, 6, "las 6 claves fijas deben ser únicas");
  for (const key of keys) assert.ok(key >= 4240001 && key <= 4249999, `clave fuera del namespace: ${key}`);
  assert.deepEqual(
    fixed.map((tick) => [tick.id, tick.overlap.key]),
    [
      ["chat-auto-close-tick", 4249501],
      ["email-tick", 4247001],
      ["fraud-tick", 4242001],
      ["fulfillment-tick", 4245001],
      ["pagos-tick", 4248001],
      ["purge-tick", 4249001],
    ],
  );
  assert.deepEqual(
    perProvider.map((tick) => tick.overlap.keyExpr).sort(),
    ["hashtext('<provider>:sync')", "hashtext('<provider>:tick')"],
  );
  assert.equal(advisoryLockKey("fraud-tick"), 4242001);
  assert.throws(() => advisoryLockKey("provider-tick"), /clave fija/);
  assert.throws(() => advisoryLockKey("nope"), /desconocido/);
});

// IM-5 — el lote coincide con la constante del worker.
test("IM-5: batchLimit coincide con las constantes del código", () => {
  const constants = {
    "chat-auto-close-tick": [
      ["chat.general_auto_close", readNumberConst("src/features/chat/application/chat-auto-close.ts", "CHAT_AUTO_CLOSE_BATCH_LIMIT")],
    ],
    "email-tick": [
      ["refund_state", readNumberConst("src/features/checkout/lib/email/refund-state-email.ts", "REFUND_EMAIL_TICK_LIMIT")],
      ["pedido.manual_pendiente", readNumberConst("src/features/checkout/lib/email/order-email.ts", "ORDER_EMAIL_TICK_LIMIT")],
      ["pedido.automatico_listo", readNumberConst("src/features/checkout/lib/email/order-email.ts", "ORDER_EMAIL_TICK_LIMIT")],
    ],
    "fraud-tick": [["claim", readNumberConst("src/features/antifraud/application/fraud-tick.ts", "FRAUD_TICK_LIMIT")]],
    "fulfillment-tick": [["order.release", readNumberConst("src/features/entrega/infra/tick.ts", "FULFILLMENT_TICK_LIMIT")]],
    "pagos-tick": [
      ["order.expire", readNumberConst("src/features/checkout/lib/expire-order.ts", "EXPIRE_SWEEP_LIMIT")],
      ["binance.poll", 20],
    ],
    "provider-tick": [
      ["retry", readNumberConst("src/features/vemper/application/retry-pending-orders.ts", "RETRY_BATCH_LIMIT")],
      ["expire", 100],
      ["purge", 5000],
    ],
  };
  for (const [id, rules] of Object.entries(constants)) {
    assert.deepEqual(
      byId[id].batchLimit.map((rule) => [rule.job, rule.limit]),
      rules,
      `${id} batchLimit`,
    );
    for (const rule of byId[id].batchLimit) assert.ok(rule.source.length > 0, `${id}/${rule.job} sin source`);
  }
  assert.deepEqual(byId["purge-tick"].batchLimit, []);
  assert.equal(byId["purge-tick"].batchMode, "retention-window");
  assert.equal(byId["email-tick"].queryBudget, "bounded-by-batch");
  // El default del poll de Binance es 20 (clamp 1..50) y el purge del tick es 5000.
  assert.match(read("src/features/payments/lib/binance-poll.ts"), /limit \?\? 20/);
  assert.match(read("src/features/vemper/infra/tick.ts"), /purge_provider_requests\(5000\)/);
  assert.match(read("src/features/vemper/data/provider-orders.ts"), /LIMIT 100/);
});

// IM-6 — maxSilenceMinutes = 2 × cadencia (sin excepciones).
test("IM-6: maxSilenceMinutes = 2 × cadence.minutes", () => {
  for (const tick of active) {
    assert.equal(tick.heartbeat.maxSilenceMinutes, 2 * tick.cadence.minutes, `${tick.id} heartbeat`);
  }
  assert.equal(byId["provider-sync"].heartbeat.maxSilenceMinutes, 30);
  assert.equal(byId["provider-tick"].heartbeat.maxSilenceMinutes, 2);
});

// IM-7 — señales de heartbeat ⊆ colas/tablas reales.
test("IM-7: las señales de heartbeat apuntan a colas/tablas reales", () => {
  const schema = read("db/schema.sql");
  for (const table of ["jobs", "provider_orders", "provider_sync_runs"]) {
    assert.match(schema, new RegExp(`CREATE TABLE public\\.${table} `), `falta ${table}`);
  }
  const sourceText = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const abs = join(dir, entry);
      if (statSync(abs).isDirectory()) walk(abs);
      else if (/\.(ts|mjs)$/.test(entry)) sourceText.push(readFileSync(abs, "utf8"));
    }
  };
  walk(join(root, "src/features"));
  const literals = new Set(
    sourceText.flatMap((text) => [...text.matchAll(/["'`]([a-z][a-z0-9_.]*[a-z0-9])["'`]/g)].map((m) => m[1])),
  );
  const jobsSignals = active.flatMap((tick) =>
    tick.heartbeat.source === "jobs" ? tick.heartbeat.signals : [],
  );
  for (const signal of jobsSignals) assert.ok(literals.has(signal), `cola inexistente: ${signal}`);
  assert.deepEqual(byId["purge-tick"].heartbeat.signals, []);
  for (const tick of active.filter((t) => t.heartbeat.source !== "jobs")) {
    assert.ok(tick.heartbeat.signals.length > 0, `${tick.id} sin señales de proveedor`);
  }
});

// IM-8 — cero reserved.
test("IM-8: reserved.length === 0 y ninguna reserved con ruta invocable", () => {
  assert.equal(reserved.length, 0);
  for (const tick of reserved) assert.equal(tick.plannedRoute, null);
});

// AC-OPS2 — el archivo de ruta existe, exporta POST y el workerId es el id.
test("AC-OPS2: registro ↔ rutas (archivo, POST y workerId)", () => {
  for (const tick of active) {
    const file = join(root, `src/app${tick.route}/route.ts`);
    if (!existsSync(file)) {
      // Única ruta declarada antes de existir: `purge-tick` se crea en U20.
      // Cualquier otra ausencia es drift y esto lo marca rojo.
      assert.equal(tick.id, "purge-tick", `falta la ruta de ${tick.id}`);
      continue;
    }
    const source = readFileSync(file, "utf8");
    assert.match(source, /export async function POST/, `${tick.route} sin POST`);
    if (["email-tick", "fraud-tick", "fulfillment-tick", "pagos-tick"].includes(tick.id)) {
      assert.match(source, new RegExp(`workerId: "${tick.id}"`), `${tick.id} no pasa su id como workerId`);
    }
  }
});

// AC-OPS6 — el registro es dato: sin entorno ni features.
test("AC-OPS6: sin process.env, CRON_SECRET ni features en src/lib/ops", () => {
  for (const file of readdirSync(join(root, "src/lib/ops"))) {
    const source = readFileSync(join(root, "src/lib/ops", file), "utf8");
    assert.equal(/process\.env|CRON_SECRET|features\//.test(source), false, file);
  }
});

// AC-OPS7 — negativo: sin migración/tabla tick_runs.
test("AC-OPS7: no hay migración nueva ni tabla tick_runs", () => {
  const migrations = readdirSync(join(root, "db/migrations"));
  assert.equal(migrations.some((file) => /tick_runs/.test(file)), false);
  assert.equal(/CREATE TABLE public\.tick_runs/.test(read("db/schema.sql")), false);
  for (const file of migrations) {
    assert.equal(/tick_runs/.test(read(`db/migrations/${file}`)), false, file);
  }
});

rmSync(tempDir, { recursive: true, force: true });
