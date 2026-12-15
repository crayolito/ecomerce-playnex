/**
 * U2 — cifrado de credenciales de pago y no-fuga del centinela en reposo.
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";
import {
  openPaymentSecret,
  reencryptPaymentSecret,
  sealPaymentSecret,
} from "../../src/lib/crypto/payment-secret.ts";

function makeKeyring(activeVersion = 1): string {
  const blob = Buffer.concat([
    Buffer.from([activeVersion]),
    Buffer.from([1]),
    randomBytes(32),
  ]);
  if (activeVersion !== 1) {
    blob[blob.length - 33] = activeVersion;
  }
  return blob.toString("base64");
}

function withKeyring<T>(value: string | undefined, fn: () => T): T {
  const prev = process.env.PLAYNEX_DATA_KEYRING;
  if (value === undefined) delete process.env.PLAYNEX_DATA_KEYRING;
  else process.env.PLAYNEX_DATA_KEYRING = value;
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.env.PLAYNEX_DATA_KEYRING;
    else process.env.PLAYNEX_DATA_KEYRING = prev;
  }
}

const ctx = { methodCode: "binance_pay", fieldKey: "api_secret" };

test("U2: keyring es leído solo por data-keyring.ts", () => {
  const offenders: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      const st = statSync(full);
      if (st.isDirectory()) walk(full);
      else if (/\.(ts|tsx|mts|js|mjs)$/.test(name)) {
        const text = readFileSync(full, "utf8");
        if (text.includes("process.env.PLAYNEX_DATA_KEYRING") && !full.endsWith("src/lib/crypto/data-keyring.ts")) {
          offenders.push(full);
        }
      }
    }
  };
  walk(join(process.cwd(), "src"));
  assert.deepEqual(offenders, []);
});

test("U2: seal/open/reencrypt con nonce nuevo y errores sin valor", () => {
  const keyring = makeKeyring();
  const plaintext = `BNB-CENT-${randomUUID()}`;
  withKeyring(keyring, () => {
    const a = sealPaymentSecret(plaintext, ctx);
    const b = sealPaymentSecret(plaintext, ctx);
    assert.equal(a.ok, true);
    assert.equal(b.ok, true);
    if (!a.ok || !b.ok) return;
    assert.notDeepEqual(a.blob, b.blob);
    assert.ok(!a.blob.includes(Buffer.from(plaintext, "utf8")));
    const openedA = openPaymentSecret(a.blob, ctx);
    assert.deepEqual(openedA, { ok: true, value: plaintext });
    const rotated = reencryptPaymentSecret(a.blob, ctx);
    assert.equal(rotated.ok, true);
    if (rotated.ok) {
      assert.notDeepEqual(rotated.blob.subarray(0, 12), a.blob.subarray(0, 12));
      assert.deepEqual(openPaymentSecret(rotated.blob, ctx), { ok: true, value: plaintext });
    }
  });
  withKeyring(undefined, () => {
    const missing = sealPaymentSecret(plaintext, ctx);
    assert.deepEqual(missing, { ok: false, code: "CONFIG_MISSING" });
  });
  withKeyring("not-a-keyring", () => {
    const corrupt = sealPaymentSecret(plaintext, ctx);
    assert.deepEqual(corrupt, { ok: false, code: "KEYRING_INVALID" });
    assert.ok(!JSON.stringify(corrupt).includes(plaintext));
  });
  // Blob cifrado con otra keyring no descifra.
  withKeyring(keyring, () => {
    const a = sealPaymentSecret(plaintext, ctx);
    assert.equal(a.ok, true);
    if (!a.ok) return;
    withKeyring(makeKeyring(), () => {
      assert.deepEqual(openPaymentSecret(a.blob, ctx), { ok: false, code: "KEYRING_INVALID" });
    });
  });
});

const available = isHappyPathAvailable();
const dbTest = available ? test : test.skip;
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

dbTest("U2: centinela cifrado en BD no aparece en claro en todo el esquema", async () => {
  const keyring = makeKeyring();
  const sentinel = `BNB-CENT-${randomUUID()}`;
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    await client.query(
      `INSERT INTO payment_methods (code, display_name, currency, is_enabled)
       VALUES ('binance_pay', 'Binance Pay', 'USDT', true) ON CONFLICT (code) DO NOTHING`,
    );
    const sealed = withKeyring(keyring, () => sealPaymentSecret(sentinel, ctx));
    assert.equal(sealed.ok, true);
    if (!sealed.ok) return;
    await client.query(
      `INSERT INTO payment_method_credentials (method_code, field_key, value_enc)
       VALUES ('binance_pay', 'api_secret', $1)`,
      [sealed.blob],
    );
    const row = await client.query<{ value_enc: Buffer }>(
      `SELECT value_enc FROM payment_method_credentials
        WHERE method_code = 'binance_pay' AND field_key = 'api_secret'`,
    );
    assert.ok(!row.rows[0]!.value_enc.includes(Buffer.from(sentinel, "utf8")));
    assert.deepEqual(
      withKeyring(keyring, () => openPaymentSecret(row.rows[0]!.value_enc, ctx)),
      { ok: true, value: sentinel },
    );

    const cols = await client.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name
         FROM information_schema.columns
        WHERE table_schema = 'public'
          AND data_type IN ('text', 'character varying', 'json', 'jsonb', 'bytea')`,
    );
    for (const c of cols.rows) {
      const found = await client.query(
        `SELECT 1 FROM public."${c.table_name}"
          WHERE "${c.column_name}"::text LIKE $1 LIMIT 1`,
        [`%${sentinel}%`],
      );
      assert.equal(found.rows.length, 0, `centinela en claro en ${c.table_name}.${c.column_name}`);
    }
  });
});
