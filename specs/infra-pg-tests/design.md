# Design — `infra-pg-tests`

> Fase: **sdd-design** · Fecha: 2026-12-08 · Spec: `spec.md` · Explore: `explore.md` · **SOLO SPECS** (no se escribe código, no se toca Docker ni BD).
> Riesgo **ALTO** (infra compartida por todas las suites) ⇒ entrega **escalonada con rollback por paso** (§9). Nunca big-bang.

## 1. Principio de diseño

**Un cluster, un contenedor, un puerto, N bases.** El aislamiento deja de ser “un servidor por worktree” y pasa a ser “una base por worktree/sesión” dentro de `playnex-pg-test`. El harness sigue siendo la **fuente única** de resolución de DSN; los runners y `dbmate` lo consumen.

```
playnex-pg-test  (postgres:18, 127.0.0.1:5433, cluster_name=playnex-local-test)
├── playnex_test                  ← DEV / worktree principal (se conserva)
├── playnex_cuenta_app_test       ← worktree playnex-cuenta / rama feat/cuenta-app
├── playnex_acceso_app_test       ← worktree playnex-acceso / rama feat/acceso-app
└── playnex_<sesion>_test         ← segunda sesión en el mismo worktree (override)
```

Nada de `:5434`, nada de un segundo `cluster_name`, nada de `PLAYNEX_TEST_PORT` configurable.

## 2. Resolución del nombre de base (fuente única)

En `scripts/pg-test-harness.mjs`:

```js
export const PLAYNEX_TEST_DB = "playnex_test";
// Regla topology.md:19 (`*_test`): acepta playnex_test y playnex_<slug>_test.
// NO acepta la forma literal playnex_test_<slug> (requiere override de la regla).
export const PLAYNEX_TEST_DB_RE = /^playnex_(?:[a-z0-9]+_)*test$/;

/** slug estable, seguro como identificador PG */
export function sanitizeWorktreeSlug(raw) {
  const s = String(raw ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^playnex_/, "") // playnex-cuenta → cuenta (evita playnex_playnex_cuenta_test)
    .slice(0, 40);
  return s || "default";
}

/**
 * Orden: PLAYNEX_TEST_DB explícito → worktree principal = playnex_test →
 * playnex_<slug>_test para los demás (cumple la regla `*_test`).
 * `root`/`mainWorktree` inyectables para tests (sin git).
 */
export function deriveWorktreeDbName(opts = {}) {
  const env = opts.env ?? process.env;
  const explicit = (env.PLAYNEX_TEST_DB || "").trim();
  if (explicit) {
    assertAllowedTestDbName(explicit);
    return explicit;
  }
  if (opts.root && opts.mainWorktree && samePath(opts.root, opts.mainWorktree)) {
    return PLAYNEX_TEST_DB;
  }
  const root = opts.root ?? gitTopLevel();
  const main = opts.mainWorktree ?? firstWorktreePath();
  if (samePath(root, main)) return PLAYNEX_TEST_DB;
  return `playnex_${sanitizeWorktreeSlug(basename(root))}_test`;
}
```

- **`resolveTestDatabaseUrl`** toma el DSN de `DATABASE_URL_TEST`/`DATABASE_URL` (host/puerto/usuario/password) y, si el pathname **no** es ya un nombre válido (`PLAYNEX_TEST_DB_RE`), lo **reemplaza** por `deriveWorktreeDbName()`. Así el `.env.local`/`local-pg.env` puede seguir apuntando a `playnex_test` sin forzar a todos los worktrees a la misma base; un DSN que ya trae `playnex_<slug>_test` se respeta.
- **`ensureTestDatabase(url)`** (nuevo, async) conecta a la base de mantenimiento `postgres` del mismo host/puerto/rol y crea la base si falta (`CREATE DATABASE "<nombre>" OWNER playnex_test`). La llama `openHarnessPool` **antes** del cluster probe (solo cuando `PoolCtor` no es un fake), así “creada si falta” vale para todas las suites, no solo para el recibo. El preflight y `pg-test-db ensure` usan el mismo helper.
- **`resolveAndAssertTestUrl`** sigue siendo la fuente única del path real: resuelve el DSN (ya derivado), corre guards y cluster probe.
- **`PLAYNEX_TEST_DB`** es el override por sesión; se valida con `assertAllowedTestDbName` (no se acepta texto libre).
- **Worktree principal** = `git worktree list --porcelain` primera entrada; comparación de paths normalizada (`path.resolve` + case-insensitive en Windows).

## 3. Guardas (contrato exacto)

### 3.1 `assertAllowedTestDsn` — orden nuevo

```js
export function assertAllowedTestDsn(connectionString) {
  const info = parseDatabaseUrl(connectionString);
  const db = info.database;

  // 1) prod/QA: siempre prohibidos (mensaje existente TEST_DSN_FORBIDDEN)
  if (FORBIDDEN_DATABASES.includes(db) || /^playnexstore(_qa)?$/i.test(db)) {
    throw new HarnessError(TEST_DSN_FORBIDDEN, `… solo playnex_test`);
  }
  // 2) rol: antes del nombre, para conservar TEST_ROLE_REFUSED en los tests existentes
  if (info.user !== PLAYNEX_TEST_ROLE) {
    throw new HarnessError(TEST_ROLE_REFUSED, `… rol debe ser playnex_test`);
  }
  // 3) nombre: playnex_test o playnex_<slug>_test (regla `*_test`)
  if (!PLAYNEX_TEST_DB_RE.test(db)) {
    throw new HarnessError(TEST_DB_REFUSED, `… debe ser playnex_test[_<slug>]`);
  }
  return info;
}
```

- **`isTestDatabaseUrl`** pasa a `PLAYNEX_TEST_DB_RE.test(db)`. Es lo que usa `scripts/dbmate.mjs:186-196` para decidir `test` vs `ops`: una base `playnex_<slug>_test` se trata como test (guards de loopback/puerto/cluster), no como ops.
- **`assertLocalTestDbUrl`** no cambia: sigue exigiendo loopback y `:5433` (legacy `:15437` solo con flag). `:5434` cae en `TEST_PORT_REFUSED` (`scripts/pg-test-harness.mjs:197-205`).
- **`assertTestClusterIdentity`** no cambia: `SHOW cluster_name = playnex-local-test` sigue siendo obligatorio.

### 3.2 Puerto único

`PLAYNEX_TEST_PORT = 5433` **constante**, sin lectura de env. El revert de `8a497e7` en `feat/cuenta-app` restaura ese estado; el árbol principal ya lo tiene (`scripts/pg-test-harness.mjs:27`). Se agrega un test que verifica que `PLAYNEX_TEST_PORT=5434` en el entorno **no** cambia el valor.

## 4. Fail-closed (decisión 3)

### 4.1 Preflight — `scripts/pg-test-preflight.mjs`

```
uso: node scripts/pg-test-preflight.mjs [--require] [--db <nombre>] [--run <cmd>]
```

1. `loadLocalPgEnvIfNeeded()` + DSN canónico (mismo orden que `resolveAndAssertTestUrl`).
2. `assertAllowedTestDsn` + `assertLocalTestDbUrl` (loopback + `:5433`).
3. `ensureTestDatabase(url)` / `pg-test-db ensure <db>` (AC-PG-06): crea la base si falta, en el **mismo** cluster.
4. Conecta con `connectionTimeoutMillis: 5000`; si falla → `TEST_DB_UNREACHABLE`, `exit 1`.
5. `SHOW cluster_name`; si ≠ `playnex-local-test` → `TEST_CLUSTER_REFUSED`, `exit 1`.
6. Imprime `[preflight] host=… port=5433 db=… cluster=playnex-local-test` (sin password).
7. Si `--run <cmd>`, lo ejecuta con `shell: true` y `env: { ...process.env, PLAYNEX_REQUIRE_DB: "1" }`, hereda stdio y propaga el exit. Sin `--run`, `exit 0`.

Sin `--require`, el preflight solo diagnostica (útil para un dev que quiere saber por qué falla); **con** `--require`, cualquier fallo es exit ≠ 0. El recibo siempre usa `--require`. `--run` es lo que evita el problema de exportar `PLAYNEX_REQUIRE_DB` entre procesos en Windows.

### 4.2 `PLAYNEX_REQUIRE_DB=1`

En `pg-test-harness.test.mjs` y `pg-grants.test.mjs`, reemplazar el `t.skip` por:

```js
if (process.env.PLAYNEX_REQUIRE_DB === "1") {
  assert.fail("PLAYNEX_REQUIRE_DB=1: PG playnex_test no disponible");
}
t.skip("playnex_test no disponible");
```

El recibo exporta `PLAYNEX_REQUIRE_DB=1` en los comandos de gate (o el preflight lo setea para los hijos). Con esto, aun si alguien corre `test:pg-harness` aislado, no hay skip silencioso.

### 4.3 Cadena de gate

```json
"test:pg": "node scripts/pg-test-preflight.mjs --require --run \"npm run test:pg-harness && npm run test:pg-grants\""
```

`package.json` `test:pg` queda fail-closed con esta forma (sirve también para uso directo). El recibo lo invoca como `npm run test:pg`; las suites usan la misma cadena con `--run` (§7). Si el preflight falla, no se ejecutan los tests y el gate sale ≠ 0.

## 5. Scripts de infraestructura

### 5.1 `scripts/pg-test-up.mjs` (arranque idempotente)

```
uso: node scripts/pg-test-up.mjs
```

- `docker ps -a --filter "name=playnex-pg-test" --format "{{.Names}}\t{{.Status}}"`.
- **0 contenedores** → crea **solo** `playnex-pg-test` con el `docker run` de `docs/pg-test-local.md:16-23`:
  `postgres:18`, `POSTGRES_USER=playnex_test`, `POSTGRES_DB=playnex_test`, `-p 127.0.0.1:5433:5432`, `-c cluster_name=playnex-local-test`. Password desde `PLAYNEX_TEST_PASSWORD` o desde el DSN ya configurado; **nunca** se imprime.
- **1 contenedor `playnex-pg-test`** → si está stopped, `docker start`; si running, no hace nada.
- **≥ 2 contenedores `playnex-pg-test*`** (p. ej. `playnex-pg-test-5434`) → `TEST_DB_DUPLICATE_CONTAINER`, lista los nombres y **exit ≠ 0**. No crea, no borra, no detiene.
- Espera `pg_isready` (máx. 30 s, polling corto) y verifica `SHOW cluster_name` con `docker exec … psql -U playnex_test -d playnex_test -tAc "SHOW cluster_name"`.
- Idempotente: correrlo dos veces no crea ni falla.

### 5.2 `scripts/pg-test-db.mjs` (bases por worktree)

```
uso:
  node scripts/pg-test-db.mjs ensure [<nombre>|--current]
  node scripts/pg-test-db.mjs list
  node scripts/pg-test-db.mjs dump   <nombre> [--out backups/<archivo>.dump]
  node scripts/pg-test-db.mjs drop   [<nombre>|--current] --yes [--force] [--dump] [--force-dev]
```

- `ensure`: valida `PLAYNEX_TEST_DB_RE` y delega en `ensureTestDatabase` del harness (misma conexión a la base de mantenimiento `postgres`, mismo `CREATE DATABASE` idempotente). `CREATE DATABASE` no va en transacción.
- `dump`: `docker exec playnex-pg-test pg_dump -U playnex_test -d <nombre> -Fc` → `backups/pgtest-<nombre>-<timestamp>.dump` (directorio ignorado por git).
- `drop`: resuelve `playnex_<slug>_test`; exige `--yes`; si hay conexiones, exige `--force` para `pg_terminate_backend`; **se niega** a dropear `playnex_test` salvo `--force-dev` + confirmación tipada del nombre. Con `--dump`, dumpea antes.
- `list`: `SELECT datname FROM pg_database WHERE datname LIKE 'playnex_test%' ORDER BY 1`.

### 5.3 `docs/pg-test-local.md`

Se actualiza para reflejar: un contenedor/puerto; `playnex_test` para el dev; `playnex_<slug>_test` por worktree; `pg:up`; `pg:db:ensure`; `pg:db:drop`; dump previo; `:5434` retirado. El `docker run` canónico se mantiene **igual** (es la fuente del script).

## 6. Runners y `dbmate` (cambios mínimos)

- **Runners** (`scripts/run-{entrega,pagos,antifraud,checkout,acceso}-tests.mjs`): no necesitan cambiar la lógica de tests; consumen `resolveTestDatabaseUrl`, que ahora devuelve el nombre derivado. Se les agrega el chequeo fail-closed **solo** si se invocan por el recibo: el preflight corre antes en la cadena del gate (§7). Para uso local directo, el mensaje “gated” sigue siendo informativo.
- **`dbmate.mjs`**: `isTestDatabaseUrl` acepta `playnex_<slug>_test`, así una base derivada se trata como test y exige loopback/puerto/cluster. No se toca la rama ops/prod (sigue exigiendo `DBMATE_CONFIRM_DATABASE`).
- **`verify-migrations.mjs`**: agrega `--require`; sin URL o sin conexión, `PLAYNEX_REQUIRE_DB=1`/`--require` → exit 1 con `TEST_DB_REQUIRED` (en vez de `VERIFY_MIGRATIONS_GATED` + exit 0). El modo sin `--require` conserva el comportamiento local.

## 7. Configuración exacta de gate (JSON para el dev)

El agente **no edita `.cursor/`**. El dev aplica estos dos archivos (guardando copia previa para rollback).

### 7.1 `.cursor/sdd.receipt.json`

```json
{
  "$comment": "Gates del recibo, en orden. test:pg y cada suite pasan por el preflight fail-closed. Un gate que no corre no da recibo.",
  "gates": {
    "index": "node -e \"const r=require('child_process').spawnSync('codegraph',['index'],{stdio:'inherit',shell:true});if(r.error)console.log('codegraph no instalado, skip');process.exit(0)\"",
    "typecheck": "npx tsc --noEmit",
    "lint": "npm run lint",
    "arch": "node .cursor/scripts/sdd/arch-guard.mjs src",
    "unit": "npm run test:unit",
    "test:pg": "npm run test:pg",
    "test:entrega": "node scripts/pg-test-preflight.mjs --require --run \"npm run test:entrega\"",
    "test:pagos": "node scripts/pg-test-preflight.mjs --require --run \"npm run test:pagos\"",
    "test:antifraude": "node scripts/pg-test-preflight.mjs --require --run \"npm run test:antifraud\"",
    "test:checkout": "node scripts/pg-test-preflight.mjs --require --run \"npm run test:checkout\"",
    "test:acceso": "node scripts/pg-test-preflight.mjs --require --run \"npm run test:acceso\"",
    "sdd-self-test": "node --test .cursor/scripts/sdd/*.test.mjs"
  },
  "budget": {
    "maxLines": 400
  }
}
```

**Apply (2026-12-08):** este JSON y el de §7.2 los aplica **un comando** —
`node scripts/install-sdd-pg-gates.mjs` (idempotente, con backup). El agente no edita `.cursor/`.

Ver `spec.md` → “Desvíos declarados en apply”: se agregó `scripts/pg-test-bootstrap.mjs`
(`dbmate up` con `--no-dump-schema` + la precondición de tasa USD→BOB que exige `0004`, y
`ensureSchemaOnce` pasa por ahí) y se quitaron los `BEGIN;/COMMIT;` explícitos de `0001`/`0002`
— `dbmate` ya transacciona y el `COMMIT` interno rompía el apply en toda base nueva
(`unexpected transaction status idle`), lo que bloqueaba AC-PG-06/17.

**Costo:** los gates actuales suman ~4,2 min (`.sdd/receipt.json`); las 5 suites agregan ~2–4 min (estimado). Presupuesto ≤ 10 min. Si se excede, mover las 5 suites a un gate `test:db` separado y dejar `sdd:verify` con `test:pg` fail-closed.

### 7.2 `.cursor/sdd.paths.json` (señales nuevas)

Se agregan a `specRequired.paths` (todas con ≥2 segmentos literales, para que el gate no las rechace por anchas):

```json
"scripts/pg-test-harness.mjs",
"scripts/pg-test-harness.test.mjs",
"scripts/pg-grants.test.mjs",
"scripts/pg-test-preflight.mjs",
"scripts/pg-test-up.mjs",
"scripts/pg-test-db.mjs",
"scripts/dbmate.mjs",
"scripts/verify-migrations.mjs",
"scripts/run-entrega-tests.mjs",
"scripts/run-pagos-tests.mjs",
"scripts/run-antifraud-tests.mjs",
"scripts/run-checkout-tests.mjs",
"scripts/run-acceso-tests.mjs",
"docs/pg-test-local.md"
```

Y a `specRequired.diffPatterns`:

```json
{
  "regex": "process\\.env\\.PLAYNEX_TEST_PORT|PLAYNEX_TEST_PORT\\s*=\\s*process\\.env",
  "reason": "puerto de test configurable: un solo contenedor/puerto 5433"
},
{
  "regex": "\\b5434\\b",
  "reason": "segundo puerto de test: prohibido; un solo 5433"
}
```

> La señal de `scripts/pg-test-harness.mjs` es la que el dev pidió explícitamente. El `diffPattern` de `5434` atrapa cualquier reintroducción del segundo puerto en código nuevo. `specs/**` está en `ignore`, así que esta spec no se auto-dispara.

## 8. Mapa de tests

| Test | Archivo | Tipo | Cubre |
|---|---|---|---|
| Saneado/derivación | `scripts/pg-test-harness.test.mjs` | unit puro | AC-PG-04 |
| Guard de nombre/rol/puerto | `scripts/pg-test-harness.test.mjs` | unit puro | AC-PG-01, AC-PG-05 |
| `PLAYNEX_REQUIRE_DB=1` sin BD | `scripts/pg-test-harness.test.mjs`, `scripts/pg-grants.test.mjs` | unit + PG | AC-PG-10 |
| `ensure` idempotente | `scripts/pg-test-db.test.mjs` | integración BD | AC-PG-06, AC-PG-13 |
| `up` reutiliza/no duplica | `scripts/pg-test-up.test.mjs` | unit con `docker` fake | AC-PG-12 |
| Aislamiento 2 worktrees | `scripts/pg-test-isolation.test.mjs` | integración BD real | AC-PG-17 |
| Recibo rojo sin BD | `.cursor/sdd.receipt.json` + `sdd:verify` | gate | AC-PG-10, AC-PG-11 |

**Test de aislamiento (AC-PG-17):**

```
1. ensure playnex_slug_a_test / playnex_slug_b_test (mismo :5433)
2. dbmate up en ambas
3. INSERT marcador 'A' en A; INSERT marcador 'B' en B (tabla probe)
4. spawn en paralelo:
   PLAYNEX_TEST_DB=playnex_slug_a_test npm run test:acceso
   PLAYNEX_TEST_DB=playnex_slug_b_test npm run test:checkout
5. assert: ambos exit 0; '[guard] … db=…' distintos; A no ve el marcador de B; SHOW cluster_name igual
6. teardown: pg-test-db drop slug_a/slug_b --yes
```

## 9. Orden seguro, dump y rollback (riesgo ALTO)

### 9.1 Orden seguro (con `0007` preservada)

| Paso | Acción | Verificación | Rollback |
|---|---|---|---|
| **P0** | **Dump previo obligatorio**: `playnex_test` en `:5433` y `playnex_test` en `:5434` (si tiene datos), con timestamp en `backups/` | archivo existe y `pg_restore --list` lo lee | no se borra nada sin dump |
| **P1** | Normalizar migraciones: `0007` a `feat/acceso-app` y `feat/cuenta-app` (merge/rebase de `main` o cherry-pick); `0010` se conserva | `git ls-tree <rama> db/migrations/` = mismo set en las 3 ramas | `git merge --abort` / revertir el cherry-pick (operación del dev) |
| **P2** | Revertir `8a497e7` en `feat/cuenta-app` (puerto único) | `rg "process\.env\.PLAYNEX_TEST_PORT" scripts/` → 0; `PLAYNEX_TEST_PORT=5434` no cambia la constante | re-aplicar el commit (no se quiere) |
| **P3** | Retirar el `:5434` (dev, tras P0 y OK): `docker rm -f playnex-pg-test-5434` | `docker ps` muestra solo `playnex-pg-test` en `:5433` | recrear el contenedor con el `docker run` (solo si hiciera falta) |
| **P4** | Implementar harness/preflight/scripts (apply) en `main` | `test:pg-harness` + unit nuevos verdes | revertir los archivos; nadie los importa hasta P5 |
| **P5** | Merge de la infra a los worktrees | `npm run test:pg` verde en cada worktree | revertir el merge |
| **P6** | `pg:up` (contenedor único) + `pg:db:ensure` por worktree | `docker ps` 1 contenedor; `list` muestra las bases | `pg:db:drop` de las bases creadas |
| **P7** | Aplicar el JSON de `.cursor/` (dev) | `sdd:verify` verde con BD; rojo sin BD | restaurar la copia previa de los JSON |
| **P8** | Test de aislamiento paralelo | AC-PG-17 | drop de las bases probe |

**Regla de oro:** P1 **antes** de P6. Nunca se crean/meden bases por worktree con sets de migraciones distintos.

### 9.2 Migración sin tocar `playnex_test`

- La verificación de `0007` se hace en **`playnex_mig0007_test`** (scratch): `pg-test-db ensure playnex_mig0007_test` → `dbmate up` → `dbmate status` → `pg-test-db drop playnex_mig0007_test --yes`.
- `playnex_test` **no** se migra, no se dropea, no se recrea en esta unidad. Si el dev quiere migrarla, es un comando explícito y separado (`PLAYNEX_TEST_DB=playnex_test node scripts/dbmate.mjs up`) con su propio dump y confirmación.
- Las bases por worktree se crean vacías y `dbmate up` aplica **todas** las migraciones (incluida `0007`), lo que valida el set normalizado sin tocar la base del dev.

### 9.3 Rollback

- **Código:** cada unidad (tasks) es un commit propio; revertir el commit deja el árbol anterior. El harness nuevo es compatible hacia atrás (sigue aceptando `playnex_test`).
- **Datos:** las bases por worktree son descartables; `pg:db:drop` las elimina. `playnex_test` queda intacta (P0 dump + P6 no la toca).
- **Contenedor:** el canonical `playnex-pg-test` **no se borra** en ningún paso; el único retiro es el rogue `:5434` (P3), con dump previo.
- **Config:** los JSON de `.cursor/` se restauran desde la copia previa; el gate vuelve al estado anterior.
- **`0007`:** los merges de P1 son reversibles (`git revert` del merge/cherry-pick); no hay migración nueva que deshacer.

## 10. Archivos a cambiar y riesgo por archivo

| Archivo | Cambio | Riesgo |
|---|---|---|
| `scripts/pg-test-harness.mjs` | `PLAYNEX_TEST_DB_RE`, `sanitizeWorktreeSlug`, `deriveWorktreeDbName`, `ensureTestDatabase`, `resolveTestDatabaseUrl` deriva el nombre, orden de guards | **ALTO** — lo importan todos los runners + `dbmate` + `verify-migrations` |
| `scripts/pg-test-harness.test.mjs` | tests de derivación/guarda/puerto/fail-closed | MEDIO — si se rompe, el recibo no valida el harness |
| `scripts/pg-grants.test.mjs` | fail-closed con `PLAYNEX_REQUIRE_DB=1` | MEDIO |
| `scripts/pg-test-preflight.mjs` (nuevo) | preflight fail-closed + `ensure` | ALTO — es el gate |
| `scripts/pg-test-up.mjs` (nuevo) | arranque idempotente / rechazo de duplicado | MEDIO — toca Docker |
| `scripts/pg-test-db.mjs` (nuevo) | ensure/dump/drop/list | MEDIO — `CREATE/DROP DATABASE` |
| `scripts/dbmate.mjs` | `isTestDatabaseUrl` acepta `playnex_<slug>_test` | ALTO — decide test vs ops |
| `scripts/verify-migrations.mjs` | `--require` fail-closed | MEDIO |
| `docs/pg-test-local.md` | documentación nueva | BAJO |
| `package.json` | `pg:up`, `pg:db:ensure`, `pg:db:drop`, `pg:db:list`; `test:pg` fail-closed | MEDIO — scripts compartidos |
| `.cursor/sdd.paths.json` | señales nuevas (dev) | MEDIO — cambia el ruteo del gate |
| `.cursor/sdd.receipt.json` | `test:pg` + 5 suites fail-closed (dev) | ALTO — cambia el recibo |

> **Los 5 runners no cambian de código.** Ya llaman `resolveTestDatabaseUrl` (que ahora deriva el nombre); el fail-closed lo impone el **preflight del gate antes de invocarlos**, no el runner. Cambiarlos sería trabajo sin efecto sobre el recibo.

## 11. Alternativas descartadas

Ver `explore.md` §4 (contenedor por worktree, cluster por worktree, schema por worktree, template DB, mock de BD, confiar en el skip). Resumen: ninguna gana a “bases separadas en el mismo cluster” con el costo y la política actuales.

## 12. Anti-sobreingeniería (lo que NO se hace)

- No se crea un servicio de orquestación ni un `docker-compose` nuevo: el contenedor canónico ya existe y el script lo reutiliza.
- No se reescriben los runners: el preflight centraliza el fail-closed.
- No se mueve `topology.md` ni se reescriben specs archivadas.
- No se renumera `0010_cuenta.sql` ni se crea una migración de “infra”.
- No se toca `src/**` ni la lógica de negocio.

---

📚 Referencias: `spec.md`, `explore.md`, `database/SKILL.md`, `database/runtime/topology.md`, `test-infra/SKILL.md`, `constitution-fases.mdc` (nivel 3 / segundo eje), `docs/pg-test-local.md`, `scripts/pg-test-harness.mjs`, `scripts/dbmate.mjs`, `scripts/verify-migrations.mjs`, `.cursor/sdd.{paths,receipt}.json`.
