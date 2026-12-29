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
import { listLinkableProductVariants } from "../../src/features/vemper/data/provider-link.ts";
import { resolveUnitPrice } from "../../src/features/product-detail/lib/price-resolver.ts";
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
    cb_mode: string;
    cb_amount: string | null;
    cb_margin: string | null;
    cu_mode: string;
    cu_amount: string | null;
    cu_margin: string | null;
    rb_mode: string;
    rb_amount: string | null;
    rb_margin: string | null;
    ru_mode: string;
    ru_amount: string | null;
    ru_margin: string | null;
  }>(
    `SELECT fulfillment_type, provider_variant_id, price_mode, list_price::text,
            cost_amount::text, cost_currency, is_enabled, input_schema,
            price_client_bob_mode AS cb_mode, price_client_bob_amount::text AS cb_amount,
            price_client_bob_margin_pct::text AS cb_margin,
            price_client_usd_mode AS cu_mode, price_client_usd_amount::text AS cu_amount,
            price_client_usd_margin_pct::text AS cu_margin,
            price_reseller_bob_mode AS rb_mode, price_reseller_bob_amount::text AS rb_amount,
            price_reseller_bob_margin_pct::text AS rb_margin,
            price_reseller_usd_mode AS ru_mode, price_reseller_usd_amount::text AS ru_amount,
            price_reseller_usd_margin_pct::text AS ru_margin
       FROM product_variants WHERE id = $1`,
    [id],
  );
  const row = result.rows[0];
  return {
    ...row,
    slots: {
      clientBob: { mode: row.cb_mode, amount: row.cb_amount, margin: row.cb_margin },
      clientUsd: { mode: row.cu_mode, amount: row.cu_amount, margin: row.cu_margin },
      resellerBob: { mode: row.rb_mode, amount: row.rb_amount, margin: row.rb_margin },
      resellerUsd: { mode: row.ru_mode, amount: row.ru_amount, margin: row.ru_margin },
    },
  };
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
    // Los 4 slots quedan derivados y SIN monto: el precio se calcula en cada lectura.
    for (const slot of Object.values(row.slots)) {
      assert.equal(slot.mode, "derived");
      assert.equal(slot.amount, null, "el monto derivado nunca se persiste");
    }
    assert.notEqual(row.slots.clientBob.margin, null);
    assert.notEqual(row.slots.clientUsd.margin, null);
    assert.equal(row.slots.resellerUsd.margin, null, "slot sin margen queda incompleto (fail-closed)");

    // Precio real: costo del espejo × margen del slot. Slots USD usan half-up al centavo
    // (D8 de specs/moneda-region): el step de redondeo de BOB no aplica a USD.
    const c = await pool();
    await c.query(`UPDATE product_variants SET is_enabled = true WHERE id = $1`, [
      fixture.productVariantId,
    ]);
    const price = await resolveUnitPrice({
      variantId: fixture.productVariantId,
      session: null,
      currency: "USD",
      pool: c,
    });
    assert.equal(price.priceMode, "derived");
    assert.equal(price.fxRateUsed, null, "costo y slot en USD: sin FX");
    const expected = await c.query<{ amount: string }>(
      `SELECT round(1.25::numeric * (1 + 10::numeric / 100), 2)::text AS amount`,
    );
    assert.equal(price.amount, expected.rows[0].amount);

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
    // Ningún slot queda derivado ni con el monto viejo: se reprecia a mano.
    for (const slot of Object.values(row.slots)) {
      assert.equal(slot.mode, "manual");
      assert.equal(slot.amount, null);
      assert.equal(slot.margin, null);
    }
  } finally {
    await cleanup(fixture);
  }
});

test("enlazar proveedor conserva input_schema ya definido en la variante", { skip: !hasDb }, async () => {
  const fixture = await seed();
  try {
    const c = await pool();
    const schema = [{ key: "player_id", label: "ID de jugador", required: true, type: "text" }];
    await c.query(`UPDATE product_variants SET input_schema = $2::jsonb WHERE id = $1`, [
      fixture.productVariantId,
      JSON.stringify(schema),
    ]);
    const result = await linkProviderVariant(await deps({ userId: adminId, role: "admin" }), {
      productVariantId: fixture.productVariantId,
      providerVariantId: fixture.zonamoviePlanId,
      fulfillmentType: "provider_topup",
      margins: { clientBob: 10 },
    });
    assert.equal(result.ok, true);
    const row = await readVariant(fixture.productVariantId);
    assert.deepEqual(row.input_schema, schema);
  } finally {
    await cleanup(fixture);
  }
});

test("Cuentas y Códigos no se pueden vincular ni desvincular de un proveedor", { skip: !hasDb }, async () => {
  const fixture = await seed();
  try {
    const c = await pool();
    const admin = await deps({ userId: adminId, role: "admin" });
    for (const type of ["account_pool", "code_pool"]) {
      await c.query(
        `UPDATE products SET manual_fulfillment_type = $2, title = $3
          WHERE id = (SELECT product_id FROM product_variants WHERE id = $1)`,
        [fixture.productVariantId, type, `0000 link ${randomUUID().slice(0, 8)}`],
      );
      await c.query(`UPDATE product_variants SET fulfillment_type = 'own_stock' WHERE id = $1`, [fixture.productVariantId]);
      const link = await linkProviderVariant(admin, {
        productVariantId: fixture.productVariantId,
        providerVariantId: fixture.zonamoviePlanId,
        fulfillmentType: "provider_code",
      });
      assert.equal(!link.ok && link.error.code, "VARIANT_POLICY_VIOLATION");
      const unlink = await linkProviderVariant(admin, { productVariantId: fixture.productVariantId, providerVariantId: null });
      assert.equal(!unlink.ok && unlink.error.code, "VARIANT_POLICY_VIOLATION");
      const row = await readVariant(fixture.productVariantId);
      assert.equal(row.fulfillment_type, "own_stock");
      assert.equal(row.provider_variant_id, null);
      const linkable = await listLinkableProductVariants(c, 200);
      assert.equal(linkable.some((v) => v.id === fixture.productVariantId), false);
    }
  } finally {
    await cleanup(fixture);
  }
});
