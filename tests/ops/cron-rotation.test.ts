/**
 * U9 — rotación end-to-end contra las 7 rutas (AC-OPS15, 16, 31).
 * El scheduler se simula llamando al handler con `Request` reales; el set de
 * rutas sale del registro (sin lista paralela).
 *
 * Nota: tasks.md U9 dice "solo previo ⇒ 401"; la spec (AC-OPS15e) exige 503
 * `INTERNAL_TICK_NOT_CONFIGURED` cuando falta `CRON_SECRET` aunque venga token,
 * y el design §3.2 lo fija. Se prueba lo que manda la spec sellada.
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

process.env.PLAYNEX_DB_HARNESS = "1";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const hasDb = isHappyPathAvailable();
const PRIMARY = "rotacion-nueva";
const PREVIOUS = "rotacion-vieja";

type Handler = (req: Request) => Promise<Response>;

const routes = await Promise.all(
  TICK_REGISTRY.map(async (tick) => {
    const file = join(root, "src/app", tick.route, "route.ts");
    const mod = (await import(pathToFileURL(file).href)) as { POST: Handler };
    return { id: tick.id, route: tick.route, post: mod.POST };
  }),
);

before(() => {
  if (!hasDb) return;
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  process.env.DATABASE_URL = url;
  process.env.CRON_SECRET = PRIMARY;
  process.env.CRON_SECRET_PREVIOUS = PREVIOUS;
});

after(async () => {
  delete process.env.DATABASE_URL;
  delete process.env.CRON_SECRET;
  delete process.env.CRON_SECRET_PREVIOUS;
  delete process.env.PLAYNEX_DB_HARNESS;
  await __endPoolForTests();
});

function req(route: string, authorization?: string): Request {
  return new Request(`http://localhost${route}`, {
    method: "POST",
    headers: authorization ? { authorization } : {},
  });
}

test("AC-OPS12/31: el registro cubre las 7 rutas con handler POST", () => {
  assert.equal(routes.length, 7);
  for (const r of routes) assert.equal(typeof r.post, "function", r.id);
});

test("AC-OPS15b/31: primario + previo ⇒ 200 en las 8 (rotación sin downtime)", { skip: !hasDb }, async () => {
  for (const r of routes) {
    const res = await r.post(req(r.route, `Bearer ${PRIMARY}`));
    assert.equal(res.status, 200, `${r.id} primario`);
    const body = await res.json();
    assert.ok("data" in body || "skipped" in body, `${r.id}: ${JSON.stringify(body)}`);

    const legacy = await r.post(req(r.route, `Bearer ${PREVIOUS}`));
    assert.equal(legacy.status, 200, `${r.id} previo`);
  }
});

test("AC-OPS15: token incorrecto ⇒ 401 INTERNAL_TICK_UNAUTHORIZED en las 8", async () => {
  for (const r of routes) {
    const res = await r.post(req(r.route, "Bearer no-es-el-secreto"));
    assert.equal(res.status, 401, r.id);
    assert.equal((await res.json()).code, "INTERNAL_TICK_UNAUTHORIZED", r.id);
  }
});

test("AC-OPS15e/31: sin CRON_SECRET ⇒ 503 en las 8 (aunque haya previo)", async () => {
  delete process.env.CRON_SECRET;
  try {
    for (const r of routes) {
      for (const token of [PRIMARY, PREVIOUS]) {
        const res = await r.post(req(r.route, `Bearer ${token}`));
        assert.equal(res.status, 503, `${r.id} ${token}`);
        assert.equal((await res.json()).code, "INTERNAL_TICK_NOT_CONFIGURED", r.id);
      }
    }
  } finally {
    process.env.CRON_SECRET = PRIMARY;
  }
});

test("AC-OPS15: sin header ⇒ 401 en las 8", async () => {
  for (const r of routes) {
    const res = await r.post(req(r.route));
    assert.equal(res.status, 401, r.id);
  }
});
