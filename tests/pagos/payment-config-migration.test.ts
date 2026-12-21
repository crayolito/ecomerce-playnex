/**
 * Migración `0029_payment_config_admin.sql` (specs/pagos-config-admin, U0).
 * Verifica invariantes estructurales y reglas DDL contra PostgreSQL real.
 */
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Pool } from "pg";
import {
  ensureSchemaOnce,
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";

const root = process.cwd();
const migrationSql = readFileSync(
  join(root, "db/migrations/0029_payment_config_admin.sql"),
  "utf8",
);
const canonicalSchema = readFileSync(join(root, "db/schema.sql"), "utf8");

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

async function ensureBinanceMethod(client: import("pg").PoolClient): Promise<void> {
  await client.query(
    `INSERT INTO payment_methods (code, display_name, currency, is_enabled)
     VALUES ('binance', 'Binance', 'USDT', true) ON CONFLICT (code) DO NOTHING`,
  );
}

after(async () => {
  if (sharedPool) await sharedPool.end();
});

test("0029: el dump incluye las 3 tablas, trigger, CHECK de formato y 0029", () => {
  for (const token of [
    "CREATE TABLE public.payment_method_credentials",
    "CREATE TABLE public.payment_qr_versions",
    "CREATE TABLE public.admin_reauth_proofs",
    "trg_payment_qr_versions_immutable",
    "payment_qr_versions_format_check CHECK ((format = ANY (ARRAY['jpg'::text, 'jpeg'::text, 'png'::text])))",
    "seguridad.payment_config_changed",
    "('0029')",
  ]) {
    assert.ok(canonicalSchema.includes(token), `falta en schema.sql: ${token}`);
  }
});

test("0029: no admite webp y el dump integrado conserva 0028 y 0029", () => {
  // El assert es sobre el CHECK de QR de pagos, no global: `messages.ck_messages_shape`
  // admite 'webp' para imágenes del chat (0048).
  const qrFormatCheck =
    canonicalSchema.match(/payment_qr_versions_format_check CHECK \(\([^\n]+/)?.[0] ?? "";
  assert.ok(qrFormatCheck.length > 0, "falta payment_qr_versions_format_check en el dump");
  assert.ok(!qrFormatCheck.includes("'webp'"), "payment_qr_versions no debe admitir webp");
  assert.ok(canonicalSchema.includes("('0028')"), "falta 0028_site_theme en el dump integrado");
  assert.ok(canonicalSchema.includes("('0029')"), "falta 0029_payment_config_admin en el dump");
});

dbTest("0029: migrate:up es idempotente y las invariantes existen", async () => {
  const pool = await testPool();
  const up = migrationSql.split("-- migrate:down")[0] ?? "";
  await withTestTransaction(pool, async (client) => {
    await client.query(up);
    const tables = await client.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema='public' AND table_name IN
        ('payment_method_credentials','payment_qr_versions','admin_reauth_proofs')
        ORDER BY table_name`,
    );
    assert.deepEqual(
      tables.rows.map((r) => r.table_name),
      ["admin_reauth_proofs", "payment_method_credentials", "payment_qr_versions"],
    );
    const trig = await client.query<{ tgname: string }>(
      `SELECT tgname FROM pg_trigger
        WHERE tgname='trg_payment_qr_versions_immutable' AND NOT tgisinternal`,
    );
    assert.equal(trig.rows.length, 1);
    const def = await client.query<{ def: string }>(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE conname='email_templates_event_type_check'
          AND conrelid='email_templates'::regclass`,
    );
    assert.match(def.rows[0]?.def ?? "", /seguridad\.payment_config_changed/);
  });
});

dbTest("0029: CHECK de formato acepta jpg/jpeg/png y rechaza webp", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    await ensureBinanceMethod(client);
    const user = await client.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, role)
       VALUES ($1, 'x', 'admin') RETURNING id`,
      [`qr-format-${Date.now()}@example.com`],
    );
    const inserter = async (format: string) =>
      client.query(
        `INSERT INTO payment_qr_versions
          (method_code, version, status, public_id, format, width, height, bytes, sha256, created_by)
         VALUES ('binance', 1, 'draft', 'payments/qr', $1, 10, 10, 10, $2, $3)`,
        [format, Buffer.alloc(32), user.rows[0]!.id],
      );
    await inserter("jpg");
    await assert.rejects(() => inserter("webp"), /payment_qr_versions_format_check/);
  });
});

dbTest("0029: payment_qr_versions es inmutable en asset y DELETE", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    await ensureBinanceMethod(client);
    const user = await client.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, role)
       VALUES ($1, 'x', 'admin') RETURNING id`,
      [`qr-immut-${Date.now()}@example.com`],
    );
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO payment_qr_versions
        (method_code, version, status, public_id, format, width, height, bytes, sha256, created_by)
       VALUES ('binance', 2, 'draft', 'payments/qr2', 'png', 10, 10, 10, $1, $2)
       RETURNING id`,
      [Buffer.alloc(32), user.rows[0]!.id],
    );
    await client.query("SAVEPOINT sp_immutable_asset");
    await assert.rejects(
      () =>
        client.query(
          `UPDATE payment_qr_versions SET public_id='payments/changed' WHERE id=$1`,
          [inserted.rows[0]!.id],
        ),
      /inmutables/,
    );
    await client.query("ROLLBACK TO SAVEPOINT sp_immutable_asset");
    await client.query("SAVEPOINT sp_immutable_delete");
    await assert.rejects(
      () => client.query(`DELETE FROM payment_qr_versions WHERE id=$1`, [inserted.rows[0]!.id]),
      /append-only/,
    );
    await client.query("ROLLBACK TO SAVEPOINT sp_immutable_delete");
    const ok = await client.query(
      `UPDATE payment_qr_versions SET status='published', published_by=$2, published_at=now()
        WHERE id=$1`,
      [inserted.rows[0]!.id, user.rows[0]!.id],
    );
    assert.equal(ok.rowCount, 1);
  });
});

dbTest("0029: un solo published por método (índice parcial)", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    await ensureBinanceMethod(client);
    const user = await client.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, role)
       VALUES ($1, 'x', 'admin') RETURNING id`,
      [`qr-pub-${Date.now()}@example.com`],
    );
    const insert = (version: number) =>
      client.query(
        `INSERT INTO payment_qr_versions
          (method_code, version, status, public_id, format, width, height, bytes, sha256, created_by)
         VALUES ('binance', $1, 'published', 'payments/qr', 'png', 10, 10, 10, $2, $3)`,
        [version, Buffer.alloc(32), user.rows[0]!.id],
      );
    await insert(10);
    await assert.rejects(() => insert(11), /uq_payment_qr_one_published/);
  });
});

dbTest("0029: el email event nuevo pasa el CHECK y uno desconocido falla", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    await client.query(
      `INSERT INTO email_templates
        (key, event_type, subject, body_text, body_html, variables_schema, is_active, version)
       VALUES ('seguridad.payment_config_changed','seguridad.payment_config_changed','s','t','h','[]'::jsonb,true,1)`,
    );
    await assert.rejects(
      () =>
        client.query(
          `INSERT INTO email_templates
            (key, event_type, subject, body_text, body_html, variables_schema, is_active, version)
           VALUES ('raro.x','raro.x','s','t','h','[]'::jsonb,true,1)`,
        ),
      /email_templates_event_type_check/,
    );
  });
});

dbTest("0029: admin_reauth_proofs.session_id cascadea al borrar sesión", async () => {
  const pool = await testPool();
  await withTestTransaction(pool, async (client) => {
    const user = await client.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, role)
       VALUES ($1, 'x', 'admin') RETURNING id`,
      [`qr-session-${Date.now()}@example.com`],
    );
    const session = await client.query<{ id: string }>(
      `INSERT INTO sessions (user_id, token_hash, expires_at)
       VALUES ($1, $2, now() + interval '1 hour') RETURNING id`,
      [user.rows[0]!.id, Buffer.alloc(32)],
    );
    await client.query(
      `INSERT INTO admin_reauth_proofs (user_id, session_id, scope, expires_at)
       VALUES ($1, $2, 'payment_config', now() + interval '5 minutes')`,
      [user.rows[0]!.id, session.rows[0]!.id],
    );
    await client.query(`DELETE FROM sessions WHERE id=$1`, [session.rows[0]!.id]);
    const count = await client.query<{ n: string }>(
      `SELECT count(*) AS n FROM admin_reauth_proofs WHERE session_id=$1`,
      [session.rows[0]!.id],
    );
    assert.equal(count.rows[0]?.n, "0");
  });
});
