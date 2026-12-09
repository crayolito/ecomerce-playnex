# Spec — `infra-pg-tests` (PostgreSQL de tests: un contenedor `:5433`, aislamiento por nombre de base, gates fail-closed)

> Fase: **sdd-spec** · Fecha: 2026-12-08 · Feature **nueva** · **SOLO SPECS** (no se implementa nada acá).
> Explore: `explore.md` · Design: `design.md` · Tasks: `tasks.md`.
> Base: auditoría del 2026-12-08 (dos contenedores: `playnex-pg-test` `:5433` y `playnex-pg-test-5434` `:5434`; commit `8a497e7` de `feat/cuenta-app` hizo configurable `PLAYNEX_TEST_PORT`).
> Obedece `.cursor` completo. Si el repo contradice esta spec, gana el repo.

## Paths en scope

- `scripts/pg-test-harness.mjs`
- `scripts/pg-test-harness.test.mjs`
- `scripts/pg-grants.test.mjs`
- `scripts/pg-test-preflight.mjs`
- `scripts/pg-test-up.mjs`
- `scripts/pg-test-up.test.mjs`
- `scripts/pg-test-db.mjs`
- `scripts/pg-test-db.test.mjs`
- `scripts/pg-test-bootstrap.mjs`
- `scripts/pg-test-isolation.test.mjs`
- `scripts/install-sdd-pg-gates.mjs`
- `scripts/run-entrega-tests.mjs`
- `scripts/run-pagos-tests.mjs`
- `scripts/run-antifraud-tests.mjs`
- `scripts/run-checkout-tests.mjs`
- `scripts/run-acceso-tests.mjs`
- `scripts/run-catalogo-tests.mjs`
- `scripts/dbmate.mjs`
- `scripts/verify-migrations.mjs`
- `db/migrations/0001_baseline.sql`
- `db/migrations/0002_sessions.sql`
- `docs/pg-test-local.md`

> `package.json` se edita en la misma unidad (scripts `pg:up`, `pg:db:*`, `test:pg` fail-closed) pero **no** se lista acá: no es una señal de `.cursor/sdd.paths.json` y agregarlo como glob de 1 segmento lo marcaría “demasiado ancho”. `.cursor/sdd.{paths,receipt}.json` los aplica el **dev** con el JSON exacto de `design.md` §7 (el agente no edita `.cursor/`).

## Problema

1. Hay **dos** contenedores de test (`:5433` y `:5434`) y el harness de `feat/cuenta-app` acepta un puerto configurable (`8a497e7`), contra la política de un solo contenedor/puerto.
2. El aislamiento entre worktrees no existe por nombre de base; el único camino usado fue un segundo contenedor, que duplica recursos y `cluster_name`.
3. Los gates con BD **hacen skip** si la BD no responde (`explore.md` §2.5), así que `sdd:verify` puede emitir recibo sin haber probado nada contra PG.
4. Las migraciones divergen entre worktrees (`0007` falta en `playnex-acceso` y `playnex-cuenta`; `0010` existe solo en `playnex-cuenta`), y no hay un orden seguro documentado.
5. No hay recibo con las suites de negocio acordadas (`entrega`, `pagos`, `antifraude`, `checkout`, `acceso`).

## ⚠️ Contradicción de regla (bloqueante — se reporta, no se esconde)

- **La regla:** `.cursor/skills/database/runtime/topology.md:19` → “Runner de tests: base `*_test` y rol `playnex_test`”. El harness la ejecuta con `db.endsWith("_test")` (`scripts/pg-test-harness.mjs:142-146`).
- **La decisión literal del dev:** `playnex_test_<slug>` (p. ej. `playnex_test_cuenta_app`) **no** termina en `_test` → viola la regla.
- **Gana la regla** (instrucción del prompt): la forma que cumple **y** conserva el aislamiento es **`playnex_<slug>_test`** (p. ej. `playnex_cuenta_app_test`). `playnex_test` (el dev) sigue válida porque termina en `_test`.
- **Si el dev prefiere la forma literal `playnex_test_<slug>`**, hay que cambiar la política (`.cursor/skills/database/runtime/topology.md`) y el guard; es un override explícito del dev, no una decisión del agente. El gate queda **sin sellar** hasta que lo confirme.
- **Costo del cambio:** una función (`deriveWorktreeDbName`) + un regex (`PLAYNEX_TEST_DB_RE`). Todo el resto del diseño no depende de la forma.

## Decisiones vinculantes (del dev)

1. **Un solo contenedor y un solo puerto, `5433`.** Se elimina el puerto configurable y se conserva la guarda de puerto único. Se retira `playnex-pg-test-5434` (operación del dev, con dump previo).
2. **Aislamiento por NOMBRE DE BASE** (`playnex_<slug>_test` para cumplir la regla `*_test`; ver contradicción arriba), creada si falta, dentro del **mismo** cluster. El DEV conserva `playnex_test`.
3. **Los gates que dependen de la BD (`test:pg`) FALLAN, no hacen skip**, si la BD no responde dentro de `sdd:verify`. Mecanismo: preflight determinista fail-closed + `PLAYNEX_REQUIRE_DB=1`.
4. **Suites del recibo:** `entrega`, `pagos`, `antifraude`, `checkout`, `acceso` (además de `test:pg`). Costo objetivo ≤ 10 min (se mide en apply; ver §Tiempo).
5. **Arranque idempotente** que reutiliza el contenedor, lo crea con el `docker run` de `docs/pg-test-local.md` si falta, **se niega** a crear un segundo `playnex-pg-test*`, y un **comando guardado** para borrar la base de un worktree.

## Objetivo

Dejar la infraestructura de tests con:

- Un único `playnex-pg-test` en `127.0.0.1:5433` con `cluster_name=playnex-local-test`.
- `playnex_test` para el dev/árbol principal y `playnex_<slug>_test` por worktree/sesión, con saneado y creación idempotente.
- `test:pg` y las suites fail-closed: sin BD, el recibo **no se emite**.
- Un orden seguro de migraciones (`0007` preservada) con dump previo obligatorio y sin tocar `playnex_test`.
- Dos worktrees corriendo suites en paralelo sin interferirse.

## Alcance

**In scope:** harness (puerto único + derivación/saneado de nombre + `ensureTestDatabase` + preflight), `pg-test-preflight.mjs`, `pg-test-up.mjs`, `pg-test-db.mjs`, `dbmate.mjs` (policy test/ops), `verify-migrations.mjs` (fail-closed), tests del harness/grants, `docs/pg-test-local.md`, scripts de `package.json`, y el JSON exacto de `.cursor/sdd.{paths,receipt}.json` para que el dev lo aplique. **Los 5 runners no cambian de código:** consumen `resolveTestDatabaseUrl` (que ahora deriva el nombre) y el fail-closed vive en el preflight del gate.

**Out of scope:** `src/**`; **migraciones nuevas o renumeradas** (no se agrega ninguna; la normalización de `0007` es merge/cherry-pick entre ramas). Única excepción, declarada en “Desvíos”: quitar `BEGIN;/COMMIT;` explícitos de `0001`/`0002` porque rompían el apply en base nueva (el esquema resultante no cambia). Fuera también: reescribir `specs/_done/cuenta/**` (evidencia histórica de `:5434`); `topology.md` (política; solo si el dev lo pide); Stryker/concurrencia de mutación (queda como deuda declarada).

## Criterios de aceptación

### Un contenedor, un puerto

- **AC-PG-01 (puerto único)** `PLAYNEX_TEST_PORT` es la constante **`5433`** y no lee `process.env`. `assertLocalTestDbUrl` rechaza `:5434` con `TEST_PORT_REFUSED` (igual que `:15437` sin flag). Test determinista: `PLAYNEX_TEST_PORT=5434 node --test scripts/pg-test-harness.test.mjs` deja la constante en `5433`.
- **AC-PG-02 (revert de `8a497e7`)** En `feat/cuenta-app` se revierte `8a497e7` (`git revert 8a497e7`), de modo que el worktree `playnex-cuenta` vuelve a la constante `5433`. `rg "process\.env\.PLAYNEX_TEST_PORT"` → **cero** coincidencias en `scripts/`. El árbol principal **no** reintroduce la lectura.
- **AC-PG-03 (un solo contenedor vivo)** El estado final del host es **un** `playnex-pg-test` en `:5433`; `docker ps` no muestra `playnex-pg-test-5434` ni otro `playnex-pg-test*`. El retiro del `:5434` lo hace el dev tras el dump (el agente no ejecuta `docker rm`).

### Aislamiento por nombre de base

- **AC-PG-04 (derivación)** `deriveWorktreeDbName()` resuelve:
  - `PLAYNEX_TEST_DB` explícito (si está seteado) → ese nombre, validado;
  - worktree principal (primera entrada de `git worktree list`, hoy `ecommerce`) → `playnex_test`;
  - worktree no principal → `playnex_<slug>_test` con `slug = sanitize(basename(worktreePath))`;
  - un DSN que ya trae un nombre válido (`playnex_test` o `playnex_<slug>_test`) se respeta (no se vuelve a derivar).
  `sanitize()`: minúsculas; `[^a-z0-9]` → `_`; colapsa `_+`; recorta `_` de los extremos; recorta el prefijo `playnex_` si quedó (así `playnex-cuenta` → `cuenta`); vacío → `default`; trunca a 40 chars; el nombre completo ≤ 63 chars (límite de identificador PG).
- **AC-PG-05 (guarda de nombre)** `assertAllowedTestDsn` / `isTestDatabaseUrl` aceptan `playnex_test` y `playnex_<slug>_test` (`^playnex_(?:[a-z0-9]+_)*test$`) y **rechazan** `playnexstore`, `playnexstore_qa`, cualquier otro nombre y cualquier rol distinto de `playnex_test`. El orden de chequeo es: prohibidos prod/QA → rol → nombre (así los tests existentes de rol conservan su código de error). La forma literal `playnex_test_<slug>` **no** pasa este guard: requiere el override de la regla (ver contradicción arriba).
- **AC-PG-06 (crear si falta)** `pg-test-db ensure <nombre>` (y `ensureTestDatabase`, que `openHarnessPool` invoca antes de abrir el pool real y antes del cluster probe) conecta a la base de mantenimiento `postgres` del **mismo** host/puerto/rol y ejecuta `CREATE DATABASE "<nombre>" OWNER playnex_test` **solo si** `SELECT 1 FROM pg_database WHERE datname=$1` no devuelve fila. Es idempotente: segunda corrida no crea ni falla. No se conecta a `playnexstore`/`playnexstore_qa`.
- **AC-PG-07 (el dev conserva `playnex_test`)** El worktree principal usa `playnex_test` por defecto; ninguna operación de esta unidad la **migra**, **dropea** ni **recrea**. `pg-test-db drop` sin `--force-dev` se niega si el nombre resuelto es `playnex_test`.
- **AC-PG-08 (mismo cluster)** Todas las bases (`playnex_test`, `playnex_<slug>_test`) viven en el **mismo** contenedor `playnex-pg-test` y responden `SHOW cluster_name = playnex-local-test`. La guarda de cluster sigue siendo obligatoria antes de abrir el pool.

### Fail-closed

- **AC-PG-09 (preflight)** `scripts/pg-test-preflight.mjs --require`:
  1. resuelve el DSN canónico (loopback + `:5433`, rol `playnex_test`);
  2. verifica que el nombre de base resuelto sea válido y **crea la base si falta** (AC-PG-06);
  3. conecta con timeout de 5 s; si no responde → `TEST_DB_UNREACHABLE` y **exit 1**;
  4. verifica `SHOW cluster_name`; si no coincide → `TEST_CLUSTER_REFUSED` y **exit 1**;
  5. imprime `[preflight] host=… port=5433 db=… cluster=…` **sin password**;
  6. con `--run <cmd>`, ejecuta el comando con `PLAYNEX_REQUIRE_DB=1` y propaga su exit.
  Sin `--require`, el preflight solo diagnostica (exit 0/1 informativo) para uso local.
- **AC-PG-10 (recibo fail-closed)** El gate `test:pg` del recibo ejecuta `npm run test:pg`, que es `pg-test-preflight --require --run "…test:pg-harness && …test:pg-grants"`. Si la BD no responde, el gate sale ≠ 0 y **no se emite recibo**. `PLAYNEX_REQUIRE_DB=1` hace que `pg-test-harness.test.mjs` y `pg-grants.test.mjs` **fallen** (no `t.skip`) cuando el DSN existe pero la BD es inalcanzable.
- **AC-PG-11 (suites fail-closed)** Cada gate de suite (`test:entrega`, `test:pagos`, `test:antifraude`, `test:checkout`, `test:acceso`) ejecuta `node scripts/pg-test-preflight.mjs --require --run "npm run test:<suite>"`. Sin BD, el gate falla; nunca “gated/skip”. El comando exacto está en `design.md` §7.1.

### Arranque y limpieza

- **AC-PG-12 (arranque idempotente)** `node scripts/pg-test-up.mjs`:
  - si `playnex-pg-test` existe (running o stopped) → la reutiliza (si está stopped, `docker start`); no crea otra;
  - si **no** existe y **no** hay ningún `playnex-pg-test*` → la crea con el `docker run` de `docs/pg-test-local.md:16-23` (imagen `postgres:18`, `-p 127.0.0.1:5433:5432`, `cluster_name=playnex-local-test`);
  - si existe **cualquier** otro `playnex-pg-test*` (`playnex-pg-test-5434`, etc.) → **exit ≠ 0** con `TEST_DB_DUPLICATE_CONTAINER` y la lista; **no** crea un segundo y **no** borra nada;
  - espera `pg_isready` (máx. 30 s) y verifica `cluster_name`;
  - es idempotente: segunda corrida no crea ni falla; nunca imprime el password.
- **AC-PG-13 (borrar base de un worktree)** `node scripts/pg-test-db.mjs drop <slug>` resuelve `playnex_<slug>_test`, exige `--yes` y (si hay conexiones) `--force` para `pg_terminate_backend`; **se niega** a dropear `playnex_test` salvo `--force-dev` + confirmación tipada. Antes de dropear, con `--dump` escribe un `pg_dump -Fc` con timestamp en `backups/`. El comando queda en `package.json` (`pg:db:drop`).

### Orden seguro, migraciones y `playnex_test`

- **AC-PG-14 (dump previo obligatorio)** Antes de cualquier operación destructiva o de retiro del `:5434`, el dev ejecuta un `pg_dump` con timestamp de `playnex_test` (cluster `:5433`) **y** del `playnex_test` del `:5434` (si tiene datos). Sin dump, no se borra nada. El dump se guarda fuera de git (`backups/`, ignorado).
- **AC-PG-15 (mismas migraciones antes de tocar nada)** Antes de crear/medir bases por worktree:
  1. `main` conserva `0001…0007` (con `0007_entrega_chat.sql`);
  2. `feat/acceso-app` incorpora `0007` (merge/rebase de `main` o `cherry-pick` de `0007`);
  3. `feat/cuenta-app` incorpora `0007` y conserva `0010_cuenta.sql` (no se renumera; no hay `0008/0009` en el repo);
  4. verificación: `git ls-tree --name-only <rama> db/migrations/` devuelve el **mismo set** en las tres ramas.
  Recién entonces se crean las bases por worktree.
- **AC-PG-16 (migración sin tocar `playnex_test`)** La verificación de que `0007` aplica se hace en una base **scratch** (`playnex_mig0007_test`, creada y dropeada por `pg-test-db`), o en la base del worktree; **nunca** en `playnex_test`. `dbmate up` sobre `playnex_test` solo corre si el dev lo pide explícitamente con `PLAYNEX_TEST_DB=playnex_test` y su confirmación.
- **AC-PG-17 (test de aislamiento paralelo)** Un test (`scripts/pg-test-isolation.test.mjs` o `.sh`) levanta **dos** bases (`playnex_<slugA>_test`, `playnex_<slugB>_test`) en el mismo `:5433`, aplica migraciones en ambas, escribe un marcador distinto en cada una y lanza dos suites en paralelo (`test:acceso` y `test:checkout`) con `PLAYNEX_TEST_DB` distinto. Criterio: **ambas exit 0**, los `[guard] … db=…` muestran bases distintas, el marcador de A no se ve en B y `SHOW cluster_name` es el mismo. Teardown: drop de ambas bases (guardado).

### Contrato de configuración y documentación

- **AC-PG-18 (señal en `sdd.paths.json`)** El dev agrega a `.cursor/sdd.paths.json` las rutas de `scripts/pg-test-harness.mjs` y `scripts/pg-test-*.mjs` (explícitas, 2 segmentos literales) y los `diffPatterns` de puerto (`process.env.PLAYNEX_TEST_PORT`, `\b5434\b`). JSON exacto en `design.md` §7.
- **AC-PG-19 (recibo)** El dev reemplaza `.cursor/sdd.receipt.json` por el JSON de `design.md` §7: `test:pg` fail-closed + las 5 suites, cada una precedida por el preflight `--require`. `sdd:verify` verde con BD arriba; rojo sin BD.
- **AC-PG-20 (documentación)** `docs/pg-test-local.md` documenta: un solo contenedor/puerto; `playnex_test` para el dev; `playnex_<slug>_test` por worktree; `pg:up`, `pg:db:ensure`, `pg:db:drop`; el dump previo; y que `:5434` está retirado. `topology.md` no se toca salvo pedido explícito.

## Testing (nivel 2 — infraestructura; + el test de concurrencia de aislamiento)

Escala: **nivel 2** (flujo con lógica) + **nivel 3 acotado** al aislamiento paralelo. No es dinero, pero un falso verde del gate es un riesgo de calidad.

| Test | Archivo | Tipo | Cubre |
|---|---|---|---|
| Derivación + saneado (slugs con `/`, espacios, mayúsculas, vacío, >40) | `scripts/pg-test-harness.test.mjs` | unit puro | AC-PG-04, AC-PG-05 |
| Puerto `:5434` rechazado; `PLAYNEX_TEST_PORT` no cambia la constante | `scripts/pg-test-harness.test.mjs` | unit puro | AC-PG-01 |
| Nombre permitido/rechazado (prod/QA, rol, prefijo) | `scripts/pg-test-harness.test.mjs` | unit puro | AC-PG-05 |
| `PLAYNEX_REQUIRE_DB=1` sin BD → fail (no skip) | `scripts/pg-test-harness.test.mjs`, `scripts/pg-grants.test.mjs` | unit + PG | AC-PG-10 |
| `pg-test-db ensure` idempotente | `scripts/pg-test-db.test.mjs` | integración BD | AC-PG-06, AC-PG-13 |
| `pg-test-up` reutiliza / se niega a duplicar | `scripts/pg-test-up.test.mjs` | unit (fake docker) | AC-PG-12 |
| Aislamiento 2 worktrees en paralelo | `scripts/pg-test-isolation.test.mjs` | integración BD real | AC-PG-17 |
| Recibo rojo sin BD | `.cursor/sdd.receipt.json` + `sdd:verify` | gate | AC-PG-10, AC-PG-11 |

**Reglas de test:** la BD de test es **local Docker loopback** (`test-infra`); nunca VPS/prod/QA. Los tests de integración usan `withTestTransaction` y rollback. No se mockea la BD en el test de aislamiento (el mock oculta el `CREATE DATABASE`/constraint).

## Tiempo (decisión 4)

| Suite | Medición / estimación | Fuente |
|---|---|---|
| `test:pg` | 17,5 s | `.sdd/receipt.json` (stale) |
| `test:antifraud` | 45,5 s | `reports/apply-b-resume.json` |
| `test:checkout` | 18,8 s | Engram obs. 1718 |
| `test:entrega` | ~20–40 s (estimado) | 5 archivos, 2 con PG |
| `test:pagos` | ~30–60 s (estimado) | 10 archivos, 5 con PG |
| `test:acceso` | ~30–60 s (estimado) | 11 archivos, 3 con PG |

**Presupuesto:** `sdd:verify` ≤ **15 min** (12 gates con BD real). Medición del 2026-12-08: **9m49s** — con un tope de 10 min quedaban 11 s de margen y cualquier corrida lenta daba rojo falso. Si se superan los 15 min, se mueven las 5 suites a un gate `test:db` separado (pre-push/CI) y `sdd:verify` conserva `test:pg` fail-closed. El presupuesto vive en `.cursor/sdd.receipt.json` → `budget.maxMinutes`.

## Dependencias

| Dependencia | Estado | Bloquea |
|---|---|---|
| Rol `playnex_test` con permiso `CREATE DATABASE` (superusuario del contenedor) | **[NO VERIFICADO]**; se valida en apply | AC-PG-06 |
| `0007` incorporada a `feat/acceso-app` y `feat/cuenta-app` | **falta** hoy (explore §2.6) | AC-PG-15, AC-PG-17 |
| Dump de `playnex_test` y del `:5434` | **pendiente** del dev | AC-PG-14 |
| `docker`/`pg_isready`/`pg_dump` disponibles en el host | asumido (repo ya usa Docker) | AC-PG-12, AC-PG-14 |

## Deuda declarada (no se corrige acá)

- **D1** Stryker con `concurrency > 1` sigue necesitando BD por worker; el aislamiento por base lo habilita pero **no** se re-mide en esta unidad (`reports/mutation/isolation-parallel.json`).
- **D2** `specs/_done/cuenta/**` documenta `PLAYNEX_TEST_PORT=5434` como evidencia histórica; no se reescribe (historia archivada).
- **D3** `topology.md` no se actualiza en esta unidad; si el dev quiere la forma literal `playnex_test_<slug>`, es una edición de política aparte (y el guard cambia con ella).
- **D4** `0010_cuenta.sql` deja el hueco `0008/0009`; no se renumera para no tocar una migración commiteada.
- **D5** La tasa USD→BOB (`6.960000`) está duplicada en 5 sitios (4 `tests/checkout/*` + `pg-test-bootstrap.mjs`); unificar en `/data` o `test/fixtures` es una unidad aparte — toca `tests/checkout`, área sensible, y merece su propia spec.
- **D7** `pg-test-up.mjs` no usa `docker` real en sus tests (clasificación y argv puros); el `docker run` se prueba por ejecución manual (`npm run pg:up`), no en CI. El aislamiento real sí tiene prueba end-to-end (`test:pg-isolation`).
- **D8** El tope de tiempo del recibo es documental (`budget.maxMinutes`): `verify-receipt.mjs` no aborta por tiempo. Si se quiere enforcement, es un cambio del kit SDD.

## Preguntas abiertas — **resueltas** (delegación del dev: “decidilo vos”, 2026-12-08)

- **Q1 → `playnex_<slug>_test`.** Gana la regla `topology.md:19` (`*_test`). No se toca `.cursor/`. La forma literal `playnex_test_<slug>` queda rechazada por el guard (documentado en AC-PG-05).
- **Q2 → sí**, el árbol principal siempre `playnex_test`; override por sesión `PLAYNEX_TEST_DB`.
- **Q3 → sí**, `0010` conserva el hueco `0008/0009` (no se renumera una migración commiteada).
- **Q4 → 10 min**, con fallback documentado a gate separado si la medición lo supera.

## Desvíos declarados en apply (2026-12-08)

Cambios que el apply necesitó y que la spec original no preveía. Se declaran acá antes de
tocar el código (constitución → “modificar un assert existente se declara en spec.md”).

1. **`playnex_<slug>_test`** implementado (Q1). Sanitización, derivación por worktree y
   `ensureTestDatabase` en `openHarnessPool` antes del cluster probe.
2. **`0001_baseline.sql` / `0002_sessions.sql`: se quitaron `BEGIN;`/`COMMIT;` explícitos de
   `migrate:up` (y de `migrate:down` en 0002).** `dbmate` ya envuelve cada migración en una
   transacción; el `COMMIT` interno cerraba la TX de dbmate y **toda base nueva** fallaba con
   `pq: unexpected transaction status idle` (0001) y no llegaba a aplicar el resto. Sin esto,
   AC-PG-06/17 son imposibles (no se puede bootstrapear una base por worktree). El esquema
   resultante no cambia; las bases ya migradas no re-ejecutan.
3. **`scripts/pg-test-bootstrap.mjs` (nuevo).** `dbmate up` con `--no-dump-schema` (evita
   reescribir el `schema.sql` del kit con un dump parcial) + la **precondición que el propio
   `0004_checkout.sql` exige**: si falta la tasa USD→BOB, inserta `6.960000` (valor de los
   fixtures de `tests/checkout/*`, no inventado) y reintenta UNA vez. `ensureSchemaOnce` y el
   test de aislamiento lo usan.
4. **`scripts/verify-migrations.mjs`: se reemplazó el assert `body === schema.sql`.** Ese
   assert quedó obsoleto cuando `schema.sql` pasó a ser un **dump acumulado** (commits
   `3204e9b`…`ea88ab1`): comparaba el baseline `0001` (772 líneas) contra el dump completo
   (2764). Estaba **rojo antes de esta unidad** y no era gate del recibo. Nuevo invariante
   verificable sin BD: `0001 ⊂ schema.sql` (las 28 tablas del baseline están en el dump).
5. **`scripts/install-sdd-pg-gates.mjs` (nuevo).** Sustituye el “JSON exacto para copiar”:
   aplica `sdd.paths.json`/`sdd.receipt.json` de forma idempotente y con backup, para que el
   dev lo corra con **un comando** (el agente sigue sin editar `.cursor/`).
6. **AC-PG-16, precisión:** el happy path del harness (`AC-D2`) aplica `dbmate up`
   **idempotente** sobre la base derivada (en el árbol principal, `playnex_test`), como ya
   hacía antes de esta unidad; la verificación de `0007` sigue yendo a base scratch/worktree.
7. **`describeSuiteDatabase()` en el harness + los 6 runners.** La spec decía “los 5 runners no
   cambian de código”, pero un DSN inválido salía como **stack trace** (`run-entrega-tests.mjs:38`
   lanzaba `TEST_PORT_REFUSED` sin catch): justo el mensaje que lee el dev cuando el gate lo frena.
   El diagnóstico se movió al harness (mensaje de 3 líneas, código del guard y el comando de
   salida) y cada runner quedó en 3 líneas. **Semántica intacta**: sin DSN sigue avisando “gated”
   (el fail-closed lo da el preflight del recibo) y `PLAYNEX_REQUIRE_DB=1` lo endurece.
8. **Tope del recibo a 15 min.** No hay timeout en `verify-receipt.mjs`: los “10 min” eran
   documentales. Medición real 9m49s → 11 s de margen. Se declara `budget.maxMinutes: 15` en
   `.cursor/sdd.receipt.json` y se documenta en spec y `docs/pg-test-local.md`.
9. **`feat/cuenta-app` alineada (`3fdcaad`).** En vez de mergear `main` (arrastraba la feature de
   entrega y 7 conflictos), se trajo sólo la infra de tests + los runners, se preservaron
   `test:cuenta`/`mutation:cuenta` y se agregaron los scripts de PG. Verificado en ese worktree:
   preflight crea `playnex_cuenta_test` en el cluster `playnex-local-test` y `npm run test:cuenta`
   pasa **42/42**. `node_modules` instalado con `npm ci` en `playnex-acceso` y `playnex-cuenta`.

## Estado de implementación (apply)

**Completo — 2026-12-08**

| AC | Evidencia |
|---|---|
| PG-01, 04, 05, 06, 07, 08, 09, 10, 11, 12, 13, 17, 20 | código + `npm test`, `test:pg`, `test:pg-isolation`, `test:migrations` verdes |
| PG-02 | `feat/cuenta-app` `4aabd40`: revert de `8a497e7` (`rg process\.env\.PLAYNEX_TEST_PORT scripts/` → 0) |
| PG-03, 14 | dumps `backups/pgtest-5433-playnex_test-20261208-190316.dump`, `…-5434-playnex_test-…`, `…-5434-scratch_test-…` (validados con `pg_restore --list`); `playnex-pg-test-5434` retirado sin `-v` (volumen conservado); `npm run pg:up` → un solo contenedor |
| PG-15 | `feat/acceso-app` al día con `main` (0001…0007); `feat/cuenta-app` `0001…0007` + `0010`, y además alineada con la infra de tests (`3fdcaad`, `test:cuenta` 42/42) |
| PG-18, 19 | `scripts/install-sdd-pg-gates.mjs` aplicado: `sdd.paths.json` +18 rutas y +2 `diffPatterns`; `sdd.receipt.json` +5 suites. `sdd:verify` **12/12 gates verdes en 9m49s** (bajo el tope de 10 min) |

**Desvío en AC-PG-15 (cuenta):** se descartó el `merge main` completo (arrastraba la feature de
entrega y 7 conflictos en código/specs, fuera de alcance). En su lugar, sync puntual de
`0001/0002/0007` + revert del puerto (`4aabd40`), consciente con bypass registrado en
`specs/_bypass.log` (la spec de migraciones vive en `main`, que es donde se aplica el gate).

**Deuda de la rama `cuenta`: cerrada** en `3fdcaad` — trae el harness por worktree, el preflight,
`ensureTestDatabase` y la batería de scripts de PG; `npm run test:cuenta` 42/42 sobre
`playnex_cuenta_test`. Lo que queda fuera de esa rama es el merge real de la feature de entrega,
que es trabajo de esa feature, no de esta infra.

---

📚 Referencias: `explore.md`, `database/SKILL.md`, `database/runtime/topology.md`, `test-infra/SKILL.md`, `constitution-codigo.mdc` (Testing), `constitution-fases.mdc` (nivel 3 / segundo eje), `docs/pg-test-local.md`, `scripts/pg-test-harness.mjs`, `scripts/dbmate.mjs`, `scripts/verify-migrations.mjs`, `.cursor/sdd.{paths,receipt}.json`.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Aprobado por dev: 2026-12-08 sha256:9add85df9ab1
