# Runbook Unidad 11 — destrabar tests CONNECT + allowlist DELETE

> Suite: `npm run test:pg-grants` (`scripts/pg-grants.test.mjs`).
> Sin `playnex_test` alcanzable → tests en **skip** (`PG_GRANTS_GATED`), exit 0.
> Este runbook describe cómo el **DEV** habilita la corrida real. El agente **no** crea el fixture ni corre SQL contra el host en apply.

## Prerrequisitos

1. Unidades 7–9: `pg-prod` up, bases/roles, `0001` applied en `playnex_test`.
2. Túnel activo (`docs/postgres-tunnel.md`).
3. `DATABASE_URL_TEST` (o `DATABASE_URL`) apuntando **solo** a `playnex_test` / rol `playnex_test` vía `127.0.0.1:15437`.
4. Fixture de prueba `playnex_grants_probe` (abajo) — **no** es un sexto rol de negocio.

## Fixture `playnex_grants_probe` (solo `playnex_test`)

Propósito: ejercitar ACL de app con `SET ROLE` desde la sesión `playnex_test`, **sin** login propio y **sin** password.

Conectado como dueño `playnex_test` a `playnex_test` (vía túnel):

```sql
-- Rol NOLOGIN, sin password, solo para SET ROLE en tests
CREATE ROLE playnex_grants_probe NOLOGIN;

-- Permitir que playnex_test asuma el rol
GRANT playnex_grants_probe TO playnex_test;

-- Privilegios de lectura/escritura base (como app) + allowlist DELETE
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO playnex_grants_probe;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO playnex_grants_probe;

REVOKE DELETE, TRUNCATE ON ALL TABLES IN SCHEMA public FROM playnex_grants_probe;
GRANT DELETE ON product_images, jobs, provider_requests TO playnex_grants_probe;
```

Allowlist = misma del footer `schema.sql` / Must #5: `product_images`, `jobs`, `provider_requests`.

Si el rol no existe, la suite hace skip `PG_GRANTS_FIXTURE_GATED` (no da verde falso como owner).

## Correr la suite

```bash
# Túnel activo
export DATABASE_URL_TEST='postgresql://playnex_test@127.0.0.1:15437/playnex_test'
# Password solo en el entorno del DEV

npm run test:pg-grants
# o el agregador:
npm run test:pg
```

### Qué aserta (cuando no está gated)

| Caso | Esperado |
|---|---|
| CONNECT roles correctos ↔ bases | `has_database_privilege` true/false según matriz Unidad 8 |
| `SET ROLE playnex_grants_probe` + DELETE allowlist | OK en las 3 tablas |
| DELETE otra tabla | `insufficient_privilege` |
| TRUNCATE fuera de allowlist | `insufficient_privilege` |
| Veda Base | Diff/suite no introduce borrado runtime de `product_images` ni UI eliminar imagen |

## Rollback del fixture

```sql
REASSIGN OWNED BY playnex_grants_probe TO playnex_test; -- si hubiera objetos (no debería)
DROP OWNED BY playnex_grants_probe;
DROP ROLE IF EXISTS playnex_grants_probe;
```

No tocar `playnexstore` / `playnexstore_qa`.

## Códigos de gate (suite)

| Log / skip | Significado |
|---|---|
| `PG_GRANTS_GATED` | Sin DSN test válido o PG inalcanzable |
| `PG_GRANTS_FIXTURE_GATED` | Falta `playnex_grants_probe` |
