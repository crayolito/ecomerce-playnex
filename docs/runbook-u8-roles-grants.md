# Runbook Unidad 8 — 3 bases + 5 roles + grants (Paso 3)

> **OPS VPS.** El agente **no** ejecuta este runbook ni genera contraseñas.
> Prerrequisito: Unidad 7 verificada + **OK DEV explícito** para este paso.
> Spec: `specs/base/tasks.md` Unidad 8 · notes: `.cursor/skills/database/schema/notes.md`.

## Gates

| Código | Condición | Acción |
|---|---|---|
| `OPS_BLOCKED_NO_DEV_OK` | Sin OK DEV para roles/DBs | **Parar** |
| — | Unidad 7 incompleta | **Parar** |

## Inventario

### Bases

| Base | Uso |
|---|---|
| `playnexstore` | prod |
| `playnexstore_qa` | qa |
| `playnex_test` | tests (túnel `:15437`) |

### Roles

| Rol | Base(s) CONNECT | Notas |
|---|---|---|
| `playnex_app_prod` | `playnexstore` | App runtime prod |
| `playnex_migrator_prod` | `playnexstore` | Dueño de objetos prod |
| `playnex_app_qa` | `playnexstore_qa` | App runtime qa |
| `playnex_migrator_qa` | `playnexstore_qa` | Dueño de objetos qa |
| `playnex_test` | `playnex_test` | Dueño de `playnex_test` |

Contraseñas: **distintas** por rol. Solo en env Dokploy / shell del DEV. **Agente no genera.**

## Variables locales (DEV — no commitear valores)

Antes de `psql`, el DEV exporta en **su** shell (ejemplo de nombres; valores fuera del repo):

```bash
# Ejemplo de nombres — el DEV pega valores reales solo en su terminal
# export PLAYNEX_PW_APP_PROD='…'
# export PLAYNEX_PW_MIG_PROD='…'
# export PLAYNEX_PW_APP_QA='…'
# export PLAYNEX_PW_MIG_QA='…'
# export PLAYNEX_PW_TEST='…'
```

En SQL usar variables de psql (`:'…'`) alimentadas desde el entorno del DEV, **nunca** literales en este archivo.

## Procedimiento SQL (superusuario local del contenedor)

Sustituir `<container>` por el id/nombre real de `pg-prod`.

### 1. Crear roles (LOGIN + password vía variable de sesión)

```bash
docker exec -it <container> psql -U postgres <<'SQL'
-- El DEV debe haber seteado \set / variables; si usa -v:
-- psql -v pw_app_prod="$PLAYNEX_PW_APP_PROD" ...
CREATE ROLE playnex_app_prod LOGIN PASSWORD :'pw_app_prod';
CREATE ROLE playnex_migrator_prod LOGIN PASSWORD :'pw_mig_prod';
CREATE ROLE playnex_app_qa LOGIN PASSWORD :'pw_app_qa';
CREATE ROLE playnex_migrator_qa LOGIN PASSWORD :'pw_mig_qa';
CREATE ROLE playnex_test LOGIN PASSWORD :'pw_test';
SQL
```

Forma práctica equivalente (DEV sustituye solo en su terminal, no en el repo):

```bash
docker exec -it <container> psql -U postgres \
  -v pw_app_prod="$PLAYNEX_PW_APP_PROD" \
  -v pw_mig_prod="$PLAYNEX_PW_MIG_PROD" \
  -v pw_app_qa="$PLAYNEX_PW_APP_QA" \
  -v pw_mig_qa="$PLAYNEX_PW_MIG_QA" \
  -v pw_test="$PLAYNEX_PW_TEST" \
  -c "CREATE ROLE playnex_app_prod LOGIN PASSWORD :'pw_app_prod'"
# repetir CREATE ROLE análogo para los otros 4 roles
```

### 2. Crear bases (dueño = migrador / test)

```sql
CREATE DATABASE playnexstore OWNER playnex_migrator_prod;
CREATE DATABASE playnexstore_qa OWNER playnex_migrator_qa;
CREATE DATABASE playnex_test OWNER playnex_test;
```

### 3. CONNECT least-privilege (por base)

```sql
-- playnexstore
\c playnexstore
REVOKE CONNECT ON DATABASE playnexstore FROM PUBLIC;
GRANT CONNECT ON DATABASE playnexstore TO playnex_migrator_prod;
GRANT CONNECT ON DATABASE playnexstore TO playnex_app_prod;

-- playnexstore_qa
\c playnexstore_qa
REVOKE CONNECT ON DATABASE playnexstore_qa FROM PUBLIC;
GRANT CONNECT ON DATABASE playnexstore_qa TO playnex_migrator_qa;
GRANT CONNECT ON DATABASE playnexstore_qa TO playnex_app_qa;

-- playnex_test
\c playnex_test
REVOKE CONNECT ON DATABASE playnex_test FROM PUBLIC;
GRANT CONNECT ON DATABASE playnex_test TO playnex_test;
```

### 4. Privilegios de objetos (default → app; DELETE aparte)

En cada base de app, como migrador dueño (tras existir schema / migrate — si el schema aún no está, los DEFAULT PRIVILEGES aplican a objetos **futuros** del migrador):

```sql
-- En playnexstore, conectado como playnex_migrator_prod (o SET ROLE):
ALTER DEFAULT PRIVILEGES FOR ROLE playnex_migrator_prod IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE ON TABLES TO playnex_app_prod;
ALTER DEFAULT PRIVILEGES FOR ROLE playnex_migrator_prod IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO playnex_app_prod;

-- En playnexstore_qa, análogo con playnex_migrator_qa → playnex_app_qa:
ALTER DEFAULT PRIVILEGES FOR ROLE playnex_migrator_qa IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE ON TABLES TO playnex_app_qa;
ALTER DEFAULT PRIVILEGES FOR ROLE playnex_migrator_qa IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO playnex_app_qa;
```

Allowlist DELETE / TRUNCATE — **verbatim** footer `schema.sql` (líneas 766–769). Aplicar **después** de que existan las tablas (p.ej. tras migrate `0001` en esa base, Unidad 9):

```sql
REVOKE DELETE, TRUNCATE ON ALL TABLES IN SCHEMA public FROM playnex_app_prod;
GRANT DELETE ON product_images, jobs, provider_requests TO playnex_app_prod;
REVOKE DELETE, TRUNCATE ON ALL TABLES IN SCHEMA public FROM playnex_app_qa;
GRANT DELETE ON product_images, jobs, provider_requests TO playnex_app_qa;
```

> Si el migrate de prod/qa aún no corrió, documentar que estas cuatro líneas se aplican justo después del primer `dbmate up` en esa base (Unidad 9 / OK separado). En `playnex_test` la suite de Unidad 11 usa un rol fixture `playnex_grants_probe` (ver `docs/runbook-u11-grants-tests.md`), no un sexto rol de negocio.

## Verificación

```sql
-- Listar roles
\du

-- CONNECT: happy + negativo (ejemplos)
SELECT has_database_privilege('playnex_app_prod', 'playnexstore', 'CONNECT');      -- true
SELECT has_database_privilege('playnex_app_prod', 'playnexstore_qa', 'CONNECT');   -- false
SELECT has_database_privilege('playnex_app_qa', 'playnexstore_qa', 'CONNECT');     -- true
SELECT has_database_privilege('playnex_app_qa', 'playnexstore', 'CONNECT');        -- false
SELECT has_database_privilege('playnex_test', 'playnex_test', 'CONNECT');          -- true
SELECT has_database_privilege('playnex_test', 'playnexstore', 'CONNECT');          -- false
SELECT has_database_privilege('playnex_migrator_prod', 'playnexstore', 'CONNECT'); -- true
SELECT has_database_privilege('playnex_migrator_qa', 'playnexstore_qa', 'CONNECT');-- true
```

Tras allowlist DELETE aplicada: intento `DELETE` en tabla fuera de allowlist con rol app → `insufficient_privilege`.

## Resultado de ejecución (2026-12-03) — verificado

Bases y roles ya existían (creados con `.cursor/scripts/u8-apply-remote.sh`, greenfield). Verificación real:

| Check | Obtenido | Estado |
|---|---|---|
| Bases | `playnexstore` (owner `playnex_migrator_prod`), `playnexstore_qa` (owner `playnex_migrator_qa`), `playnex_test` (owner `playnex_test`), + `postgres` | OK |
| Roles | `playnex_app_prod`, `playnex_migrator_prod`, `playnex_app_qa`, `playnex_migrator_qa`, `playnex_test` — todos `LOGIN`, ninguno `SUPERUSER` | OK |
| CONNECT prod | `app_prod→prod=true`, `app_prod→qa=false`, `app_qa→qa=true`, `app_qa→prod=false`, `test→test=true`, `test→prod=false`, `mig_prod→prod=true`, `mig_qa→qa=true` | OK |
| Schema `public` | `app` USAGE=true, `migrator` CREATE=true | OK |
| Default ACL (prod) | `playnex_migrator_prod` → `playnex_app_prod`: tablas `arw`, secuencias `rU` | OK |
| Default ACL (qa) | `playnex_migrator_qa` → `playnex_app_qa`: tablas `arw`, secuencias `rU` | OK |
| Allowlist DELETE (prod, `app_prod`) | `product_images`=true, `jobs`=true, `provider_requests`=true | OK |
| DELETE denegado (prod) | `categories`=false, `orders`=false | OK |
| TRUNCATE denegado (prod) | `categories`=false | OK |
| `sessions` (prod, `app_prod`) | SELECT/INSERT/UPDATE=true, DELETE=false | OK |
| `purge_expired_sessions()` EXECUTE | `app_prod`=true, `app_qa`=true | OK |
| Allowlist DELETE (qa, `app_qa`) | 3 tablas allowlist=true, `categories`=false | OK |

**Pendiente (DEV):** volcar `DATABASE_URL` al env del servicio Dokploy (prod y QA). La API/panel de esta instancia (`v0.28.8`) no expuso el listado de aplicaciones al agente (`application.search` → 404), por lo que **no** se modificó ningún env de servicio. Ver `Siguiente`.


## Rollback (aún **sin** datos de negocio)

Solo con OK DEV:

```sql
DROP DATABASE IF EXISTS playnex_test;
DROP DATABASE IF EXISTS playnexstore_qa;
DROP DATABASE IF EXISTS playnexstore;
DROP ROLE IF EXISTS playnex_test;
DROP ROLE IF EXISTS playnex_app_qa;
DROP ROLE IF EXISTS playnex_migrator_qa;
DROP ROLE IF EXISTS playnex_app_prod;
DROP ROLE IF EXISTS playnex_migrator_prod;
```

Con datos reales → dump primero; este rollback **no** aplica.

## Siguiente

Unidad 9 migrate en `playnex_test` + topology (`docs/runbook-u9-migrate-topology.md`) con **otro** OK DEV.
