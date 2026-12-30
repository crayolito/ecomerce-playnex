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
  registerProvider,
  updateProviderAccount,
} from "../../src/features/vemper/application/admin-providers.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { loadMirrorVariants } from "../../src/features/vemper/data/admin-providers.ts";
import { listRecentProviderRequests } from "../../src/features/vemper/data/provider-requests.ts";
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

test("S2: admin actualiza intervalo de sync auditado y rechaza fuera de rango", { skip: !hasDb }, async () => {
  const provider = await seedProvider();
  try {
    await seedActors();
    const admin = await deps({ userId: adminId, role: "admin" });
    const ok = await updateProviderAccount(admin, {
      provider,
      syncIntervalMinutes: 45,
    });
    assert.equal(ok.ok, true);
    if (ok.ok) assert.equal(ok.data.syncIntervalMinutes, 45);
    const row = await (await pool()).query<{ sync_interval_minutes: number }>(
      `SELECT sync_interval_minutes FROM provider_accounts WHERE provider = $1`,
      [provider],
    );
    assert.equal(row.rows[0].sync_interval_minutes, 45);
    const audit = await (await pool()).query<{ action: string }>(
      `SELECT action FROM audit_log
       WHERE action = 'provider.settings.update' AND entity_id = $1`,
      [provider],
    );
    assert.equal(audit.rowCount, 1);

    for (const invalid of [5, 481, 30.5]) {
      const rejected = await updateProviderAccount(admin, {
        provider,
        syncIntervalMinutes: invalid,
      });
      assert.equal(rejected.ok, false);
      if (!rejected.ok) assert.equal(rejected.error.code, "VALIDATION_FAILED");
    }
    const unchanged = await (await pool()).query<{ sync_interval_minutes: number }>(
      `SELECT sync_interval_minutes FROM provider_accounts WHERE provider = $1`,
      [provider],
    );
    assert.equal(unchanged.rows[0].sync_interval_minutes, 45);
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
    // S3 (admin-proveedores-limpio): el diagnóstico salió de la vista admin;
    // el alcance por proveedor se verifica directo en la lectura del espejo.
    const c = await pool();
    const own = await loadMirrorVariants(c, provider, 50);
    const foreign = await loadMirrorVariants(c, other, 50);
    assert.deepEqual(own.map((v) => v.externalPriceId), ["mio"]);
    assert.deepEqual(foreign.map((v) => v.externalPriceId), ["ajeno"]);
    const view = await getAdminProviders(await deps({ userId: adminId, role: "admin" }));
    assert.equal(view.ok, true);
    if (!view.ok) return;
    const account = view.data.accounts.find((a) => a.provider === provider);
    assert.equal(account?.variantsTotal, 1);
    assert.equal("variants" in view.data, false);
  } finally {
    await cleanup(provider);
    await cleanup(other);
  }
});

/** E-1: la tarjeta muestra las últimas llamadas sin cuerpos ni credenciales. */
test("E-1: últimas provider_requests sin payloads ni credenciales en el DTO", { skip: !hasDb }, async () => {
  const provider = await seedProvider();
  const c = await pool();
  try {
    await seedActors();
    for (let i = 0; i < 3; i += 1) {
      await c.query(
        `INSERT INTO provider_requests
           (provider, method, endpoint, status_code, duration_ms, correlation_id, error)
         VALUES ($1, 'POST', '/lines', 500, 12, $2, 'upstream 500')`,
        [provider, `corr-${i}`],
      );
    }

    // S3 (admin-proveedores-limpio): la lectura admin ya no carga diagnósticos;
    // el contrato sin payloads se conserva en la capa de datos.
    const listed = await listRecentProviderRequests(c, provider, 20);
    assert.equal(listed.length, 3);
    assert.deepEqual(Object.keys(listed[0]).sort(), [
      "createdAt",
      "durationMs",
      "endpoint",
      "error",
      "id",
      "method",
      "statusCode",
    ]);
    // AC-E1.1: la tabla ni siquiera guarda cuerpos (no hay columnas de payload),
    // así que el DTO no puede arrastrarlos aunque cambie la UI.
    const columns = await c.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'provider_requests'`,
    );
    const names = columns.rows.map((row) => row.column_name);
    for (const absent of ["request_payload", "response_payload", "headers"]) {
      assert.equal(names.includes(absent), false, absent);
    }
    const serialized = JSON.stringify(listed);
    for (const forbidden of ["username", "password", "m3u", "payload"]) {
      assert.equal(serialized.toLowerCase().includes(forbidden), false, forbidden);
    }
  } finally {
    await c.query(`DELETE FROM provider_requests WHERE provider = $1`, [provider]);
    await cleanup(provider);
  }
});

/** E-3: `visible` sale de `v_variant_availability`, no de una regla en TS. */
test("E-3: visible=false cuando la vista oculta y true cuando publica", { skip: !hasDb }, async () => {
  const provider = await seedProvider();
  const c = await pool();
  try {
    await seedActors();
    const variant = await c.query<{ id: string }>(
      `INSERT INTO provider_variants (provider, external_price_id, cost, is_active, validation_status)
       VALUES ($1, 'plan-e3', 1, true, 'valid') RETURNING id`,
      [provider],
    );
    const providerVariantId = variant.rows[0].id;
    const product = await c.query<{ id: string }>(
      `INSERT INTO products (title, slug, status)
       VALUES ($2, $1, 'active') RETURNING id`,
      [`p-e3-${randomUUID().slice(0, 8)}`, `P E3 ${randomUUID().slice(0, 8)}`],
    );
    // Proveedor `enabled=false`: la vista SIEMPRE lo oculta, sin importar el saldo.
    const linked = await c.query<{ id: string }>(
      `INSERT INTO product_variants
         (product_id, name, fulfillment_type, provider_variant_id, price_mode,
          list_price, is_enabled)
       VALUES ($1, 'v', 'provider_code', $2, 'commission', 0, true) RETURNING id`,
      [product.rows[0].id, providerVariantId],
    );

    // S3 (admin-proveedores-limpio): la vista admin ya no expone el espejo;
    // la semántica de `visible` se verifica en la lectura del espejo.
    const hiddenRows = await loadMirrorVariants(c, provider, 50);
    const hiddenRow = hiddenRows.find((row) => row.externalPriceId === "plan-e3");
    assert.equal(hiddenRow?.linkedVariants, 1);
    assert.equal(hiddenRow?.visible, false);

    await c.query(`UPDATE provider_accounts SET enabled = true WHERE provider = $1`, [provider]);
    const stillHiddenRows = await loadMirrorVariants(c, provider, 50);
    const stillRow = stillHiddenRows.find((row) => row.externalPriceId === "plan-e3");
    // Sin sync `ok` fresco la vista sigue ocultando: la tarjeta no inventa estado.
    assert.equal(stillRow?.visible, false);

    await c.query(
      `INSERT INTO provider_sync_runs (provider, status, started_at, finished_at, items_seen, items_changed)
       VALUES ($1, 'ok', now(), now(), 1, 0)`,
      [provider],
    );
    const publishedRows = await loadMirrorVariants(c, provider, 50);
    const publishedRow = publishedRows.find((row) => row.externalPriceId === "plan-e3");
    assert.equal(publishedRow?.visible, true);

    // Sin variantes vinculadas no hay estado que mostrar (no se inventa un `false`).
    await c.query(`DELETE FROM product_variants WHERE id = $1`, [linked.rows[0].id]);
    const unlinkedRows = await loadMirrorVariants(c, provider, 50);
    const unlinkedRow = unlinkedRows.find((row) => row.externalPriceId === "plan-e3");
    assert.equal(unlinkedRow?.visible, null);
  } finally {
    await c.query(`DELETE FROM provider_sync_runs WHERE provider = $1`, [provider]);
    await c.query(
      `DELETE FROM product_variants WHERE provider_variant_id IN
         (SELECT id FROM provider_variants WHERE provider = $1)`,
      [provider],
    );
    await c.query(`DELETE FROM products WHERE slug LIKE 'p-e3-%'`);
    await cleanup(provider);
  }
});

/** S1: alta de proveedor desde el admin, fail-closed, auditada y con rol. */
test("S1: admin registra proveedor USD/Central One con audit; customer no puede", { skip: !hasDb }, async () => {
  await seedActors();
  const provider = `vem_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
  const c = await pool();
  try {
    const denied = await registerProvider(await deps({ userId: customerId, role: "customer" }), {
      provider,
      displayName: "Central One",
      costCurrency: "USD",
    });
    assert.equal(denied.ok, false);
    assert.equal(!denied.ok && denied.error.code, "FORBIDDEN");

    const created = await registerProvider(await deps({ userId: adminId, role: "admin" }), {
      provider,
      displayName: "Central One",
      costCurrency: "USD",
      hasWebhooks: false,
      idempotencyWindowSeconds: 600,
      syncIntervalMinutes: 30,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.equal(created.data.provider, provider);
    assert.equal(created.data.enabled, false, "nace deshabilitado (fail-closed)");

    const row = await c.query<{
      display_name: string;
      enabled: boolean;
      cost_currency: string;
      balance_amount: string | null;
      low_balance_threshold: string | null;
      idempotency_window_seconds: number | null;
      sync_interval_minutes: number;
    }>(
      `SELECT display_name, enabled, cost_currency, balance_amount, low_balance_threshold,
              idempotency_window_seconds, sync_interval_minutes
       FROM provider_accounts WHERE provider = $1`,
      [provider],
    );
    assert.equal(row.rows[0].display_name, "Central One");
    assert.equal(row.rows[0].enabled, false);
    assert.equal(row.rows[0].cost_currency, "USD");
    assert.equal(row.rows[0].balance_amount, null);
    assert.equal(row.rows[0].low_balance_threshold, null);
    assert.equal(row.rows[0].idempotency_window_seconds, 600);
    assert.equal(row.rows[0].sync_interval_minutes, 30);

    const audit = await c.query<{ id: string }>(
      `SELECT id FROM audit_log WHERE action = 'provider.register' AND entity_id = $1`,
      [provider],
    );
    assert.equal(audit.rowCount, 1);
  } finally {
    await cleanup(provider);
  }
});

/** S1: CREDITS exige tasa; campo fuera de allowlist se rechaza. */
test("S1: registro CREDITS sin tasa o con campo extra ⇒ VALIDATION_FAILED", { skip: !hasDb }, async () => {
  await seedActors();
  const admin = await deps({ userId: adminId, role: "admin" });
  const provider = `zmr_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
  try {
    const noRate = await registerProvider(admin, {
      provider,
      displayName: "ZonaMovie",
      costCurrency: "CREDITS",
    });
    assert.equal(noRate.ok, false);
    assert.equal(!noRate.ok && noRate.error.code, "VALIDATION_FAILED");

    const extra = await registerProvider(admin, {
      provider,
      displayName: "ZonaMovie",
      costCurrency: "CREDITS",
      creditsUsdRate: "0.01",
      balanceAmount: "999",
    });
    assert.equal(extra.ok, false);
    assert.equal(!extra.ok && extra.error.code, "VALIDATION_FAILED");

    const present = await (await pool()).query(
      `SELECT 1 FROM provider_accounts WHERE provider = $1`,
      [provider],
    );
    assert.equal(present.rowCount, 0);
  } finally {
    await cleanup(provider);
  }
});
