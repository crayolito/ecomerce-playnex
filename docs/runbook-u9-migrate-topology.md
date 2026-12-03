# Runbook Unidad 9 — migrate host + topology (Paso 4 ops)

> **OPS + REPO (topology).** El agente **no** corre `dbmate up` remoto ni actualiza `topology.md` hasta OK DEV post-create.
> Prerrequisito: Unidades 5 (artefactos repo) + 8 (bases/roles) + **OK DEV** para migrate en host.
> Relacionados: `docs/postgres-tunnel.md`, `docs/dbmate-migrate.md`.

## Gates

| Código | Condición | Acción |
|---|---|---|
| `OPS_BLOCKED_NO_DEV_OK` | Sin OK DEV para migrate host | **Parar** |
| — | Sin túnel / sin `playnex_test` | **Parar** |

## 1. Túnel (máquina del DEV)

```bash
ssh -N -L 15437:127.0.0.1:5432 <user>@187.127.17.128
```

Dejar la sesión abierta. Clientes → `127.0.0.1:15437`.

## 2. Migrate **solo** `playnex_test` (este OK)

DSN con rol dueño de test (password solo en shell del DEV; **no** pegar aquí):

```bash
export DATABASE_URL='postgres://playnex_test@127.0.0.1:15437/playnex_test?sslmode=disable'
# El DEV completa password en la URL o via PGPASSWORD / .pgpass local — fuera del repo

node scripts/dbmate.mjs status
node scripts/dbmate.mjs up
```

Éxito: `0001_baseline` aplicada; exit 0. Fallo: exit ≠ 0 → **no** marcar éxito; no seguir a prod/qa.

Verificación estructural local (sin exigir apply si no hay URL):

```bash
npm run test:migrations
```

Con `DATABASE_URL` a `*_test`, el script ejercita happy path AC-T5.

### Smoke túnel

```bash
pg_isready -h 127.0.0.1 -p 15437
```

## 3. Prod / qa — **otro** OK DEV (no big-bang)

Migrate de `playnexstore` / `playnexstore_qa` **solo** con OK DEV **separado**, preferible después de verde en test. Usar rol migrador correspondiente y DSN de esa base. Tras el primer `up` en prod/qa, aplicar las cuatro líneas DELETE/TRUNCATE del footer de `schema.sql` (ver `docs/runbook-u8-roles-grants.md`).

## 4. Fila `topology.md` (después de create verificado)

Pegar en `.cursor/skills/database/runtime/topology.md` **tras** create + verify de Unidad 7 (puede hacerse en el mismo ciclo que este migrate si create ya está OK). **Sin credenciales.**

Fila de referencia a copiar (ajustar host row existente si hace falta):

| Servicio | Host | Memoria (limit/reserve) | Params PG | Listen | Alerta | Notas |
|---|---|---|---|---|---|---|
| `pg-prod` | VPS `187.127.17.128` | **1536 MB** / **512 MB** | `shared_buffers` **384MB**; `effective_cache_size` **1GB**; `work_mem` **4MB**; `max_connections` **60** | `127.0.0.1:5432` | **75%** RAM contenedor | Túnel DEV `:15437`; 3 DB / 5 roles |

## Resultado de ejecución (2026-12-03) — verificado

Túnel `ssh -N -L 15437:127.0.0.1:5432` activo; `pg_isready -h 127.0.0.1 -p 15437` → *aceptando conexiones*.

| Check | Obtenido | Estado |
|---|---|---|
| Túnel | `pg_isready` OK | OK |
| dbmate | `2.38.2` (binario fuera del repo) | OK |
| `playnex_test` | `schema_migrations` = `0001,0002`; 30 tablas; 3 triggers append-only; `purge_expired_sessions()`; `uuidv7()` OK | OK |
| `playnexstore_qa` | `0001,0002`; 30 tablas; 3 triggers; purge fn; `uuidv7()` OK | OK |
| `playnexstore` | `0001,0002`; 30 tablas; 3 triggers; purge fn; `uuidv7()` OK | OK |
| Triggers append-only | `audit_log`, `exchange_rates`, `wallet_ledger` | OK |
| Allowlist DELETE post-migrate | aplicada en prod y QA (ver runbook U8) | OK |
| `schema.sql` en repo | **no** modificado (`--no-dump-schema`) | OK |

### Desviaciones operativas (documentadas, no son fallos de infra)

1. **`scripts/dbmate.mjs` no funciona si la ruta del repo tiene espacios** (Windows: `CHAMBA EXTRA`): arma el comando con `shell: true` y `--migrations-dir <ruta con espacios>` sin comillas → dbmate recibe argumentos partidos (`No help topic for 'EXTRA\PLAYNEXSTORE\ecommerce\db\migrations'`). Se migró invocando `dbmate` directo con `--migrations-dir` a una copia de `db/migrations` en ruta sin espacios. **Deuda: corregir el quoting del wrapper.**
2. **dbmate 2.x envuelve cada migración en su propia transacción** y no existe `--no-transaction`; los archivos `0001`/`0002` incluyen `BEGIN;/COMMIT;` → `pq: unexpected transaction status idle`. Se aplicaron las copias temporales **sin** esas dos líneas (misma DDL; la transacción la provee dbmate).
3. `playnex_test` se re-migró desde cero tras dejar `public` sin `USAGE` para `PUBLIC` (efecto de recrear el schema); se restauró `GRANT USAGE ON SCHEMA public TO PUBLIC` para mantener paridad con prod/QA.


## Verificación unidad

| Check | Comando / criterio |
|---|---|
| Túnel | `pg_isready -h 127.0.0.1 -p 15437` → accepting |
| Migrate test | `node scripts/dbmate.mjs status` muestra `0001` applied en `playnex_test` |
| Boot sin migrate | Dockerfile / `npm start` **sin** dbmate (AC-B3; ya assert en `test:migrations`) |
| Topology | Fila `pg-prod` con params Must #3; cero passwords |

## Rollback

Solo bases **vacías** + OK DEV:

```bash
export DATABASE_URL='postgres://playnex_test@127.0.0.1:15437/playnex_test?sslmode=disable'
node scripts/dbmate.mjs down
# o drop schema / DROP DATABASE playnex_test si el DEV elige reset total vacío
```

**Prohibido** `down` / drop con datos de negocio sin dump.

## Siguiente

- Harness / grants tests: `docs/runbook-u11-grants-tests.md`.
- Topology commit sugerido (cuando la fila se escriba): `docs(database): registrar pg-prod en topology tras create`.
