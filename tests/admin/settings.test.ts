/**
 * CFG — contacto/umbral (AC-CFG-2/4/6, AC-SEC-1/2/3): application real con PG
 * (`playnex_admin_wire_test`) y sesión fake. Cada test corre en una TX con ROLLBACK.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import {
  getConfigOverview,
  updateDefaultCurrency,
  updateLowStockThreshold,
  updateSupportContact,
} from "../../src/features/admin/application/config.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { getSupportContact } from "../../src/features/entrega/data/settings.ts";
import { ERROR_HTTP_STATUS } from "../../src/lib/errors/codes.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

const available = isHappyPathAvailable();
let sharedPool: Pool | null = null;

async function testPool(): Promise<Pool> {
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

/** `pool` con BEGIN/COMMIT/ROLLBACK → savepoints dentro de la TX del test. */
function savepointPool(c: PoolClient): AdminDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT cfg");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT cfg");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT cfg");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as unknown as AdminDeps["pool"];
}

function depsFor(client: PoolClient, session: SessionDTO | null): AdminDeps {
  return {
    getSession: async () => session,
    getIp: async () => null,
    pool: savepointPool(client),
    invalidate: () => {},
    securitySink: () => {},
  };
}

async function seedAdmin(c: PoolClient): Promise<SessionDTO> {
  const userId = randomUUID();
  await c.query(
    `INSERT INTO users (id, email, password_hash, role)
     VALUES ($1, $2, 'x', 'admin')`,
    [userId, `admin-${userId}@test.local`],
  );
  return { userId, role: "admin" };
}

async function lowStock(c: PoolClient): Promise<number> {
  const r = await c.query<{ low_stock_threshold: number }>(
    `SELECT low_stock_threshold FROM store_settings WHERE id = true`,
  );
  return r.rows[0].low_stock_threshold;
}

test("umbral fuera de rango ⇒ SETTINGS_INVALID 422 y sin cambio", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const admin = await seedAdmin(client);
    const deps = depsFor(client, admin);
    const before = await lowStock(client);

    for (const value of [-1, 100_001]) {
      const result = await updateLowStockThreshold(deps, { value });
      assert.ok(!result.ok);
      assert.equal(result.error.code, "SETTINGS_INVALID");
      assert.equal(ERROR_HTTP_STATUS.SETTINGS_INVALID, 422);
    }
    assert.equal(await lowStock(client), before);
  });
});

test("WhatsApp y email inválidos ⇒ SETTINGS_INVALID 422", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const deps = depsFor(client, await seedAdmin(client));

    for (const raw of [
      { supportWhatsapp: "70000000" },
      { supportWhatsapp: "+591 70000000" },
    ]) {
      const result = await updateSupportContact(deps, raw);
      assert.ok(!result.ok);
      assert.equal(result.error.code, "SETTINGS_INVALID");
    }

    const badEmail = await updateSupportContact(deps, { supportEmail: "sin-arroba" });
    assert.ok(!badEmail.ok);
    assert.equal(badEmail.error.code, "SETTINGS_INVALID");
    assert.deepEqual(await getSupportContact(client), { email: null, whatsapp: null });
  });
});

test("persiste, `getSupportContact` de Entrega lee el mismo valor y NULL limpia", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const deps = depsFor(client, await seedAdmin(client));

    const set = await updateSupportContact(deps, {
      supportEmail: "soporte@playnex.test",
      supportWhatsapp: "+59170000000",
    });
    assert.ok(set.ok);
    assert.deepEqual(set.data, {
      supportEmail: "soporte@playnex.test",
      supportWhatsapp: "+59170000000",
    });
    assert.deepEqual(await getSupportContact(client), {
      email: "soporte@playnex.test",
      whatsapp: "+59170000000",
    });

    const cleared = await updateSupportContact(deps, {
      supportEmail: null,
      supportWhatsapp: "",
    });
    assert.ok(cleared.ok);
    assert.deepEqual(cleared.data, { supportEmail: null, supportWhatsapp: null });
    assert.deepEqual(await getSupportContact(client), { email: null, whatsapp: null });
  });
});

test("audit acotado al campo y sin email/teléfono", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const admin = await seedAdmin(client);
    const result = await updateSupportContact(depsFor(client, admin), {
      supportEmail: "soporte@playnex.test",
      supportWhatsapp: "+59170000000",
    });
    assert.ok(result.ok);

    const audit = await client.query<{ before: unknown; after: unknown }>(
      `SELECT before, after FROM audit_log
        WHERE action = 'settings.update' AND actor_user_id = $1
        ORDER BY id DESC LIMIT 1`,
      [admin.userId],
    );
    assert.deepEqual(audit.rows[0].before, {
      supportEmailSet: false,
      supportWhatsappSet: false,
    });
    assert.deepEqual(audit.rows[0].after, {
      supportEmailSet: true,
      supportWhatsappSet: true,
    });
    const serialized = JSON.stringify(audit.rows[0]);
    assert.ok(!serialized.includes("soporte@playnex.test"));
    assert.ok(!serialized.includes("+59170000000"));
  });
});

test("sin sesión ⇒ UNAUTHENTICATED; customer ⇒ FORBIDDEN", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const anon = await updateLowStockThreshold(depsFor(client, null), { value: 4 });
    assert.ok(!anon.ok);
    assert.equal(anon.error.code, "UNAUTHENTICATED");

    const customer = await updateLowStockThreshold(
      depsFor(client, { userId: randomUUID(), role: "customer" }),
      { value: 4 },
    );
    assert.ok(!customer.ok);
    assert.equal(customer.error.code, "FORBIDDEN");
  });
});

test("campos extra ⇒ VALIDATION_FAILED (allowlist)", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const deps = depsFor(client, await seedAdmin(client));
    const extra = await updateSupportContact(deps, {
      supportEmail: "soporte@playnex.test",
      updated_by: randomUUID(),
    });
    assert.ok(!extra.ok);
    assert.equal(extra.error.code, "VALIDATION_FAILED");
  });
});

test("getConfigOverview expone valores actuales y coherencia de FX", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const result = await getConfigOverview(depsFor(client, await seedAdmin(client)));
    assert.ok(result.ok);
    assert.equal(typeof result.data.lowStockThreshold, "number");
    assert.equal(typeof result.data.priceRoundingStep, "string");
    assert.equal(result.data.fxMissing, result.data.fx === null);
    // AC-MR-43: el default guardado y las monedas cobrables salen del servidor.
    assert.ok(result.data.defaultCurrency === "BOB" || result.data.defaultCurrency === "USD");
    assert.ok(Array.isArray(result.data.sellableCurrencies));
  });
});

test("AC-MR-43: el Admin cambia la moneda por defecto y el audit guarda before/after", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const admin = await seedAdmin(client);
    const deps = depsFor(client, admin);

    const before = await client.query<{ default_currency: string }>(
      `SELECT default_currency FROM store_settings WHERE id = true`,
    );
    assert.equal(before.rows[0].default_currency, "BOB");

    const result = await updateDefaultCurrency(deps, { defaultCurrency: "USD" });
    assert.ok(result.ok);
    assert.deepEqual(result.data, { defaultCurrency: "USD" });

    const after = await client.query<{ default_currency: string }>(
      `SELECT default_currency FROM store_settings WHERE id = true`,
    );
    assert.equal(after.rows[0].default_currency, "USD");

    const audit = await client.query<{ before: unknown; after: unknown }>(
      `SELECT before, after FROM audit_log
        WHERE action = 'settings.update' AND actor_user_id = $1
        ORDER BY id DESC LIMIT 1`,
      [admin.userId],
    );
    assert.deepEqual(audit.rows[0].before, { defaultCurrency: "BOB" });
    assert.deepEqual(audit.rows[0].after, { defaultCurrency: "USD" });
  });
});

test("AC-MR-43: moneda soportada, valor inválido y campo extra", { skip: !available }, async () => {
  await withTestTransaction(await testPool(), async (client) => {
    const deps = depsFor(client, await seedAdmin(client));

    const invalid = await updateDefaultCurrency(deps, { defaultCurrency: "ARS" });
    assert.ok(!invalid.ok);
    assert.equal(invalid.error.code, "SETTINGS_INVALID");

    const extra = await updateDefaultCurrency(deps, {
      defaultCurrency: "USD",
      updated_by: randomUUID(),
    });
    assert.ok(!extra.ok);
    assert.equal(extra.error.code, "VALIDATION_FAILED");

    const stillBob = await client.query<{ default_currency: string }>(
      `SELECT default_currency FROM store_settings WHERE id = true`,
    );
    assert.equal(stillBob.rows[0].default_currency, "BOB");
  });
});
