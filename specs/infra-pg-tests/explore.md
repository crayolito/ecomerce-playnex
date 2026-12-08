# Explore — `infra-pg-tests` (PostgreSQL de tests: un contenedor, un puerto, aislamiento por base)

> Fase: **sdd-explore** · Fecha: 2026-12-08 · Feature **nueva** (`specs/infra-pg-tests/`) · **SOLO SPECS** (no se toca `src/`, `scripts/`, `db/`, `tests/`, `package.json` ni `.cursor/`).
> Riesgo: **ALTO** (infra compartida por todas las suites con BD; un error deja `sdd:verify` sin recibo o pisa datos de test).
> Tamaño: **mediana/grande** (varios scripts + harness + config de gate). Dominio: infraestructura de tests, no lógica de negocio.
> Fuente de verdad: el repo y el estado real de Docker. Cada hallazgo lleva `archivo:línea` o comando ejecutado.

## 0. Cómo se hizo esta fase

- Solo lectura: `Read`/`grep` sobre `scripts/`, `docs/`, `db/migrations/`, `package.json`, `.cursor/{rules,scripts/sdd,sdd.*.json}`, `specs/`.
- Comandos de inspección **sin escritura**: `git status`, `git log`, `git show 8a497e7`, `git worktree list`, `docker ps`, `find`/`rg`, lectura de `.sdd/receipt.json` y `reports/`.
- Memoria: `mem_current_project` → `playnexstore`; `mem_search` por `pg-test`, `5434`, `PLAYNEX_TEST_PORT`, `auditoría` (ver `## Memoria previa consultada`).
- **No** se ejecutaron suites, migraciones, `docker run/stop/rm` ni escrituras en BD.

## 1. Problema que esta fase cierra

La infraestructura de PostgreSQL de tests nació con **un** contenedor (`playnex-pg-test`, `127.0.0.1:5433`, `cluster_name=playnex-local-test`) y **un** puerto canónico. La auditoría del 2026-12-08 encontró dos desvíos:

1. **Un segundo contenedor vivo**: `playnex-pg-test-5434` en `127.0.0.1:5434` (verificado con `docker ps`, §2.1). Lo creó una sesión de agente para aislar el worktree `playnex-cuenta` porque la suite del árbol principal no tolera ejecución paralela sobre la misma base.
2. **Un cambio de harness para habilitarlo**: el commit `8a497e7` (`feat/cuenta-app`) volvió configurable `PLAYNEX_TEST_PORT` por env (ver §2.2). Eso contradice el puerto único y abre la puerta a un contenedor por worktree.

Además, la infraestructura **no falla cerrada**: si la BD no responde, `test:pg` y las suites con BD **hacen skip** y el recibo puede quedar verde (§2.5). Y las migraciones **divergen** entre worktrees (§2.6), así que dos worktrees no corren el mismo esquema.

**Objetivo de la fase:** dejar el diseño verificable para (a) un solo contenedor/puerto `5433`, (b) aislamiento por **nombre de base** dentro del mismo cluster, (c) gates que **fallan** si la BD no responde, (d) un arranque idempotente que **se niega** a crear un segundo contenedor, y (e) un recibo con las suites acordadas.

## 2. Evidencia del repo y del entorno (verificada)

### 2.1 Contenedores y puertos — estado real

`docker ps --format '{{.Names}}\t{{.Image}}\t{{.Ports}}\t{{.Status}}'` (2026-12-08):

```
playnex-pg-test-5434	postgres:18	127.0.0.1:5434->5432/tcp	Up 3 hours
playnex-pg-test	postgres:18	127.0.0.1:5433->5432/tcp	Up 21 hours
```

- **Dos contenedores**, misma imagen y mismo `cluster_name` (§2.3), distinto puerto. El segundo es el que la decisión 1 manda eliminar.
- `git worktree list`: el árbol principal es `…/ecommerce` (`main`), más `…/playnex-acceso` (`feat/acceso-app`) y `…/playnex-cuenta` (`feat/cuenta-app`). El contenedor `:5434` nació para `playnex-cuenta`.

### 2.2 Commit `8a497e7` — puerto configurable (el cambio a revertir)

`git show 8a497e7` (rama `feat/cuenta-app`, 2026-12-08 14:37):

```diff
-/** Puerto canónico: PG test local Docker (loopback). No invertir con LEGACY. */
-export const PLAYNEX_TEST_PORT = 5433;
+export const PLAYNEX_TEST_PORT = (() => {
+  const raw = process.env.PLAYNEX_TEST_PORT;
+  if (!raw) return 5433;
+  const port = Number(raw);
+  return Number.isInteger(port) && port > 0 && port <= 65535 ? port : 5433;
+})();
```

- En `main` el harness **ya** tiene el puerto fijo: `scripts/pg-test-harness.mjs:27` (`export const PLAYNEX_TEST_PORT = 5433;`). El desvío vive **solo** en `feat/cuenta-app`.
- La sesión que lo creó también creó el contenedor `:5434` (transcript [cuenta apply 5434](b1bd6076-558d-4186-911d-3712c752859e)); el hallazgo previo de esa sesión fue: la suite del árbol principal **no tolera ejecución paralela** sobre `:5433`.

### 2.3 Guardas actuales del harness

`scripts/pg-test-harness.mjs`:

| Guarda | Evidencia | Comportamiento |
|---|---|---|
| Puerto canónico | `:27` | `PLAYNEX_TEST_PORT = 5433` (en `main`) |
| Puerto legacy | `:28-30, 190-205` | `:15437` rechazado salvo `PLAYNEX_ALLOW_LEGACY_TEST_PORT=1`; **cualquier** otro puerto (`:5434` incluido) → `TEST_PORT_REFUSED` |
| Host loopback | `:176-183` | no loopback → `TEST_REMOTE_REFUSED` |
| Base/rol | `:128-157` | prohíbe `playnexstore`/`playnexstore_qa`; exige nombre que **termine en `_test`** (`:142-146`) y rol `playnex_test` (`:149-155`) |
| Identidad del cluster | `:215-239` | `SHOW cluster_name = playnex-local-test` vía `scripts/pg-cluster-probe.mjs` |
| DSN único | `:254-275` | `resolveAndAssertTestUrl` = env → rol/DB → loopback/puerto → cluster |

Consecuencia: **hoy** un DSN a `:5434` es rechazado por la guarda de puerto (`:197-205`). El commit `8a497e7` solo movió el número, no eliminó la guarda: por eso el segundo contenedor se creó **y** se usó con `PLAYNEX_TEST_PORT=5434`. La decisión 1 (un solo contenedor/puerto) exige revertir ese commit y **no** reintroducir la lectura de env.

### 2.4 Aislamiento por nombre de base — lo que ya permite y lo que falta

- El guard acepta **cualquier** base terminada en `_test` (`:142-146`). La forma que cumple la regla, `playnex_<slug>_test`, **sí** pasa hoy; la forma literal `playnex_test_<slug>` **no** (no termina en `_test`). El guard es además demasiado laxo: `otra_test` también pasa. `isTestDatabaseUrl` (`:112-115`) tiene la misma regla y `scripts/dbmate.mjs:186-196` la usa para decidir `test` vs `ops`; se restringe a `^playnex_(?:[a-z0-9]+_)*test$` para aceptar solo bases de PlayNex.
- **Nadie crea la base**: `ensureSchemaOnce` (`:355-379`) corre `dbmate up` sobre el DSN; dbmate **no crea** la base. Si `playnex_<slug>_test` no existe, `dbmate up` falla con “database does not exist”.
- El rol del contenedor es `playnex_test` (`docs/pg-test-local.md:17-22`, `POSTGRES_USER=playnex_test`), que en la imagen oficial es **superusuario** del cluster de test. Eso permite `CREATE DATABASE` dentro del mismo contenedor sin un segundo servicio. **[NO VERIFICADO en vivo]** en esta fase (prohibido escribir en BD); se valida en apply con `SELECT rolsuper FROM pg_roles WHERE rolname='playnex_test'`.
- `docs/pg-test-local.md:4-6` fija el target “BD/rol `playnex_test`” y `:16-23` el `docker run` canónico. El documento **no** menciona bases por worktree.

### 2.5 El gate **hace skip**, no falla

| Archivo | Evidencia | Comportamiento actual |
|---|---|---|
| `scripts/pg-test-harness.test.mjs` | `:275-290` | sin `DATABASE_URL_TEST` → `t.skip("playnex_test no disponible")` |
| `scripts/pg-test-harness.test.mjs` | `:338-345` | PG inalcanzable → `t.skip("PG playnex_test no alcanzable")` |
| `scripts/pg-grants.test.mjs` | `:74-83` | sin DSN/happy path → `t.skip` |
| `scripts/pg-grants.test.mjs` | `:99-104` | PG inalcanzable → `t.skip` |
| `scripts/verify-migrations.mjs` | `:208-217` | sin URL → imprime `VERIFY_MIGRATIONS_GATED` y **`process.exit(0)`** |
| `scripts/run-entrega-tests.mjs` | `:37-45` | sin DSN → “los casos PG quedan gated” (sigue) |
| `scripts/run-pagos-tests.mjs` | `:28-38` | idem |
| `scripts/run-antifraud-tests.mjs` | `:34-42` | idem |
| `scripts/run-checkout-tests.mjs` | `:28-38` | idem |
| `scripts/run-acceso-tests.mjs` | `:25-33` | idem |

`test:pg` en el recibo es `npm run test:pg` (`package.json:25`; `.cursor/sdd.receipt.json:9`), y `test:pg` = `test:pg-harness && test:pg-grants` (`package.json:23-25`). **Si la BD no responde, ambos tests hacen skip y el gate sale 0.** Eso es exactamente lo que la decisión 3 prohíbe.

### 2.6 Migraciones divergentes entre worktrees (bloqueante del orden seguro)

`git ls-tree` por rama / `ls` por worktree:

| Worktree / rama | Migraciones presentes |
|---|---|
| `…/ecommerce` (`main`) | `0001` `0002` `0003` `0004` `0005` `0006` **`0007_entrega_chat.sql`** |
| `…/playnex-acceso` (`feat/acceso-app`) | `0001`…`0006` — **falta `0007`** |
| `…/playnex-cuenta` (`feat/cuenta-app`) | `0001`…`0006` + **`0010_cuenta.sql`** — **falta `0007`**; `0010` no depende de `0007` (crea `user_tokens`, `db/migrations/0010_cuenta.sql:1-40`) |

No existe ninguna `0008`/`0009` en el repo (`git log --all -- db/migrations/0008* 0009*` → vacío). Si se corren suites en paralelo **sin** normalizar, cada worktree aplica un set distinto al esquema y la comparación de resultados no es válida. La decisión vinculante es: **mismas migraciones en todos los worktrees antes de tocar nada**, con `0007` preservada.

### 2.7 Recibo y señales actuales

- `.cursor/sdd.receipt.json:3-11`: gates `index`, `typecheck`, `lint`, `arch`, `unit`, `test:pg`, `sdd-self-test`; **no** incluye las suites `entrega/pagos/antifraude/checkout/acceso`.
- `.cursor/sdd.paths.json:3-32`: `specRequired.paths` **no** incluye `scripts/pg-test-harness.mjs` ni los runners de tests. Un cambio de harness hoy **no** dispara spec.
- `.cursor/sdd.paths.json:33-71`: `diffPatterns` de destructivos/cascade; **no** hay señal de puerto/contenedor de test.
- `package.json:13`: `test:integration` = `acceso + catalogo + checkout + entrega + pg`; **no** incluye `pagos` ni `antifraud`. El recibo no los corre hoy.

### 2.8 Costo en tiempo — evidencia disponible

| Gate | Medición | Fuente |
|---|---|---|
| `test:pg` | **17.483 ms (~17,5 s)** | `.sdd/receipt.json` (head `ea88ab1`, 2026-12-08; **stale** respecto de `HEAD`) |
| `test:antifraud` | **45.502 ms (~45,5 s)**; `duration_ms` 41.717 ms, 90 tests | `reports/apply-b-resume.json` |
| `test:checkout` | **24/24 en 18,8 s** | memo Engram obs. 1718 (`topic_key: checkout/apply-u6`) |
| `test:entrega`, `test:pagos`, `test:acceso` | **sin medición registrada** | — |

Gates actuales del recibo: `typecheck` 9.976 ms, `lint` 18.284 ms, `arch` 9.216 ms, `unit` 33.203 ms, `sdd-self-test` 182.843 ms (misma `.sdd/receipt.json`). Con las 5 suites estimadas en ~20–60 s cada una, el recibo pasaría de ~4,2 min a ~6–9 min. **[ESTIMACIÓN; se mide en apply]**.

### 2.9 Inventario de suites con BD

`tests/` por carpeta y archivos que importan el harness (`rg -l "isHappyPathAvailable|openHarnessPool|resolveTestDatabaseUrl"`):

| Suite | Archivos `*.test.*` | Archivos que tocan PG |
|---|---|---|
| `test:entrega` (`tests/entrega` + `tests/chat`) | 3 + 2 = 5 | 2 |
| `test:pagos` | 10 | 5 |
| `test:antifraud` | 12 | 8 |
| `test:checkout` | 10 | 6 |
| `test:acceso` | 11 | 3 |

## 3. Flujos conectados y blast radius

- **Entra:** `npm run sdd:verify` → gate `test:pg` → `test:pg-harness` / `test:pg-grants` → `resolveTestDatabaseUrl` / `openHarnessPool` / `ensureSchemaOnce`.
- **Sale/consume:** `scripts/run-*-tests.mjs` → `tests/**` → `pg-test-harness.mjs`; `scripts/dbmate.mjs` → `isTestDatabaseUrl`; `scripts/verify-migrations.mjs` → `resolveTestDatabaseUrl` + `dbmate up`.
- **Vecinos que NO se editan en esta fase:** `src/**`, `db/migrations/**` (salvo la decisión de normalización de ramas, que es operativa), `tests/**` (el fail-closed se resuelve en preflight, no reescribiendo cada test), `.cursor/**` (lo aplica el dev).
- **Riesgo de radio:** el harness es importado por **todos** los runners y por `dbmate.mjs`/`verify-migrations.mjs`. Un cambio de firma o de semántica de nombre de base rompe las 5 suites a la vez.

## 4. Alternativas descartadas (y por qué)

| # | Alternativa | Por qué se descarta |
|---|---|---|
| A1 | **Un contenedor por worktree/puerto** (`:5434`, `:5435`, …) como hizo `8a497e7` | Viola la decisión 1 (un solo contenedor/puerto). Multiplica contenedores, RAM y `cluster_name` duplicado; el `docker ps` ya muestra el costo (2 contenedores). |
| A2 | **Un cluster/servidor PG por worktree** (initdb anidado) | Más superficie (puerto, volumen, backup, limpieza) sin ganancia sobre bases separadas en el mismo cluster. |
| A3 | **Un schema por worktree** (`search_path=wt_x`) | Las migraciones y los grants son por base/rol, no por schema; `dbmate` y `schema_migrations` viven en `public`; aislar por schema obliga a reescribir migraciones y `search_path` en cada conexión. Más frágil que nombres de base. |
| A4 | **Template DB** (`CREATE DATABASE … TEMPLATE`) | Rápido, pero el template debe estar migrado y congelado; cambia el flujo de `dbmate up` y complica la verificación “migraciones reales”. Se puede evaluar después; hoy no hace falta. |
| A5 | **Mock de BD para las suites** | Prohibido por la constitución: los tests de concurrencia/TOCTOU exigen BD real (`constitution-fases.mdc:71-77`). |
| A6 | **Dejar el skip y confiar en el juicio del agente** | La decisión 3 lo prohíbe: sin BD, el gate debe fallar. Un skip silencioso es un sello vacío. |

## 5. Contradicciones detectadas (no se editan specs vecinas)

| # | Contradicción | Evidencia | Resolución propuesta |
|---|---|---|---|
| C1 | `docs/pg-test-local.md` y `topology.md` hablan de **una** base `playnex_test`; la decisión 2 pide aislamiento por nombre (`playnex_test_<slug>` literal) | `docs/pg-test-local.md:4-6`; `topology.md:13-20` | Actualizar `docs/pg-test-local.md` en apply; `topology.md` se toca solo si el dev lo pide (es fuente de política). |
| C2 | La decisión literal `playnex_test_<slug>` no termina en `_test` (regla `topology.md:19`); la forma que cumple es `playnex_<slug>_test`. Además el guard es laxo (`otra_test` pasa) | `scripts/pg-test-harness.mjs:142-146`; `:112-115` | Usar `playnex_<slug>_test` y restringir el predicado a `^playnex_(?:[a-z0-9]+_)*test$` (seguir rechazando prod/QA). La forma literal requiere override de la regla. Ver design §3. |
| C3 | `test:pg` skip ⇒ recibo verde sin BD | §2.5 | Preflight fail-closed + `PLAYNEX_REQUIRE_DB=1` en el recibo. Ver design §4. |
| C4 | `feat/cuenta-app` tiene `0010` sin `0007`; `feat/acceso-app` no tiene `0007` | §2.6 | Normalizar ramas (merge/cherry-pick de `0007`) **antes** de crear/medir bases. No renumerar `0010` salvo que el dev lo pida. |
| C5 | La sesión de cuenta documentó `PLAYNEX_TEST_PORT=5434` en `specs/_done/cuenta/*` como evidencia histórica | transcript [cuenta apply 5434](b1bd6076-558d-4186-911d-3712c752859e) | No se reescribe historia archivada; se documenta que `:5434` queda retirado y el comando vigente es `:5433`. |

## Propiedades del cambio

- **No crea ni modifica migraciones de negocio.** La normalización de `0007` es operativa (merge/cherry-pick entre ramas), no una migración nueva. `playnex_test` (la base del dev) **no se migra** en esta unidad.
- **Un solo contenedor y un solo puerto:** se conserva `playnex-pg-test` en `127.0.0.1:5433`; se elimina `PLAYNEX_TEST_PORT` configurable (revert de `8a497e7`) y se retira `playnex-pg-test-5434` (operación del dev, previa dump).
- **Aislamiento por nombre de base:** `playnex_test` (dev/main) y `playnex_<slug>_test` (worktree/sesión; cumple la regla `*_test`), misma instancia, mismo `cluster_name`, mismo rol `playnex_test`. La base se crea si falta; el slug se sanea.
- **Fail-closed:** un preflight determinista (`pg-test-preflight.mjs`) corre antes de `test:pg` y de cada suite; sin conexión/cluster correcto, **exit ≠ 0**, nunca skip.
- **Sin escrituras en BD en esta fase:** solo specs. El dump previo y las operaciones de Docker/DB son pasos del dev en apply.
- **Reversible:** cada paso del apply tiene rollback (design §9); las bases por worktree se pueden borrar con un comando guardado.
- **Criterio de aceptación central:** dos worktrees corren suites en paralelo sobre el **mismo** cluster/puerto, con **bases distintas**, sin interferirse.

## Memoria previa consultada

- `mem_current_project` → `playnexstore` (`project_source: process_override`).
- `mem_search` “pg-test 5434 auditoría contenedor duplicado infra tests” → obs. **1717** (`infra/pg-test-port-5433`: puerto canónico 5433 + `cluster_name`; `:15437` legacy), obs. **1718** (`checkout/apply-u6`: PG `:5433` con `0001–0004`, `test:checkout` 24/24 en 18,8 s), obs. **1716** (auditoría 2026-12-05: solo Docker local, túnel retirado).
- `mem_search` “test:entrega test:pagos test:acceso duración suite paralelo worktree” → obs. **1746** (cierre cuenta en `playnex-cuenta`/`feat/cuenta-app`), obs. **1724** (`test:pagos` 26/26), obs. **1718**.
- **No hay memoria específica** de la auditoría del 2026-12-08 sobre `:5434`; la evidencia primaria es el transcript [cuenta apply 5434](b1bd6076-558d-4186-911d-3712c752859e) + `docker ps` + `git show 8a497e7`. El repo gana sobre la memoria.

## Blast radius (codegraph)

`codegraph_explore` sobre el área (símbolos del harness y consumidores):

| Símbolo / archivo | Dependientes | Evidencia |
|---|---|---|
| `pg-test-harness.mjs` | 5 runners (`run-{entrega,pagos,antifraud,checkout,acceso}-tests.mjs`), `dbmate.mjs`, `verify-migrations.mjs`, 2 tests propios | imports en cabecera de cada archivo (§2.5, §2.9) |
| `resolveTestDatabaseUrl` | runners + `verify-migrations.mjs` | `scripts/run-*.mjs`; `verify-migrations.mjs:113-117` |
| `assertAllowedTestDsn` / `assertLocalTestDbUrl` | `dbmate.mjs:186-191`, `verify-migrations.mjs:120-129`, `openHarnessPool` | §2.3 |
| `ensureSchemaOnce` | happy path de harness/grants; suites PG | `pg-test-harness.mjs:355-379` |
| `PLAYNEX_TEST_PORT` | guarda de puerto y mensajes | `pg-test-harness.mjs:27,181,194,198,201` |

- **Blast radius de escritura:** `scripts/pg-test-harness.mjs` (núcleo), `scripts/dbmate.mjs` (policy), `scripts/verify-migrations.mjs` (gate), 5 runners, 2 tests del harness, `docs/pg-test-local.md`, `package.json` (scripts) y los 2 JSON de `.cursor/` (manual del dev).
- **Cero cambios en `src/**` y `db/migrations/**`**: el riesgo es de infraestructura y de contrato de gate, no de lógica de negocio.

## Riesgo y tamaño

- **Riesgo: ALTO.** Un error en el guard de nombre de base puede hacer que una suite corra contra `playnexstore` (prohibido) o que dos worktrees compartan base. Un error en el preflight puede dejar el recibo sin poder emitirse en un día sin Docker.
- **Tamaño: mediana/grande.** 3 scripts nuevos + 3 scripts existentes + 5 runners + 2 tests + docs + 2 JSON de config. Se entrega escalonado (design §9).

## Estado de tests de los flujos afectados

- El harness tiene 18 tests estructurales + 1 happy path gated (`scripts/pg-test-harness.test.mjs`); `pg-grants` tiene 3 tests gated por fixture (`scripts/pg-grants.test.mjs`).
- **No existe** test de aislamiento por nombre de base ni de fail-closed. Se agregan en apply (design §8): unit del derivador/saneado, puerto `:5434` rechazado, `PLAYNEX_REQUIRE_DB=1` falla sin BD, y el test de 2 worktrees en paralelo.
- `reports/mutation/isolation-parallel.json` ya midió **N=4 sobre la MISMA base** (5,2 s, 25/25 por worker) y concluye: *“todavía no implica Stryker concurrency seguro… hace falta BD por worker”*. Es el antecedente directo de la decisión 2.

## NO VERIFICADO (no se asume)

1. **`playnex_test` es superusuario del cluster de test** → necesario para `CREATE DATABASE` desde el mismo rol. Se verifica en apply con `SELECT rolsuper FROM pg_roles WHERE rolname='playnex_test'` (lectura). Si no lo es, el bootstrap necesita un rol con `CREATEDB` o un `docker exec` como superusuario; se declara antes de implementar.
2. **Estado de migraciones aplicadas en `playnex_test`** (`0007` aplicada o no) → no se consultó para no escribir/abusar de la BD. Se resuelve con `dbmate status` (lectura) en apply.
3. **Tiempos exactos de `test:entrega`, `test:pagos`, `test:acceso`** → sin medición registrada. Se miden en apply (§2.8).
4. **Que el contenedor `playnex-pg-test-5434` no tenga datos que el dev quiera conservar** → no se inspeccionó su contenido; el dump previo es obligatorio antes de retirarlo.
5. **Comportamiento de `docker` en el host del dev** (permisos, Docker Desktop, `docker exec` a `psql`) → se valida en apply; el diseño usa `docker`/`pg` ya presentes en el repo.

## Preguntas abiertas (negocio — NO se inventan)

- **Q1 — Forma exacta del nombre por worktree.** La decisión literal es `playnex_test_<slug>`, pero la regla `topology.md:19` exige sufijo `_test`; la forma que cumple es `playnex_<slug>_test` (y ya pasa el guard actual, que además se restringe a `^playnex_(?:[a-z0-9]+_)*test$`). Si el dev insiste en la literal, hay que actualizar la política y el guard. **Propuesta:** `playnex_<slug>_test` (sin tocar `.cursor/`).
- **Q2 — ¿El árbol principal usa `playnex_test` siempre, o también deriva?** La decisión dice “el DEV conserva `playnex_test`”. **Propuesta:** el worktree principal (`ecommerce`, `main`) usa `playnex_test`; los demás derivan; `PLAYNEX_TEST_DB` permite override por sesión.
- **Q3 — ¿Se conserva `0010_cuenta.sql` con el hueco `0008/0009`?** **Propuesta:** sí, no renumerar (evita tocar una migración ya commiteada); el hueco no rompe dbmate (orden lexicográfico).
- **Q4 — Costo máximo aceptable del recibo.** **Propuesta:** ≤ 10 min; si la medición lo supera, las 5 suites se mueven a un gate `test:db` separado y `sdd:verify` conserva `test:pg` fail-closed.

---

📚 Referencias cargadas: `constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `sdd-pipeline.mdc`, `explore-first.mdc`, `project.mdc`, `codegraph.mdc`, `engram.mdc`, `herramientas-detalle.mdc`, `database/SKILL.md`, `database/runtime/topology.md`, `test-infra/SKILL.md`, `mutation-testing/SKILL.md`.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
