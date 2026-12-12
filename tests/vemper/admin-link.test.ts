/**
 * E-2 (enmienda admin-proveedores, `specs/vemper`) — linking variante ↔ plan
 * contra `playnex_test`. Cubre BFLA, allowlist estricta, precio derivado (nunca
 * montos del cliente), rechazo de proveedores que exigen datos por producto y la
 * baja sin precio huérfano.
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
import { linkProviderVariant } from "../../src/features/vemper/application/link-provider-variant.ts";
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

async function seedActors(): Promise<void> {
  if (adminId) return;
  adminId = randomUUID();
  const c = await pool();
  await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`, [
    adminId,
    `link_${adminId.slice(0, 8)}@test.local`,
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

type Fixture = {
  productVariantId: string;
  zonamoviePlanId: string;
  vemperPlanId: string;
};

async function seedFixture(provider: string, externalPriceId: string, cost: string): Promise<string> {
  const c = await pool();
  const result = await c.query<{ id: string }>(
    `INSERT INTO provider_variants (provider, external_price_id, cost, is_active)
     VALUES ($1, $2, $3::numeric, true) RETURNING id`,
    [provider, externalPriceId, cost],
  );
  return result.rows[0].id;
}

async function seedProductVariant(): Promise<string> {
  const c = await pool();
  const product = await c.query<{ id: string }>(
    `INSERT INTO products (title, slug, status) VALUES ($1, $2, 'active') RETURNING id`,
    [`P link ${randomUUID().slice(0, 8)}`, `p-link-${randomUUID().slice(0, 8)}`],
  );
  const variant = await c.query<{ id: string }>(
    `INSERT INTO product_variants
       (product_id, name, fulfillment_type, price_mode, list_price, is_enabled)
     VALUES ($1, 'v', 'manual_chat', 'fixed', 55, true) RETURNING id`,
    [product.rows[0].id],
  );
  return variant.rows[0].id;
}

async function seed(fixture: Partial<Fixture> = {}): Promise<Fixture> {
  await seedActors();
  return {
    productVariantId: fixture.productVariantId ?? (await seedProductVariant()),
    zonamoviePlanId:
      fixture.zonamoviePlanId ?? (await seedFixture("zonamovie", `plan-${randomUUID()}`, "1.2500")),
    vemperPlanId: fixture.vemperPlanId ?? (await seedFixture("vemper", `vp-${randomUUID()}`, "2.0000")),
  };
}

async function cleanup(fixture: Fixture): Promise<void> {
  const c = await pool();
  await c.query(`DELETE FROM product_variants WHERE id = $1`, [fixture.productVariantId]);
  await c.query(`DELETE FROM provider_variants WHERE id = ANY($1::uuid[])`, [
    [fixture.zonamoviePlanId, fixture.vemperPlanId],
  ]);
  await c.query(`DELETE FROM products WHERE slug LIKE 'p-link-%'`);
}

async function readVariant(id: string) {
  const c = await pool();
  const result = await c.query<{
    fulfillment_type: string;
    provider_variant_id: string | null;
    price_mode: string;
    list_price: string;
    cost_amount: string | null;
    cost_currency: string | null;
    is_enabled: boolean;
    input_schema: unknown;
  }>(
    `SELECT fulfillment_type, provider_variant_id, price_mode, list_price::text,
            cost_amount::text, cost_currency, is_enabled, input_schema
       FROM product_variants WHERE id = $1`,
    [id],
  );
  return result.rows[0];
}

test("sin sesión → UNAUTHENTICATED; customer → FORBIDDEN sin escribir", { skip: !hasDb }, async () => {
  const fixture = await seed();
  try {
    const missing = await linkProviderVariant(await deps(null), {
      productVariantId: fixture.productVariantId,
      providerVariantId: fixture.zonamoviePlanId,
      fulfillmentType: "provider_topup",
    });
    assert.equal(missing.ok, false);
    assert.equal(!missing.ok && missing.error.code, "UNAUTHENTICATED");

    const denied = await linkProviderVariant(await deps({ userId: randomUUID(), role: "customer" }), {
      productVariantId: fixture.productVariantId,
      providerVariantId: fixture.zonamoviePlanId,
      fulfillmentType: "provider_topup",
    });
    assert.equal(denied.ok, false);
    assert.equal(!denied.ok && denied.error.code, "FORBIDDEN");

    const row = await readVariant(fixture.productVariantId);
    assert.equal(row.fulfillment_type, "manual_chat");
    assert.equal(row.provider_variant_id, null);
  } finally {
    await cleanup(fixture);
  }
});

test("alta en ZonaMovie: commission, list_price 0, costo del espejo y audit", { skip: !hasDb }, async () => {
  const fixture = await seed();
  try {
    const result = await linkProviderVariant(await deps({ userId: adminId, role: "admin" }), {
      productVariantId: fixture.productVariantId,
      providerVariantId: fixture.zonamoviePlanId,
      fulfillmentType: "provider_topup",
      margins: { clientBob: 12.5, clientUsd: 10 },
    });
    assert.equal(result.ok, true);

    const row = await readVariant(fixture.productVariantId);
    assert.equal(row.fulfillment_type, "provider_topup");
    assert.equal(row.provider_variant_id, fixture.zonamoviePlanId);
    assert.equal(row.price_mode, "commission");
    // El monto nunca se escribe: el precio se deriva del costo + márgenes.
    assert.equal(row.list_price, "0.00");
    assert.equal(row.cost_amount, "1.2500");
    assert.equal(row.cost_currency, "USD");
    // Nace deshabilitada salvo que el admin la encienda (INV-8).
    assert.equal(row.is_enabled, false);
    assert.deepEqual(row.input_schema, []);
    // El schema ya no pide turno: linking y catálogo no compiten.
    assert.equal((await readVariant(fixture.productVariantId)).fulfillment_type, "provider_topup");

    const c = await pool();
    const audit = await c.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM audit_log
        WHERE action = 'variant.provider_link' AND entity_id = $1`,
      [fixture.productVariantId],
    );
    assert.equal(audit.rows[0].count, "1");
  } finally {
    await cleanup(fixture);
  }
});

test("rechazos de política: proveedor sin linking, own_stock y montos del cliente", { skip: !hasDb }, async () => {
  const fixture = await seed();
  try {
    const admin = await deps({ userId: adminId, role: "admin" });

    // Vemper pide datos por producto (NV-4): el linking está bloqueado.
    const vemper = await linkProviderVariant(admin, {
      productVariantId: fixture.productVariantId,
      providerVariantId: fixture.vemperPlanId,
      fulfillmentType: "provider_code",
    });
    assert.equal(vemper.ok, false);
    assert.equal(!vemper.ok && vemper.error.code, "VARIANT_POLICY_VIOLATION");

    const ownStock = await linkProviderVariant(admin, {
      productVariantId: fixture.productVariantId,
      providerVariantId: fixture.zonamoviePlanId,
      fulfillmentType: "own_stock",
    });
    assert.equal(ownStock.ok, false);
    assert.equal(!ownStock.ok && ownStock.error.code, "VALIDATION_FAILED");

    // Un monto enviado por el cliente no pasa la allowlist estricta.
    const amount = await linkProviderVariant(admin, {
      productVariantId: fixture.productVariantId,
      providerVariantId: fixture.zonamoviePlanId,
      fulfillmentType: "provider_code",
      price: 10,
    });
    assert.equal(amount.ok, false);
    assert.equal(!amount.ok && amount.error.code, "VALIDATION_FAILED");

    const row = await readVariant(fixture.productVariantId);
    assert.equal(row.fulfillment_type, "manual_chat");
    assert.equal(row.list_price, "55.00", "ningún rechazo escribe nada");
  } finally {
    await cleanup(fixture);
  }
});

test("baja: vuelve a manual_chat sin costo ni precio huérfano", { skip: !hasDb }, async () => {
  const fixture = await seed();
  try {
    const admin = await deps({ userId: adminId, role: "admin" });
    const linked = await linkProviderVariant(admin, {
      productVariantId: fixture.productVariantId,
      providerVariantId: fixture.zonamoviePlanId,
      fulfillmentType: "provider_code",
      isEnabled: true,
    });
    assert.equal(linked.ok, true);

    const unlinked = await linkProviderVariant(admin, {
      productVariantId: fixture.productVariantId,
      providerVariantId: null,
    });
    assert.equal(unlinked.ok, true);

    const row = await readVariant(fixture.productVariantId);
    assert.equal(row.fulfillment_type, "manual_chat");
    assert.equal(row.provider_variant_id, null);
    assert.equal(row.price_mode, "fixed");
    assert.equal(row.cost_amount, null);
    assert.equal(row.cost_currency, null);
    assert.equal(row.is_enabled, false);
  } finally {
    await cleanup(fixture);
  }
});
