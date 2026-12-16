# Runbook Unidad 11 — grants tests

> Solo Docker LOCAL. Política: topology → **Entornos de datos**.

## Prerrequisitos

- PostgreSQL local de tests (Docker `playnex-pg-test`, `127.0.0.1:5433`,
  `cluster_name=playnex-local-test`) con el rol `playnex_test` y
  `DATABASE_URL_TEST` apuntando al slot (p. ej. `playnex_s3_test`).
- `dbmate` en el `PATH` y `pg` instalado (dependencias del repo).

## Fixture automático (idempotente y aislado)

`scripts/pg-grants.test.mjs` aprovisiona su propio fixture en cada corrida:

- **Guard duro:** solo provisiona si el DSN es loopback (`127.0.0.1`/`localhost`)
  en `:5433` y el cluster es `playnex-local-test` (guards de
  `scripts/pg-test-harness.mjs` + `assertTestClusterIdentity`). Cualquier otro
  destino no se toca; con `PLAYNEX_REQUIRE_DB=1` falla cerrado.
- **Roles:** crea si faltan `playnex_app_prod`, `playnex_migrator_prod`,
  `playnex_app_qa`, `playnex_migrator_qa` y `playnex_grants_probe` (`NOLOGIN`,
  sin superusuario). Los roles que ya existían no se modifican ni se borran.
- **Bases efímeras propias:** tres bases con nombres
  `playnex_<slot>_grants_{prod,qa,test}_u<hex>_test` (lógicos `prod`, `qa`,
  `test`); se les aplica `REVOKE CONNECT FROM PUBLIC`, owner coherente con la
  matriz y `GRANT CONNECT` solo a los roles permitidos. La base fixture `test`
  recibe las migraciones reales (`scripts/pg-test-bootstrap.mjs`), grants del
  allowlist DELETE al probe role (`product_images`, `jobs`, `provider_requests`)
  y `CREATE` en `public` a los migradores para probar el default ACL.
- **Aislamiento:** no modifica grants ni datos de `playnex_test` ni de bases de
  otros slots; un test centinela compara roles, bases y ACL de la base del slot
  antes/después.
- **Limpieza:** en `finally`/`after` dropea las 3 bases efímeras y los roles que
  creó (nunca roles preexistentes ni objetos ajenos). Si un rol creado por el
  fixture ya quedó referenciado desde otra base del cluster (p. ej. una base
  efímera de otro slot/verify concurrente), `DROP ROLE` falla con `2BP01` y el
  fixture **no toca esa base ajena**: conserva el rol como fixture compartido
  del cluster y el centinela solo lo admite en ese caso; nunca altera ACLs de
  otras bases.

## Qué verifica

- **CONNECT (matriz 5 roles × 3 bases lógicas):** `has_database_privilege` para
  roles restringidos; para `playnex_test` (superusuario del cluster local, que
  bypassa ACL) se verifica el ACL explícito con `aclexplode`. `PUBLIC` sin
  `CONNECT` en las tres bases.
- **Allowlist DELETE:** `playnex_grants_probe` puede `DELETE ... WHERE false`
  solo en `product_images`, `jobs`, `provider_requests`; `DELETE` fuera del
  allowlist → `insufficient_privilege` (42501).
- **TRUNCATE:** denegado en `categories` y en las tablas del allowlist DELETE.
- **S2 (`0032`):** `REVOKE UPDATE` en `schema_migrations`: conserva
  `SELECT`/`INSERT`, sin `DELETE`/`TRUNCATE`, y `UPDATE` como rol app falla con
  SQLSTATE `42501`.
- **S3 (`0033`):** default ACL de `public` para ambos pares
  migrador→app: tablas solo `SELECT/INSERT/UPDATE`, secuencias `USAGE/SELECT`;
  una tabla/secuencia futura creada como migrador no otorga `DELETE` ni
  `TRUNCATE`.

## Comando

Directo (con `DATABASE_URL_TEST` exportado al slot):

```bash
PLAYNEX_REQUIRE_DB=1 npm run test:pg-grants
```

En worktree/slot (el preflight resuelve la base del slot y propaga
`PLAYNEX_REQUIRE_DB=1`):

```bash
node scripts/pg-test-preflight.mjs --require --run "npm run test:pg-grants"
```

Resultado esperado con PG local: **4 tests pass, 0 skipped** (CONNECT, allowlist
+ S2/S3, centinela, veda Must #14). Repetir la suite dos veces seguidas debe dar
el mismo resultado sin basura residual.

## Sin PostgreSQL alcanzable

- `npm run test:pg-grants` sin `PLAYNEX_REQUIRE_DB=1`: gate documentado
  (`PG_GRANTS_GATED`, casos de BD skipped, nunca pass falso de grants).
- Con `PLAYNEX_REQUIRE_DB=1`: falla cerrado (exit ≠ 0).

Host ≠ loopback, puerto no canónico o cluster distinto de `playnex-local-test` →
parar; no tocar VPS ni producción.
