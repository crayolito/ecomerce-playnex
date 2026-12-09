# Tasks — `infra-pg-tests`

> Fase: **sdd-tasks** · Fecha: 2026-12-08 · Spec: `spec.md` · Design: `design.md` · Explore: `explore.md`.
> **SOLO SPECS**: este archivo no implementa nada. Cada task es una unidad de apply, con verificación propia.
> Orden **obligatorio**: las tasks `T0*` (dev, manuales) van **antes** de `T1*`. Si `T01`/`T02` no están hechas, **no se empieza**. Riesgo ALTO ⇒ una task a la vez, commit por task.

## Convenciones

- **Tipo:** `[DEV]` = la ejecuta el dev (destructiva o de `.cursor/`); `[CODE]` = la implementa `sdd-apply`; `[TEST]` = test nuevo; `[DOC]` = documentación.
- **DoD de cada task:** la verificación pasa **y** `npm run test:pg` sigue verde (o se declara la dependencia).
- **Prohibido** en apply: `docker stop/rm/prune`, `git restore/reset/checkout --/clean/stash/rebase/push`, `--no-verify`, escrituras en BD fuera de las bases de test.
- **Autor:** identidad local, sin `Co-authored-by`.

## Fase 0 — bloqueantes del dev (manuales, antes de tocar código)

### T01 `[DEV]` Dump previo obligatorio
- **Qué:** `pg_dump -Fc` con timestamp de `playnex_test` en `:5433` **y** de `playnex_test` en `:5434` (si tiene datos) → `backups/`.
- **Verificación:** los archivos existen y `pg_restore --list <dump>` los lee.
- **Bloquea:** T02, T03, cualquier operación destructiva.
- **AC:** AC-PG-14.

### T02 `[DEV]` Normalizar migraciones (`0007` en todas las ramas)
- **Qué:** incorporar `0007_entrega_chat.sql` a `feat/acceso-app` y `feat/cuenta-app` (merge/rebase de `main` o `cherry-pick`); conservar `0010_cuenta.sql` en `cuenta`.
- **Verificación:** `git ls-tree --name-only <rama> db/migrations/` devuelve el **mismo set** en `main`, `feat/acceso-app`, `feat/cuenta-app`.
- **Bloquea:** T04 (crear bases por worktree), T13 (aislamiento).
- **AC:** AC-PG-15.
- **NO** se renumera `0010` (deuda D4).

### T03 `[DEV]` Revertir `8a497e7` en `feat/cuenta-app`
- **Qué:** `git revert 8a497e7` en `playnex-cuenta` (vuelve a `PLAYNEX_TEST_PORT = 5433` constante).
- **Verificación:** en `playnex-cuenta`, `rg "process\.env\.PLAYNEX_TEST_PORT" scripts/` → 0 y `node -e "…"`/test muestra constante `5433` aun con `PLAYNEX_TEST_PORT=5434`.
- **Bloquea:** T13.
- **AC:** AC-PG-02.

### T04 `[DEV]` Retirar el contenedor `:5434`
- **Qué:** tras T01 y OK explícito, `docker rm -f playnex-pg-test-5434`.
- **Verificación:** `docker ps` muestra solo `playnex-pg-test` en `127.0.0.1:5433`; `docker ps -a | rg playnex-pg-test` → 1.
- **Bloquea:** T13, AC-PG-03.
- **AC:** AC-PG-03.
- **Nota:** el agente **no** ejecuta este paso.

## Fase 1 — contrato del harness (base de todo)

### T05 `[CODE]` Nombre de base: constante, saneado y derivación
- **Archivos:** `scripts/pg-test-harness.mjs`.
- **Qué:** exportar `PLAYNEX_TEST_DB`, `PLAYNEX_TEST_DB_RE = /^playnex_(?:[a-z0-9]+_)*test$/`, `sanitizeWorktreeSlug(raw)` y `deriveWorktreeDbName({ env, root, mainWorktree })` (design §2). `PLAYNEX_TEST_PORT = 5433` constante, sin env.
- **Verificación:** `node -e "import('./scripts/pg-test-harness.mjs').then(m => console.log(m.deriveWorktreeDbName({env:{},root:'C:/x/ecommerce',mainWorktree:'C:/x/ecommerce'})))"` → `playnex_test`; con root `…/playnex-cuenta` → `playnex_cuenta_test`.
- **AC:** AC-PG-01, AC-PG-04.

### T06 `[CODE]` Guardas de DSN: nombre `playnex_test[_<slug>]`, orden prod→rol→nombre
- **Archivos:** `scripts/pg-test-harness.mjs`.
- **Qué:** `assertAllowedTestDsn` con el orden de design §3.1; `isTestDatabaseUrl` usa `PLAYNEX_TEST_DB_RE`; `assertLocalTestDbUrl` intacto (loopback + `:5433`; `:5434` → `TEST_PORT_REFUSED`).
- **Verificación:** `assertAllowedTestDsn('postgres://playnex_test:p@127.0.0.1:5433/playnex_x_test')` no lanza; `…/playnexstore` → `TEST_DSN_FORBIDDEN`; `…/otro` → `TEST_DB_REFUSED`; rol `admin` → `TEST_ROLE_REFUSED`; `:5434` → `TEST_PORT_REFUSED`.
- **AC:** AC-PG-01, AC-PG-05.

### T07 `[CODE]` Resolución del DSN con el nombre derivado
- **Archivos:** `scripts/pg-test-harness.mjs`.
- **Qué:** `resolveTestDatabaseUrl` reemplaza el **pathname** por `deriveWorktreeDbName()` **solo si** el nombre actual no es válido; un DSN que ya trae `playnex_<slug>_test` se respeta. `resolveAndAssertTestUrl` consume ese DSN y valida. `openHarnessPool` llama `ensureTestDatabase` antes del cluster probe (solo con pool real).
- **Verificación:** en worktree no principal, `DATABASE_URL_TEST=…/playnex_test` ⇒ el DSN resuelto termina en `playnex_<slug>_test`; en el principal ⇒ `playnex_test`; un DSN `…/playnex_x_test` no se reescribe.
- **AC:** AC-PG-04, AC-PG-07.
- **Riesgo:** ALTO (lo consumen todos los runners).

### T08 `[TEST]` Tests del harness (unit, sin BD)
- **Archivos:** `scripts/pg-test-harness.test.mjs`.
- **Qué:** tabla de saneado (`/`, espacios, mayúsculas, `__`, vacío → `default`, >40 chars, ≤63 total); derivación principal vs worktree; guardas (AC-PG-05); `:5434` rechazado; `PLAYNEX_TEST_PORT=5434` no cambia la constante; `PLAYNEX_REQUIRE_DB=1` sin BD ⇒ fail (no skip).
- **Verificación:** `node --test scripts/pg-test-harness.test.mjs` verde sin BD para los unit; el caso PG corre con el preflight.
- **AC:** AC-PG-01, AC-PG-04, AC-PG-05, AC-PG-10.

## Fase 2 — fail-closed y arranque

### T09 `[CODE]` Preflight fail-closed
- **Archivos:** `scripts/pg-test-preflight.mjs` (nuevo).
- **Qué:** design §4.1: DSN canónico → `assertAllowedTestDsn` + `assertLocalTestDbUrl` → `ensureTestDatabase` (crea si falta) → conexión 5 s → `cluster_name` → log sin password → si `--run <cmd>`, lo ejecuta con `PLAYNEX_REQUIRE_DB=1` y propaga el exit. `--require` = cualquier fallo es exit ≠ 0; sin `--require`, diagnóstico.
- **Verificación:** con BD arriba → exit 0 y `[preflight] … db=…`; con `DATABASE_URL_TEST` a un puerto cerrado → exit 1 `TEST_DB_UNREACHABLE`; con `cluster_name` distinto → exit 1 `TEST_CLUSTER_REFUSED`.
- **AC:** AC-PG-09, AC-PG-10.

### T10 `[CODE]` Arranque idempotente y rechazo de duplicado
- **Archivos:** `scripts/pg-test-up.mjs` (nuevo).
- **Qué:** design §5.1: 0 contenedores → crea con el `docker run` de `docs/pg-test-local.md:16-23`; 1 canonical → reutiliza/start; ≥2 `playnex-pg-test*` → `TEST_DB_DUPLICATE_CONTAINER` exit ≠ 0 sin crear ni borrar; espera `pg_isready` + `cluster_name`.
- **Verificación:** con el canonical corriendo, segunda corrida no crea ni falla; con un `playnex-pg-test-5434` fake en la lista, exit ≠ 0 y lo nombra.
- **AC:** AC-PG-12.
- **Riesgo:** MEDIO (Docker).

### T11 `[CODE]` `pg-test-db` (ensure / list / dump / drop)
- **Archivos:** `scripts/pg-test-db.mjs` (nuevo).
- **Qué:** design §5.2: `ensure` delega en `ensureTestDatabase` (idempotente, base `postgres` del mismo host); `list`; `dump` (`docker exec pg_dump -Fc`); `drop` con `--yes`/`--force`/`--dump` y negativa a `playnex_test` salvo `--force-dev`.
- **Verificación:** `ensure playnex_x_test` dos veces → la segunda no crea ni falla; `drop playnex_test` sin `--force-dev` → exit ≠ 0; `drop playnex_x_test --yes` → la base ya no existe.
- **AC:** AC-PG-06, AC-PG-07, AC-PG-13.

### T12 `[CODE]` Fail-closed en tests de grants, `dbmate` y `verify-migrations`
- **Archivos:** `scripts/pg-grants.test.mjs`, `scripts/dbmate.mjs`, `scripts/verify-migrations.mjs`.
- **Qué:** `PLAYNEX_REQUIRE_DB=1` ⇒ fail (no skip) en grants; `isTestDatabaseUrl` acepta `playnex_<slug>_test` (test, no ops); `verify-migrations --require` ⇒ exit 1 con `TEST_DB_REQUIRED` si no hay BD.
- **Verificación:** `PLAYNEX_REQUIRE_DB=1` + DSN a puerto cerrado ⇒ `test:pg-grants` rojo; `dbmate status` contra `…/playnex_x_test` exige loopback/puerto/cluster; `verify-migrations --require` sin DSN ⇒ exit 1.
- **AC:** AC-PG-10, AC-PG-16 (indirecto).

## Fase 3 — recibo, docs y paralelismo

### T13 `[TEST]` Test de aislamiento de dos worktrees en paralelo
- **Archivos:** `scripts/pg-test-isolation.test.mjs` (nuevo).
- **Qué:** design §8: dos bases `playnex_slug_a_test`/`playnex_slug_b_test` en el mismo `:5433`, `dbmate up` en ambas, marcador distinto, dos suites en paralelo (`test:acceso` y `test:checkout`) con `PLAYNEX_TEST_DB` distinto; assert de exit 0, bases distintas, marcadores aislados, mismo cluster; teardown con `drop`.
- **Verificación:** el test pasa; los logs muestran `db=playnex_slug_a_test` y `db=playnex_slug_b_test` y `cluster_name` igual.
- **Depende de:** T01, T02, T03, T04, T07, T09, T11.
- **AC:** AC-PG-17.

### T14 `[CODE]` Scripts de `package.json`
- **Archivos:** `package.json`.
- **Qué:** `pg:up` → `node scripts/pg-test-up.mjs`; `pg:db:ensure` → `node scripts/pg-test-db.mjs ensure`; `pg:db:drop` → `node scripts/pg-test-db.mjs drop`; `pg:db:list` → `node scripts/pg-test-db.mjs list`; `test:pg` → `node scripts/pg-test-preflight.mjs --require --run "npm run test:pg-harness && npm run test:pg-grants"`.
- **Verificación:** `npm run` lista los scripts; `npm run test:pg` sin BD ⇒ rojo; con BD ⇒ verde.
- **AC:** AC-PG-10, AC-PG-13.

### T15 `[DOC]` Actualizar `docs/pg-test-local.md`
- **Archivos:** `docs/pg-test-local.md`.
- **Qué:** un contenedor/puerto `5433`; `playnex_test` para el dev; `playnex_<slug>_test` por worktree; `pg:up`, `pg:db:ensure`, `pg:db:drop`; dump previo; `:5434` retirado; `PLAYNEX_TEST_PORT` ya no es configurable.
- **Verificación:** el doc no menciona `PLAYNEX_TEST_PORT=5434` como opción vigente (solo como histórico retirado); los comandos coinciden con `package.json`.
- **AC:** AC-PG-20.

### T16 `[DEV]` Aplicar el JSON de `.cursor/` (manual)
- **Archivos:** `.cursor/sdd.receipt.json`, `.cursor/sdd.paths.json`.
- **Qué:** pegar el JSON **exacto** de `design.md` §7 (guardando copia previa). El agente no lo edita.
- **Verificación:** `npm run sdd:verify` (con la config nueva) emite `.sdd/receipt.json` con **todos** los gates; `node .cursor/scripts/sdd/check-receipt.mjs` (sin args, es el hook) sale 0 si el recibo cubre la config y el tree. Con BD abajo, `npm run sdd:verify` sale ≠ 0 y **no** emite recibo.
- **AC:** AC-PG-18, AC-PG-19.
- **Orden:** después de T14 (los gates invocan scripts que ya existen).

## Fase 4 — cierre

### T17 `[CODE]` `sdd:verify` completo
- **Qué:** correr el recibo con la BD arriba y con la BD abajo (dos corridas) y registrar tiempos.
- **Verificación:** con BD ⇒ todo verde (incluidas las 5 suites); sin BD ⇒ `test:pg` y las suites **rojos**, sin recibo emitido.
- **AC:** AC-PG-10, AC-PG-11.
- **Registra:** tiempo real de `sdd:verify` (§Tiempo de `spec.md`); si > 10 min, aplicar el fallback previsto.

### T18 `[TEST]` Regresión de dos worktrees reales
- **Qué:** con `playnex-cuenta` y `playnex-acceso` (migraciones normalizadas), correr `test:acceso` en uno y `test:checkout` en el otro **a la vez**.
- **Verificación:** ambos exit 0; `docker ps` un solo contenedor `:5433`; ninguna base nueva quedó (salvo la del worktree que se decida conservar).
- **AC:** AC-PG-17 (criterio de aceptación del ciclo).

## Dependencias entre tasks

```
T01 ──> T02 ──> T04 ──> T13 ──> T18
   └──> T03 ──┘          ↑
T05 ──> T06 ──> T07 ──> T09 ──> T11 ──> T13
T07 ──> T12
T09 ──> T14 ──> T16 ──> T17
T11 ──> T14
T15 independiente (después de T09/T11 para reflejar los comandos reales)
```

- **No empezar T05** hasta que T01–T04 estén hechas (AC-PG-15, AC-PG-14, AC-PG-02, AC-PG-03).
- **T16** al final: el recibo solo se aplica cuando los scripts existen y T17 lo validó.

## Definition of Done del ciclo

- [ ] AC-PG-01 … AC-PG-20 verdes (o deuda declarada con ticket).
- [ ] `docker ps` = un solo `playnex-pg-test` en `:5433`, `cluster_name=playnex-local-test`.
- [ ] `playnex_test` intacta (misma fila/versión de migración que antes; dump en `backups/`).
- [ ] `sdd:verify` rojo sin BD (fail-closed) y verde con BD.
- [ ] Test de aislamiento de dos worktrees en paralelo verde.
- [ ] `docs/pg-test-local.md` refleja el estado final.
- [ ] `.cursor/` aplicado por el dev con el JSON de `design.md` §7.
- [ ] Deudas D1–D4 declaradas en `spec.md`.

---

📚 Referencias: `spec.md`, `design.md`, `explore.md`, `database/SKILL.md`, `test-infra/SKILL.md`, `docs/pg-test-local.md`, `scripts/pg-test-harness.mjs`, `scripts/dbmate.mjs`, `scripts/verify-migrations.mjs`, `package.json`, `.cursor/sdd.{paths,receipt}.json`.
