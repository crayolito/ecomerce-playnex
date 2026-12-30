/**
 * U3 — importación de stock propio (AC-INV-1..9, AC-INV-13, AC-SEC-1..6).
 * PG real, TX + ROLLBACK por test; la concurrencia usa dos conexiones+commit.
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import type { Pool, PoolClient } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import { importStock } from "../../src/features/admin/application/import-stock.ts";
import type { AdminDeps } from "../../src/features/admin/data/admin-mutation.ts";
import { decryptUnitPayload } from "../../src/features/admin/infra/crypto.ts";
import { ERROR_HTTP_STATUS } from "../../src/lib/errors/codes.ts";
import type { SessionDTO } from "../../src/lib/session/types.ts";

const available = isHappyPathAvailable();
let sharedPool: Pool | null = null;

const KEY = randomBytes(32);
function installKeyring(): void {
  process.env.PLAYNEX_DATA_KEYRING = Buffer.concat([
    Buffer.from([1]),
    Buffer.from([1]),
    KEY,
  ]).toString("base64");
}
installKeyring();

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

function savepointPool(c: PoolClient): AdminDeps["pool"] {
  const wrapper = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT imp");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT imp");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT imp");
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    connect: async () => wrapper,
    query: (text: string, params?: unknown[]) => c.query(text, params),
  } as unknown as AdminDeps["pool"];
}

/** Simula una carrera: el pre-chequeo de hashes "no ve" nada y el UNIQUE decide. */
function precheckMissDeps(c: PoolClient, session: SessionDTO): AdminDeps {
  const wrapped = {
    query: (text: string, params?: unknown[]) => {
      if (text === "BEGIN") return c.query("SAVEPOINT imp");
      if (text === "COMMIT") return c.query("RELEASE SAVEPOINT imp");
      if (text === "ROLLBACK") return c.query("ROLLBACK TO SAVEPOINT imp");
      if (/FROM\s+stock_units/.test(text) && /content_hash/.test(text)) {
        return Promise.resolve({ rows: [], rowCount: 0 });
      }
      return c.query(text, params);
    },
    release: () => {},
  };
  return {
    getSession: async () => session,
    getIp: async () => null,
    pool: {
      connect: async () => wrapped,
      query: (text: string, params?: unknown[]) => c.query(text, params),
    } as unknown as AdminDeps["pool"],
    invalidate: () => {},
    securitySink: () => {},
  };
}

function depsFor(client: PoolClient, session: SessionDTO | null): AdminDeps {
  return {
    getSession: async () => session,
    getIp: async () => "203.0.113.10",
    pool: savepointPool(client),
    invalidate: () => {},
    securitySink: () => {},
  };
}

/** TX real (BEGIN/COMMIT) para el test de concurrencia entre conexiones. */
function realDeps(pool: Pool, session: SessionDTO | null): AdminDeps {
  return {
    getSession: async () => session,
    getIp: async () => null,
    pool,
    invalidate: () => {},
    securitySink: () => {},
  };
}

async function seedAdmin(c: PoolClient): Promise<SessionDTO> {
  const userId = randomUUID();
  await c.query(`INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, 'x', 'admin')`, [
    userId,
    `admin-${userId}@test.local`,
  ]);
  return { userId, role: "admin" };
}

async function seedVariant(
  c: PoolClient,
  fulfillmentType: "own_stock" | "manual_chat" = "own_stock",
  manualFulfillmentType: "account_pool" | "code_pool" | "manual_topup" | null = null,
): Promise<{ productId: string; variantId: string }> {
  const product = await c.query<{ id: string }>(
    `INSERT INTO products (title, slug, status, manual_fulfillment_type)
     VALUES ($1, $2, 'active', $3) RETURNING id::text AS id`,
    [`Producto ${randomUUID().slice(0, 8)}`, `p-${randomUUID()}`, manualFulfillmentType],
  );
  const variant = await c.query<{ id: string }>(
    `INSERT INTO product_variants (product_id, name, fulfillment_type, price_mode, list_price)
     VALUES ($1::uuid, $2, $3, 'fixed', 10) RETURNING id::text AS id`,
    [product.rows[0].id, `Variante ${randomUUID().slice(0, 6)}`, fulfillmentType],
  );
  return { productId: product.rows[0].id, variantId: variant.rows[0].id };
}

async function unitCount(c: PoolClient, variantId: string): Promise<number> {
  const result = await c.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM stock_units WHERE variant_id = $1::uuid`,
    [variantId],
  );
  return result.rows[0].count;
}

test("una columna: 3 códigos ⇒ 3 unidades available cifradas y audit sin contenido", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const { variantId } = await seedVariant(c);
    const result = await importStock(depsFor(c, admin), {
      variantId,
      text: "CODIGO-1\nCODIGO-2\nCODIGO-3\n",
      filename: "  lote.csv  ",
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(
      { total: result.data.total, valid: result.data.valid, rejected: result.data.rejected },
      { total: 3, valid: 3, rejected: 0 },
    );
    assert.equal(await unitCount(c, variantId), 3);

    const batch = await c.query<{
      filename: string | null;
      total_rows: number;
      valid_rows: number;
      rejected_rows: number;
    }>(
      `SELECT filename, total_rows, valid_rows, rejected_rows FROM stock_import_batches WHERE id = $1::uuid`,
      [result.data.batchId],
    );
    assert.deepEqual(batch.rows[0], {
      filename: "lote.csv",
      total_rows: 3,
      valid_rows: 3,
      rejected_rows: 0,
    });

    // `created_at` es `now()`: idéntico en toda la transacción, así que no ordena nada.
    // `id` (uuidv7, monótono) desempata en orden de inserción.
    const payload = await c.query<{ payload_enc: Buffer }>(
      `SELECT payload_enc FROM stock_units WHERE variant_id = $1::uuid ORDER BY created_at, id LIMIT 1`,
      [variantId],
    );
    assert.match(decryptUnitPayload(payload.rows[0].payload_enc), /"label":"Código","value":"CODIGO-1"/);

    const audit = await c.query<{
      action: string;
      entity_type: string;
      after: Record<string, unknown>;
    }>(
      `SELECT action, entity_type, after FROM audit_log WHERE entity_id = $1 AND action = 'stock.import'`,
      [result.data.batchId],
    );
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].entity_type, "stock_batch");
    assert.deepEqual(audit.rows[0].after, { total_rows: 3, valid_rows: 3, rejected_rows: 0 });
    assert.doesNotMatch(JSON.stringify(audit.rows[0].after), /CODIGO/);
  });
});

test("manual account and code pools enforce their row shape without exposing imported values", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const account = await seedVariant(c, "own_stock", "account_pool");
    const malformedAccount = await importStock(depsFor(c, admin), {
      variantId: account.variantId,
      text: "ACCOUNT-SECRET\n",
    });
    assert.equal(malformedAccount.ok, true);
    if (!malformedAccount.ok) return;
    assert.deepEqual(
      { valid: malformedAccount.data.valid, rejected: malformedAccount.data.rejected },
      { valid: 0, rejected: 1 },
    );
    assert.doesNotMatch(JSON.stringify(malformedAccount), /ACCOUNT-SECRET/);
    assert.equal(await unitCount(c, account.variantId), 0);

    const extraAccountField = await importStock(depsFor(c, admin), {
      variantId: account.variantId,
      text: "Correo,Contraseña,Extra\nCONTACT-SECRET@example.test,PASSWORD-SECRET,EXTRA-SECRET\n",
    });
    assert.equal(extraAccountField.ok, true);
    if (!extraAccountField.ok) return;
    assert.deepEqual(
      { valid: extraAccountField.data.valid, rejected: extraAccountField.data.rejected },
      { valid: 0, rejected: 1 },
    );
    assert.deepEqual(extraAccountField.data.errors, [
      { row: 2, reason: "COLUMNS_MISMATCH", detail: "expected 2 columns, got 3" },
    ]);
    assert.doesNotMatch(
      JSON.stringify(extraAccountField),
      /CONTACT-SECRET|PASSWORD-SECRET|EXTRA-SECRET/,
    );
    const savedErrors = await c.query<{ errors: unknown }>(
      `SELECT errors FROM stock_import_batches WHERE id = $1::uuid`,
      [extraAccountField.data.batchId],
    );
    assert.doesNotMatch(
      JSON.stringify(savedErrors.rows[0].errors),
      /CONTACT-SECRET|PASSWORD-SECRET|EXTRA-SECRET/,
    );
    const audit = await c.query<{ after: Record<string, unknown> }>(
      `SELECT after FROM audit_log WHERE entity_id = $1 AND action = 'stock.import'`,
      [extraAccountField.data.batchId],
    );
    assert.equal(audit.rows.length, 1);
    assert.doesNotMatch(
      JSON.stringify(audit.rows[0].after),
      /CONTACT-SECRET|PASSWORD-SECRET|EXTRA-SECRET/,
    );
    assert.equal(await unitCount(c, account.variantId), 0);

    const emptyAccountField = await importStock(depsFor(c, admin), {
      variantId: account.variantId,
      text: "Correo,Contraseña\nEMPTY-USER-SECRET@example.test,   \n",
    });
    assert.equal(emptyAccountField.ok, true);
    if (!emptyAccountField.ok) return;
    assert.deepEqual(
      { valid: emptyAccountField.data.valid, rejected: emptyAccountField.data.rejected },
      { valid: 0, rejected: 1 },
    );
    assert.doesNotMatch(JSON.stringify(emptyAccountField), /EMPTY-USER-SECRET/);
    assert.equal(await unitCount(c, account.variantId), 0);

    const validAccount = await importStock(depsFor(c, admin), {
      variantId: account.variantId,
      text: "Correo,Contraseña\nVALID-USER@example.test,ACCOUNT-SECRET\n",
    });
    assert.equal(validAccount.ok, true);
    if (!validAccount.ok) return;
    assert.deepEqual(
      { valid: validAccount.data.valid, rejected: validAccount.data.rejected },
      { valid: 1, rejected: 0 },
    );
    assert.doesNotMatch(JSON.stringify(validAccount), /VALID-USER@example.test|ACCOUNT-SECRET/);
    const storedAccount = await c.query<{ payload_enc: Buffer }>(
      `SELECT payload_enc
         FROM stock_units
        WHERE variant_id = $1::uuid
        ORDER BY created_at, id
        LIMIT 1`,
      [account.variantId],
    );
    assert.equal(storedAccount.rows.length, 1);
    assert.doesNotMatch(
      storedAccount.rows[0].payload_enc.toString("utf8"),
      /VALID-USER|ACCOUNT-SECRET/,
    );
    assert.match(
      decryptUnitPayload(storedAccount.rows[0].payload_enc),
      /"value":"ACCOUNT-SECRET"/,
    );

    const code = await seedVariant(c, "own_stock", "code_pool");
    const malformedCode = await importStock(depsFor(c, admin), {
      variantId: code.variantId,
      text: "Código,Extra\nLICENSE-1,EXTRA-SECRET\n",
    });
    assert.equal(malformedCode.ok, true);
    if (!malformedCode.ok) return;
    assert.deepEqual(
      { valid: malformedCode.data.valid, rejected: malformedCode.data.rejected },
      { valid: 0, rejected: 1 },
    );
    assert.doesNotMatch(JSON.stringify(malformedCode), /EXTRA-SECRET/);
    assert.equal(await unitCount(c, code.variantId), 0);

    const validCode = await importStock(depsFor(c, admin), {
      variantId: code.variantId,
      text: "LICENSE-VALID-1\nLICENSE-VALID-2\n",
    });
    assert.equal(validCode.ok, true);
    if (!validCode.ok) return;
    assert.deepEqual(
      { valid: validCode.data.valid, rejected: validCode.data.rejected },
      { valid: 2, rejected: 0 },
    );
    assert.doesNotMatch(JSON.stringify(validCode), /LICENSE-VALID/);
  });
});

test("CSV con cabecera y comillas: labels de la cabecera y coma dentro de comillas", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const { variantId } = await seedVariant(c);
    const result = await importStock(depsFor(c, admin), {
      variantId,
      text: 'Usuario,Clave\nana,"a,b"\nluis,c\n',
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.data.valid, 2);

    // Mismo desempate que arriba: sin él, con `created_at` empatado, la fila devuelta
    // depende del orden físico de `stock_units`.
    const payload = await c.query<{ payload_enc: Buffer }>(
      `SELECT payload_enc FROM stock_units WHERE variant_id = $1::uuid ORDER BY created_at, id LIMIT 1`,
      [variantId],
    );
    assert.match(
      decryptUnitPayload(payload.rows[0].payload_enc),
      /"fields":\[\{"label":"Clave","value":"a,b"\},\{"label":"Usuario","value":"ana"\}\]/,
    );
  });
});

test("filas inválidas no abortan el lote y el rechazo no lleva el valor", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const { variantId } = await seedVariant(c);
    const secret = "X".repeat(2001);
    const result = await importStock(depsFor(c, admin), {
      variantId,
      text: `OK-1\n${secret}\n\nOK-2\n`,
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.data.total, 3);
    assert.equal(result.data.valid, 2);
    assert.equal(result.data.rejected, 1);
    assert.equal(result.data.errors[0].reason, "VALUE_TOO_LONG");
    assert.equal(result.data.valid + result.data.rejected, result.data.total);
    assert.doesNotMatch(JSON.stringify(result.data.errors), /XXXX/);
  });
});

test("duplicados intra e inter lote ⇒ DUPLICATE, nunca error de validación", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const { variantId } = await seedVariant(c);
    const first = await importStock(depsFor(c, admin), { variantId, text: "A\nA\nB\n" });
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.deepEqual({ valid: first.data.valid, rejected: first.data.rejected }, { valid: 2, rejected: 1 });
    assert.deepEqual(first.data.errors, [
      { row: 2, reason: "DUPLICATE", detail: "same content in batch" },
    ]);
    assert.equal(await unitCount(c, variantId), 2);

    const again = await importStock(depsFor(c, admin), { variantId, text: "A\nB\n" });
    assert.equal(again.ok, true);
    if (!again.ok) return;
    assert.deepEqual({ valid: again.data.valid, rejected: again.data.rejected }, { valid: 0, rejected: 2 });
    assert.deepEqual(again.data.errors, [
      { row: 1, reason: "DUPLICATE", detail: "already in variant" },
      { row: 2, reason: "DUPLICATE", detail: "already in variant" },
    ]);
    assert.equal(await unitCount(c, variantId), 2);
  });
});

test("rechazos ordenados por fila aunque el duplicado se detecte después (AC-INV-7)", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const { variantId } = await seedVariant(c);
    const tooLong = "X".repeat(2001);
    // Fila 2 duplicada (se detecta en el bucle) y fila 3 inválida (se detecta en el parseo).
    const result = await importStock(depsFor(c, admin), { variantId, text: `CODIGO-1\nCODIGO-1\n${tooLong}\n` });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual({ valid: result.data.valid, rejected: result.data.rejected }, { valid: 1, rejected: 2 });
    assert.deepEqual(
      result.data.errors.map((row) => ({ row: row.row, reason: row.reason, detail: row.detail })),
      [
        { row: 2, reason: "DUPLICATE", detail: "same content in batch" },
        { row: 3, reason: "VALUE_TOO_LONG", detail: "field 1 value length 2001" },
      ],
    );
  });
});

test("texto sin filas útiles ⇒ STOCK_IMPORT_INVALID y cero lotes (AC-INV-2)", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const { variantId } = await seedVariant(c);
    const result = await importStock(depsFor(c, admin), { variantId, text: "  \n\t\n  " });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error.code, "STOCK_IMPORT_INVALID");
    const batches = await c.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM stock_import_batches WHERE variant_id = $1::uuid`,
      [variantId],
    );
    assert.equal(batches.rows[0].count, 0);
  });
});

test("más de 1000 filas ⇒ STOCK_IMPORT_TOO_LARGE y cero escrituras", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const { variantId } = await seedVariant(c);
    const text = Array.from({ length: 1001 }, (_, i) => `C-${i}`).join("\n");
    const result = await importStock(depsFor(c, admin), { variantId, text });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(ERROR_HTTP_STATUS[result.error.code as "STOCK_IMPORT_TOO_LARGE"], 422);
    assert.equal(await unitCount(c, variantId), 0);
  });
});

test("variante no own_stock ⇒ 422; sin sesión 401; customer 403; campo extra 422", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const manual = await seedVariant(c, "manual_chat");
    const notOwn = await importStock(depsFor(c, admin), { variantId: manual.variantId, text: "A" });
    assert.equal(notOwn.ok, false);
    if (!notOwn.ok) assert.equal(notOwn.error.code, "STOCK_VARIANT_NOT_OWN_STOCK");

    const own = await seedVariant(c);
    const anonymous = await importStock(depsFor(c, null), { variantId: own.variantId, text: "A" });
    assert.equal(anonymous.ok, false);
    if (!anonymous.ok) assert.equal(anonymous.error.code, "UNAUTHENTICATED");

    const customer = await importStock(depsFor(c, { userId: randomUUID(), role: "customer" }), {
      variantId: own.variantId,
      text: "A",
    });
    assert.equal(customer.ok, false);
    if (!customer.ok) assert.equal(customer.error.code, "FORBIDDEN");

    const extra = await importStock(depsFor(c, admin), {
      variantId: own.variantId,
      text: "A",
      status: "available",
    } as never);
    assert.equal(extra.ok, false);
    if (!extra.ok) assert.equal(extra.error.code, "VALIDATION_FAILED");
  });
});

test("sin keyring ⇒ CONFIG_MISSING y cero unidades/lotes (AC-INV-5)", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const { variantId } = await seedVariant(c);
    delete process.env.PLAYNEX_DATA_KEYRING;
    try {
      const result = await importStock(depsFor(c, admin), { variantId, text: "A\nB" });
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.error.code, "CONFIG_MISSING");
    } finally {
      installKeyring();
    }
    assert.equal(await unitCount(c, variantId), 0);
    const batches = await c.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM stock_import_batches WHERE variant_id = $1::uuid`,
      [variantId],
    );
    assert.equal(batches.rows[0].count, 0);
  });
});

test("carrera perdida contra el UNIQUE ⇒ DUPLICATE de conflicto, nunca error (AC-INV-7)", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const { variantId } = await seedVariant(c);
    const first = await importStock(depsFor(c, admin), { variantId, text: "CARRERA" });
    assert.equal(first.ok, true);

    // El pre-chequeo no ve el hash ya cargado; el INSERT ON CONFLICT DO NOTHING no devuelve fila.
    const raced = await importStock(precheckMissDeps(c, admin), { variantId, text: "CARRERA" });
    assert.equal(raced.ok, true);
    if (!raced.ok) return;
    assert.deepEqual(
      { valid: raced.data.valid, rejected: raced.data.rejected },
      { valid: 0, rejected: 1 },
    );
    assert.deepEqual(raced.data.errors, [
      { row: 1, reason: "DUPLICATE", detail: "conflict with concurrent import" },
    ]);
    assert.equal(await unitCount(c, variantId), 1);
  });
});

test("rate limit: 20/h por actor y clave separada por actor", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const adminA = await seedAdmin(c);
    const adminB = await seedAdmin(c);
    const { variantId } = await seedVariant(c);
    let last: Awaited<ReturnType<typeof importStock>> | null = null;
    for (let i = 0; i < 20; i += 1) {
      last = await importStock(depsFor(c, adminA), { variantId, text: `A-${i}` });
      assert.equal(last.ok, true);
    }
    // Otro actor no hereda el contador: con la clave colapsada, este sería el 21.º.
    const other = await importStock(depsFor(c, adminB), { variantId, text: "B-0" });
    assert.equal(other.ok, true);
    const exceeded = await importStock(depsFor(c, adminA), { variantId, text: "A-20" });
    assert.equal(exceeded.ok, false);
    if (!exceeded.ok) assert.equal(exceeded.error.code, "RATE_LIMITED");
  });
});

test("concurrencia: dos importaciones simultáneas dejan exactamente una unidad", { skip: !available }, async () => {
  const pool = await testPool();
  // Fixtures de id fijo: `audit_log` es append-only y referencia al actor, así
  // que el usuario/variante se conservan entre corridas (las unidades no).
  const adminId = "00000000-0000-4000-8000-0000000000a4";
  const productId = "00000000-0000-4000-8000-0000000000b4";
  const variantId = "00000000-0000-4000-8000-0000000000c4";
  const admin: SessionDTO = { userId: adminId, role: "admin" };
  await pool.query(
    `INSERT INTO users (id, email, password_hash, role) VALUES ($1, 'admin-stock-concurrency@test.local', 'x', 'admin')
     ON CONFLICT (id) DO NOTHING`,
    [adminId],
  );
  await pool.query(
    `INSERT INTO products (id, title, slug, status) VALUES ($1, 'Concurrencia stock', 'concurrencia-stock', 'active')
     ON CONFLICT (id) DO NOTHING`,
    [productId],
  );
  await pool.query(
    `INSERT INTO product_variants (id, product_id, name, fulfillment_type, price_mode, list_price)
     VALUES ($1, $2, 'Concurrente', 'own_stock', 'fixed', 10)
     ON CONFLICT (id) DO NOTHING`,
    [variantId, productId],
  );

  const cleanup = async () => {
    await pool.query(`DELETE FROM stock_units WHERE variant_id = $1::uuid`, [variantId]);
    await pool.query(`DELETE FROM stock_import_batches WHERE variant_id = $1::uuid`, [variantId]);
  };
  await cleanup();

  const run = () => importStock(realDeps(pool, admin), { variantId, text: "CONCURRENTE" });

  try {
    const [a, b] = await Promise.all([run(), run()]);
    assert.equal(a.ok, true);
    assert.equal(b.ok, true);
    const valid = [a, b].reduce((sum, item) => sum + (item.ok ? item.data.valid : 0), 0);
    assert.equal(valid, 1, "solo una importación inserta la unidad");
    // El perdedor reporta el conflicto real (pre-check o UNIQUE), nunca un error de validación.
    const rejected = [a, b].flatMap((item) => (item.ok ? item.data.errors : []));
    assert.equal(rejected.length, 1);
    assert.match(rejected[0].detail ?? "", /^(already in variant|conflict with concurrent import)$/);
    const count = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM stock_units WHERE variant_id = $1::uuid`,
      [variantId],
    );
    assert.equal(count.rows[0].count, 1);
  } finally {
    await cleanup();
  }
});

test("code_pool: one code per line; a line with comma is rejected and the other lines are stored", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const admin = await seedAdmin(c);
    const code = await seedVariant(c, "own_stock", "code_pool");
    const result = await importStock(depsFor(c, admin), {
      variantId: code.variantId,
      text: "COD-1\nCOD-2\nCOD-2\nCOD-3\nAAAA,BBBB\n",
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.equal(result.data.total, 5);
    assert.equal(result.data.valid, 3);
    assert.equal(result.data.rejected, 2);
    assert.deepEqual(
      result.data.errors.map((error) => error.reason).sort(),
      ["DUPLICATE", "SPLIT_CODE"],
    );
    assert.equal(result.data.errors.find((error) => error.reason === "SPLIT_CODE")?.row, 5);
    assert.equal(await unitCount(c, code.variantId), 3);
    assert.doesNotMatch(JSON.stringify(result), /COD-1|COD-2|COD-3|AAAA|BBBB/);

    const splitOnly = await importStock(depsFor(c, admin), {
      variantId: code.variantId,
      text: "COD-1, COD-2,, COD-2 ,COD-3\n",
    });
    assert.equal(splitOnly.ok, true, JSON.stringify(splitOnly));
    if (!splitOnly.ok) return;
    assert.equal(splitOnly.data.valid, 0);
    assert.equal(splitOnly.data.rejected, 1);
    assert.equal(splitOnly.data.errors[0]?.reason, "SPLIT_CODE");
    assert.equal(await unitCount(c, code.variantId), 3);
    assert.doesNotMatch(JSON.stringify(splitOnly), /COD-1|COD-2|COD-3/);
  });
});

test("account_pool: stores Correo/Contraseña and rejects unknown headers", { skip: !available }, async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (c) => {
    const deps = depsFor(c, await seedAdmin(c));
    const { variantId } = await seedVariant(c, "own_stock", "account_pool");
    const stored = await importStock(deps, { variantId, text: "PASSWORD;Email\nclave1;a@test.local" });
    assert.equal(stored.ok, true);
    const rows = await c.query<{ payload_enc: Buffer }>(
      `SELECT payload_enc FROM stock_units WHERE variant_id = $1::uuid`,
      [variantId],
    );
    const fields: Array<{ label: string; value: string }> = JSON.parse(decryptUnitPayload(rows.rows[0].payload_enc)).fields;
    assert.deepEqual(
      Object.fromEntries(fields.map((field) => [field.label, field.value])),
      { Correo: "a@test.local", Contraseña: "clave1" },
    );

    const rejected = await importStock(deps, { variantId, text: "Correo,foo\nb@test.local,clave2" });
    assert.equal(rejected.ok, false);
    if (!rejected.ok) assert.equal(rejected.error.code, "STOCK_IMPORT_INVALID");
    assert.equal(await unitCount(c, variantId), 1);
  });
});
