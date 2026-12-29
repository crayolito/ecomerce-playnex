/**
 * AC-T1 — CONNECT (nivel 2) + allowlist DELETE (nivel 3) + S2/S3 de hardening.
 * node --test scripts/pg-grants.test.mjs
 *
 * Fixture local propio e idempotente: solo provisiona si el DSN es loopback
 * `:5433` y cluster `playnex-local-test` (guards del harness). Crea roles
 * faltantes y 3 bases efímeras propias (lógicos prod/qa/test), nunca toca
 * `playnex_test` ni bases de otros slots; limpia en `finally` solo lo creado.
 *
 * Sin PG alcanzable: gate documentado (skip) salvo PLAYNEX_REQUIRE_DB=1, que
 * falla cerrado. Con PG local el fixture corre y los casos ejecutan asserts
 * reales (skipped 0) — sin los skips históricos por fixture ausente.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  assertTestClusterIdentity,
  createEphemeralTestDatabase,
  dropEphemeralTestDatabase,
  isHappyPathAvailable,
  openHarnessPool,
  parseDatabaseUrl,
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

/**
 * Matriz CONNECT esperada (rol → bases lógicas). En local cada base lógica se
 * materializa en una base fixture efímera propia; los nombres reales de
 * producción no se asumen existentes en el cluster local.
 */
const CONNECT_MATRIX = Object.freeze([
  {
    role: "playnex_app_prod",
    allow: ["prod"],
    deny: ["qa", "test"],
  },
  {
    role: "playnex_migrator_prod",
    allow: ["prod"],
    deny: ["qa", "test"],
  },
  {
    role: "playnex_app_qa",
    allow: ["qa"],
    deny: ["prod", "test"],
  },
  {
    role: "playnex_migrator_qa",
    allow: ["qa"],
    deny: ["prod", "test"],
  },
  {
    role: "playnex_test",
    allow: ["test"],
    deny: ["prod", "qa"],
  },
]);

const FIXTURE_ROLES = Object.freeze([
  "playnex_app_prod",
  "playnex_migrator_prod",
  "playnex_app_qa",
  "playnex_migrator_qa",
  GRANTS_PROBE_ROLE,
]);

/** Base lógica → label efímero + owner esperado (coherente con la matriz). */
const FIXTURE_DBS = Object.freeze({
  prod: { label: "grants_prod", owner: "playnex_migrator_prod" },
  qa: { label: "grants_qa", owner: "playnex_migrator_qa" },
  test: { label: "grants_test", owner: "playnex_test" },
});

const migration0032Path = join(
  root,
  "db/migrations/0032_hardening_datos_schema_migrations_revoke.sql",
);
const migration0049Path = join(
  root,
  "db/migrations/0049_provider_product_images_app_grants.sql",
);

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

function quoteIdent(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

let fixtureState = null;

async function gateWithoutDb(t, detail) {
  if (process.env.PLAYNEX_REQUIRE_DB === "1") {
    assert.fail(
      `PLAYNEX_REQUIRE_DB=1: ${detail} — fail-closed (Docker local :5433, cluster playnex-local-test).`,
    );
  }
  console.log(`PG_GRANTS_GATED: ${detail}`);
  t.skip(detail);
}

async function captureSentinel(pool) {
  const roles = await pool.query(
    `SELECT rolname, rolsuper, rolcanlogin, rolcreatedb, rolcreaterole,
            rolreplication, rolbypassrls
     FROM pg_roles
     WHERE rolname LIKE 'playnex%'
     ORDER BY rolname`,
  );
  const databases = await pool.query(
    `SELECT datname, pg_get_userbyid(datdba) AS owner,
            coalesce(datacl::text, '') AS acl
     FROM pg_database
     WHERE datname NOT IN ('template0', 'template1')
     ORDER BY datname`,
  );
  const baseAcl = await pool.query(
    `SELECT c.relname, coalesce(c.relacl::text, '') AS relacl
     FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'S')
     ORDER BY c.relkind, c.relname`,
  );
  return {
    roles: roles.rows,
    databases: databases.rows,
    baseAcl: baseAcl.rows,
  };
}

function isDependentObjectsError(err) {
  return Boolean(err && typeof err === "object" && err.code === "2BP01");
}

async function cleanupFixture(state) {
  if (!state || state.closed) return;
  state.closed = true;
  const errors = [];
  if (state.testPool) {
    try {
      await state.testPool.end();
    } catch (err) {
      errors.push(err);
    }
  }
  for (const eph of Object.values(state.dbs ?? {})) {
    try {
      await dropEphemeralTestDatabase(eph.url);
    } catch (err) {
      errors.push(err);
    }
  }
  if (state.pool) {
    for (const role of [...(state.createdRoles ?? [])].reverse()) {
      try {
        await state.pool.query(`DROP ROLE IF EXISTS ${quoteIdent(role)}`);
      } catch (err) {
        if (isDependentObjectsError(err)) {
          // Otro slot/base del cluster local ya referencia este rol compartido
          // (p. ej. 0033 en una base efímera de otro worktree). No se tocan
          // objetos ajenos: el rol queda como fixture compartido del cluster.
          state.retainedRoles.push(role);
          continue;
        }
        errors.push(err);
      }
    }
    try {
      await state.pool.end();
    } catch (err) {
      errors.push(err);
    }
  }
  if (fixtureState === state) fixtureState = null;
  if (errors.length > 0) {
    throw errors[0];
  }
}

/**
 * Provisiona el fixture local una vez por corrida (idempotente y aislado).
 * Devuelve null si el runner queda gateado (sin PG) o hace fail-closed.
 * @param {import('node:test').TestContext} t
 */
async function ensureFixture(t) {
  if (fixtureState && !fixtureState.closed) return fixtureState;

  const url = resolveTestDatabaseUrl();
  if (!url || !isHappyPathAvailable()) {
    await gateWithoutDb(
      t,
      "sin DATABASE_URL_TEST/DATABASE_URL válido a playnex_test",
    );
    return null;
  }

  let pool;
  try {
    pool = await openHarnessPool(url);
    await pool.query("SELECT 1");
    // Guard duro de cluster: nunca provisionar fuera de playnex-local-test.
    assertTestClusterIdentity(url);
  } catch (err) {
    if (pool) {
      try {
        await pool.end();
      } catch {
        /* ignore */
      }
    }
    const detail = err instanceof Error ? err.message.split("\n")[0] : String(err);
    if (isPgUnreachable(err) || detail.includes("cluster_name")) {
      if (process.env.PLAYNEX_REQUIRE_DB === "1") {
        assert.fail(`PLAYNEX_REQUIRE_DB=1: ${detail} — fail-closed.`);
      }
      console.log(`PG_GRANTS_GATED: ${detail}`);
      t.skip(detail);
      return null;
    }
    throw err;
  }

  const state = {
    baseUrl: url,
    pool,
    createdRoles: [],
    retainedRoles: [],
    dbs: {},
    testPool: null,
    closed: false,
    sentinel: null,
  };

  try {
    state.sentinel = await captureSentinel(pool);

    for (const role of FIXTURE_ROLES) {
      const exists = await pool.query(
        `SELECT 1 FROM pg_roles WHERE rolname = $1`,
        [role],
      );
      if (exists.rowCount === 0) {
        await pool.query(
          `CREATE ROLE ${quoteIdent(role)} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`,
        );
        state.createdRoles.push(role);
      }
    }

    for (const [logical, cfg] of Object.entries(FIXTURE_DBS)) {
      const eph = await createEphemeralTestDatabase(cfg.label, {
        bootstrap: false,
        baseUrl: url,
      });
      state.dbs[logical] = eph;
      const dbName = parseDatabaseUrl(eph.url).database;
      await pool.query(
        `ALTER DATABASE ${quoteIdent(dbName)} OWNER TO ${quoteIdent(cfg.owner)}`,
      );
      await pool.query(
        `REVOKE CONNECT ON DATABASE ${quoteIdent(dbName)} FROM PUBLIC`,
      );
      for (const row of CONNECT_MATRIX) {
        if (row.allow.includes(logical)) {
          await pool.query(
            `GRANT CONNECT ON DATABASE ${quoteIdent(dbName)} TO ${quoteIdent(row.role)}`,
          );
        }
      }
    }

    // La base fixture "test" lleva el esquema real (migraciones 0001..0033).
    const testFixture = state.dbs.test;
    const boot = spawnSync(
      process.execPath,
      [join(root, "scripts/pg-test-bootstrap.mjs")],
      {
        cwd: root,
        env: {
          ...process.env,
          DATABASE_URL: testFixture.url,
          DBMATE_DATABASE_URL: testFixture.url,
        },
        encoding: "utf8",
      },
    );
    if (boot.status !== 0) {
      throw new Error(
        `bootstrap fixture test falló (exit ${boot.status}): ${boot.stderr || boot.stdout}`,
      );
    }

    state.testPool = await openHarnessPool(testFixture.url);

    // Probe: DELETE solo en el allowlist fixture; sin DELETE fuera ni TRUNCATE.
    await state.testPool.query(
      `GRANT USAGE ON SCHEMA public TO ${quoteIdent(GRANTS_PROBE_ROLE)}`,
    );
    await state.testPool.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE
         ON TABLE ${ALLOWLIST_DELETE.map(quoteIdent).join(", ")}
         TO ${quoteIdent(GRANTS_PROBE_ROLE)}`,
    );

    // Los migradores pueden crear objetos futuros en el schema para probar el default ACL.
    await state.testPool.query(
      `GRANT CREATE ON SCHEMA public TO playnex_migrator_prod, playnex_migrator_qa`,
    );

    fixtureState = state;
    return state;
  } catch (err) {
    await cleanupFixture(state);
    throw err;
  }
}

async function aclHasExplicitConnect(pool, role, dbName) {
  const r = await pool.query(
    `SELECT EXISTS (
       SELECT 1
       FROM pg_database d
       CROSS JOIN LATERAL aclexplode(
         coalesce(d.datacl, acldefault('d', d.datdba))
       ) a
       JOIN pg_roles g ON g.oid = a.grantee
       WHERE d.datname = $2
         AND g.rolname = $1
         AND a.privilege_type = 'CONNECT'
     ) AS ok`,
    [role, dbName],
  );
  return r.rows[0].ok;
}

async function aclPublicHasConnect(pool, dbName) {
  const r = await pool.query(
    `SELECT EXISTS (
       SELECT 1
       FROM pg_database d
       CROSS JOIN LATERAL aclexplode(
         coalesce(d.datacl, acldefault('d', d.datdba))
       ) a
       WHERE d.datname = $1
         AND a.grantee = 0
         AND a.privilege_type = 'CONNECT'
     ) AS ok`,
    [dbName],
  );
  return r.rows[0].ok;
}

test.after(async () => {
  try {
    await cleanupFixture(fixtureState);
  } catch (err) {
    console.error("PG_GRANTS cleanup falló:", err);
  }
});

test("AC-T1 CONNECT: matriz 5 roles × bases fixture (sin skips de fixture)", async (t) => {
  const fixture = await ensureFixture(t);
  if (!fixture) return;
  const { pool } = fixture;

  const roleNames = CONNECT_MATRIX.map((row) => row.role);
  const roles = await pool.query(
    `SELECT rolname, rolsuper FROM pg_roles WHERE rolname = ANY($1::text[])`,
    [roleNames],
  );
  assert.equal(
    roles.rowCount,
    roleNames.length,
    `matriz de roles incompleta: faltan ${roleNames.filter(
      (n) => !roles.rows.some((r) => r.rolname === n),
    )}`,
  );
  const superByRole = new Map(
    roles.rows.map((r) => [r.rolname, Boolean(r.rolsuper)]),
  );

  for (const [logical, eph] of Object.entries(fixture.dbs)) {
    const dbName = parseDatabaseUrl(eph.url).database;
    assert.equal(
      await aclPublicHasConnect(pool, dbName),
      false,
      `${logical}: PUBLIC no debe tener CONNECT`,
    );
  }

  for (const row of CONNECT_MATRIX) {
    const all = [...row.allow, ...row.deny];
    for (const logical of all) {
      const dbName = parseDatabaseUrl(fixture.dbs[logical].url).database;
      const expected = row.allow.includes(logical);
      if (superByRole.get(row.role)) {
        // Superusuario del cluster local (playnex_test) bypassa ACL:
        // se verifica la matriz sobre el ACL explícito de la base.
        assert.equal(
          await aclHasExplicitConnect(pool, row.role, dbName),
          expected,
          `${row.role} (superusuario) CONNECT explícito en fixture ${logical} debe ser ${expected}`,
        );
      } else {
        const r = await pool.query(
          `SELECT has_database_privilege($1, $2, 'CONNECT') AS ok`,
          [row.role, dbName],
        );
        assert.equal(
          r.rows[0].ok,
          expected,
          `${row.role} CONNECT en fixture ${logical} debe ser ${expected}`,
        );
      }
    }
  }
});

test("AC-T1 allowlist DELETE + TRUNCATE + S2/S3 en fixture local", async (t) => {
  const fixture = await ensureFixture(t);
  if (!fixture) return;
  const { testPool } = fixture;

  // Allowlist: DELETE permitido en las 3 tablas fixture (sin error).
  await withTestTransaction(testPool, async (client) => {
    await client.query(`SET LOCAL ROLE ${GRANTS_PROBE_ROLE}`);
    for (const table of ALLOWLIST_DELETE) {
      await client.query(`DELETE FROM ${quoteIdent(table)} WHERE false`);
    }
  });

  // Fuera del allowlist: DELETE denegado.
  await withTestTransaction(testPool, async (client) => {
    await client.query(`SET LOCAL ROLE ${GRANTS_PROBE_ROLE}`);
    await assert.rejects(
      () => client.query(`DELETE FROM categories WHERE false`),
      (err) => isInsufficientPrivilege(err),
      "DELETE fuera de allowlist → insufficient_privilege",
    );
  });

  // TRUNCATE denegado (incluida una tabla del allowlist DELETE).
  for (const table of ["categories", ...ALLOWLIST_DELETE]) {
    await withTestTransaction(testPool, async (client) => {
      await client.query(`SET LOCAL ROLE ${GRANTS_PROBE_ROLE}`);
      await assert.rejects(
        () => client.query(`TRUNCATE TABLE ${quoteIdent(table)}`),
        (err) => isInsufficientPrivilege(err),
        `TRUNCATE ${table} → insufficient_privilege`,
      );
    });
  }

  // S2: REVOKE UPDATE en schema_migrations; UPDATE como rol app → 42501.
  const migration0032 = readFileSync(migration0032Path, "utf8");
  const up0032 = migration0032.slice(
    migration0032.indexOf("-- migrate:up") + "-- migrate:up".length,
    migration0032.indexOf("-- migrate:down"),
  );
  await withTestTransaction(testPool, async (client) => {
    await client.query(
      `GRANT SELECT, INSERT, UPDATE ON TABLE public.schema_migrations TO playnex_app_qa`,
    );
    const before = await client.query(
      `SELECT has_table_privilege('playnex_app_qa', 'public.schema_migrations', 'UPDATE') AS upd`,
    );
    assert.equal(before.rows[0].upd, true);
    await client.query(up0032);
    await client.query(up0032); // idempotente
    const after = await client.query(
      `SELECT has_table_privilege('playnex_app_qa', 'public.schema_migrations', 'SELECT') AS sel,
              has_table_privilege('playnex_app_qa', 'public.schema_migrations', 'INSERT') AS ins,
              has_table_privilege('playnex_app_qa', 'public.schema_migrations', 'UPDATE') AS upd,
              has_table_privilege('playnex_app_qa', 'public.schema_migrations', 'DELETE') AS del,
              has_table_privilege('playnex_app_qa', 'public.schema_migrations', 'TRUNCATE') AS trc`,
    );
    assert.deepEqual(after.rows[0], {
      sel: true,
      ins: true,
      upd: false,
      del: false,
      trc: false,
    });
    await client.query(`SET LOCAL ROLE playnex_app_qa`);
    const read = await client.query(
      `SELECT count(*)::int AS n FROM public.schema_migrations`,
    );
    assert.ok((read.rows[0]?.n ?? 0) > 0);
    await client.query("SAVEPOINT sp_s2_update");
    await assert.rejects(
      () => client.query(`UPDATE public.schema_migrations SET version = version`),
      (err) => isInsufficientPrivilege(err),
      "UPDATE schema_migrations como rol app → 42501",
    );
    await client.query("ROLLBACK TO SAVEPOINT sp_s2_update");
  });

  // S3: default ACL por par migrador→app; tabla/secuencia futura sin DELETE/TRUNCATE.
  const defaults = await testPool.query(
    `SELECT owner.rolname AS migrator, grantee.rolname AS app,
            d.defaclobjtype::text AS objtype, a.privilege_type AS privilege
     FROM pg_default_acl d
     JOIN pg_roles owner ON owner.oid = d.defaclrole
     JOIN pg_namespace n ON n.oid = d.defaclnamespace
     CROSS JOIN LATERAL aclexplode(d.defaclacl) a
     JOIN pg_roles grantee ON grantee.oid = a.grantee
     WHERE n.nspname = 'public'
       AND owner.rolname IN ('playnex_migrator_prod', 'playnex_migrator_qa')
       AND grantee.rolname IN ('playnex_app_prod', 'playnex_app_qa')
     ORDER BY 1, 2, 3, 4`,
  );
  for (const [migrator, app] of [
    ["playnex_migrator_prod", "playnex_app_prod"],
    ["playnex_migrator_qa", "playnex_app_qa"],
  ]) {
    const rows = defaults.rows.filter(
      (r) => r.migrator === migrator && r.app === app,
    );
    assert.deepEqual(
      rows.filter((r) => r.objtype === "r").map((r) => r.privilege),
      ["INSERT", "SELECT", "UPDATE"],
      `${migrator}→${app}: default ACL de tablas solo SELECT/INSERT/UPDATE`,
    );
    assert.deepEqual(
      rows.filter((r) => r.objtype === "S").map((r) => r.privilege),
      ["SELECT", "USAGE"],
      `${migrator}→${app}: default ACL de secuencias solo USAGE/SELECT`,
    );
  }

  for (const [migrator, app, table] of [
    ["playnex_migrator_prod", "playnex_app_prod", "future_grants_prod_probe"],
    ["playnex_migrator_qa", "playnex_app_qa", "future_grants_qa_probe"],
  ]) {
    await withTestTransaction(testPool, async (client) => {
      await client.query(`SET LOCAL ROLE ${migrator}`);
      await client.query(
        `CREATE TABLE public.${quoteIdent(table)} (
           id bigserial PRIMARY KEY,
           note text
         )`,
      );
      const priv = await client.query(
        `SELECT has_table_privilege($1, $2, 'SELECT') AS sel,
                has_table_privilege($1, $2, 'INSERT') AS ins,
                has_table_privilege($1, $2, 'UPDATE') AS upd,
                has_table_privilege($1, $2, 'DELETE') AS del,
                has_table_privilege($1, $2, 'TRUNCATE') AS trc`,
        [app, `public.${table}`],
      );
      assert.deepEqual(priv.rows[0], {
        sel: true,
        ins: true,
        upd: true,
        del: false,
        trc: false,
      });
      const seqPriv = await client.query(
        `SELECT has_sequence_privilege($1, $2, 'USAGE') AS usage,
                has_sequence_privilege($1, $2, 'SELECT') AS sel,
                has_sequence_privilege($1, $2, 'UPDATE') AS upd`,
        [app, `public.${table}_id_seq`],
      );
      assert.deepEqual(seqPriv.rows[0], { usage: true, sel: true, upd: false });
    });
  }
});

test("AC-T4 app grants provider_product_images: idempotencia, mínimo privilegio y reversa", async (t) => {
  const fixture = await ensureFixture(t);
  if (!fixture) return;
  const migration = readFileSync(migration0049Path, "utf8");
  const upStart = migration.indexOf("-- migrate:up");
  const downStart = migration.indexOf("-- migrate:down");
  assert.ok(upStart >= 0 && downStart > upStart, "0049 declara up y down");
  const up = migration.slice(upStart + "-- migrate:up".length, downStart);
  const down = migration.slice(downStart + "-- migrate:down".length);
  const appRoles = ["playnex_app_prod", "playnex_app_qa"];

  await withTestTransaction(fixture.testPool, async (client) => {
    const readPrivileges = async (role) => {
      const result = await client.query(
        `SELECT has_table_privilege($1, 'public.provider_product_images', 'SELECT') AS sel,
                has_table_privilege($1, 'public.provider_product_images', 'INSERT') AS ins,
                has_table_privilege($1, 'public.provider_product_images', 'UPDATE') AS upd,
                has_table_privilege($1, 'public.provider_product_images', 'DELETE') AS del,
                has_table_privilege($1, 'public.provider_product_images', 'TRUNCATE') AS trc`,
        [role],
      );
      return result.rows[0];
    };
    const before = new Map(
      await Promise.all(appRoles.map(async (role) => [role, await readPrivileges(role)])),
    );

    await client.query(up);
    await client.query(up);
    for (const role of appRoles) {
      assert.deepEqual(
        await readPrivileges(role),
        { sel: true, ins: true, upd: true, del: false, trc: false },
        `${role}: provider_product_images permite solo SELECT/INSERT/UPDATE`,
      );
    }

    await client.query(down);
    for (const role of appRoles) {
      assert.deepEqual(
        await readPrivileges(role),
        before.get(role),
        `${role}: down revierte solamente el ACL creado por 0049`,
      );
    }
  });
});

test("AC-T5 app grants 0055: billetera, pagos tardíos y sync Binance sin permisos previos", async (t) => {
  const fixture = await ensureFixture(t);
  if (!fixture) return;
  const migration = readFileSync(
    join(root, "db/migrations/0055_wallet_payments_app_grants.sql"),
    "utf8",
  );
  const up = migration.slice(
    migration.indexOf("-- migrate:up") + "-- migrate:up".length,
    migration.indexOf("-- migrate:down"),
  );
  const tables = ["wallet_topups", "payment_late_confirmations", "binance_sapi_sync_state"];
  const roles = ["playnex_app_prod", "playnex_app_qa"];

  await withTestTransaction(fixture.testPool, async (client) => {
    const readPrivileges = async (role, table) => {
      const result = await client.query(
        `SELECT p, has_table_privilege($1, 'public.' || $2, p) AS ok
         FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) p`,
        [role, table],
      );
      return result.rows.filter((row) => row.ok).map((row) => row.p).sort();
    };
    for (const role of roles) {
      for (const table of tables) {
        await client.query(`REVOKE ALL ON TABLE public.${table} FROM ${role}`);
        assert.deepEqual(await readPrivileges(role, table), [], `${role}/${table}: parte sin permisos`);
      }
    }

    await client.query(up);
    await client.query(up);
    for (const role of roles) {
      for (const table of tables) {
        assert.deepEqual(
          await readPrivileges(role, table),
          ["INSERT", "SELECT", "UPDATE"],
          `${role}/${table}: solo SELECT/INSERT/UPDATE`,
        );
      }
    }
  });
});

test("AC-T1 centinela: fixture no altera objetos ajenos y limpia todo (idempotente)", async (t) => {
  const fixture = await ensureFixture(t);
  if (!fixture) return;

  // Mientras el fixture existe, la base del slot y los roles preexistentes no cambiaron.
  const during = await captureSentinel(fixture.pool);
  assert.deepEqual(
    during.baseAcl,
    fixture.sentinel.baseAcl,
    "ACL/tablas de la base de test del slot sin cambios por el fixture",
  );
  const beforeByRole = new Map(
    fixture.sentinel.roles.map((r) => [r.rolname, r]),
  );
  for (const role of during.roles) {
    if (beforeByRole.has(role.rolname)) {
      assert.deepEqual(
        role,
        beforeByRole.get(role.rolname),
        `rol preexistente ${role.rolname} sin cambios de atributos`,
      );
    }
  }

  const retainedAttributes = new Map(
    during.roles
      .filter((r) => fixture.createdRoles.includes(r.rolname))
      .map((r) => [r.rolname, r]),
  );
  await cleanupFixture(fixture);

  const afterPool = await openHarnessPool(fixture.baseUrl);
  try {
    const after = await captureSentinel(afterPool);
    const sentinelRoleNames = new Set(fixture.sentinel.roles.map((r) => r.rolname));
    const retained = [...fixture.retainedRoles].sort();
    const extraRoles = after.roles
      .filter((r) => !sentinelRoleNames.has(r.rolname))
      .map((r) => r.rolname)
      .sort();
    assert.deepEqual(
      extraRoles,
      retained,
      "tras cleanup: solo pueden quedar roles referenciados por otras bases del cluster",
    );
    for (const role of retained) {
      const row = after.roles.find((r) => r.rolname === role);
      assert.deepEqual(
        row,
        retainedAttributes.get(role),
        `rol compartido ${role} conserva atributos del fixture`,
      );
    }
    assert.deepEqual(
      after.databases,
      fixture.sentinel.databases,
      "tras cleanup: bases globales iguales al estado inicial",
    );
    assert.deepEqual(
      after.baseAcl,
      fixture.sentinel.baseAcl,
      "tras cleanup: ACL/tablas de la base del slot sin cambios",
    );
  } finally {
    await afterPool.end();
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
