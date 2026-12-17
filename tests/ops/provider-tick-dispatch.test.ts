/**
 * S2/S5 — el tick despacha el WorkClient por moneda de la cuenta: una cuenta
 * `USD` (Vemper) usa `vemperWork` cuando no se inyecta `deps.client`. Sin
 * `VEMPER_*` en el entorno la sonda del breaker (`GET /balance`) falla cerrada
 * con `config`, sin red, y el tick reporta `probe_failed`.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { runProviderTick } from "../../src/features/vemper/infra/tick.ts";

const hasDb = isHappyPathAvailable();
const PROVIDER = "vem_tick_dispatch";

let pool: Pool | null = null;

before(async () => {
  if (!hasDb) return;
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  process.env.PLAYNEX_DB_HARNESS = "1";
  pool = await openHarnessPool(url);
  await pool.query(`DELETE FROM provider_accounts WHERE provider = $1`, [PROVIDER]);
});

after(async () => {
  if (pool) {
    await pool.query(`DELETE FROM provider_audit WHERE entity_id = $1`, [PROVIDER]).catch(() => undefined);
    await pool.query(`DELETE FROM provider_accounts WHERE provider = $1`, [PROVIDER]);
    await pool.end();
  }
  delete process.env.PLAYNEX_DB_HARNESS;
});

test("S2: tick sin client inyectado con cuenta USD usa el work client Vemper (probe sin red)", { skip: !hasDb }, async () => {
  assert.ok(pool);
  for (const key of ["VEMPER_API_KEY", "VEMPER_SECRET_KEY", "VEMPER_API_BASE_URL"]) {
    delete process.env[key];
  }
  // Breaker abierto con sonda vencida: el tick entra a `client.probe()`.
  await pool.query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, has_webhooks,
        breaker_consecutive_failures, breaker_failure_threshold,
        breaker_opened_at, breaker_probe_at)
     VALUES ($1, 'Vemper Tick', true, 'USD', false,
            5, 5, now() - interval '2 hours', now() - interval '1 hour')
     ON CONFLICT (provider) DO UPDATE SET
       cost_currency = 'USD',
       breaker_consecutive_failures = 5,
       breaker_failure_threshold = 5,
       breaker_opened_at = now() - interval '2 hours',
       breaker_probe_at = now() - interval '1 hour'`,
    [PROVIDER],
  );

  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    throw new Error("fetch no debe llamarse sin credenciales Vemper");
  }) as typeof fetch;

  try {
    const result = await runProviderTick({
      db: pool,
      provider: PROVIDER,
      correlationId: "corr-tick-dispatch-1",
    });
    assert.equal(result.locked, true);
    assert.equal(result.breaker, "probe_failed");
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
