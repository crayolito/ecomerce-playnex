/**
 * Hardening datos — T2 (S2/S3): REVOKE UPDATE en schema_migrations y ACL por
 * defecto para tablas/secuencias futuras del rol migrador.
 * Estático (migraciones/dump) + integración PG en base efímera aislada.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import pg from "pg";
import {
  createEphemeralTestDatabase,
  dropEphemeralTestDatabase,
  isHappyPathAvailable,
  maintenanceDatabaseUrl,
  parseDatabaseUrl,
  resolveTestDatabaseUrl,
  withTestTransaction,
} from "../../scripts/pg-test-harness.mjs";

const { Pool } = pg;

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const migration0032 = join(
  root,
  "db/migrations/0032_hardening_datos_schema_migrations_revoke.sql",
);
const migration0033 = join(
  root,
  "db/migrations/0033_hardening_datos_default_acl.sql",
);
const schemaPath = join(root, "db/schema.sql");
const hasDb = isHappyPathAvailable();

const QA_APP = "playnex_app_qa";
const QA_MIGRATOR = "playnex_migrator_qa";

function readMigration(path: string): { up: string; down: string } {
  const sql = readFileSync(path, "utf8");
  const idx = sql.indexOf("-- migrate:down");
  assert.ok(idx > 0, `${path}: falta -- migrate:down`);
  return {
    up: sql.slice(sql.indexOf("-- migrate:up") + "-- migrate:up".length, idx),
    down: sql.slice(idx + "-- migrate:down".length),
  };
}

function runBootstrap(url: string) {
  return spawnSync(process.execPath, ["scripts/pg-test-bootstrap.mjs"], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: url, DBMATE_DATABASE_URL: url },
    encoding: "utf8",
  });
}

test("T2 estático: migraciones 0032/0033, guards de rol, idempotencia y dump", () => {
  const m32 = readMigration(migration0032);
  assert.match(
    m32.up,
    /REVOKE UPDATE ON TABLE public\.schema_migrations FROM %I/,
    "0032 revoca UPDATE sobre schema_migrations",
  );
  assert.match(m32.up, /pg_roles/, "0032 guarda por existencia de rol");
  assert.match(m32.up, /'playnex_app_prod', 'playnex_app_qa'/);
  assert.match(m32.up, /FOR UPDATE|REVOKE UPDATE/);
  assert.doesNotMatch(
    m32.up,
    /REVOKE\s+(INSERT|DELETE|TRUNCATE|ALL)/i,
    "0032 solo revoca UPDATE (INSERT queda fuera de alcance)",
  );
  assert.match(
    m32.down,
    /GRANT UPDATE ON TABLE public\.schema_migrations TO %I/,
    "down restaura UPDATE (reversión de ACL)",
  );
  assert.match(m32.up, /pg_class/, "0032 verifica que la tabla exista antes del REVOKE");

  const m33 = readMigration(migration0033);
  assert.match(m33.up, /'playnex_migrator_prod', 'playnex_app_prod'/);
  assert.match(m33.up, /'playnex_migrator_qa', 'playnex_app_qa'/);
  assert.match(m33.up, /pg_roles/);
  assert.match(m33.up, /REVOKE ALL ON TABLES FROM %I/);
  assert.match(m33.up, /GRANT SELECT, INSERT, UPDATE ON TABLES TO %I/);
  assert.match(m33.up, /REVOKE ALL ON SEQUENCES FROM %I/);
  assert.match(m33.up, /GRANT USAGE, SELECT ON SEQUENCES TO %I/);
  assert.doesNotMatch(
    m33.up,
    /GRANT[^;]*(DELETE|TRUNCATE)[^;]*(ON TABLES|ON SEQUENCES)/i,
    "0033 no otorga DELETE/TRUNCATE por defecto",
  );
  assert.match(m33.down, /No-op intencional/);

  const schema = readFileSync(schemaPath, "utf8");
  assert.match(schema, /\('0032'\)/);
  assert.match(schema, /\('0033'\)/);
});

test(
  "T2 PG S2: REVOKE UPDATE en schema_migrations conserva SELECT/INSERT y bloquea UPDATE (42501)",
  { skip: !hasDb },
  async () => {
    const ephemeral = await createEphemeralTestDatabase("hard_acl", { bootstrap: false });
    const baseUrl = resolveTestDatabaseUrl();
    assert.ok(baseUrl);
    const dbName = parseDatabaseUrl(ephemeral.url).database;
    const createdRoles: string[] = [];
    const adminPool = new Pool({ connectionString: ephemeral.url, max: 2 });

    try {
      for (const role of [QA_MIGRATOR, QA_APP]) {
        const exists = await adminPool.query(
          `SELECT 1 FROM pg_roles WHERE rolname = $1`,
          [role],
        );
        if (exists.rowCount === 0) {
          await adminPool.query(
            `CREATE ROLE ${role} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`,
          );
          createdRoles.push(role);
        }
      }

      const boot = runBootstrap(ephemeral.url);
      assert.equal(boot.status, 0, `${boot.stdout}\n${boot.stderr}`);

      await adminPool.query(`GRANT CONNECT ON DATABASE ${dbName} TO ${QA_MIGRATOR}`);
      await adminPool.query(`ALTER SCHEMA public OWNER TO ${QA_MIGRATOR}`);

      const m32 = readMigration(migration0032);

      // Estado pre-migración simulado: la app tenía SELECT/INSERT/UPDATE (default ACL prod).
      await withTestTransaction(adminPool, async (c) => {
        await c.query(
          `GRANT SELECT, INSERT, UPDATE ON TABLE public.schema_migrations TO ${QA_APP}`,
        );
        const before = await c.query<{ sel: boolean; ins: boolean; upd: boolean }>(
          `SELECT has_table_privilege($1, 'public.schema_migrations', 'SELECT') AS sel,
                  has_table_privilege($1, 'public.schema_migrations', 'INSERT') AS ins,
                  has_table_privilege($1, 'public.schema_migrations', 'UPDATE') AS upd`,
          [QA_APP],
        );
        assert.deepEqual(before.rows[0], { sel: true, ins: true, upd: true });

        const versionsBefore = await c.query<{ version: string }>(
          `SELECT version FROM schema_migrations ORDER BY version`,
        );

        await c.query(m32.up);
        await c.query(m32.up); // idempotente

        const after = await c.query<{
          sel: boolean;
          ins: boolean;
          del: boolean;
          trc: boolean;
          upd: boolean;
        }>(
          `SELECT has_table_privilege($1, 'public.schema_migrations', 'SELECT') AS sel,
                  has_table_privilege($1, 'public.schema_migrations', 'INSERT') AS ins,
                  has_table_privilege($1, 'public.schema_migrations', 'DELETE') AS del,
                  has_table_privilege($1, 'public.schema_migrations', 'TRUNCATE') AS trc,
                  has_table_privilege($1, 'public.schema_migrations', 'UPDATE') AS upd`,
          [QA_APP],
        );
        assert.deepEqual(after.rows[0], {
          sel: true,
          ins: true,
          del: false,
          trc: false,
          upd: false,
        });

        const versionsAfter = await c.query<{ version: string }>(
          `SELECT version FROM schema_migrations ORDER BY version`,
        );
        assert.deepEqual(versionsAfter.rows, versionsBefore.rows);
      });

      // SET ROLE app: SELECT funciona y UPDATE falla con insufficient_privilege.
      await withTestTransaction(adminPool, async (c) => {
        await c.query(
          `GRANT SELECT, INSERT, UPDATE ON TABLE public.schema_migrations TO ${QA_APP}`,
        );
        await c.query(m32.up);
        await c.query(`SET LOCAL ROLE ${QA_APP}`);
        const read = await c.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM schema_migrations`,
        );
        assert.ok((read.rows[0]?.n ?? 0) > 0);
        await c.query("SAVEPOINT sp_update");
        await assert.rejects(
          () => c.query(`UPDATE schema_migrations SET version = version`),
          (err: unknown) =>
            typeof err === "object" &&
            err !== null &&
            "code" in err &&
            (err as { code?: string }).code === "42501",
          "UPDATE como rol app debe fallar con SQLSTATE 42501",
        );
        await c.query("ROLLBACK TO SAVEPOINT sp_update");
      });

      // down restaura UPDATE solo a roles existentes.
      await withTestTransaction(adminPool, async (c) => {
        await c.query(m32.down);
        const restored = await c.query<{ upd: boolean }>(
          `SELECT has_table_privilege($1, 'public.schema_migrations', 'UPDATE') AS upd`,
          [QA_APP],
        );
        assert.equal(restored.rows[0]?.upd, true);
        await c.query(m32.up);
      });
    } finally {
      await adminPool.end();
      await dropEphemeralTestDatabase(ephemeral.url);
      if (createdRoles.length > 0) {
        const cleanupPool = new Pool({
          connectionString: maintenanceDatabaseUrl(baseUrl),
          max: 1,
        });
        try {
          for (const role of createdRoles.reverse()) {
            await cleanupPool.query(`DROP ROLE IF EXISTS ${role}`);
          }
        } finally {
          await cleanupPool.end();
        }
      }
    }
  },
);

test(
  "T2 PG S3: default ACL limita tablas futuras a SELECT/INSERT/UPDATE y no altera ACL existentes",
  { skip: !hasDb },
  async () => {
    const ephemeral = await createEphemeralTestDatabase("hard_acl", { bootstrap: false });
    const baseUrl = resolveTestDatabaseUrl();
    assert.ok(baseUrl);
    const dbName = parseDatabaseUrl(ephemeral.url).database;
    const createdRoles: string[] = [];
    const adminPool = new Pool({ connectionString: ephemeral.url, max: 2 });

    try {
      for (const role of [QA_MIGRATOR, QA_APP]) {
        const exists = await adminPool.query(
          `SELECT 1 FROM pg_roles WHERE rolname = $1`,
          [role],
        );
        if (exists.rowCount === 0) {
          await adminPool.query(
            `CREATE ROLE ${role} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`,
          );
          createdRoles.push(role);
        }
      }

      const boot = runBootstrap(ephemeral.url);
      assert.equal(boot.status, 0, `${boot.stdout}\n${boot.stderr}`);

      await adminPool.query(`GRANT CONNECT ON DATABASE ${dbName} TO ${QA_MIGRATOR}`);
      await adminPool.query(`ALTER SCHEMA public OWNER TO ${QA_MIGRATOR}`);

      // Catálogo pg_default_acl: tablas = {INSERT, SELECT, UPDATE}; secuencias = {SELECT, USAGE}.
      const defaults = await adminPool.query<{
        objtype: string;
        privilege: string;
      }>(
        `SELECT d.defaclobjtype::text AS objtype, a.privilege_type AS privilege
         FROM pg_default_acl d
         JOIN pg_roles owner ON owner.oid = d.defaclrole
         JOIN pg_namespace n ON n.oid = d.defaclnamespace
         CROSS JOIN LATERAL aclexplode(d.defaclacl) a
         JOIN pg_roles grantee ON grantee.oid = a.grantee
         WHERE owner.rolname = $1
           AND n.nspname = 'public'
           AND grantee.rolname = $2
         ORDER BY 1, 2`,
        [QA_MIGRATOR, QA_APP],
      );
      const tablePrivs = defaults.rows
        .filter((r) => r.objtype === "r")
        .map((r) => r.privilege);
      const seqPrivs = defaults.rows
        .filter((r) => r.objtype === "S")
        .map((r) => r.privilege);
      assert.deepEqual(tablePrivs, ["INSERT", "SELECT", "UPDATE"]);
      assert.deepEqual(seqPrivs, ["SELECT", "USAGE"]);

      const m33 = readMigration(migration0033);

      // Snapshot ACL de tablas/secuencias existentes antes de re-aplicar 0033.
      const snapshotAcl = async (c: import("pg").PoolClient) =>
        (
          await c.query<{ relname: string; relacl: string }>(
            `SELECT c.relname, coalesce(c.relacl::text, '') AS relacl
             FROM pg_class c
             JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'S')
             ORDER BY c.relkind, c.relname`,
          )
        ).rows;

      await withTestTransaction(adminPool, async (c) => {
        const before = await snapshotAcl(c);
        await c.query(m33.up);
        await c.query(m33.up); // idempotente
        const after = await snapshotAcl(c);
        assert.deepEqual(after, before, "0033 no cambia ACL de objetos existentes");
      });

      // Tabla futura creada por el rol migrador hereda el default ACL.
      await withTestTransaction(adminPool, async (c) => {
        await c.query(`SET LOCAL ROLE ${QA_MIGRATOR}`);
        await c.query(
          `CREATE TABLE public.future_default_acl_probe (
             id bigserial PRIMARY KEY,
             note text
           )`,
        );
        const tablePriv = await c.query<{
          sel: boolean;
          ins: boolean;
          upd: boolean;
          del: boolean;
          trc: boolean;
        }>(
          `SELECT has_table_privilege($1, 'public.future_default_acl_probe', 'SELECT') AS sel,
                  has_table_privilege($1, 'public.future_default_acl_probe', 'INSERT') AS ins,
                  has_table_privilege($1, 'public.future_default_acl_probe', 'UPDATE') AS upd,
                  has_table_privilege($1, 'public.future_default_acl_probe', 'DELETE') AS del,
                  has_table_privilege($1, 'public.future_default_acl_probe', 'TRUNCATE') AS trc`,
          [QA_APP],
        );
        assert.deepEqual(tablePriv.rows[0], {
          sel: true,
          ins: true,
          upd: true,
          del: false,
          trc: false,
        });

        const seqPriv = await c.query<{
          usage: boolean;
          sel: boolean;
          upd: boolean;
        }>(
          `SELECT has_sequence_privilege($1, 'public.future_default_acl_probe_id_seq', 'USAGE') AS usage,
                  has_sequence_privilege($1, 'public.future_default_acl_probe_id_seq', 'SELECT') AS sel,
                  has_sequence_privilege($1, 'public.future_default_acl_probe_id_seq', 'UPDATE') AS upd`,
          [QA_APP],
        );
        assert.deepEqual(seqPriv.rows[0], { usage: true, sel: true, upd: false });
      });
    } finally {
      await adminPool.end();
      await dropEphemeralTestDatabase(ephemeral.url);
      if (createdRoles.length > 0) {
        const cleanupPool = new Pool({
          connectionString: maintenanceDatabaseUrl(baseUrl),
          max: 1,
        });
        try {
          for (const role of createdRoles.reverse()) {
            await cleanupPool.query(`DROP ROLE IF EXISTS ${role}`);
          }
        } finally {
          await cleanupPool.end();
        }
      }
    }
  },
);
