# Design — HOUSEKEEPING-2 (H1–H6)

> Diseño técnico derivado de `specs/housekeeping-2/spec.md` y `explore.md`.
> Sin cambios de contrato público, esquema ni migraciones. H6 es solo documental.
> Fecha: 2026-12-14 · Worktree `/root/proyectos/playnex-spec-hk2`

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
Lectura: .cursor/rules/constitution-fases.mdc e3160314

## H1 — dbmate, BD efímera por sesión y guardia de esquemas

### H1.1 Flag `--no-dump-schema` en todos los caminos de test

- `scripts/dbmate.mjs`:
  - `buildDbmateSpawnSpec` suma opción booleana `noDumpSchema = false` y cuando es `true` inserta `--no-dump-schema` en el prefijo de opciones globales (después de `--schema-file` y antes del comando `up`/`down`/`status`). El flag es la opción exacta verificada en `dbmate 2.39.0` (`--no-dump-schema ... [$DBMATE_NO_DUMP_SCHEMA]`).
  - `main()` guarda el resultado de `assertDbmateTargetPolicy(...)` y pasa `noDumpSchema: policy.mode === "test"`. El modo `ops` conserva su comportamiento actual (no se cambia el deploy de producción).
  - Si `args` ya incluye `--no-dump-schema`, no se duplica.
  - NO se cambia el contrato de `node scripts/dbmate.mjs <cmd>`; `shell:false` se mantiene (test de quoting existente).
- `scripts/verify-migrations.mjs`:
  - En `runDbmate` con `migrationsDir` (spawn directo a `dbmate`), agregar `--no-dump-schema` antes de `...args`; opcionalmente pasar `shell:false` con argv ya separado (hoy las rutas no tienen espacios, pero el patrón correcto es el del wrapper). No es necesario cambiar el flujo de `verify-migrations` (sigue usando la BD de test indicada, que solo se lee/escribe en `.sdd` gates si se invoca como script manual).
- `scripts/pg-test-bootstrap.mjs`: ya pasa `--no-dump-schema` (línea 51); se mantiene y queda cubierto por el test estático de barrido si se agrega.

### H1.2 BD efímera por sesión (`scripts/pg-test-harness.mjs`)

API nueva, con funciones puras testeables y helpers async:

```js
// Constante: el sufijo efímero es identificable para permitir drop seguro.
export const EPHEMERAL_DB_SUFFIX_RE = /^u[a-z0-9]{8,16}$/;
// Enmienda 2026-12-14: admite underscore y hasta 24 chars para labels Google
// (p. ej. google_registration) manteniendo ≤63 bytes al recortar el stem.
export const EPHEMERAL_DB_LABEL_RE = /^[a-z0-9][a-z0-9_]{0,23}$/;

// baseUrl: DSN de DATABASE_URL_TEST (o resuelto con resolveTestDatabaseUrl)
// label: etiqueta corta del test (ej. "mig0010", "google0021", "session")
// opts.suffix?: sufijo inyectable en tests (default: "u" + randomBytes(6).hex = 13 chars)
export function deriveEphemeralTestDatabaseName(baseUrl, label, opts = {});
export function isEphemeralTestDbName(name); // true solo si matchea PLAYNEX_TEST_DB_RE y tiene segmento u<8..16>
export function ephemeralTestDatabaseUrl(baseUrl, label, opts = {});
export async function createEphemeralTestDatabase(label, opts = {});
// opts: { env?, baseUrl?, suffix?, bootstrap?: boolean, timeoutMs? }
// → { name, url, created, bootstrapped }

export async function dropEphemeralTestDatabase(urlOrName, opts = {});
// Solo acepta isEphemeralTestDbName y rechaza la base base del env; verifica cluster_name
// en la conexión de mantenimiento, termina backends y hace DROP DATABASE <name> (identificador validado).
```

Reglas de derivación:
1. `baseUrl` se valida con `assertAllowedTestDsn` + `assertLocalTestDbUrl` (mismos códigos de error que el harness); debe terminar en `_test` y cumplir `PLAYNEX_TEST_DB_RE`. Prod/QA (`playnexstore`, `playnexstore_qa`) quedan rechazados por los guards existentes antes de construir nada.
2. `stem = info.database.replace(/_test$/, "")` (ej. `playnex_spechk2`).
3. `label` se sanitiza/valida (`EPHEMERAL_DB_LABEL_RE`); si el llamador pasa mayúsculas/guiones, se normaliza a minúsculas/`_`? **No**: los tests usan labels válidos; un label inválido lanza `TypeError` (mejor fail-closed que colisión silenciosa).
4. `name = ${stem}_${label}_${suffix}_test`. Si excede 63 bytes, se recorta `stem` por la derecha (manteniendo `playnex_` y sin dejar `_` colgante; con labels≤24 y suffix≤16 el tail entra sobrado); se asserta `PLAYNEX_TEST_DB_RE.test(name)`.
5. `ephemeralTestDatabaseUrl` usa `withDatabaseName(baseUrl, name)` para conservar credenciales/host/puerto/query.
6. `createEphemeralTestDatabase`:
   - resuelve `baseUrl = opts.baseUrl ?? resolveTestDatabaseUrl(opts.env)`; si no hay DSN lanza el error de gated habitual (los tests ya saltean con `isHappyPathAvailable()` antes de llamar).
   - `ensureTestDatabase(url, { env, timeoutMs })` (crea si falta, verifica `cluster_name` y loopback en el mismo cluster).
   - Si `opts.bootstrap !== false` (default `true` para tests de migración): ejecuta `pg-test-bootstrap.mjs` con `DATABASE_URL`/`DBMATE_DATABASE_URL=url` (mismo patrón que `ensureSchemaOnce`), y falla con el output si exit ≠0. Para tests que no necesitan bootstrap se puede pasar `bootstrap:false`.
   - `bootstrap` default true simplifica `migration-0004` (necesita tasa FX de 0004) y `0002/0003/0006/0010`; tras bootstrap, el `up/down/up` del test se ejecuta aislado y con el mismo comportamiento que la BD compartida actual.
   - Devuelve `{ name, url, created, bootstrapped }`.
7. `dropEphemeralTestDatabase`:
   - acepta URL o nombre; extrae nombre; exige `isEphemeralTestDbName(name)` y `name !== resolveTestDatabaseUrl(env)?.database`; si no, lanza `Error` con código explícito (`EPHEMERAL_DB_DROP_REFUSED`).
   - conecta a `maintenanceDatabaseUrl(url)` con el mismo `pg.Client`; verifica `SHOW cluster_name === PLAYNEX_TEST_CLUSTER_NAME`; termina conexiones activas ajenas (`pg_terminate_backend`) y ejecuta `DROP DATABASE "${name}"` (nombre ya validado `^[a-z0-9_]+$`, se interpola como identificador seguro) en `try/finally` cerrando cliente.
   - No usa `docker exec`; funciona por SQL contra el mismo puerto loopback (mismo patrón que `ensureTestDatabase`). Si la BD ya no existe, `DROP DATABASE IF EXISTS` o ignorar `3D000` para ser idempotente en `finally`.
   - La lógica de drop de `scripts/pg-test-db.mjs` no se rompe: se puede extraer una función interna `dropDatabaseWithClient` y usarla desde ambos lados, o duplicar el bloque corto (menos riesgo de cambiar la CLI). Se preservan `assertDroppable` y sus mensajes (`--yes`, `--force`, base dev).

Tests (`scripts/pg-test-harness.test.mjs`):
- `deriveEphemeralTestDatabaseName("postgres://playnex_test@127.0.0.1:5433/playnex_spechk2_test", "mig0010", { suffix: "u12345678" })` → `playnex_spechk2_mig0010_u12345678_test`, matchea `PLAYNEX_TEST_DB_RE`.
- Dos sufijos distintos → nombres distintos; base distinta (`playnex_otro_test`) → prefijo distinto; labels inválidos lanzan; nombre ≤63.
- `ephemeralTestDatabaseUrl` conserva usuario/password/host/puerto/query.
- `isEphemeralTestDbName` acepta `playnex_spechk2_mig0010_u12345678_test`, rechaza `playnex_test`, `playnex_spechk2_test`, `playnex_spechk2_mig0010_u123_test` (sufijo corto) y nombres no-test.
- Drop guard (sin conectar) rechaza nombre base y nombres sin marca; test de integración opcional con BD real crea/dropea y verifica que desaparece de `pg_database` (si no hay PG, skip coherente como el resto de tests gated).

Uso en tests (todos con `try/finally` para el drop):
- `tests/cuenta/migration-0010.test.ts`: reemplaza `resolveTestDatabaseUrl()` por `await createEphemeralTestDatabase("mig0010")`; ejecuta `up/down/up` con `url`; `finally { await dropEphemeralTestDatabase(url); }`. Mantiene guards/asserts actuales.
- `tests/acceso/migration-0002.test.ts`: igual con label `mig0002`.
- `tests/catalogo/migration-0003.test.ts`: label `mig0003`; pool/DB usando `url`; `finally` cierra pool y drop.
- `tests/checkout/migration-0004.test.ts`: label `mig0004`; bootstrap por default inserta FX rate; `status`/`up`; drop en `finally` junto al `pool.end()`.
- `tests/antifraud/migration-0006.test.ts`: label `mig0006`; reemplaza `withSslDisable(raw)` por el `url` efímero (helper ya conserva query `sslmode=disable`); drop en `finally`.
- `tests/acceso/google-migration-0021.test.ts`: elimina `MIGRATION_DB` y `migrationDbUrl()`; usa `createEphemeralTestDatabase("google0021")`; el test de rollback/down/up corre sobre esa BD; drop en `finally` (cerrando antes el `pg.Client`). El assert `ensured.database === MIGRATION_DB` se reemplaza por `isEphemeralTestDbName(name)` / prefijo.
- `tests/acceso/session.integration.test.ts`: label `session`; crear+bootstrap efímero, correr `dbmate up` (ya con flag por wrapper) o directamente el bootstrap; pool; `finally` pool.end + drop.
- `tests/support/google-test-db.ts` (Enmienda 2026-12-14): `bootstrapGoogleTestDb(name)` valida el nombre lógico `playnex_google_<flow>_test`, deriva label `google_<flow>` (sin prefijo/sufijo) y usa `createEphemeralTestDatabase(label)` para obtener una base efímera con sufijo único de sesión (nunca el nombre fijo literal). Registra la URL creada y exporta `dropGoogleTestDbs()` que dropea todas las bases efímeras creadas con `dropEphemeralTestDatabase`; las 4 suites de flujo llaman `await dropGoogleTestDbs()` en su `after` tras cerrar el pool. Evidencia de barrido: ningún flujo Google invoca `dbmate` directo; pasan por `pg-test-bootstrap.mjs --no-dump-schema` (el helper lo usa vía `createEphemeralTestDatabase`), por lo que no reescriben `schema.sql`. `google-migration-0021.test.ts` usa BD efímera propia `google0021` vía wrapper `scripts/dbmate.mjs`.

### H1.3 Guardia de esquemas en `verify-receipt.mjs`

- Constante de archivos vigilados: los esquemas versionados canónicos:
  - `.cursor/skills/database/schema/schema.sql`
  - `db/schema.sql`
  - Se puede descubrir con `git ls-files -- ':(glob)**/schema.sql'` filtrando `db/migrations/**` no aplica (no son schema.sql); para determinismo y bajo radio se prefiere la lista explícita de estos dos, exportada como `SCHEMA_GUARD_FILES` (testeable). Si en el futuro se agrega otro dump versionado, se suma a la lista (deuda documentada).
- Flujo en `verify-receipt.mjs`:
  1. Tras validar worktree==index y antes de correr gates, construir `const schemaBefore = snapshotSchemaFiles(root)` con `{ path: { exists, sha256 } }` (contenido leído con `readFileSync`; hash SHA-256). Si falta un archivo versionado, se registra `exists:false` (el índice ya lo tendría; no se inventa).
  2. Correr todos los gates como hoy.
  3. **Siempre** (aunque un gate haya fallado; en `finally`/después del loop) calcular `schemaAfter` y comparar con `schemaBefore`. Si hay diferencia:
     - imprimir `✖ Guardia de esquemas: <path> cambió durante sdd:verify (antes <hash8> → después <hash8>)`;
     - marcar `failed = true` y **no** escribir recibo; exit 1 (mismo camino que gate rojo). Si un gate ya falló, se conserva su output y se agrega el aviso de esquema.
     - No restaurar automáticamente los archivos (el dev decide; la higiene de tests pide `git show HEAD:<ruta> > <ruta>` solo manual si un test los ensució).
  4. Solo si no hay fallas ni cambio de esquema, escribir `.sdd/receipt.json` con el mismo formato actual.
- El guard mide **contenido** (SHA-256), no mtime: un test que reescribe idéntico contenido no pone rojo; cualquier cambio de bytes, borrado o creación de un archivo vigilado sí.
- Tests en `.cursor/scripts/sdd/receipt.test.mjs`:
  - `mkRepo` actual crea repo temporal; agregar helper que cree `.cursor/skills/database/schema/schema.sql` y `db/schema.sql` versionados.
  - Caso rojo: gate configurado que modifica `schema.sql` (script Node en el repo temporal) y exit 0; `verify-receipt.mjs` debe salir ≠0 y no existir `.sdd/receipt.json`; stderr/nombre contiene `schema.sql`.
  - Caso verde: gate exit 0 sin tocar esquemas → recibo emitido (los tests existentes siguen verdes).
  - Caso borrado: gate elimina `db/schema.sql` → rojo.
  - No se relaja ningún assert existente.

## H2 — Typegen antes de typecheck

### Archivos y contrato

- Nuevo `scripts/typecheck.mjs` (ESM, sin dependencias nuevas):
  - `export const DEFAULT_TYPEGEN_APP_URL = "https://playnexstore.com";`
  - `export function buildTypegenEnv(env = process.env)`:
    - si `(env.NEXT_PUBLIC_APP_URL ?? "").trim()` no está vacío → devuelve `{ ...env }` sin tocar el valor (válido o inválido);
    - si falta/vacía → devuelve `{ ...env, NEXT_PUBLIC_APP_URL: DEFAULT_TYPEGEN_APP_URL }`.
    - No escribe archivos ni exporta al shell padre; solo se pasa al subproceso `next typegen`.
  - `main`:
    1. `root = resolve(dirname(fileURLToPath(import.meta.url)), "..")`.
    2. Localizar binarios locales sin `npx`/red: `node_modules/next/dist/bin/next` y `node_modules/typescript/bin/tsc` (verificar existencia al apply; si faltan, error accionable `npm ci`). Se ejecutan con `process.execPath` y `shell:false`.
    3. `spawnSync(process.execPath, [nextBin, "typegen"], { cwd: root, env: buildTypegenEnv(process.env), stdio: "inherit" })`; si `status !== 0`, salir con ese status (no correr tsc para no ocultar la causa).
    4. `spawnSync(process.execPath, [tscBin, "--noEmit"], { cwd: root, env: process.env, stdio: "inherit" })`; salir con `status ?? 1`.
  - El guard `next.config.ts` + `src/lib/email/app-url.ts` no se toca. `next typegen` corre en fase de build (por eso exige URL pública); el fallback satisface el guard solo en ese subproceso. `next build`/`npx next typegen` directos siguen fallando sin URL.
- `package.json`: `"typecheck": "node scripts/typecheck.mjs"` (junto a `sdd:*`/scripts existentes; no cambiar otros scripts).
- `.cursor/sdd.receipt.json`: gate `"typecheck": "npm run typecheck"` (reemplaza `"npx tsc --noEmit"`). El recibo guarda `cmd`, así que `check-receipt` invalida recibos viejos correctamente al cambiar la config.
- Tests `scripts/typecheck.test.mjs` (puro): `buildTypegenEnv` con env vacío, sin clave, con valor válido, con valor inválido/loopback (no se pisa), con espacios; comprobar que no muta el objeto original. No invoca Next real (eso lo cubre el gate en worktree fresco + AC manual de verify).

### Secuencia en worktree fresco

`git status` limpio → `npm run typecheck` → `next typegen` escribe `next-env.d.ts` y `.next/types/routes.d.ts` (ignorados por git) → `tsc --noEmit` valida. Como `verify-receipt.mjs` chequea worktree==index **antes** de los gates, los archivos generados ignorados no ensucian el chequeo ni el `git write-tree`.

## H3 — Generador de “Variables de BUILD”

### Parser (`scripts/audit-env.mjs`)

- `export function parseDockerfileBuildVars(text)`:
  - recorre líneas del Dockerfile con estado de etapa (`FROM ... AS <stage>` / `FROM ... as <stage>`, case-insensitive; también soporta `FROM <image> AS <stage>` con flags `--platform=...` opcionales ignorados).
  - Acumula por etapa `ARG <NAME>[=<default>]` y `ENV ...`:
    - `ARG`: nombre alfanumérico/underscore, default literal si `=` está presente (cadena hasta fin de línea; vacío si `=` sin valor); si no, `null`.
    - `ENV`: soporta `ENV KEY=VALUE [KEY2=VALUE2]` y forma legacy `ENV KEY VALUE`; valida nombre; registra declaración cruda/valor. Un `ENV X=${Y}` es pass-through (se muestra como declaración, `default: null`; no se evalúa interpolación).
    - Deduplica por variable dentro de la etapa conservando primera aparición y acumulando declaraciones (`kind: "ARG"|"ENV"`, `raw`), para no repetir filas.
  - Devuelve `Array<{ name, stage, declarations: Array<{kind, raw}>, defaultValue: string | null }>` para todas las etapas o helper `parseDockerfileBuildVars` que devuelve ya filtradas las de etapa `builder` (si no hay etapa `builder`, devuelve `[]` y el render lo informa). Para no complicar la API pública, `parseDockerfileBuildVars` devuelve las de `builder`; `parseDockerfileStages` interno/exportado opcional para tests de etapas múltiples.
  - No interpreta comentarios como variables (`# ARG X` ignorado) ni líneas `RUN`.
- `renderMarkdown(result, buildVars = [])`:
  - Después de la cabecera/archivos de valores y **antes** de `## Variables que el código lee`, emite siempre:
    ```md
    ## Variables de BUILD (Dokploy → Build Args)

    > Generado desde `Dockerfile` (etapa `builder`): `ARG`/`ENV` que Dokploy debe pasar como build args.

    | Variable | Etapa | Declaración | Default | Dónde se lee |
    |---|---|---|---|---|
    | `NEXT_PUBLIC_APP_URL` | builder | `ARG NEXT_PUBLIC_APP_URL`<br>`ENV NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL}` | — | src/lib/email/app-url.ts |
    ```
  - Si `buildVars` está vacío: mantiene el H2 y agrega `Sin variables ARG/ENV en la etapa builder del Dockerfile.` y tabla vacía/no filas (siempre sección presente).
  - “Dónde se lee”: buscar `name` en `result.rows` (mapa `name → readIn`) y unir con `<br>` con el mismo truncado que la tabla principal; si no está en el scan, `—`.
  - `Default` muestra el default literal si `defaultValue !== null`, si no `—` (no inventar “Sí/No requerida”; el Dockerfile no codifica esa semántica).
  - `main`: lee `Dockerfile` en `ROOT` (si no existe, error accionable o `buildVars=[]`? El repo lo tiene; si falta, fallar con mensaje claro para no borrar la sección silenciosamente); `renderMarkdown(result, parseDockerfileBuildVars(dockerfile))`; `--write` escribe `docs/ops/env-produccion.md`.
- Tests `scripts/audit-env.test.mjs`:
  - Fixtures de parser: Dockerfile con `FROM node AS deps`, `FROM node AS builder` con `ARG A`, `ARG B=2`, `ENV B=${B}`, `ENV C=3 D=4`, `ENV LEGACY value`, `FROM ... AS runner` con `ENV NODE_ENV=production`; assert solo `builder` extrae A/B/C/D/LEGACY con defaults correctos, sin NODE_ENV.
  - `renderMarkdown` con fixture `result` y `buildVars`: contiene heading, tabla, fila `NEXT_PUBLIC_APP_URL`, default `—`, `Dónde se lee`; con `buildVars=[]` contiene heading + frase explícita.
  - Drift real: leer `Dockerfile` del repo (no es `.env`), parsear y renderizar; assert que el render incluye todas las variables de build; leer `docs/ops/env-produccion.md` (doc versionado) y assert que empieza/contiene `## Variables de BUILD (Dokploy → Build Args)` y cada variable de build actual; si la sección falta o una variable desaparece, falla con nombre.
  - No abrir/leer `.env*` en tests (solo `Dockerfile` y doc; `renderMarkdown` recibe fixtures).
- `package.json`: agregar `"test:audit-env": "node --test scripts/audit-env.test.mjs"` y encadenarlo en `"test:unit"` (p. ej. después de `test:dbmate`); el gate `unit` del recibo lo ejecuta.
- `docs/ops/env-produccion.md`: se regenera con `node scripts/audit-env.mjs --write` en apply; la sección manual actual se reemplaza por la generada (mismo dato `NEXT_PUBLIC_APP_URL` + declaraciones del Dockerfile); no se edita a mano después.

## H4 — `tests/vemper/load-resilience.test.ts` determinista

### IDs inyectivos

- Reemplazar en `fakeVemperStateful().createOrder`:
  - `id: \`v-${req.orderId}\`` (antes `slice(0,8)`), `external_order_id: req.orderId`, `gift_cards[0].code: \`C-${req.orderId}\``.
  - `req.orderId` es único por pedido (UUID), por lo que la función es inyectiva; no hay `23505` por colisión de prefijo y el `code` de gift card también es único por pedido.
- El test de la fase 2 sigue seedeando 10 pedidos con `keyPrefix`; el proveedor devuelve ids completos; sin cambios de contrato del puerto (`VemperWorkMethods.createOrder` recibe `orderId`).
- Test unitario local: dos UUID con los mismos primeros 8 caracteres (p. ej. `aaaaaaaa-1111-…` y `aaaaaaaa-2222-…`) producen `id`/`code` distintos; se prueba el helper `providerOrderIdentifiers(orderId)` (función local pura usada por el fake).

### Captura y limpieza determinista

```ts
type SeededOrder = {
  providerOrderId: string;
  orderItemId: string;
  orderId: string;
  variantId: string;
  productId: string;
  providerVariantId: string;
};

async function seedOrder(c, i, opts): Promise<SeededOrder>
```

- `seedOrder` inserta y devuelve los 6 ids (en vez de solo `providerOrderId`).
- Fases 2 y 3:
  - `const runTag = randomBytes(4).toString("hex")`; `const keyPrefix = \`c8f2-${runTag}-\`` / `c8f3-${runTag}-` (o un helper `phasePrefix(phase, runTag)`).
  - `const seeded: SeededOrder[] = []`; el bloque de seed va **dentro** del `try` para que un fallo a mitad de seed también dispare limpieza de lo creado.
  - Todas las queries de la fase (updates de `next_retry_at`, conteos por estado, etc.) filtran por `provider_orders.order_item_id = ANY($1::uuid[])` con `seeded.map(s => s.orderItemId)` (o join por ids), y/o por `idempotency_key LIKE \`${keyPrefix}%\`` del run actual; no se leen filas de corridas previas. Se elimina el `DELETE ... LIKE 'c8f2%'/'c8f3%'` de pre-limpieza: no debe borrar runs ajenos/paralelos.
  - `clearSeededOrders(p, seeded)` (reemplaza `clearDataAutocommit` y el cleanup inline de fase 3):
    - un solo `PoolClient`; `BEGIN`; si hay filas se ejecutan deletes por arrays `ANY($1::uuid[])` en orden FK-safe:
      1. `DELETE FROM deliveries WHERE order_item_id = ANY($1)`
      2. `DELETE FROM provider_orders WHERE order_item_id = ANY($1)`
      3. `DELETE FROM order_items WHERE id = ANY($1)`
      4. `DELETE FROM orders WHERE id = ANY($2)`
      5. `DELETE FROM product_variants WHERE id = ANY($3)`
      6. `DELETE FROM products WHERE id = ANY($4)`
      7. `DELETE FROM product_variants` ya borrado; `DELETE FROM provider_variants WHERE id = ANY($5)`
      8. `DELETE FROM provider_accounts WHERE provider = $6` (sin FK; mismo comportamiento actual)
    - `COMMIT`; ante error `ROLLBACK` y relanzar (no ocultar fallos de limpieza); `release()` en `finally`.
    - Importante: no usar subqueries sobre `order_items` después de borrarla (causa raíz del bug actual); no usar `providerOrderId` como `order_item_id`.
  - `finally { await clearSeededOrders(p, seeded); }` en fase 2 y fase 3 (la fase 1 y la de ritmo siguen dentro de `BEGIN/ROLLBACK`, no persisten filas; no requieren cleanup).
  - `pool()`/`after` se mantienen; `after` cierra el pool.
- Verificación: correr `node scripts/run-vemper-tests.mjs` dos veces (con restos de corridas previas en la BD) y consultar por los IDs del run / total del proveedor; las 8 tablas deben quedar en el baseline (0 si estaba limpia). No se cambia `src/**` de Vemper ni ninguna aserción de negocio (solo las queries de limpieza/aislamiento y el `id` del fake).

## H4b — `tests/checkout/create-order.test.ts`: aislamiento del rail

- Diagnóstico esperado (a confirmar con reproducción en bucle ≥20): el test `stock insuficiente + concurrencia SKIP LOCKED` hace `seedRails(setup)` dentro de una TX que commitea y su limpieza no restaura `payment_methods.qr_bob.is_enabled`; la corrida siguiente arranca con `qr_bob` habilitado y `FX_RATE_MISSING pre-TX` (que no llama `seedRails`) pasa por accidente. En una BD recién bootstrapeada (`is_enabled=false`), `createOrder` evalúa `assertOrderCurrencyRailEnabled` antes de `loadLatestUsdToBobRate` y devuelve `PAYMENT_METHOD_DISABLED`.
- Fix de aislamiento en `tests/checkout/create-order.test.ts`:
  - En `FX_RATE_MISSING pre-TX: cero escrituras orders/items/stock`, llamar `await seedRails(c)` dentro de `withTestTransaction` antes de ejecutar `createOrder` (precondición explícita del test; el assert de `FX_RATE_MISSING` no cambia).
  - En la limpieza del test de concurrencia, dentro de su TX `cleaner`, restaurar `UPDATE payment_methods SET is_enabled = false WHERE code = 'qr_bob'`.
  - No tocar `src/features/checkout/**` ni aserciones de negocio. Si la reproducción indicara una carrera real de producto, STOP y reportar.
- Verificación: 20/20 corridas de `tests/checkout/create-order.test.ts` verdes con `qr_bob.is_enabled=false` antes de la corrida; tras la suite `payment_methods` queda como al inicio.

## H5 — Sora local con `next/font/local`

### Decisión y justificación

**Recomendación: `next/font/local` con `sora-latin.woff2` versionado + `OFL.txt`.**

| Criterio | `next/font/google` (hoy) | `next/font/local` (propuesto) |
|---|---|---|
| Licencia | Sora OFL 1.1 (verificada en `google/fonts/ofl/sora/OFL.txt`: Copyright 2019 The Sora Project Authors; sin Reserved Font Name en el encabezado). | Misma licencia; al distribuir el archivo hay que versionar `OFL.txt` junto a la fuente y conservar copyright/licencia. No se vende la fuente por sí sola. |
| Peso | CSS v17 entrega 2 woff2 variables compartidos por 400/600/700: latin-ext 12,116 B + latin 25,240 B = 37,356 B (~36.5 KiB) en `.next`; en runtime el browser descarga solo el subset que use (latin para español). | Un solo `sora-latin.woff2` de ~25,240 B (~24.7 KiB) en repo y build; mismo subconjunto `latin` que declara `subsets: ["latin"]` hoy; el browser no descarga latin-ext. |
| Build | Depende de red a `fonts.googleapis.com`/`fonts.gstatic.com`; ya falló una vez esta semana en el gate `build`. | Sin red en build; reproducible/offline; elimina el flake de CI/Dokploy. |
| CSP futura | Next self-hostea las fuentes en `/_next/static/media` en runtime (no requiere dominio Google en `font-src`), pero el build sí contacta Google. | Totalmente self-hosted en build y runtime; `font-src 'self'` alcanza; no hay dominios de Google que declarar. |
| Reversibilidad | — | Alta: un commit con `layout.tsx` + 2 archivos; revertir vuelve a Google sin cambios de DB/API/lockfile. |
| Riesgo | Fallo de red en build; versión de fuente cambia fuera del repo. | Binario en git (~25 KB, aceptable); actualizaciones manuales; pérdida de glyphs latin-ext si algún texto los usa (hoy `subsets:["latin"]`, deuda si se necesita). |

### Implementación

- `src/app/fonts/OFL.txt`: copia exacta de `https://raw.githubusercontent.com/google/fonts/main/ofl/sora/OFL.txt` (encabezado Copyright 2019 The Sora Project Authors + SIL OFL 1.1).
- `src/app/fonts/sora-latin.woff2`: descargar de la CSS oficial actual `https://fonts.googleapis.com/css2?family=Sora:wght@400;600;700&display=swap` con UA de browser (Chrome) → URL `https://fonts.gstatic.com/s/sora/v17/xMQ9uFFYT72X5wkB_18qmnndmSdSnh2BAfO5mnuyOo1lfiQwV6-x.woff2` (verificada 2026-12-14; ~25 KB). En apply registrar `sha256sum` y tamaño real en el reporte de verify; no editar el binario.
- `src/app/layout.tsx`:
  ```ts
  import localFont from "next/font/local";
  // ...
  const sora = localFont({
    variable: "--font-sora",
    src: "./fonts/sora-latin.woff2",
    weight: "400 700",
    style: "normal",
    display: "swap",
  });
  ```
  `localFont` resuelve `src` relativo a `layout.tsx` (docs locales `node_modules/next/dist/docs/.../font.md:650-730`); `weight` en rango es válido para variable fonts. No se pasa `subsets` (solo aplica a google). Sin cambios en `globals.css` (`var(--font-sora)` sigue igual).
- Por qué no `src` array con ambos woff2: `next/font/local` emite un `@font-face` por entrada sin `unicode-range` (`node_modules/next/dist/compiled/@next/font/dist/local/loader.js`), y dos entradas con igual `weight/style/family` no permiten asignar rangos de caracteres limpiamente; además el layout ya pide `subsets: ["latin"]`. latin-ext queda como deuda explícita si se requiere.
- Build resultante: CSS `@font-face` con URL hasheada `/_next/static/media/...woff2`; `rg "fonts.googleapis.com|fonts.gstatic.com" src next.config.ts` sin matches. `next/font/local` no requiere variables extra; `next build` sigue necesitando `NEXT_PUBLIC_APP_URL` por el guard existente (H2 no lo cambia).
- Enmienda 2026-12-14 (H5 decidido): solo se versiona `sora-latin.woff2` + `OFL.txt`; **sin `latin-ext`**. Evidencia de build sin red a Google: `NEXT_PUBLIC_APP_URL=https://playnexstore.com HTTPS_PROXY=http://127.0.0.1:9 HTTP_PROXY=http://127.0.0.1:9 npm run build` sale 0 (y, si el runtime no honrara el proxy, se complementa con inspección de que el build no contiene el loader remoto y con el CSS self-hosted); el CSS conserva Sora con `font-weight: 400 700` cubriendo 400/600/700.

## H6 — Propuestas de guardias SDD (sin implementar)

Catálogo de vectores en `explore.md` (`H6 — bypasses SDD`). Propuestas priorizadas; **ninguna se implementa en HOUSEKEEPING-2**:

| ID | Propuesta | Qué cierra | Beneficio | Costo | Decisión sugerida |
|---|---|---|---|---|---|
| P1 | **CI autoritativo en PR**: correr `sdd:verify` (o gates equivalentes + guardia de esquemas) en el servidor; validar `specs/_bypass.log` del rango del PR (vacío o justificado) y bloquear merge si hay commits con señales sin recibo. | `--no-verify`, `git push --no-verify`, hooks no instalados, recibo forjado localmente. | Cierra la brecha estructural: el control deja de depender de la máquina del agente. | Medio (workflow CI + secretos/BD de test si aplica; o al menos static/typecheck/lint/build/unit sin BD). | **P1 primero**; es el único que no se puede saltar desde el repo local. |
| P2 | **Autoprotección de configuración SDD**: incluir `.cursor/sdd.paths.json`, `.cursor/sdd.receipt.json`, `.cursor/githooks/**`, `.cursor/scripts/sdd/**`, `.cursor/sdd.readproof.json` en `specRequired` (o hash de kit/recibo); si falta `.cursor/sdd.readproof.json` y hay señales, fallar en vez de solo avisar (`sdd-gate.mjs:164`). | Config editable por agente, `ignore` mal usado, borrar gates, desactivar read-proof. | Cualquier cambio de control exige spec aprobada y revisión; no se apaga con borrar un JSON. | Bajo-Medio (agregar globs y cambiar warning a error; tests de gate). | P2 junto con P1; no bloquea el flujo normal. |
| P3 | **Excepción de tamaño registrada**: reemplazar `SDD_SIZE_EXCEPTION` crudo por `node .cursor/scripts/sdd/check-receipt.mjs --size-exception --reason "..."` que escriba razón/hash en `.sdd/receipt.json` + `specs/_bypass.log` (y opcionalmente que CI/PR lo muestre), o eliminar la env y exigir split/plan. | >400 líneas sin rastro con `SDD_SIZE_EXCEPTION=1` (`check-receipt.mjs:60`). | Excepción auditable; el agente no la activa anónimamente. | Bajo (script + tests de receipt). | P3 si se mantiene la excepción; si no, eliminar la env. |
| P4 | **Recibo con integridad de config**: incluir en `.sdd/receipt.json` hash de `.cursor/sdd.receipt.json` (gates/budget), de `.cursor/sdd.paths.json` y de los archivos de config; `check-receipt` rechaza si no coinciden; verificar `git config core.hooksPath === .cursor/githooks` en `check-receipt` (o advertir/fallar en verify). | Editar presupuesto/gates/paths después de verificar; hooks desinstalados. | Endurece el recibo local y detecta hooks caídos; complementa P1. | Bajo (JSON extra + comparaciones; tests en repo temporal). | P4 con P1/P2 (el recibo local sigue siendo evidencia, CI re-ejecuta). |
| P5 | **Guardia genérica post-gates**: en `verify-receipt.mjs`, snapshot de hashes de **todos** los archivos versionados antes de gates y comparación al final (más allá de los 2 schemas de H1), fallando el recibo si un gate cambió archivos versionados. | Gates que mutan archivos versionados después del `git status` inicial (patrón H1 generalizado). | Evita que un test/lint/formatter ensucie el índice silenciosamente. | Medio (leer/hashear todos los tracked antes/después; puede ser más lento en repo grande; H1 ya cubre esquemas). | P5 evaluar después de H1; empezar con lista vigilada ampliable. |

No se implementa ninguno: AC-H6.1 exige solo documentación y diff nulo en hooks/scripts SDD. Enmienda 2026-12-14 (H6): confirmado que en este ciclo H6 **no se implementa**; no hay cambios en `.cursor/githooks/**` ni en scripts SDD (`sdd-gate.mjs`, `check-receipt.mjs`, `read-proof.mjs`) ni en `SDD_SIZE_EXCEPTION`; solo queda el catálogo/propuestas documental en `explore.md`/`design.md`.

## Seguridad, datos y límites

- **BD de test:** todo nombre se valida con `PLAYNEX_TEST_DB_RE`, loopback y rol `playnex_test`; `ensureTestDatabase` verifica `cluster_name=playnex-local-test`; el drop efímero exige marca `u<8..16>` y rechaza la base base; nunca toca `playnexstore`/`playnexstore_qa`/`pg-prod`/ElayBet. No se detienen/inician contenedores ni procesos.
- **Datos destructivos:** las bases efímeras son de test y se crean por el mismo helper; el drop se hace solo de nombres derivados y validados. No se borran datos de negocio. No hay dumps que crear para bases efímeras vacías; los backups de producción quedan fuera de alcance.
- **Secretos:** `scripts/typecheck.mjs` no lee `.env`; el fallback es una URL pública no secreta. En apply no se abren/imprimen `.env`/`.env.local`; `audit-env --write` solo imprime nombres/estados (comportamiento existente). Los tests nuevos no leen archivos de valores.
- **Logging/errores:** errores de helper con códigos claros (`EPHEMERAL_DB_DROP_REFUSED`), sin stack para el dev; `verify-receipt` agrega el aviso de esquema al output del recibo.
- **Transacciones:** H4 cleanup en una transacción con rollback en error; el drop de BD no puede ir en transacción (PostgreSQL), se hace en `try/finally` cerrando cliente; H1 bootstrap/DDL de test usa el flujo existente.
- **Contrato público:** sin cambios en endpoints, respuestas, esquemas DB ni migraciones; solo scripts de tooling/test y `layout.tsx`/fuentes.

## Plan de verificación (para apply/verify)

1. `npm run test:dbmate && npm run test:pg-harness` (y `test:audit-env`, tests de receipt).
2. `node .cursor/scripts/sdd/...` tests: `node --test .cursor/scripts/sdd/*.test.mjs`.
3. `NEXT_PUBLIC_APP_URL=https://playnexstore.com npx next typegen` solo en worktree fresco para verificar H2; luego `npm run typecheck` sin variable exportada.
4. `npm run test:unit` (incluye audit-env), `node scripts/run-vemper-tests.mjs` dos veces, `node scripts/test-migrations`/`npm run test:migrations` si el entorno lo permite.
5. `npm run build` con URL pública válida; verificar CSS sin dominios Google; gate visual de `sdd-verify` sobre página representativa.
6. `npm run sdd:verify` completo con `DATABASE_URL_TEST` de `playnex_spechk2_test` y `reports/mutation/local-pg.env` actualizado; confirmar recibo 17/17 gates y que los hashes de esquemas no cambiaron.
