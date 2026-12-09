# Archive — `infra-pg-tests`

**Proyecto:** PlayNexStore (`ecommerce`)
**Feature:** `infra-pg-tests` (tamaño **mediana/grande**, riesgo **ALTO**, dominio: infraestructura de tests)
**Fecha de cierre:** 2026-12-08
**HEAD al archivar:** `f83c631` — `fix(test-infra): mensajes claros en runners, tope del recibo a 15 min`
**Veredicto previo:** ✅ **PASS** — `sdd:verify` **12/12 gates verdes**; no existe `verify.md` de esta feature, la evidencia AC por AC vive en `spec.md` → “Estado de implementación (apply)” y en `.sdd/receipt.json` (todos los gates `exit: 0`).
**Sello de la spec:** `Aprobado por dev: 2026-12-08 sha256:9add85df9ab1` (vigente; no se reescribe).
**Artefactos de proceso:** `explore.md`, `spec.md`, `design.md`, `tasks.md` — los cuatro existen.

---

## 1. Qué se cerró y por qué

Antes de esta unidad, la infraestructura de PostgreSQL de tests tenía tres agujeros estructurales:

| Antes | Causa raíz |
|---|---|
| **Dos** contenedores (`playnex-pg-test` `:5433` y `playnex-pg-test-5434` `:5434`) | El aislamiento entre worktrees se resolvió con un contenedor por worktree; `8a497e7` de `feat/cuenta-app` volvió configurable `PLAYNEX_TEST_PORT` por env. |
| **Aislamiento inexistente por nombre de base** | Nadie creaba `playnex_<slug>_test`: `dbmate up` fallaba con “database does not exist”. La suite del árbol principal no toleraba paralelismo sobre la misma base. |
| **Gates con BD que hacen `skip`** | `pg-test-harness`, `pg-test-grants`, `verify-migrations` y los 5 runners hacían `t.skip`/`exit 0` sin PG → `sdd:verify` podía emitir recibo **sin haber probado nada** contra Postgres. |

Además las migraciones divergían entre worktrees (`0007` faltaba en `feat/acceso-app` y `feat/cuenta-app`) y el recibo no corría las suites de negocio acordadas.

**Resultado:** un solo cluster, un solo contenedor, un solo puerto y **N bases**; derivación + saneado de nombre por worktree; base creada si falta dentro del mismo cluster; preflight **fail-closed** cableado al recibo con las 5 suites (entrega, pagos, antifraude, checkout, acceso); arranque idempotente que se **niega** a crear un segundo `playnex-pg-test*`; y un mecanismo guardado (`pg:db`) para asegurar/listar/dumpear/borrar bases.

**Tamaño real del cambio:** 25 archivos, **+1.824 / −119** líneas (`git diff --stat 6c82c7b..HEAD`, sin `specs/` ni lockfiles). Supera el umbral de 400 → ver §5 (PRs encadenados).

---

## 2. Qué cambió, por capa

### 2.1 Contrato del harness — `scripts/pg-test-harness.mjs`

- **Puerto único:** `PLAYNEX_TEST_PORT = 5433` **constante**, sin lectura de `process.env`. `assertLocalTestDbUrl` rechaza cualquier otro puerto (`:5434` → `TEST_PORT_REFUSED`).
- **Nombre de base (fuente única):** `PLAYNEX_TEST_DB_RE = /^playnex_(?:[a-z0-9]+_)*test$/`; `sanitizeWorktreeSlug()` (minúsculas, `[^a-z0-9]→_`, colapsa/recorta `_`, quita el prefijo `playnex_`, ≤40 chars, vacío → `default`) y `deriveWorktreeDbName()` (override `PLAYNEX_TEST_DB` → principal `playnex_test` → `playnex_<slug>_test`).
- **Resolución del DSN:** `resolveTestDatabaseUrl()` reemplaza **solo el pathname** cuando el nombre actual no es válido; un DSN que ya trae `playnex_<slug>_test` se respeta.
- **Guardas:** `assertAllowedTestDsn` en orden prod/QA → rol → nombre (así se conservan `TEST_DSN_FORBIDDEN` / `TEST_ROLE_REFUSED`); `isTestDatabaseUrl` acepta la forma derivada.
- **Crear si falta:** `ensureTestDatabase()` se conecta a la base de mantenimiento `postgres` del mismo host/puerto/rol, verifica `cluster_name` **antes** de escribir y ejecuta `CREATE DATABASE "<nombre>" OWNER playnex_test` solo si falta (idempotente; tolera la carrera `42P04`). `openHarnessPool` la invoca antes del cluster probe.
- **Diagnóstico:** `describeSuiteDatabase()` devuelve un mensaje de 3 líneas (guarda, código de error y comando de salida) en vez del stack trace crudo.

### 2.2 Scripts nuevos

| Archivo | Responsabilidad |
|---|---|
| `scripts/pg-test-preflight.mjs` | Resuelve DSN canónico → guards → `ensureTestDatabase` → conexión 5 s → `SHOW cluster_name` → log sin password. `--require` convierte cualquier fallo en `exit ≠ 0`; `--run <cmd>` ejecuta el comando con `PLAYNEX_REQUIRE_DB=1` y propaga el exit. |
| `scripts/pg-test-up.mjs` | Arranque idempotente: 0 contenedores → crea el canónico; 1 → reutiliza/`docker start`; ≥2 `playnex-pg-test*` → `TEST_DB_DUPLICATE_CONTAINER` y `exit ≠ 0` **sin crear ni borrar nada**. Espera `pg_isready` (≤30 s) y verifica `cluster_name`. |
| `scripts/pg-test-db.mjs` | `ensure` (delega en `ensureTestDatabase`), `list`, `dump` (`pg_dump -Fc` a `backups/`), `drop` (`--yes`, `--force` para terminar conexiones, `--dump` previo). `playnex_test` exige `--force-dev --confirm playnex_test`. |
| `scripts/pg-test-bootstrap.mjs` | `dbmate up --no-dump-schema` (no reescribe el `schema.sql` del kit) + precondición de tasa USD→BOB que exige `0004`: si falta, inserta `BOOTSTRAP_FX_RATE = "6.960000"` (valor de los fixtures) y reintenta **una** vez. |
| `scripts/install-sdd-pg-gates.mjs` | Aplica `.cursor/sdd.receipt.json` + `.cursor/sdd.paths.json` de forma **idempotente y con backup** (el agente no edita `.cursor/` a mano). |

### 2.3 Gates y configuración (`.cursor/`)

- `sdd.receipt.json`: **12 gates**. `test:pg` y cada una de las 5 suites pasan por `pg-test-preflight.mjs --require --run "…"`. Se agregó `budget.maxMinutes: 15` (documental; ver D8).
- `sdd.paths.json`: **+18 rutas** (harness, preflight, up, db, bootstrap, isolation, grants, runners, `dbmate`, `verify-migrations`, `docs/pg-test-local.md`) y **+2 `diffPatterns`** (`process.env.PLAYNEX_TEST_PORT`, `\b5434\b`). Un cambio de infra de tests vuelve a pedir spec.
- `.gitignore`: `/backups/` (dumps nunca commiteados) y `.cursor.zip` (artefacto del indexador).

### 2.4 Migraciones y verificación de esquema

- `db/migrations/0001_baseline.sql` y `0002_sessions.sql`: se quitaron los `BEGIN;`/`COMMIT;` explícitos. `dbmate` ya envuelve cada migración en una transacción; el `COMMIT` interno cerraba la TX de dbmate y **toda base nueva** fallaba con `unexpected transaction status idle`. El esquema resultante **no cambia**; las bases ya migradas no re-ejecutan.
- `scripts/verify-migrations.mjs`: `--require` → `TEST_DB_REQUIRED` / `exit 1` sin BD. El assert `0001 === schema.sql` se reemplazó por **`0001 ⊂ schema.sql`** (las **28** tablas del baseline están en el dump acumulado), que es el invariante verificable sin BD.

### 2.5 Runners y `dbmate`

- `scripts/run-{entrega,pagos,antifraud,checkout,acceso,catalogo}-tests.mjs`: quedan en 3 líneas; el mensaje “gated” y el fail-closed se centralizan en `describeSuiteDatabase` / preflight. **Semántica intacta**: sin DSN avisan “gated”; `PLAYNEX_REQUIRE_DB=1` lo endurece a fallo.
- `scripts/dbmate.mjs`: `isTestDatabaseUrl` reconoce `playnex_<slug>_test` como **test** (loopback/puerto/cluster), no como ops.
- `scripts/pg-grants.test.mjs`: `PLAYNEX_REQUIRE_DB=1` ⇒ falla en vez de `skip`.

### 2.6 `package.json` y documentación

- Scripts: `pg:up`, `pg:db:ensure`, `pg:db:list`, `pg:db:drop`; `test:pg` = `pg-test-preflight --require --run "test:pg-harness && test:pg-grants"`; `test:unit` suma `test:pg-up` y `test:pg-db`.
- `docs/pg-test-local.md`: un contenedor/puerto `5433`; `playnex_test` para el dev; `playnex_<slug>_test` por worktree; base creada si falta; `pg:up`/`pg:db:*`; dump previo; `:5434` retirado como histórico; presupuesto del recibo.
- `spec.md`/`design.md`: se registraron los **9 desvíos** de apply (§“Desvíos declarados en apply” y §7.1 del design), incluidos el bootstrap, el cambio de assert de `verify-migrations`, `describeSuiteDatabase`, el tope de 15 min y la alineación de `feat/cuenta-app`.

---

## 3. Cómo probarlo

Requisito: Docker local arriba y `node_modules` instalado en el worktree donde se corre.

```bash
# 1) Contenedor único (idempotente). Esperado: reutiliza o crea playnex-pg-test en :5433.
npm run pg:up

# 2) Bases del cluster y creación idempotente de una base por worktree.
npm run pg:db:list                       # playnex_test + bases playnex_*_test
npm run pg:db:ensure -- cuenta           # crea/reutiliza playnex_cuenta_test (2.ª vez: no crea ni falla)

# 3) Fail-closed: sin BD o con el cluster equivocado, el gate NO pasa.
npm run test:pg                          # exit 0 con BD; exit 1 (TEST_DB_UNREACHABLE/CLUSTER_REFUSED) sin BD

# 4) Aislamiento real: dos bases, dos suites en paralelo, mismo cluster.
npm run test:pg-isolation                # exit 0; logs con db=playnex_slug_a_test / _b_test

# 5) Suites del recibo (cada una precedida por el preflight).
npm run test:entrega && npm run test:pagos && npm run test:antifraude \
  && npm run test:checkout && npm run test:acceso

# 6) Recibo completo: 12/12 gates y .sdd/receipt.json atado al tree del índice.
npm run sdd:verify

# 7) Verificación de esquema sin BD (0001 ⊂ schema.sql, 28 tablas).
npm run test:migrations
```

**Resultado esperado:** `pg:up` deja **un** `playnex-pg-test` en `127.0.0.1:5433` con `cluster_name=playnex-local-test`; `test:pg-isolation` pasa con bases distintas y marcadores aislados; `sdd:verify` imprime 12 gates `exit 0` y emite `.sdd/receipt.json` (tree `50dae93f…` = tree de `f83c631`). Con la BD abajo, `sdd:verify` **no** emite recibo.

**Datos del último recibo** (`.sdd/receipt.json`, 2026-12-08): `test:pg` 80,0 s · `entrega` 24,8 s · `pagos` 57,8 s · `antifraude` 144,9 s · `checkout` 100,4 s · `acceso` 31,2 s · `unit` 39,7 s · `sdd-self-test` 251,0 s · `typecheck` 8,7 s · `lint` 19,5 s · `arch` 7,4 s · `index` 3,0 s. **Suma 768,4 s (12m48s)**; corrida reportada **13m0s**, bajo el tope de 15 min.

---

## 4. Qué quedó cubierto por tests

| Test | Archivo | Casos | Cubre |
|---|---|---|---|
| Saneado/derivación/guardas/puerto/fail-closed del harness | `scripts/pg-test-harness.test.mjs` | **24** | AC-PG-01, 04, 05, 10 |
| Arranque idempotente y rechazo de duplicado (docker fake) | `scripts/pg-test-up.test.mjs` | **5** | AC-PG-12 |
| `ensure` idempotente, `drop` guardado, `list` (BD real) | `scripts/pg-test-db.test.mjs` | **4** | AC-PG-06, 13 |
| Aislamiento de dos bases / dos suites en paralelo | `scripts/pg-test-isolation.test.mjs` | **1** | AC-PG-17 |
| Grants (incluye fail-closed) | `scripts/pg-grants.test.mjs` | **3** | AC-PG-10 (indirecto) |

**Combinado de infra:** 24 + 5 + 4 = **33** (`test:pg-harness`, `test:pg-up`, `test:pg-db` verdes sin BD para los unit; los de PG usan el preflight). Más **1** test de aislamiento con BD real.

**Suites de negocio cableadas al recibo (última corrida, todas verde):**

| Suite | Tests |
|---|---|
| `test:entrega` (`tests/entrega` + `tests/chat`) | **35** (22 + 13) |
| `test:pagos` | **28** |
| `test:checkout` | **38** |
| `test:acceso` | **55** |
| `test:antifraud` | **100** |
| `test:cuenta` (worktree `playnex-cuenta`, `playnex_cuenta_test`) | **42** |

**Regresión manual verificada:** `npm run test:pg-isolation` con dos bases y dos suites en paralelo; en `playnex-cuenta` el preflight creó `playnex_cuenta_test` y `npm run test:cuenta` pasó 42/42; el contenedor `:5434` se retiró tras dumps validados con `pg_restore --list` en `backups/` (`pgtest-5433-playnex_test-20261208-190316.dump`, `pgtest-5434-playnex_test-…`, `pgtest-5434-scratch_test-…`).

---

## 5. Commits vs unidades de `tasks.md`

`git log --oneline 6c82c7b..HEAD` (base = commit de los artefactos SDD):

| Commit | Qué contiene | Unidades de `tasks.md` |
|---|---|---|
| `c471cd6` | Harness + preflight + up + db + bootstrap + isolation + install-gates + `verify-migrations` + `BEGIN/COMMIT` de `0001/0002` + docs + `package.json` + `.gitignore` | **T05–T15 + T13** en un solo commit |
| `f1b426e` | Aplica `.cursor/sdd.{paths,receipt}.json` (+ script), `.gitignore`, spec | **T16** (y cierre de AC-PG-18/19) |
| `73d2091` | `specs/_bypass.log`: registro del bypass del amend que quitó `.cursor.zip` | higiene de proceso (sin unidad) |
| `f83c631` | `describeSuiteDatabase` + 6 runners + tope `maxMinutes: 15` + docs | **desvíos 7 y 8** (no estaban en `tasks.md`) |

**Hallazgos (no se tapan):**

1. **`c471cd6` mezcla ~11 unidades** en un commit de 19 archivos. `tasks.md` pedía “una task a la vez, commit por task” por riesgo ALTO; la infra es interdependiente (el harness sin preflight no se puede ejercitar), pero el resultado es un commit no revisable por unidad. No se reescribe historia: se declara.
2. **`f83c631` no corresponde a una unidad de `tasks.md`**: nace de los desvíos 7/8 declarados en `spec.md`. Es legítimo por fondo (mensajes claros y tope real medido), pero es trabajo fuera del plan original.
3. **`73d2091`** es bookkeeping del gate, no código; correcto que esté separado.
4. En `feat/cuenta-app`: `4aabd40` (revert de `8a497e7` + migraciones alineadas) y `3fdcaad` (harness alineado con `main`; `test:cuenta` 42/42). En `feat/acceso-app`: fast-forward a `c471cd6`. Ninguno de esos commits vive en `main`, por eso no aparecen en el rango de arriba.

**Tamaño del PR:** 1.943 líneas tocadas (neto ~1.705), muy por encima de 400. **Recomendación: PRs encadenados** (cada uno ≤ ~60 min de lectura), en este orden de dependencia:

1. **PR #1 — contrato del harness:** `scripts/pg-test-harness.mjs`, `pg-test-harness.test.mjs`, `pg-grants.test.mjs`, `dbmate.mjs`, `verify-migrations.mjs` + migraciones `0001/0002` (sin esto nada compila/verifica).
2. **PR #2 — fail-closed:** `pg-test-preflight.mjs`, `package.json` (`test:pg`), `docs/pg-test-local.md`.
3. **PR #3 — contenedor y bases:** `pg-test-up.mjs` (+test), `pg-test-db.mjs` (+test), `pg-test-bootstrap.mjs`, `.gitignore`.
4. **PR #4 — recibo y suites:** `install-sdd-pg-gates.mjs`, `.cursor/sdd.{paths,receipt}.json`, runners, `pg-test-isolation.test.mjs`.

Base de cada PR: el anterior (`feature/infra-pg-tests` → #1 → #2 → #3 → #4), no `main` directo. **Fuera de scope:** `src/**`, specs archivadas, `topology.md`.

---

## 6. Deuda aceptada que queda

| # | Deuda | Impacto concreto | Para cerrarla |
|---|---|---|---|
| **D5** | Tasa USD→BOB duplicada: el literal `6.960000` aparece 5 veces — 4 en `tests/checkout/{create-order,create-order-pure.unit}.test.ts` + `BOOTSTRAP_FX_RATE` en `pg-test-bootstrap.mjs` | Cambiar la tasa exige tocar 3 archivos; un fixture distinto hace divergir el bootstrap de los tests. | Unificar en `/data` o `test/fixtures` (fuente única de `project.mdc`). Toca `tests/checkout` (área sensible) ⇒ spec propia. |
| **D7** | `pg-test-up` no prueba `docker` real en CI: los 5 tests cubren clasificación/argv puros; el `docker run` se valida solo a mano (`npm run pg:up`) | Una regresión del `docker run` (flags, imagen, `cluster_name`) no la detecta la suite. | Test con `docker` fake que valide el argv completo, o un job CI con Docker. |
| **D8** | `budget.maxMinutes = 15` es **documental**: `verify-receipt.mjs` no aborta por tiempo | Un recibo de 40 min sigue “verde”; el tope depende de la disciplina. | Enforcement en el kit SDD (`verify-receipt.mjs`), no en esta feature. |
| **D1** | Stryker con `concurrency > 1` sigue necesitando BD por worker; el aislamiento por base lo **habilita** pero no se re-midió | `reports/mutation/isolation-parallel.json` mide N=4 sobre la **misma** base: no certifica mutación paralela segura. | Re-medir con bases por worker y actualizar el reporte (feature de mutation testing). |
| **D6** | `schema.sql` es un dump **acumulado**: el assert quedó en `0001 ⊂ schema.sql` (28 tablas), no en igualdad | Deriva de `0002…0007` respecto del dump no está cubierta por el gate; `schema.sql` puede quedar atrás sin rojo. | Regenerar el dump desde una base migrada como parte del gate (o assert por tabla para todas las migraciones). No numerada en `spec.md`; surge del desvío 4. |

`D2` (specs archivadas con `:5434`), `D3` (`topology.md` sin cambios) y `D4` (hueco `0008/0009`) **no generan deuda nueva**: son historia, política y un hueco aceptado, respectivamente.

**Hallazgo de cierre (no es deuda de diseño):** `docs/pg-test-local.md:24,66` invoca `npm run pg:db:dump`, pero `package.json` **no** define ese script (sí existe el subcomando: `node scripts/pg-test-db.mjs dump <nombre>`). No rompe gates ni tests; es un comando de doc que hoy falla con `Missing script`. Arreglo de 1 línea (`"pg:db:dump": "node scripts/pg-test-db.mjs dump"`) cuando se toque esa área; mientras tanto, usar el subcomando directo o `pg:db:drop --dump`.

---

## 7. Rollback

- **Código:** `git revert f83c631 f1b426e c471cd6` (en ese orden). Ojo: revertir `c471cd6` devuelve los `BEGIN;/COMMIT;` a `0001/0002`, lo que vuelve a romper el apply en **base nueva** (`unexpected transaction status idle`) y deja los runners/worktrees sin `ensureTestDatabase` → las bases `playnex_<slug>_test` dejan de crearse.
- **Config:** el rollback de `.cursor/` es restaurar los backups que deja `install-sdd-pg-gates.mjs`. Si se revierte el recibo pero se deja `test:pg` fail-closed, el gate del recibo viejo sigue funcionando; al revés (recibo nuevo sin preflight) los 6 gates de BD quedan rojos.
- **Datos:** las bases por worktree son descartables (`npm run pg:db:drop -- <slug> --yes`). **`playnex_test` no se tocó** en esta unidad (dump previo en `backups/`; ninguna operación la migró, dropeó ni recreó).
- **Contenedor:** `playnex-pg-test` nunca se borra en ningún paso; el único retiro fue el rogue `:5434` (con dump validado). Recrearlo no es deseable ni necesario.

---

## 8. Pendiente para el dev, commit y cierre de la spec

**Pendiente manual:** **nada de código**. Solo (a) `npm ci` en los worktrees donde falte `node_modules` (`playnex-acceso` y `playnex-cuenta` ya lo tienen instalado según apply) y (b) push de `main` + `feat/acceso-app` + `feat/cuenta-app`. Docker local debe estar arriba para correr `sdd:verify`.

**Commit sugerido** (incluye este `archive.md`, el move a `specs/_done/` y no toca código):

```
docs(sdd): archivar infra-pg-tests con deudas y evidencia de verify
```

**Higiene:** el diff de la feature no contiene credenciales ni archivos de debug; los dumps viven en `backups/` (ignorado) y el recibo local en `.sdd/` (ignorado). `specs/_bypass.log` registra el único bypass (amend que quitó `.cursor.zip`).

---

📚 Referencias cargadas: `specs/infra-pg-tests/{explore,spec,design,tasks}.md`, `specs/_done/{tooling-verify,catalog-energy-pass}/archive.md` (formato), `git log --oneline 6c82c7b..HEAD`, `git show --stat {c471cd6,f1b426e,f83c631,73d2091}`, `git diff --stat 6c82c7b..HEAD`, `.sdd/receipt.json` (12 gates, tiempos), `.cursor/sdd.{paths,receipt}.json`, `package.json`, `docs/pg-test-local.md`, `scripts/{pg-test-harness,pg-test-preflight,pg-test-up,pg-test-db,pg-test-bootstrap,pg-test-isolation.test,install-sdd-pg-gates,verify-migrations}.mjs`, `db/migrations/{0001,0002}`, `git worktree list`.
