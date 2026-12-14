/**
 * AC-M1 / AC-P2 / AC-G4 (índice) — 0006_antifraude.sql: archivo + schema gated playnex_test.
 * Todo dato de prueba vive en una TX con ROLLBACK (las tablas son append-only: no se pueden limpiar).
 * node --import ./scripts/stub-server-only.mjs --experimental-strip-types --test tests/antifraud/migration-0006.test.ts
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import pg from "pg";
import {
  assertAllowedTestDsn,
  assertLocalTestDbUrl,
  createEphemeralTestDatabase,
  dropEphemeralTestDatabase,
  isHappyPathAvailable,
  resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const migrationPath = join(root, "db/migrations/0006_antifraude.sql");

function withSslDisable(url: string): string {
  const u = new URL(url);
  if (!u.searchParams.has("sslmode")) u.searchParams.set("sslmode", "disable");
  return u.toString();
}

test("AC-M1 archivo 0006 aditivo, núcleo A + capa B, sin CASCADE ni tocar orders", () => {
  assert.equal(existsSync(migrationPath), true);
  const raw = readFileSync(migrationPath, "utf8");
  assert.match(raw, /migrate:up/);
  assert.match(raw, /migrate:down/);
  // Los asserts negativos miran SQL, no comentarios.
  const sql = raw.replace(/--.*$/gm, "");
  for (const t of [
    "fraud_settings",
    "fraud_decisions",
    "antifraud_events",
    "antifraud_blocked_ips",
    "antifraud_blocked_domains",
    "registration_ip_observations",
    "user_device_fingerprints",
    "checkout_device_context",
  ]) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS ${t}\\b`));
    assert.match(sql, new RegExp(`DROP TABLE IF EXISTS ${t};`));
  }
  assert.match(sql, /forbid_mutation/);
  assert.match(sql, /uq_fraud_decisions_assessment_per_order/);
  assert.match(sql, /uq_fraud_decisions_resolution_per_order/);
  assert.match(sql, /uq_user_device_fingerprints/);
  // DELETE explícito solo en tablas operativas; A sigue append-only.
  assert.match(sql, /GRANT SELECT, INSERT, DELETE ON antifraud_blocked_ips, antifraud_blocked_domains/);
  assert.match(sql, /GRANT SELECT, INSERT, DELETE ON registration_ip_observations/);
  assert.match(sql, /REVOKE UPDATE, DELETE, TRUNCATE ON fraud_decisions, antifraud_events/);
  assert.doesNotMatch(sql, /\bCASCADE\b/i);
  assert.doesNotMatch(sql, /\bALTER\s+TABLE\s+orders\b/i);
  assert.doesNotMatch(sql, /GRANT[^;]*DELETE[^;]*(fraud_decisions|antifraud_events)/i);
});

test("AC-M1/P2/G4 esquema gated playnex_test", async (t) => {
  if (!isHappyPathAvailable()) {
    console.log("MIGRATION_0006_GATED: sin playnex_test");
    t.skip("playnex_test no disponible");
    return;
  }
  const base = resolveTestDatabaseUrl();
  assert.ok(base);
  assertAllowedTestDsn(base);
  assertLocalTestDbUrl(base);
  const { url: rawUrl } = await createEphemeralTestDatabase("mig0006");
  try {
    const url = withSslDisable(rawUrl);

    const up = spawnSync(process.execPath, [join(root, "scripts/dbmate.mjs"), "up"], {
      cwd: root,
      env: { ...process.env, DATABASE_URL: url, DBMATE_DATABASE_URL: url },
      encoding: "utf8",
    });
    assert.equal(up.status, 0, up.stderr || up.stdout);

    const pool = new pg.Pool({ connectionString: url, max: 1 });
    const db = await pool.connect();
    const expectFail = async (name: string, sql: string, params: unknown[], re: RegExp) => {
      await db.query("SAVEPOINT sp");
      await assert.rejects(() => db.query(sql, params), re, name);
      await db.query("ROLLBACK TO SAVEPOINT sp");
    };

    try {
    // Seed singleton: enabled=false, montos NULL, defaults de spec.
    const seed = await db.query(`SELECT * FROM fraud_settings`);
    assert.equal(seed.rowCount, 1);
    const s = seed.rows[0];
    assert.equal(s.enabled, false);
    assert.equal(s.high_value_threshold_bob, null);
    assert.equal(s.manual_review_threshold_bob, null);
    assert.deepEqual(
      [s.score_delay_at, s.score_hold_at, s.delay_minutes],
      [31, 51, 30],
    );
    assert.deepEqual(
      [
        s.points_high_value, s.points_manual_review, s.points_new_account,
        s.points_first_purchase, s.points_burst, s.points_crypto,
      ],
      [30, 20, 20, 10, 15, 5],
    );
    assert.equal(s.block_ip_enabled, false);
    assert.equal(s.max_accounts_per_ip_24h, 3);
    assert.equal(s.max_accounts_per_fingerprint, 1);

    // Capa B: tablas presentes (aplicadas por la misma 0006).
    const tables = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = ANY($1::text[])
       ORDER BY table_name`,
      [["antifraud_blocked_ips", "antifraud_blocked_domains", "registration_ip_observations",
        "user_device_fingerprints", "checkout_device_context"]],
    );
    assert.deepEqual(
      tables.rows.map((r) => r.table_name),
      [
        "antifraud_blocked_domains",
        "antifraud_blocked_ips",
        "checkout_device_context",
        "registration_ip_observations",
        "user_device_fingerprints",
      ],
    );

    // Listas y operativas B: probar constraints y grants dentro de una TX con ROLLBACK.
    await db.query("BEGIN");
    try {
      // Listas: unicidad y rechazo de IP/dominio duplicado.
      await db.query(
        `INSERT INTO antifraud_blocked_ips (ip, reason) VALUES ('203.0.113.9', 'prueba')`,
      );
      await expectFail(
        "IP duplicada",
        `INSERT INTO antifraud_blocked_ips (ip) VALUES ('203.0.113.9')`,
        [], /uq_|duplicate key|unique/i,
      );
      await expectFail("IP inválida", `INSERT INTO antifraud_blocked_ips (ip) VALUES ('no-es-ip')`, [], /inet|invalid/i);
      await db.query(`INSERT INTO antifraud_blocked_domains (domain) VALUES ('desechable.test')`);
      await expectFail(
        "dominio duplicado (citext)",
        `INSERT INTO antifraud_blocked_domains (domain) VALUES ('DESECHABLE.test')`,
        [], /uq_|duplicate key|unique/i,
      );

      // Fingerprints: solo hash SHA-256 hex de 64.
      const fpUser = await db.query<{ id: string }>(
        `INSERT INTO users (email, password_hash) VALUES ('fp-a1@example.test', 'x') RETURNING id`,
      );
      const fpUserId = fpUser.rows[0].id;
      await db.query(
        `INSERT INTO user_device_fingerprints (user_id, fingerprint_hash) VALUES ($1, $2)`,
        [fpUserId, "a".repeat(64)],
      );
      await expectFail(
        "hash no hex",
        `INSERT INTO user_device_fingerprints (user_id, fingerprint_hash) VALUES ($1, 'zz')`,
        [fpUserId], /fingerprint_hash|check/i,
      );
      await expectFail(
        "fingerprint duplicado por usuario",
        `INSERT INTO user_device_fingerprints (user_id, fingerprint_hash) VALUES ($1, $2)`,
        [fpUserId, "a".repeat(64)], /uq_user_device_fingerprints|duplicate key/i,
      );

      // Operativas B se pueden borrar (grant DELETE) — dentro de la TX del test.
      await db.query(`DELETE FROM registration_ip_observations`);
      await db.query(`DELETE FROM user_device_fingerprints`);
      await db.query(`DELETE FROM checkout_device_context`);
    } finally {
      await db.query("ROLLBACK");
    }

    const orderCols = await db.query(
      `SELECT 1 FROM information_schema.columns
       WHERE table_name = 'orders' AND column_name ILIKE '%fraud%'`,
    );
    assert.equal(orderCols.rowCount, 0);
    const statusCk = await db.query<{ def: string }>(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
       WHERE conrelid = 'public.orders'::regclass AND contype = 'c'
         AND pg_get_constraintdef(oid) LIKE '%pending_payment%'`,
    );
    const literals = [...(statusCk.rows[0]?.def ?? "").matchAll(/'([a-z_]+)'::text/g)]
      .map((m) => m[1])
      .sort();
    assert.deepEqual(literals, [
      "cancelled", "completed", "expired", "fulfilling", "paid", "pending_payment",
    ]);

    await db.query("BEGIN");

    // settings: enable sin montos / banda invertida / manual < high → CHECK.
    await expectFail("enable sin montos", `UPDATE fraud_settings SET enabled = true`, [], /ck_fraud_enable_thresholds/);
    await expectFail(
      "manual < high",
      `UPDATE fraud_settings SET enabled = true, high_value_threshold_bob = 500, manual_review_threshold_bob = 100`,
      [], /ck_fraud_enable_thresholds/,
    );
    await expectFail("bandas", `UPDATE fraud_settings SET score_hold_at = 10`, [], /ck_fraud_bands/);
    await db.query(
      `UPDATE fraud_settings SET enabled = true, high_value_threshold_bob = 500, manual_review_threshold_bob = 500`,
    );
    await expectFail("singleton", `INSERT INTO fraud_settings (id) VALUES (false)`, [], /check|violates/i);

    const order = await db.query<{ id: string }>(
      `INSERT INTO orders (buyer_type, guest_email, subtotal, total, currency, price_audience, fx_rate_to_bob)
       VALUES ('guest', 'a1-fraud@example.test', 10, 10, 'BOB', 'client', 1)
       RETURNING id`,
    );
    const orderId = order.rows[0].id;
    const other = await db.query<{ id: string }>(
      `INSERT INTO orders (buyer_type, guest_email, subtotal, total, currency, price_audience, fx_rate_to_bob)
       VALUES ('guest', 'a1-fraud2@example.test', 10, 10, 'BOB', 'client', 1)
       RETURNING id`,
    );
    const otherId = other.rows[0].id;
    const ins = (id: string, kind: string, outcome: string | null, reason: string | null = null) =>
      db.query(
        `INSERT INTO fraud_decisions (order_id, kind, outcome, reason) VALUES ($1, $2, $3, $4)`,
        [id, kind, outcome, reason],
      );

    // AC-G4 evaluación: una por pedido, de cualquier kind de la etapa.
    await ins(orderId, "assessment", "retencion");
    await expectFail("2da assessment", `INSERT INTO fraud_decisions (order_id, kind, outcome) VALUES ($1,'assessment','normal')`, [orderId], /uq_fraud_decisions_assessment_per_order/);
    await expectFail("skipped tras assessment", `INSERT INTO fraud_decisions (order_id, kind, outcome) VALUES ($1,'skipped','normal')`, [orderId], /uq_fraud_decisions_assessment_per_order/);
    await expectFail("assessment_failed tras assessment", `INSERT INTO fraud_decisions (order_id, kind, outcome) VALUES ($1,'assessment_failed','retencion')`, [orderId], /uq_fraud_decisions_assessment_per_order/);
    await ins(otherId, "assessment_failed", "retencion"); // otro pedido: ok

    // AC-G4 resolución: una por pedido; approve/reject/delay_released excluyentes.
    await ins(orderId, "approved", null);
    await expectFail("2do approve", `INSERT INTO fraud_decisions (order_id, kind) VALUES ($1,'approved')`, [orderId], /uq_fraud_decisions_resolution_per_order/);
    await expectFail("reject tras approve", `INSERT INTO fraud_decisions (order_id, kind, reason) VALUES ($1,'rejected','x')`, [orderId], /uq_fraud_decisions_resolution_per_order/);
    await expectFail("delay_released tras approve", `INSERT INTO fraud_decisions (order_id, kind) VALUES ($1,'delay_released')`, [orderId], /uq_fraud_decisions_resolution_per_order/);

    // CHECKs de forma.
    await expectFail("assessment sin outcome", `INSERT INTO fraud_decisions (order_id, kind) VALUES ($1,'assessment')`, [otherId], /ck_fraud_decisions_outcome/);
    await expectFail("reject sin motivo", `INSERT INTO fraud_decisions (order_id, kind, reason) VALUES ($1,'rejected','  ')`, [otherId], /ck_fraud_decisions_reject_reason/);
    await expectFail("kind inválido", `INSERT INTO fraud_decisions (order_id, kind) VALUES ($1,'foo')`, [otherId], /check/i);
    await expectFail("actor user sin id", `INSERT INTO fraud_decisions (order_id, kind, actor_type) VALUES ($1,'approved','user')`, [otherId], /ck_fraud_decisions_actor/);

    // AC-P2: append-only en decisions y events.
    await expectFail("UPDATE decisions", `UPDATE fraud_decisions SET score = 1`, [], /append-only/);
    await expectFail("DELETE decisions", `DELETE FROM fraud_decisions`, [], /append-only/);
    await db.query(
      `INSERT INTO antifraud_events (kind, signal_code, actor_type) VALUES ('probe', 'SKIPPED', 'system')`,
    );
    await expectFail("UPDATE events", `UPDATE antifraud_events SET kind = 'x'`, [], /append-only/);
    await expectFail("DELETE events", `DELETE FROM antifraud_events`, [], /append-only/);
    } finally {
      await db.query("ROLLBACK");
      db.release();
      await pool.end();
    }
  } finally {
    await dropEphemeralTestDatabase(rawUrl);
  }
});
