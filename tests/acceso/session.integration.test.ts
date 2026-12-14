import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  createEphemeralTestDatabase, dropEphemeralTestDatabase, ensureSchemaOnce,
  isHappyPathAvailable, openHarnessPool, resolveTestDatabaseUrl,
} from "../../scripts/pg-test-harness.mjs";
import { revokeAllSessions } from "../../src/lib/session/revoke-all-sessions.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

test("AC-S4.10 sin DELETE sessions", () => {
  for (const dir of ["src/lib/session", "src/lib/auth"]) {
    for (const f of readdirSync(join(root, dir))) {
      if (!f.endsWith(".ts")) continue;
      assert.doesNotMatch(readFileSync(join(root, dir, f), "utf8"), /DELETE\s+FROM\s+sessions/i, f);
    }
  }
});

test("AC-S4c sessions+purge gated", async (t) => {
  if (!isHappyPathAvailable()) {
    console.log("SESSION_PG_GATED: sin playnex_test — P3.");
    t.skip("playnex_test no disponible");
    return;
  }
  const base = resolveTestDatabaseUrl();
  assert.ok(base);
  ensureSchemaOnce(base);
  const { url } = await createEphemeralTestDatabase("session");
  try {
    const { spawnSync } = await import("node:child_process");
    const up = spawnSync(process.execPath, [join(root, "scripts/dbmate.mjs"), "up"], {
      cwd: root, env: { ...process.env, DATABASE_URL: url, DBMATE_DATABASE_URL: url },
    });
    assert.equal(up.status, 0, String(up.stderr || up.stdout));
    const pool = await openHarnessPool(url);
    try {
      const tables = await pool.query(`SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='sessions'`);
      assert.equal(tables.rowCount, 1);
      assert.equal(typeof (await pool.query(`SELECT purge_expired_sessions() AS n`)).rows[0].n, "number");
    } finally {
      await pool.end();
    }
  } finally {
    await dropEphemeralTestDatabase(url);
  }
});

test("AC-S4.13 concurrencia unit: N revoke-all paralelos → un efecto por sesión", async () => {
  const sessionIds = ["s1", "s2", "s3"];
  const revoked = new Set<string>();
  let calls = 0;
  const client = {
    query: async (sql: string, params: unknown[]) => {
      assert.match(sql, /^UPDATE sessions SET revoked_at = \$1 WHERE user_id = \$2 AND revoked_at IS NULL$/);
      assert.equal(params[1], "u1");
      // Interleaving: todas las llamadas arrancan antes de mutar el estado.
      await Promise.resolve();
      // Sección atómica = row-lock del UPDATE ... WHERE revoked_at IS NULL.
      let rowCount = 0;
      for (const id of sessionIds) {
        if (!revoked.has(id)) { revoked.add(id); rowCount += 1; }
      }
      calls += 1;
      return { rows: [], rowCount };
    },
  };

  const results = await Promise.all(
    Array.from({ length: 5 }, () => revokeAllSessions("u1", { client: client as never })),
  );

  assert.equal(calls, 5);
  assert.equal(revoked.size, sessionIds.length);
  assert.equal(results.reduce((a, b) => a + b, 0), sessionIds.length);
  assert.deepEqual([...results].sort((a, b) => a - b), [0, 0, 0, 0, sessionIds.length]);
});

test("AC-S4.13 concurrencia gated: N revoke-all en paralelo sobre PG real", async (t) => {
  if (!isHappyPathAvailable()) {
    console.log("SESSION_CONCURRENCY_GATED: sin playnex_test — P3.");
    t.skip("playnex_test no disponible");
    return;
  }
  const url = resolveTestDatabaseUrl();
  assert.ok(url);
  ensureSchemaOnce(url);
  const pool = await openHarnessPool(url);
  let userId: string | undefined;
  try {
    const email = `acceso-conc-${Date.now()}-${Math.random().toString(16).slice(2)}@test.local`;
    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id`,
      [email, "not-a-real-hash"],
    );
    const uid = inserted.rows[0]?.id;
    assert.ok(uid);
    userId = uid;

    const sessionCount = 4;
    for (let i = 0; i < sessionCount; i++) {
      await pool.query(
        `INSERT INTO sessions (user_id, token_hash, expires_at)
         VALUES ($1, $2, now() + interval '1 day')`,
        [uid, randomBytes(32)],
      );
    }

    // Cada llamada toma su propia conexión del pool → UPDATEs concurrentes reales.
    const results = await Promise.all(
      Array.from({ length: 8 }, () => revokeAllSessions(uid, { client: pool as never })),
    );

    const remaining = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM sessions WHERE user_id = $1 AND revoked_at IS NULL`,
      [uid],
    );
    assert.equal(remaining.rows[0]?.n, 0);

    const total = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM sessions WHERE user_id = $1`,
      [uid],
    );
    assert.equal(total.rows[0]?.n, sessionCount);
    // Invariante: cada sesión se revoca exactamente una vez (sin doble efecto).
    assert.equal(results.reduce((a, b) => a + b, 0), sessionCount);
  } finally {
    if (userId) {
      await pool.query(`DELETE FROM sessions WHERE user_id = $1`, [userId]);
      await pool.query(`DELETE FROM users WHERE id = $1`, [userId]);
    }
    await pool.end();
  }
});
