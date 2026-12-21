/**
 * U14 — una línea `tick.finished`/`tick.failed` por corrida (AC-OPS22).
 * Spy de consola sobre las 8 rutas reales + unit del helper: `finish`/`fail`
 * son idempotentes, `counters` no lleva objetos anidados y no hay PII.
 */
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { after, before, test } from "node:test";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { TICK_REGISTRY } from "../../src/lib/ops/tick-registry.ts";
import { __endPoolForTests } from "../../src/lib/db/pool.ts";
import { startTickRun } from "../../src/lib/ops/tick-run-log.ts";

process.env.PLAYNEX_DB_HARNESS = "1";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const hasDb = isHappyPathAvailable();
const SECRET = "obs-secreto";

type Handler = (req: Request) => Promise<Response>;
type LoggedLine = Record<string, unknown>;

const routes = await Promise.all(
  TICK_REGISTRY.map(async (tick) => {
    const file = join(root, "src/app", tick.route, "route.ts");
    const mod = (await import(pathToFileURL(file).href)) as { POST: Handler };
    return { id: tick.id, route: tick.route, post: mod.POST };
  }),
);

let captured: string[] = [];
const original = { log: console.log, warn: console.warn, error: console.error };

function installSpy(): void {
  captured = [];
  const push = (...args: unknown[]) => {
    captured.push(args.map((arg) => String(arg)).join(" "));
  };
  console.log = push as typeof console.log;
  console.warn = push as typeof console.warn;
  console.error = push as typeof console.error;
}

function restoreSpy(): void {
  console.log = original.log;
  console.warn = original.warn;
  console.error = original.error;
}

function tickLines(tick: string): LoggedLine[] {
  const lines: LoggedLine[] = [];
  for (const raw of captured) {
    try {
      const parsed = JSON.parse(raw) as LoggedLine;
      if (parsed.tick === tick && /^tick\.(finished|failed)$/.test(String(parsed.event))) {
        lines.push(parsed);
      }
    } catch {
      /* log no-JSON: no es una línea de tick */
    }
  }
  return lines;
}

before(() => {
  if (!hasDb) return;
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  process.env.DATABASE_URL = url;
  process.env.CRON_SECRET = SECRET;
});

after(async () => {
  restoreSpy();
  delete process.env.DATABASE_URL;
  delete process.env.CRON_SECRET;
  delete process.env.PLAYNEX_DB_HARNESS;
  await __endPoolForTests();
});

function req(route: string): Request {
  return new Request(`http://localhost${route}`, {
    method: "POST",
    headers: { authorization: `Bearer ${SECRET}` },
  });
}

test("AC-OPS22: cada uno de los 8 handlers emite exactamente una línea tick.*", { skip: !hasDb }, async () => {
  assert.equal(routes.length, 8);
  for (const r of routes) {
    installSpy();
    let res: Response;
    try {
      res = await r.post(req(r.route));
    } finally {
      restoreSpy();
    }
    assert.equal(res.status, 200, `${r.id} status`);
    const lines = tickLines(r.id);
    assert.equal(lines.length, 1, `${r.id}: ${JSON.stringify(captured)}`);
    const line = lines[0];
    assert.equal(line.event, "tick.finished", r.id);
    assert.equal(line.ok, true, r.id);
    assert.equal(typeof line.durationMs, "number", r.id);
    assert.equal(typeof line.correlationId, "string", r.id);
    assert.ok(String(line.correlationId).length > 0, r.id);
    assert.equal(typeof line.counters, "string", r.id);
    assert.doesNotThrow(() => JSON.parse(String(line.counters)), r.id);
    assert.ok(!JSON.stringify(line).includes("@"), `${r.id}: sin PII`);
    assert.ok(!JSON.stringify(line).includes(SECRET), `${r.id}: sin secreto`);
  }
});

test("AC-OPS22: sin auth no hay corrida ⇒ ninguna línea tick.*", { skip: !hasDb }, async () => {
  const r = routes[0];
  installSpy();
  try {
    const res = await r.post(
      new Request(`http://localhost${r.route}`, { method: "POST" }),
    );
    assert.equal(res.status, 401);
  } finally {
    restoreSpy();
  }
  assert.equal(tickLines(r.id).length, 0);
});

test("helper: finish es idempotente y fail emite tick.failed una sola vez", () => {
  installSpy();
  try {
    let now = 0;
    const run = startTickRun({
      tick: "unit-tick",
      correlationId: "corr-1",
      clock: () => now,
    });
    now = 7;
    run.finish({ claimed: 2, nested: { sent: 3 }, label: "ignorado" });
    run.finish({ claimed: 9 });

    const finished = tickLines("unit-tick");
    assert.equal(finished.length, 1);
    assert.equal(finished[0].durationMs, 7);
    assert.deepEqual(JSON.parse(String(finished[0].counters)), {
      claimed: 2,
      "nested.sent": 3,
    });

    const failing = startTickRun({ tick: "unit-fail", correlationId: "corr-2" });
    failing.fail(new Error("boom"));
    failing.fail(new Error("otra vez"));
    const failed = tickLines("unit-fail");
    assert.equal(failed.length, 1);
    assert.equal(failed[0].event, "tick.failed");
    assert.equal(failed[0].ok, false);
    assert.match(String(failed[0].error), /boom/);
  } finally {
    restoreSpy();
  }
});
