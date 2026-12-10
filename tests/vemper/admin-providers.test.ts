/**
 * U4.10 — superficie `/admin/proveedores` con BD real (`playnex_test`).
 * Authz 401/403, allowlist estricta, escritura + audit en la misma TX y lectura
 * sin inventar: sin `provider_accounts` la lista viene vacía.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import {
  getAdminProviders,
  updateProviderAccount,
} from "../../src/features/vemper/application/admin-providers.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

const hasDb = isHappyPathAvailable();
let sharedPool: Pool | null = null;

async function pool(): Promise<Pool> {
  if (!sharedPool) {
    const url = resolveTestDatabaseUrl();
    assert.ok(url);
    ensureSchemaOnce(url);
    sharedPool = await openHarnessPool(url);
  }
  return sharedPool;
}

after(async () => {
  if (sharedPool) await sharedPool.end();
});

let adminId = "";
let customerId = "";

/** `audit_log.actor_user_id` tiene FK a `users`: ambos roles se siembran reales. */
async function seedActors(): Promise<void> {
  if (adminId) return;
  adminId = randomUUID();
  customerId = randomUUID();
  const c = await pool();
  await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`, [
    adminId,
    `adm_${adminId.slice(0, 8)}@test.local`,
  ]);
  await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'customer')`, [
    customerId,
    `cus_${customerId.slice(0, 8)}@test.local`,
  ]);
}

async function deps(session: SessionDTO | null): Promise<AdminDeps> {
  return {
    getSession: async () => session,
    getIp: async () => "127.0.0.1",
    pool: await pool(),
    invalidate: () => undefined,
    securitySink: () => undefined,
  };
}

async function seedProvider(): Promise<string> {
  const provider = `adv_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
  await (await pool()).query(
    `INSERT INTO provider_accounts
       (provider, display_name, enabled, cost_currency, credits_usd_rate,
        balance_amount, low_balance_threshold, has_webhooks, idempotency_window_seconds)
     VALUES ($1, 'Proveedor Test', false, 'CREDITS', '0.01', 100, 10, false, 600)`,
    [provider],
  );
  return provider;
}

async function cleanup(provider: string): Promise<void> {
  const c = await pool();
  await c.query(`DELETE FROM provider_sync_runs WHERE provider = $1`, [provider]);
  await c.query(`DELETE FROM provider_variants WHERE provider = $1`, [provider]);
  await c.query(`DELETE FROM provider_accounts WHERE provider = $1`, [provider]);
}

test("sin sesión → UNAUTHENTICATED; customer → FORBIDDEN", { skip: !hasDb }, async () => {
  const provider = await seedProvider();
  try {
    await seedActors();
    const missing = await updateProviderAccount(await deps(null), { provider, enabled: true });
    assert.equal(missing.ok, false);
    assert.equal(!missing.ok && missing.error.code, "UNAUTHENTICATED");

    const denied = await updateProviderAccount(await deps({ userId: customerId, role: "customer" }), { provider, enabled: true });
    assert.equal(denied.ok, false);
    assert.equal(!denied.ok && denied.error.code, "FORBIDDEN");

    const row = await (await pool()).query<{ enabled: boolean }>(
      `SELECT enabled FROM provider_accounts WHERE provider = $1`,
      [provider],
    );
    assert.equal(row.rows[0].enabled, false, "un no-admin no cambia nada");
  } finally {
    await cleanup(provider);
  }
});

test("campo fuera de la allowlist → VALIDATION_FAILED", { skip: !hasDb }, async () => {
  const provider = await seedProvider();
  try {
    const result = await updateProviderAccount(await deps({ userId: adminId, role: "admin" }), {
      provider,
      enabled: true,
      balanceAmount: "999999",
    });
    assert.equal(result.ok, false);
    assert.equal(!result.ok && result.error.code, "VALIDATION_FAILED");
  } finally {
    await cleanup(provider);
  }
});

test("admin actualiza umbral y queda auditado en la misma TX", { skip: !hasDb }, async () => {
  const provider = await seedProvider();
  try {
    const result = await updateProviderAccount(await deps({ userId: adminId, role: "admin" }), {
      provider,
      lowBalanceThreshold: "25.5000",
    });
    assert.equal(result.ok, true);

    const row = await (await pool()).query<{ low_balance_threshold: string }>(
      `SELECT low_balance_threshold FROM provider_accounts WHERE provider = $1`,
      [provider],
    );
    assert.equal(row.rows[0].low_balance_threshold, "25.5000");

    const audit = await (await pool()).query<{ action: string; after: unknown }>(
      `SELECT action, after FROM audit_log
       WHERE action = 'provider.settings.update' AND entity_id = $1`,
      [provider],
    );
    assert.equal(audit.rowCount, 1);
  } finally {
    await cleanup(provider);
  }
});

test("proveedor inexistente → PROVIDER_ACCOUNT_NOT_FOUND", { skip: !hasDb }, async () => {
  await seedActors();
  const result = await updateProviderAccount(await deps({ userId: adminId, role: "admin" }), {
    provider: "no_existe",
    enabled: true,
  });
  assert.equal(result.ok, false);
  assert.equal(!result.ok && result.error.code, "PROVIDER_ACCOUNT_NOT_FOUND");
});

test("la lectura no expone variantes de otro proveedor", { skip: !hasDb }, async () => {
  const provider = await seedProvider();
  const other = await seedProvider();
  try {
    for (const [owner, externalId] of [
      [provider, "mio"],
      [other, "ajeno"],
    ]) {
      await (await pool()).query(
        `INSERT INTO provider_variants (provider, external_price_id, cost, is_active)
         VALUES ($1, $2, 1, true)`,
        [owner, externalId],
      );
    }
    const view = await getAdminProviders(await deps({ userId: adminId, role: "admin" }));
    assert.equal(view.ok, true);
    if (!view.ok) return;
    const ids = (view.data.variants[provider] ?? []).map((v) => v.externalPriceId);
    assert.deepEqual(ids, ["mio"]);
    const account = view.data.accounts.find((a) => a.provider === provider);
    assert.equal(account?.variantsTotal, 1);
  } finally {
    await cleanup(provider);
    await cleanup(other);
  }
});
