/**
 * U15 — integridad del heartbeat y del runbook (AC-OPS23…27, 39, 43).
 * Todo dato que la doc cite se valida contra el registro y el esquema real:
 * umbrales = 2 × cadence, colas/tablas de ticks activos y columnas existentes.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { TICK_REGISTRY } from "../../src/lib/ops/tick-registry.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const schema = readFileSync(join(root, "db/schema.sql"), "utf8");
const heartbeat = readFileSync(join(root, "docs/ops/heartbeat.md"), "utf8");
const runbook = readFileSync(join(root, "docs/ops/runbook-ticks.md"), "utf8");

const active = TICK_REGISTRY.filter((tick) => tick.status === "active");

function tableColumns(sql, table) {
  const re = new RegExp(
    `CREATE TABLE public\\.${table} \\(([\\s\\S]*?)\\n\\);`,
    "i",
  );
  const match = re.exec(sql);
  assert.ok(match, `${table} no está en db/schema.sql`);
  const columns = new Set();
  for (const line of match[1].split("\n")) {
    const col = /^\s{4}([a-z_][a-z0-9_]*)\s/.exec(line);
    if (col) columns.add(col[1]);
  }
  return columns;
}

function section(text, from, to) {
  const start = text.indexOf(from);
  assert.ok(start >= 0, `falta la sección ${from}`);
  const end = to ? text.indexOf(to, start + from.length) : text.length;
  assert.ok(end > start, `falta el cierre de ${from}`);
  return text.slice(start, end);
}

function tableRows(block) {
  return block
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .slice(2)
    .map((line) =>
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim().replace(/`/g, "")),
    )
    .filter((cells) => cells.length >= 2);
}

function minutesIn(text) {
  const match = /(\d+)\s*min/.exec(text);
  return match ? Number(match[1]) : null;
}

test("AC-OPS24b: todo maxSilenceMinutes es 2 × cadence (incluye proveedores)", () => {
  assert.equal(active.length, 8);
  for (const tick of active) {
    assert.equal(
      tick.heartbeat.maxSilenceMinutes,
      tick.cadence.minutes * 2,
      tick.id,
    );
  }
  const sync = active.find((tick) => tick.id === "provider-sync");
  assert.equal(sync.heartbeat.maxSilenceMinutes, 30);
});

test("AC-OPS24c/d: colas citadas ⊆ signals; purge y chat-auto-close no tienen señal C", () => {
  assert.deepEqual(active.find((tick) => tick.id === "purge-tick").heartbeat.signals, []);
  assert.deepEqual(active.find((tick) => tick.id === "chat-auto-close-tick").heartbeat.signals, []);
  const withoutSignals = active.filter((tick) => tick.heartbeat.signals.length === 0);
  assert.equal(withoutSignals.length, 2);
  assert.deepEqual(withoutSignals.map((tick) => tick.id).sort(), ["chat-auto-close-tick", "purge-tick"]);

  const rows = tableRows(section(heartbeat, "### 1.4", "## 2."));
  assert.equal(rows.length, 6);
  for (const [tickId, queues, threshold] of rows) {
    const tick = active.find((entry) => entry.id === tickId);
    assert.ok(tick, `tick desconocido en la tabla: ${tickId}`);
    if (tick.heartbeat.signals.length === 0) {
      assert.match(threshold, /solo señal A/);
      continue;
    }
    const cited = [...queues.matchAll(/[a-z_]+/g)].map((m) => m[0]);
    assert.ok(cited.length > 0, tick.id);
    for (const queue of cited) {
      assert.ok(
        tick.heartbeat.signals.includes(queue),
        `${tick.id} cita la cola ${queue} que no está en signals`,
      );
    }
    assert.equal(minutesIn(threshold), tick.cadence.minutes * 2, tick.id);
  }
});

test("AC-OPS23/43: consultas de jobs y de proveedores con 2 × cadence", () => {
  for (const fragment of [
    "now() - min(run_at)",
    "status = 'pending'",
    "status = 'processing'",
    "interval '5 minutes'",
    "status = 'dead'",
    "interval '24 hours'",
  ]) {
    assert.ok(heartbeat.includes(fragment), `falta ${fragment}`);
  }

  assert.match(heartbeat, /provider_orders\.next_retry_at/);
  assert.match(heartbeat, /next_retry_at <= now\(\)/);
  assert.ok(heartbeat.includes("provider_sync_runs"));
  assert.match(heartbeat, /provider_accounts\.enabled/);
  assert.match(heartbeat, /falta su job/);

  const providerRows = tableRows(section(heartbeat, "### 2.5", "## 3."));
  assert.equal(providerRows.length, 2);
  for (const [tickId, , threshold] of providerRows) {
    const tick = active.find((entry) => entry.id === tickId);
    assert.ok(tick, `tick de proveedor desconocido: ${tickId}`);
    assert.equal(minutesIn(threshold), tick.cadence.minutes * 2, tickId);
  }

  // Regla "sin corrida OK en 2 × cadencia" por tick (§4).
  const rows = tableRows(section(heartbeat, "## 4.", "## 5."));
  assert.equal(rows.length, 8);
  for (const [tickId, , silence, alert] of rows) {
    const tick = active.find((entry) => entry.id === tickId);
    assert.ok(tick, tickId);
    assert.equal(Number(silence), tick.cadence.minutes * 2, tickId);
    assert.match(alert, /tick\.finished/, tickId);
  }
});

test("AC-OPS24a/43: toda tabla y columna citada existe en db/schema.sql", () => {
  const known = new Set([
    "jobs",
    "provider_orders",
    "provider_sync_runs",
    "provider_accounts",
  ]);
  const citedTables = new Set();
  for (const match of heartbeat.matchAll(/(?:FROM|JOIN)\s+([a-z_]+)/g)) {
    citedTables.add(match[1]);
  }
  for (const match of heartbeat.matchAll(/`([a-z_]+)\.([a-z_]+)`/g)) {
    // `tick.finished` / `tick.failed` son eventos de log, no columnas.
    if (!known.has(match[1])) continue;
    citedTables.add(match[1]);
    const columns = tableColumns(schema, match[1]);
    assert.ok(columns.has(match[2]), `${match[1]}.${match[2]} no existe`);
  }
  for (const table of citedTables) {
    assert.ok(known.has(table), `tabla citada desconocida: ${table}`);
    assert.ok(tableColumns(schema, table).size > 0, table);
  }
  for (const table of known) tableColumns(schema, table);
});

test("AC-OPS25: tick_runs diferida, sin tabla ni migración; disparador declarado", () => {
  const migrations = readdirSync(join(root, "db/migrations"));
  assert.ok(!migrations.some((file) => file.includes("tick_runs")));
  assert.ok(!/CREATE TABLE[^;]*tick_runs/i.test(schema));
  assert.ok(!existsSync(join(root, "db/migrations/tick_runs.sql")));
  const block = section(heartbeat, "## 5. Señal diferida");
  assert.match(block, /no existe/i);
  assert.match(block, /diferida/i);
  assert.match(block, /Disparador para crearla/i);
});

test("AC-OPS26: el runbook fija el arranque en orden de dependencia", () => {
  assert.match(runbook, /CRON_SECRET/);
  assert.match(runbook, /503 INTERNAL_TICK_NOT_CONFIGURED/);
  assert.match(runbook, /email-tick.*→.*pagos-tick.*→.*fraud-tick.*→.*fulfillment-tick/s);
  assert.match(runbook, /provider-sync/);
  assert.match(runbook, /provider-tick/);
  assert.match(runbook, /provider_accounts\.enabled = true/);
  assert.match(runbook, /2 × cadencia/);
  assert.match(runbook, /SELECT queue, status, count\(\*\) FROM jobs/);
});

test("AC-OPS27: parada en orden inverso, sin tocar jobs y con verificación", () => {
  const block = section(runbook, "# Parada", "# Activación de `purge-tick`");
  assert.match(
    block,
    /purge-tick.*→.*fulfillment-tick.*→.*fraud-tick.*→.*pagos-tick.*→.*email-tick/s,
  );
  assert.match(block, /Prohibido.*`UPDATE` manual sobre `jobs`/s);
  assert.match(block, /status = 'processing'/);
  assert.match(block, /status = 'pending'/);
  assert.match(block, /orden de arranque/);
});

test("AC-OPS39: gate destructivo del purge con dry-run, dump y regla dura", () => {
  const block = section(runbook, "# Activación de `purge-tick`");
  assert.match(block, /Dry-run de conteo/);
  assert.match(block, /interval '90 days'/);
  assert.match(block, /revoked_at/);
  assert.match(block, /consumed_at/);
  assert.match(block, /guest_whatsapp/);
  assert.match(block, /pg_dump/);
  assert.match(block, /-t sessions/);
  assert.match(block, /-t user_tokens/);
  assert.match(block, /-t refunds/);
  assert.match(block, /Sin dump no se activa/);
  assert.match(block, /1440/);
});
