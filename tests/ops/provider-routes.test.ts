/**
 * U22 — rutas de proveedores: gate único, 500 tipado y `?provider=`
 * (AC-OPS42, 45). Sin red: sin `ZONAMOVIE_*` en el entorno el cliente falla
 * cerrado antes de cualquier request.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { POST as syncPost } from "../../src/app/api/internal/jobs/provider-sync/route.ts";
import { POST as tickPost } from "../../src/app/api/internal/jobs/provider-tick/route.ts";
import { readProviderParam } from "../../src/lib/ops/provider-param.ts";
import { __endPoolForTests } from "../../src/lib/db/pool.ts";

process.env.PLAYNEX_DB_HARNESS = "1";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const hasDb = isHappyPathAvailable();

let pool: Pool | null = null;

before(async () => {
  if (!hasDb) return;
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  process.env.DATABASE_URL = url;
  process.env.CRON_SECRET = "super-secret";
  pool = await openHarnessPool(url);
});

after(async () => {
  if (pool) await pool.end();
  delete process.env.DATABASE_URL;
  delete process.env.CRON_SECRET;
  delete process.env.CRON_SECRET_PREVIOUS;
  delete process.env.PLAYNEX_DB_HARNESS;
  await __endPoolForTests();
});

function request(path: string, query = "", authorization?: string): Request {
  return new Request(`http://localhost${path}${query}`, {
    method: "POST",
    headers: authorization ? { authorization } : {},
  });
}

test("AC-OPS14/42: sin timingSafeEqual ni copy de auth en src/app/api", () => {
  for (const route of [
    "src/app/api/internal/jobs/provider-sync/route.ts",
    "src/app/api/internal/jobs/provider-tick/route.ts",
  ]) {
    const source = readFileSync(join(root, route), "utf8");
    assert.doesNotMatch(source, /timingSafeEqual/, route);
    assert.doesNotMatch(source, /function secretsEqual/, route);
    assert.match(source, /requireCronBearer\(req, INSTANCE\)/, route);
    assert.match(source, /maxDuration = 30/, route);
  }
});

test("AC-OPS45: ?provider= ausente ⇒ default; válido ⇒ explícito; formato inválido ⇒ no ok", () => {
  assert.deepEqual(readProviderParam("http://x/api"), {
    ok: true,
    provider: "zonamovie",
    explicit: false,
  });
  assert.deepEqual(readProviderParam("http://x/api?provider=centralone"), {
    ok: true,
    provider: "centralone",
    explicit: true,
  });
  assert.deepEqual(readProviderParam("http://x/api?provider=hexz"), {
    ok: true,
    provider: "hexz",
    explicit: true,
  });
  for (const bad of ["", "CentralOne", "a", "-x", "con espacio", "ñandu"]) {
    assert.deepEqual(readProviderParam(`http://x/api?provider=${encodeURIComponent(bad)}`), {
      ok: false,
    }, bad);
  }
});

test("AC-OPS42: sin Bearer ⇒ 401 en ambas; sin CRON_SECRET ⇒ 503 en ambas", async () => {
  process.env.CRON_SECRET = "super-secret";
  for (const [path, post] of [
    ["/api/internal/jobs/provider-sync", syncPost],
    ["/api/internal/jobs/provider-tick", tickPost],
  ] as const) {
    const denied = await post(request(path));
    assert.equal(denied.status, 401, path);
    assert.equal((await denied.json()).code, "INTERNAL_TICK_UNAUTHORIZED", path);
  }

  delete process.env.CRON_SECRET;
  for (const [path, post] of [
    ["/api/internal/jobs/provider-sync", syncPost],
    ["/api/internal/jobs/provider-tick", tickPost],
  ] as const) {
    const missing = await post(request(path, "", "Bearer super-secret"));
    assert.equal(missing.status, 503, path);
    assert.equal((await missing.json()).code, "INTERNAL_TICK_NOT_CONFIGURED", path);
  }
  process.env.CRON_SECRET = "super-secret";
});

test("AC-OPS45: formato inválido ⇒ 422 sin ejecutar trabajo", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const before = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM provider_requests`);
  for (const [path, post] of [
    ["/api/internal/jobs/provider-sync", syncPost],
    ["/api/internal/jobs/provider-tick", tickPost],
  ] as const) {
    const res = await post(request(path, "?provider=Bad_Name", "Bearer super-secret"));
    assert.equal(res.status, 422);
    const body = await res.json();
    assert.equal(body.code, "VALIDATION_FAILED");
  }
  const after = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM provider_requests`);
  assert.equal(after.rows[0].n, before.rows[0].n);
});

test("AC-OPS45: proveedor con formato válido pero no habilitado ⇒ 422", { skip: !hasDb }, async () => {
  for (const [path, post] of [
    ["/api/internal/jobs/provider-sync", syncPost],
    ["/api/internal/jobs/provider-tick", tickPost],
  ] as const) {
    const res = await post(
      request(path, "?provider=no_existe_ops", "Bearer super-secret"),
    );
    assert.equal(res.status, 422);
    assert.equal((await res.json()).code, "VALIDATION_FAILED");
  }
});

test("AC-OPS45: default sin cuenta ⇒ 200 { data: SyncResult } con provider zonamovie", { skip: !hasDb }, async () => {
  const res = await syncPost(request("/api/internal/jobs/provider-sync", "", "Bearer super-secret"));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok("data" in body);
  assert.equal(body.data.provider, "zonamovie");
  assert.equal(body.data.status, "skipped");
  assert.equal(body.data.reason, "not_configured");
});

test("S2/S5: cuenta Central One sin CENTRALONE_* ⇒ 200 failed controlado (no 500)", { skip: !hasDb }, async () => {
  assert.ok(pool);
  const provider = "centralone";
  // Sin credenciales del proveedor en el entorno: el cliente despachado por
  // `provider` falla cerrado con `config` y el sync termina `failed` sin 500.
  const saved = {
    CENTRALONE_API_KEY: process.env.CENTRALONE_API_KEY,
    CENTRALONE_API_BASE_URL: process.env.CENTRALONE_API_BASE_URL,
  };
  delete process.env.CENTRALONE_API_KEY;
  delete process.env.CENTRALONE_API_BASE_URL;
  await pool.query(`DELETE FROM provider_sync_runs WHERE provider = $1`, [provider]);
  await pool.query(`DELETE FROM provider_accounts WHERE provider = $1`, [provider]);
  await pool.query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, has_webhooks)
     VALUES ($1, 'Central One Ops', true, 'USD', false)`,
    [provider],
  );
  try {
    const res = await syncPost(
      request("/api/internal/jobs/provider-sync", `?provider=${provider}`, "Bearer super-secret"),
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok("data" in body);
    assert.equal(body.data.provider, provider);
    assert.equal(body.data.status, "failed");
  } finally {
    await pool.query(`DELETE FROM provider_sync_runs WHERE provider = $1`, [provider]);
    await pool.query(`DELETE FROM provider_accounts WHERE provider = $1`, [provider]);
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
