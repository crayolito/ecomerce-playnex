/**
 * AC-T1 — CONNECT (nivel 2) + allowlist DELETE (nivel 3).
 * node --test scripts/pg-grants.test.mjs
 *
 * Sin playnex_test / sin fixture → skip (PG_GRANTS_GATED / PG_GRANTS_FIXTURE_GATED).
 * Attempt real en PG cuando hay túnel + grants; no mock permisivo.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  isHappyPathAvailable,
  openHarnessPool,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "./pg-test-harness.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const GRANTS_PROBE_ROLE = "playnex_grants_probe";
const ALLOWLIST_DELETE = Object.freeze([
  "product_images",
  "jobs",
  "provider_requests",
]);

/** Matriz CONNECT esperada (rol → bases con CONNECT). */
const CONNECT_MATRIX = Object.freeze([
  {
    role: "playnex_app_prod",
    allow: ["playnexstore"],
    deny: ["playnexstore_qa", "playnex_test"],
  },
  {
    role: "playnex_migrator_prod",
    allow: ["playnexstore"],
    deny: ["playnexstore_qa", "playnex_test"],
  },
  {
    role: "playnex_app_qa",
    allow: ["playnexstore_qa"],
    deny: ["playnexstore", "playnex_test"],
  },
  {
    role: "playnex_migrator_qa",
    allow: ["playnexstore_qa"],
    deny: ["playnexstore", "playnex_test"],
  },
  {
    role: "playnex_test",
    allow: ["playnex_test"],
    deny: ["playnexstore", "playnexstore_qa"],
  },
]);

function isPgUnreachable(err) {
  const msg = err instanceof Error ? err.message : String(err);
  return /ECONNREFUSED|ENOTFOUND|password authentication|does not exist|timeout|terminated/i.test(
    msg,
  );
}

function isInsufficientPrivilege(err) {
  const code = err && typeof err === "object" ? err.code : undefined;
  const msg = err instanceof Error ? err.message : String(err);
  return code === "42501" || /insufficient_privilege/i.test(msg);
}

/**
 * @param {import('node:test').TestContext} t
 * @returns {Promise<{ pool: import('pg').Pool } | null>}
 */
async function openOrSkip(t) {
  const url = resolveTestDatabaseUrl();
  if (!url || !isHappyPathAvailable()) {
    if (process.env.PLAYNEX_REQUIRE_DB === "1") {
      assert.fail(
        "PLAYNEX_REQUIRE_DB=1: sin DATABASE_URL_TEST/DATABASE_URL válido — fail-closed (Docker local :5433).",
      );
    }
    console.log(
      "PG_GRANTS_GATED: sin DATABASE_URL_TEST/DATABASE_URL válido a playnex_test — CONNECT/DELETE diferidos.",
    );
    t.skip("playnex_test no disponible");
    return null;
  }

  let pool;
  try {
    pool = await openHarnessPool(url);
    // Probe TCP / auth
    await pool.query("SELECT 1");
    return { pool };
  } catch (err) {
    if (pool) {
      try {
        await pool.end();
      } catch {
        /* ignore */
      }
    }
    if (isPgUnreachable(err)) {
      const first = err instanceof Error ? err.message.split("\n")[0] : err;
      if (process.env.PLAYNEX_REQUIRE_DB === "1") {
        assert.fail(`PLAYNEX_REQUIRE_DB=1: PG no alcanzable (${first}) — fail-closed.`);
      }
      console.log(`PG_GRANTS_GATED: PG no alcanzable (${first})`);
      t.skip("PG playnex_test no alcanzable");
      return null;
    }
    throw err;
  }
}

/**
 * @param {import('pg').Pool} pool
 */
async function probeRoleExists(pool) {
  const r = await pool.query(
    `SELECT 1 AS ok FROM pg_roles WHERE rolname = $1`,
    [GRANTS_PROBE_ROLE],
  );
  return r.rowCount === 1;
}

test("AC-T1 CONNECT: matriz 5 roles × bases (GATED sin playnex_test)", async (t) => {
  const opened = await openOrSkip(t);
  if (!opened) return;
  const { pool } = opened;

  try {
    const roleNames = CONNECT_MATRIX.map((row) => row.role);
    const present = await pool.query(
      `SELECT rolname FROM pg_roles WHERE rolname = ANY($1::text[])`,
      [roleNames],
    );
    if (present.rowCount !== roleNames.length) {
      console.log(
        "PG_GRANTS_FIXTURE_GATED: matriz 5 roles incompleta en PG local Docker — CONNECT diferido (solo VPS/fixture completo).",
      );
      t.skip("matriz de roles CONNECT ausente en PG local");
      return;
    }

    for (const row of CONNECT_MATRIX) {
      for (const db of row.allow) {
        const r = await pool.query(
          `SELECT has_database_privilege($1, $2, 'CONNECT') AS ok`,
          [row.role, db],
        );
        assert.equal(
          r.rows[0].ok,
          true,
          `${row.role} debe tener CONNECT en ${db}`,
        );
      }
      for (const db of row.deny) {
        const r = await pool.query(
          `SELECT has_database_privilege($1, $2, 'CONNECT') AS ok`,
          [row.role, db],
        );
        assert.equal(
          r.rows[0].ok,
          false,
          `${row.role} NO debe tener CONNECT en ${db}`,
        );
      }
    }
  } finally {
    await pool.end();
  }
});

test("AC-T1 allowlist DELETE + TRUNCATE vía playnex_grants_probe (GATED)", async (t) => {
  const opened = await openOrSkip(t);
  if (!opened) return;
  const { pool } = opened;

  try {
    const hasProbe = await probeRoleExists(pool);
    if (!hasProbe) {
      console.log(
        `PG_GRANTS_FIXTURE_GATED: falta rol ${GRANTS_PROBE_ROLE} — ver docs/runbook-u11-grants-tests.md`,
      );
      t.skip(`fixture ${GRANTS_PROBE_ROLE} ausente`);
      return;
    }

    // Allowlist: mismos privilegios en una TX (sin error → TX sigue viva).
    await withTestTransaction(pool, async (client) => {
      await client.query(`SET LOCAL ROLE ${GRANTS_PROBE_ROLE}`);
      for (const table of ALLOWLIST_DELETE) {
        // DELETE 0 filas = privilegio OK (no insufficient_privilege)
        await client.query(`DELETE FROM ${table} WHERE false`);
      }
    });

    // Cada assert negativo en SU propia TX: un error PG aborta la TX (25P02).
    await withTestTransaction(pool, async (client) => {
      await client.query(`SET LOCAL ROLE ${GRANTS_PROBE_ROLE}`);
      await assert.rejects(
        () => client.query(`DELETE FROM categories WHERE false`),
        (err) => isInsufficientPrivilege(err),
        "DELETE fuera de allowlist → insufficient_privilege",
      );
    });

    await withTestTransaction(pool, async (client) => {
      await client.query(`SET LOCAL ROLE ${GRANTS_PROBE_ROLE}`);
      await assert.rejects(
        () => client.query(`TRUNCATE TABLE categories`),
        (err) => isInsufficientPrivilege(err),
        "TRUNCATE fuera de allowlist → insufficient_privilege",
      );
    });
  } finally {
    await pool.end();
  }
});

test("veda Must #14: esta unidad no agrega delete UI/runtime de product_images", () => {
  // Assert negativo de diff/recibo: sin código Base que borre product_images ni UI admin.
  const adminDir = join(root, "src/features/admin");
  assert.equal(existsSync(adminDir), true, "admin feature presente");

  /** @param {string} dir */
  function walkJs(dir) {
    /** @type {string[]} */
    const out = [];
    if (!existsSync(dir)) return out;
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const st = statSync(p);
      if (st.isDirectory()) out.push(...walkJs(p));
      else if (/\.(tsx?|jsx?|mjs|cjs)$/.test(name)) out.push(p);
    }
    return out;
  }

  const offenders = [];
  for (const file of walkJs(join(root, "src"))) {
    const text = readFileSync(file, "utf8");
    if (
      /product_images/i.test(text) &&
      /(delete|eliminar).{0,40}(imagen|image|product_images)|(deleteFrom|DELETE FROM).{0,40}product_images/i.test(
        text,
      )
    ) {
      offenders.push(file.replace(root + "\\", "").replace(root + "/", ""));
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `veda Must #14 rota en: ${offenders.join(", ") || "(ninguno)"}`,
  );

  // Esta suite es ACL de grants, no UI/DAL de borrado de imágenes en app
  assert.equal(
    existsSync(join(root, "scripts/pg-grants.test.mjs")),
    true,
  );
  assert.ok(ALLOWLIST_DELETE.includes("product_images"));
});
