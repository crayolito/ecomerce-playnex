/**
 * S6 — Cuentas y Códigos se crean con entrega Manual (`manual_chat`, stock ilimitado)
 * o Inmediata (`own_stock`, una unidad cargada = una unidad de stock). BD real.
 */
import { ZERO_MARKUPS } from "../helpers/pricing-fixtures.ts";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { withSavepointPool } from "../helpers/pg-savepoint-pool.ts";
import {
  STOCK_IMPORT_LIMIT,
  STOCK_IMPORT_WINDOW_MS,
  importStock,
} from "../../src/features/admin/application/import-stock.ts";
import { listStockUnits } from "../../src/features/admin/application/list-inventory.ts";
import { voidStockUnit } from "../../src/features/admin/application/void-stock-unit.ts";
import type { ActionResult, AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { catalogCommands, type CatalogCommands } from "../../src/features/admin/data/catalog-admin-commands.ts";
import { productCreateSchema } from "../../src/features/admin/data/catalog-schemas.ts";
import { decryptUnitPayload } from "../../src/features/admin/infra/crypto.ts";
import { serializeAccountPoolRows } from "../../src/features/admin/lib/admin-product-draft.ts";
import { checkRateLimit } from "../../src/lib/rate-limit/memory-rate-limit.ts";
import { FORBIDDEN, RATE_LIMITED, STOCK_IMPORT_INVALID, UNAUTHENTICATED, VALIDATION_FAILED, VARIANT_POLICY_VIOLATION } from "../../src/lib/errors/codes.ts";

process.env.PLAYNEX_DATA_KEYRING = Buffer.concat([Buffer.from([1]), Buffer.from([1]), randomBytes(32)]).toString("base64");

const dbTest = isHappyPathAvailable() ? test : test.skip;
const POOL_TYPES = ["account_pool", "code_pool"] as const;
const PRICING = { baseUsd: "12" };
const STOCK_TEXT = { account_pool: "Correo,Contraseña\nseed@test.local,seed-pass", code_pool: "SEED-1" };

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
  await sharedPool?.end();
});

type Harness = { commands: CatalogCommands; deps: AdminDeps; c: PoolClient; adminId: string };

function withAdmin(fn: (h: Harness) => Promise<void>): Promise<void> {
  return testPool().then((pool) =>
    withSavepointPool(pool, async (db, c) => {
      const adminId = randomUUID();
      await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`, [
        adminId,
        `admin-${adminId}@test.local`,
      ]);
      const deps: AdminDeps = {
        getSession: async () => ({ userId: adminId, role: "admin" }),
        getIp: async () => "203.0.113.9",
        pool: db,
        invalidate: () => {},
        securitySink: () => {},
      };
      await fn({ commands: catalogCommands(deps), deps, c, adminId });
    }),
  );
}

function okData<T>(result: ActionResult<T>): T {
  if (!result.ok) assert.fail(JSON.stringify(result));
  return result.data;
}

function errorCode(result: ActionResult<unknown>): string {
  if (result.ok) assert.fail(`se esperaba error: ${JSON.stringify(result)}`);
  assert.ok(result.error.correlationId);
  return result.error.code;
}

function productInput(type: string | null, initialVariant?: unknown) {
  const slug = `dm-${randomUUID().slice(0, 8)}`;
  return {
    title: `Prod ${slug}`,
    slug,
    status: "active",
    manualFulfillmentType: type,
    ...(initialVariant === undefined ? {} : { initialVariant }),
  };
}

async function createPool(
  h: Harness,
  type: (typeof POOL_TYPES)[number],
  fulfillmentType?: "manual_chat" | "own_stock",
  stockText = STOCK_TEXT[type],
) {
  const input = productInput(type, {
    ...(fulfillmentType ? { fulfillmentType } : {}),
    ...(fulfillmentType === "own_stock" ? { stockText } : {}),
    pricing: PRICING,
  });
  const productId = String(okData(await h.commands.createProduct(input)).id);
  const [variant] = okData(await h.commands.listVariants({ productId }));
  assert.ok(variant);
  return { productId, variant, slug: input.slug };
}

async function storedVariant(c: PoolClient, id: string) {
  const { rows } = await c.query<{ fulfillment_type: string; stock_quantity: number | null; is_enabled: boolean }>(
    `SELECT fulfillment_type, stock_quantity, is_enabled FROM product_variants WHERE id = $1`,
    [id],
  );
  return rows[0];
}

async function isAvailable(c: PoolClient, variantId: string): Promise<boolean> {
  const { rows } = await c.query<{ is_available: boolean }>(
    `SELECT is_available FROM v_variant_availability WHERE variant_id = $1`,
    [variantId],
  );
  return rows[0].is_available;
}

async function payloads(c: PoolClient, variantId: string): Promise<Array<Record<string, string>>> {
  const { rows } = await c.query<{ payload_enc: Buffer }>(
    `SELECT payload_enc FROM stock_units WHERE variant_id = $1 ORDER BY id`,
    [variantId],
  );
  return rows.map(({ payload_enc }) => {
    const parsed: { fields: Array<{ label: string; value: string }> } = JSON.parse(decryptUnitPayload(payload_enc));
    return Object.fromEntries(parsed.fields.map((field) => [field.label, field.value]));
  });
}

test("S6 contrato: initialVariant acepta solo los dos modos propios", () => {
  for (const type of POOL_TYPES) {
    const accepts = (extra: object) =>
      productCreateSchema.safeParse(productInput(type, { pricing: PRICING, ...extra })).success;
    assert.equal(accepts({ fulfillmentType: "manual_chat" }), true);
    assert.equal(accepts({ fulfillmentType: "own_stock", stockText: STOCK_TEXT[type] }), true);
    for (const stockText of [undefined, null, "", "  \n "]) {
      assert.equal(accepts({ fulfillmentType: "own_stock", stockText }), false, "inmediata exige credenciales");
    }
    for (const fulfillmentType of ["manual_chat", undefined]) {
      assert.equal(accepts({ fulfillmentType, stockText: "X-1" }), false, "manual no carga credenciales");
    }
    for (const fulfillmentType of ["provider_code", "immediate", "", null]) {
      assert.equal(productCreateSchema.safeParse(productInput(type, { pricing: PRICING, fulfillmentType })).success, false);
    }
  }
  assert.equal(
    productCreateSchema.safeParse(productInput("manual_topup", { pricing: PRICING, fulfillmentType: "own_stock" })).success,
    false,
  );
});

test("S6 contrato: el alta rechaza cualquier stock numérico", () => {
  for (const type of POOL_TYPES) {
    for (const stockQuantity of [0, 5]) {
      assert.equal(productCreateSchema.safeParse(productInput(type, { pricing: PRICING, stockQuantity })).success, false);
      for (const fulfillmentType of ["manual_chat", "own_stock"]) {
        assert.equal(
          productCreateSchema.safeParse(productInput(type, { pricing: PRICING, fulfillmentType, stockQuantity })).success,
          false,
        );
      }
    }
  }
});

dbTest("S6: el modo elegido queda en la variante única y omitirlo conserva manual; se audita", () =>
  withAdmin(async (h) => {
    for (const type of POOL_TYPES) {
      for (const mode of ["manual_chat", "own_stock", undefined] as const) {
        const { productId, variant } = await createPool(h, type, mode);
        const expected = mode ?? "manual_chat";
        assert.equal(okData(await h.commands.listVariants({ productId })).length, 1);
        assert.equal(variant.name, "Estándar");
        assert.equal(variant.fulfillmentType, expected);
        assert.deepEqual(variant.pricing, { baseMode: "derived", baseUsd: "12.00", markups: ZERO_MARKUPS });
        assert.deepEqual(await storedVariant(h.c, variant.id), {
          fulfillment_type: expected,
          stock_quantity: null,
          is_enabled: false,
        });
        const audit = await h.c.query<{ after: { fulfillmentType?: string } }>(
          `SELECT after FROM audit_log WHERE entity_id = $1 AND action = 'catalog.product.create'`,
          [productId],
        );
        assert.equal(audit.rows[0].after.fulfillmentType, expected);
      }
    }
  }),
);

dbTest("S6: manual nace ilimitado y disponible; inmediata nace con sus unidades y se agota al quedar en 0", () =>
  withAdmin(async (h) => {
    const manual = await createPool(h, "code_pool", "manual_chat");
    const immediate = await createPool(h, "code_pool", "own_stock");
    for (const { variant } of [manual, immediate]) {
      okData(await h.commands.updateVariant({ id: variant.id, isEnabled: true }));
    }
    assert.equal(await isAvailable(h.c, manual.variant.id), true);
    assert.equal(await isAvailable(h.c, immediate.variant.id), true);
    const units = okData(
      await listStockUnits({ ...h.deps, enterRequestScope: async () => {} }, { variantId: immediate.variant.id }),
    );
    assert.equal(units.length, 1);
    okData(await voidStockUnit(h.deps, { unitId: units[0].id, reason: "sin unidades" }));
    assert.equal(await isAvailable(h.c, immediate.variant.id), false);

    const [manualRow] = okData(await h.commands.listProducts({ q: manual.slug })).items;
    assert.equal(manualRow.variantCount, 1);
    assert.equal(manualRow.stockAvailable, null, "ilimitado no se lista como 0");
    const [immediateRow] = okData(await h.commands.listProducts({ q: immediate.slug })).items;
    assert.equal(immediateRow.stockAvailable, 0);
  }),
);

dbTest("S6: el modo no se puede cambiar después del alta", () =>
  withAdmin(async (h) => {
    const cases = [["manual_chat", "own_stock"], ["own_stock", "manual_chat"]] as const;
    for (const [mode, other] of cases) {
      const { productId, variant } = await createPool(h, "account_pool", mode);
      assert.equal(
        errorCode(await h.commands.updateVariant({ id: variant.id, isEnabled: true, fulfillmentType: other })),
        VALIDATION_FAILED,
      );
      assert.equal(
        errorCode(await h.commands.updateProduct({ id: productId, title: "x", fulfillmentType: other })),
        VALIDATION_FAILED,
      );
      assert.equal(
        errorCode(await h.commands.updateProduct({ id: productId, initialVariant: { pricing: { baseUsd: "100" }, fulfillmentType: other } })),
        VALIDATION_FAILED,
      );
      assert.equal(
        errorCode(await h.commands.createVariant({ pricing: { baseUsd: "100" }, productId, name: "Otra", fulfillmentType: other })),
        VARIANT_POLICY_VIOLATION,
      );
      assert.equal((await storedVariant(h.c, variant.id)).fulfillment_type, mode);
      assert.equal((await storedVariant(h.c, variant.id)).is_enabled, false);
    }
  }),
);

dbTest("S6: editar manual solo admite tope si ya lo tenía; se puede pasar a ilimitado", () =>
  withAdmin(async (h) => {
    const { productId, variant } = await createPool(h, "account_pool", "manual_chat");
    okData(await h.commands.updateVariant({ id: variant.id, stockQuantity: null }));
    assert.equal(
      errorCode(await h.commands.updateVariant({ id: variant.id, stockQuantity: 3 })),
      VARIANT_POLICY_VIOLATION,
    );
    assert.equal((await storedVariant(h.c, variant.id)).stock_quantity, null);

    // Producto manual anterior a S6, con tope.
    await h.c.query(`UPDATE product_variants SET stock_quantity = 4 WHERE id = $1`, [variant.id]);
    okData(await h.commands.updateVariant({ id: variant.id, isEnabled: true }));
    assert.equal((await storedVariant(h.c, variant.id)).stock_quantity, 4, "editar sin stock conserva el tope");
    okData(await h.commands.updateVariant({ id: variant.id, stockQuantity: 0 }));
    assert.equal(await isAvailable(h.c, variant.id), false);
    assert.equal(okData(await h.commands.getProduct({ id: productId }))?.stockAvailable, 0);
    okData(await h.commands.updateVariant({ id: variant.id, stockQuantity: null }));
    assert.equal(await isAvailable(h.c, variant.id), true);
    assert.equal(
      errorCode(await h.commands.updateVariant({ id: variant.id, stockQuantity: 2 })),
      VARIANT_POLICY_VIOLATION,
    );
  }),
);

dbTest("S6: la variante inmediata se edita y su stock sale solo de las unidades", () =>
  withAdmin(async (h) => {
    const { productId, variant } = await createPool(h, "code_pool", "own_stock", "ONE-1");
    okData(
      await h.commands.updateVariant({
        id: variant.id,
        isEnabled: true,
        pricing: { baseUsd: "20" },
      }),
    );
    assert.equal(
      errorCode(await h.commands.updateVariant({ id: variant.id, stockQuantity: 9 })),
      VARIANT_POLICY_VIOLATION,
    );

    const batch = okData(await importStock(h.deps, { variantId: variant.id, text: "ONE-1\nTWO-2\nTHREE-3\nFOUR-4" }));
    assert.deepEqual([batch.valid, batch.rejected, batch.errors[0].reason], [3, 1, "DUPLICATE"]);
    assert.equal(await isAvailable(h.c, variant.id), true);

    const deps = { ...h.deps, enterRequestScope: async () => {} };
    const units = okData(await listStockUnits(deps, { variantId: variant.id }));
    okData(await voidStockUnit(h.deps, { unitId: units[0].id, reason: "cargado por error" }));

    const order = await h.c.query<{ id: string }>(
      `INSERT INTO orders (guest_email, buyer_type, access_token_hash, status, price_audience, fx_rate_to_bob, subtotal, total)
       VALUES ('g@test.local', 'guest', $1, 'paid', 'client', 1, 20, 20) RETURNING id`,
      [randomBytes(32)],
    );
    const item = await h.c.query<{ id: string }>(
      `INSERT INTO order_items (order_id, variant_id, product_title, variant_name, fulfillment_type,
         quantity, list_price, unit_price, line_total, fulfillment_status)
       VALUES ($1, $2, 'P', 'Estándar', 'own_stock', 2, 10, 10, 20, 'reserved') RETURNING id`,
      [order.rows[0].id, variant.id],
    );
    await h.c.query(
      `UPDATE stock_units SET status = 'reserved', order_item_id = $2, reserved_until = now() + interval '1 hour' WHERE id = $1`,
      [units[1].id, item.rows[0].id],
    );
    await h.c.query(
      `UPDATE stock_units SET status = 'delivered', order_item_id = $2, delivered_at = now() WHERE id = $1`,
      [units[2].id, item.rows[0].id],
    );

    const [row] = okData(await h.commands.listVariants({ productId }));
    assert.equal(row.stockQuantity, null);
    assert.equal(row.availableUnits, 1);
    assert.deepEqual([row.reservedUnits, row.deliveredUnits], [1, 1]);
    assert.deepEqual(row.pricing, { baseMode: "derived", baseUsd: "20.00", markups: ZERO_MARKUPS });
    assert.equal(okData(await h.commands.getProduct({ id: productId }))?.stockAvailable, 1);
    assert.doesNotMatch(JSON.stringify([row, units, batch]), /ONE-1|TWO-2|payload/);
  }),
);

dbTest("S6: contraseñas con comas, comillas, ; y tab llegan intactas con etiquetas fijas", () =>
  withAdmin(async (h) => {
    const { variant } = await createPool(h, "account_pool", "own_stock");
    const passwords = ["a,b", 'q"uote', '"full"', "semi;colon", "tab\tchar", '",;\t"x', "=1+1'\\<b>"];
    const accounts = passwords.map((contrasena, i) => ({ correo: `u${i}@test.local`, contrasena }));
    const serialized = serializeAccountPoolRows(accounts);
    assert.ok(serialized.ok);
    const result = okData(await importStock(h.deps, { variantId: variant.id, text: serialized.text }));
    assert.equal(result.valid, accounts.length);
    const stored = await payloads(h.c, variant.id);
    for (const account of accounts) {
      assert.equal(stored.find((unit) => unit.Correo === account.correo)?.["Contraseña"], account.contrasena);
    }
    const audit = await h.c.query(`SELECT "before", after FROM audit_log WHERE actor_user_id = $1`, [h.adminId]);
    assert.ok(audit.rows.length > 0);
    assert.doesNotMatch(JSON.stringify(audit.rows), /semi;colon|u3@test/);
  }),
);

dbTest("S6: el servidor fija Correo/Contraseña y rechaza cabeceras desconocidas en Cuentas", () =>
  withAdmin(async (h) => {
    const { variant } = await createPool(h, "account_pool", "own_stock", "PASSWORD;Email\nclave1;a@test.local");
    assert.deepEqual(await payloads(h.c, variant.id), [{ Correo: "a@test.local", Contraseña: "clave1" }]);
    assert.equal(
      errorCode(await importStock(h.deps, { variantId: variant.id, text: "b@test.local,clave2\nc@test.local,clave3" })),
      "STOCK_IMPORT_INVALID",
    );
    assert.equal((await payloads(h.c, variant.id)).length, 1);
  }),
);

dbTest("S6: un fallo al crear la variante revierte el producto", () =>
  withAdmin(async (h) => {
    await h.c.query(
      `ALTER TABLE product_variants ADD CONSTRAINT tmp_fail_own_stock CHECK (fulfillment_type <> 'own_stock') NOT VALID`,
    );
    const input = productInput("code_pool", { fulfillmentType: "own_stock", pricing: PRICING, stockText: "ROLL-1" });
    assert.equal(productCreateSchema.safeParse(input).success, true);
    const result = await h.commands.createProduct(input);
    errorCode(result);
    const left = await h.c.query(`SELECT 1 FROM products WHERE slug = $1`, [input.slug]);
    assert.equal(left.rowCount, 0);
  }),
);

async function leftovers(c: PoolClient, slug: string) {
  const { rows } = await c.query<{ products: number; batches: number; units: number }>(
    `SELECT (SELECT count(*)::int FROM products WHERE slug = $1) AS products,
            (SELECT count(*)::int FROM stock_import_batches) AS batches,
            (SELECT count(*)::int FROM stock_units) AS units`,
    [slug],
  );
  return rows[0];
}

dbTest("S3/S5 alta inmediata: exactamente una credencial queda cargada, cifrada y fuera de auditoría y respuesta", () =>
  withAdmin(async (h) => {
    const cases = [
      ["code_pool", "ALTA-1", [{ Código: "ALTA-1" }]],
      ["account_pool", 'Correo,Contraseña\nalta@test.local,"cl,ave"', [{ Correo: "alta@test.local", Contraseña: "cl,ave" }]],
    ] as const;
    for (const [type, stockText, expected] of cases) {
      const input = productInput(type, { fulfillmentType: "own_stock", pricing: PRICING, stockText });
      const created = okData(await h.commands.createProduct(input));
      assert.equal(created.initial_stock_units, 1);
      const [variant] = okData(await h.commands.listVariants({ productId: String(created.id) }));
      assert.deepEqual([variant.isEnabled, variant.availableUnits], [false, 1]);
      assert.deepEqual(await payloads(h.c, variant.id), expected);
      const audit = await h.c.query(`SELECT "before", after FROM audit_log WHERE actor_user_id = $1`, [h.adminId]);
      assert.equal(audit.rows.at(-1)?.after.stockUnits, 1);
      assert.doesNotMatch(JSON.stringify([audit.rows, created, variant]), /ALTA-|alta@test|cl,ave|payload/);
    }
  }),
);

dbTest("S3/S4 alta inmediata: cero o más de una credencial se rechaza sin guardar parcial ni filtrar contenido", () =>
  withAdmin(async (h) => {
    const rejected = [
      ["code_pool", "EXTRA-1\nEXTRA-2"],
      ["account_pool", "Correo,Contraseña\na@test.local,uno\nb@test.local,dos"],
    ] as const;
    for (const [type, stockText] of rejected) {
      const input = productInput(type, { fulfillmentType: "own_stock", pricing: PRICING, stockText });
      const before = await leftovers(h.c, input.slug);
      const result = await h.commands.createProduct(input);
      assert.equal(errorCode(result), STOCK_IMPORT_INVALID);
      assert.ok(!result.ok);
      assert.doesNotMatch(JSON.stringify(result), /EXTRA-|a@test|b@test|uno|dos/);
      assert.deepEqual(await leftovers(h.c, input.slug), before);
    }

    const product = await createPool(h, "code_pool", "own_stock", "BASE-1");
    const beforeVariant = await h.c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM product_variants WHERE product_id = $1 AND deleted_at IS NULL`,
      [product.productId],
    );
    for (const extra of [
      {},
      { stockText: "NUEVO-1\nNUEVO-2" },
      { stockText: "BASE-1" },
    ]) {
      const result = await h.commands.createVariant({
        productId: product.productId,
        name: "Otra",
        pricing: PRICING,
        fulfillmentType: "own_stock",
        ...extra,
      });
      assert.equal(errorCode(result), STOCK_IMPORT_INVALID);
      assert.ok(!result.ok);
      assert.doesNotMatch(JSON.stringify(result), /NUEVO-|BASE-1/);
    }
    const afterVariant = await h.c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM product_variants WHERE product_id = $1 AND deleted_at IS NULL`,
      [product.productId],
    );
    assert.equal(afterVariant.rows[0].n, beforeVariant.rows[0].n, "sin variante parcial");

    const added = okData(
      await h.commands.createVariant({
        productId: product.productId,
        name: "Otra",
        pricing: { baseUsd: "25" },
        fulfillmentType: "own_stock",
        stockText: "NUEVO-3",
      }),
    );
    assert.equal(added.fulfillment_type, "own_stock");
    const variants = okData(await h.commands.listVariants({ productId: product.productId }));
    assert.deepEqual(variants.map((variant) => variant.availableUnits), [1, 1]);
    assert.deepEqual(await payloads(h.c, String(added.id)), [{ Código: "NUEVO-3" }]);
  }),
);

dbTest("S5 alta inmediata: una fila inválida o repetida no crea nada e informa la fila sin su contenido", () =>
  withAdmin(async (h) => {
    const cases = [
      ["code_pool", "REP-1\nREP-2\nREP-1", ["3:DUPLICATE"]],
      ["account_pool", "Correo,Contraseña\nrep@test.local,uno\nrep@test.local", ["3:COLUMNS_MISMATCH"]],
      ["account_pool", "rep@test.local,uno\nrep2@test.local,dos", undefined],
    ] as const;
    for (const [type, stockText, rows] of cases) {
      const input = productInput(type, { fulfillmentType: "own_stock", pricing: PRICING, stockText });
      const before = await leftovers(h.c, input.slug);
      const result = await h.commands.createProduct(input);
      assert.equal(errorCode(result), STOCK_IMPORT_INVALID);
      assert.ok(!result.ok);
      assert.deepEqual(result.error.fields?.["initialVariant.stockText"], rows);
      assert.doesNotMatch(JSON.stringify(result), /REP-|rep2?@test|uno|dos/);
      assert.deepEqual(await leftovers(h.c, input.slug), before);
    }
  }),
);

dbTest("S5 alta inmediata: si falla guardar las credenciales o se pasa el límite, no queda el producto", () =>
  withAdmin(async (h) => {
    const input = productInput("code_pool", { fulfillmentType: "own_stock", pricing: PRICING, stockText: "FALLA-1" });
    const before = await leftovers(h.c, input.slug);
    await h.c.query(`ALTER TABLE stock_units ADD CONSTRAINT tmp_fail_units CHECK (false) NOT VALID`);
    errorCode(await h.commands.createProduct(input));
    assert.deepEqual(await leftovers(h.c, input.slug), before);
    await h.c.query(`ALTER TABLE stock_units DROP CONSTRAINT tmp_fail_units`);

    const key = `admin:stock-import:${h.adminId}` as const;
    for (let i = 0; i < STOCK_IMPORT_LIMIT; i += 1) {
      checkRateLimit({ key, limit: STOCK_IMPORT_LIMIT, windowMs: STOCK_IMPORT_WINDOW_MS });
    }
    assert.equal(errorCode(await h.commands.createProduct(input)), RATE_LIMITED);
    assert.deepEqual(await leftovers(h.c, input.slug), before);
  }),
);

dbTest("S10: sin sesión o sin rol admin no se crea un producto inmediato", () =>
  withAdmin(async (h) => {
    const input = productInput("code_pool", { pricing: PRICING, fulfillmentType: "own_stock", stockText: "AUTH-1" });
    assert.equal(errorCode(await catalogCommands({ ...h.deps, getSession: async () => null }).createProduct(input)), UNAUTHENTICATED);
    const customer = catalogCommands({ ...h.deps, getSession: async () => ({ userId: h.adminId, role: "customer" }) });
    assert.equal(errorCode(await customer.createProduct(input)), FORBIDDEN);
  }),
);

dbTest("regresión: manual_topup conserva variantes, stock y entrega manual", () =>
  withAdmin(async (h) => {
    const productId = String(okData(await h.commands.createProduct(productInput("manual_topup"))).id);
    assert.equal(okData(await h.commands.listVariants({ productId })).length, 0);
    const created = okData(
      await h.commands.createVariant({ pricing: { baseUsd: "100" }, productId, name: "100", fulfillmentType: "own_stock" }),
    );
    assert.equal(created.fulfillment_type, "manual_chat");
    assert.equal(created.stock_quantity, null);
    okData(await h.commands.createVariant({ pricing: { baseUsd: "100" }, productId, name: "200", stockQuantity: 2 }));
    assert.equal(okData(await h.commands.updateVariant({ id: created.id, stockQuantity: 7 })).stock_quantity, 7);
    assert.equal(okData(await h.commands.updateVariant({ id: created.id, stockQuantity: null })).stock_quantity, null);
    assert.equal(okData(await h.commands.getProduct({ id: productId }))?.stockAvailable, 2);
    const [row] = okData(await h.commands.listVariants({ productId }));
    assert.equal("reservedUnits" in row, false);
    okData(await h.commands.deleteVariant({ id: created.id }));
  }),
);
