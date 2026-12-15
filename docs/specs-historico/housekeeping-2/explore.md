# Explore — HOUSEKEEPING-2 (H1–H6)

> Fecha: 2026-12-14
> Worktree: `/root/proyectos/playnex-spec-hk2` (rama `spec/housekeeping-2`, base `origin/main` = `51db9b5`)
> BD de test: `playnex_spechk2_test` en `playnex-pg-test` (`127.0.0.1:5433`)
> Modo: **solo lectura de código de aplicación**. Este documento y los otros tres artefactos SDD son la única escritura.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
Lectura: .cursor/rules/constitution-fases.mdc e3160314

## Propiedades del cambio

| Ítem | Qué cambia | Riesgo | Reversibilidad | Señales afectadas |
|---|---|---|---|---|
| H1 | Tests/helpers que invocan `dbmate` usan BD efímera por sesión y `--no-dump-schema`; `sdd:verify` compara hashes de esquemas versionados antes/después de los gates. | **Medio** (toca harness de BD, tests de migración y recibo SDD; no toca `src/**` ni migraciones). | Alta: cambios acotados a scripts/tests; revertir un commit restaura el comportamiento previo. | `.cursor/scripts/sdd/verify-receipt.mjs`, scripts de test, tests de migración. |
| H2 | Wrapper de typecheck que ejecuta `next typegen` antes de `tsc --noEmit` inyectando un fallback público **solo** si falta `NEXT_PUBLIC_APP_URL`. | Bajo-Medio (no se toca `next.config.ts` ni `src/lib/email/app-url.ts`; cambia el comando del gate `typecheck`). | Alta: un script nuevo + cambio de `package.json`/recibo; revertible. | Gate `typecheck` del recibo; worktrees frescos. |
| H3 | `scripts/audit-env.mjs` genera desde `Dockerfile` la sección `## Variables de BUILD (Dokploy → Build Args)` en `docs/ops/env-produccion.md`; test unitario detecta ausencia/drift. | Bajo (script de documentación y doc generado; no runtime). | Alta. | `docs/ops/env-produccion.md`, `scripts/audit-env.mjs`, `test:unit`. |
| H4 | `tests/vemper/load-resilience.test.ts`: IDs de proveedor sin recorte ambiguo y limpieza determinista por IDs completos y orden FK. | Bajo en producción; **Medio en tests** si la limpieza no es exacta (puede dejar basura o romper FK). | Alta (solo test). | Gate `test:vemper`. |
| H5 | Reemplazar `next/font/google` (Sora) por `next/font/local` con el/los `.woff2` versionados + `OFL.txt`. | Bajo-Medio (UI/visual; build sin red; archivos binarios nuevos). | Alta (revertir `src/app/layout.tsx` + borrar archivos). | Gate `build`, gate visual de `sdd-verify`. |
| H6 | Solo análisis y propuestas de guardias; **cero implementación**. | Nulo. | N/A. | Documental. |

Disparadores de constitución alcanzados: H1 toca **tests con BD + recibo SDD** (ruta mediana/grande, requiere SDD completo); H2 toca **arranque/build** vía gate `typecheck`; H5 toca **build y UI** (corre Lenguaje visual de `sdd-verify` aunque se implemente por tarea acotada); H3/H4 son acotados pero entran en el mismo ciclo por pedido del dev.

## Memoria previa consultada

- `mem_search({ query: "housekeeping dbmate schema.sql next/font/local load-resilience SDD bypass", project: "playnexstore" })` → **Devuelve vacío / sin herramientas Engram disponibles en esta sesión** (el namespace MCP no está cargado; no se pudo invocar sin arriesgar bloqueo). Se usó el repo como fuente de verdad (regla: el repo gana).
- Consulta directa a `specs/` del worktree: no existe `specs/housekeeping-2/` previo ni otro `specs/*/spec.md` que cubra estos 6 ítems.
- Conclusiones durables a guardar al cierre (si Engram vuelve): H1 opción exacta `--no-dump-schema` en dbmate 2.39.0 + causa de `schema.sql` reescrito; H4 FK-safe cleanup + causa de colisiones; H5 licencia Sora OFL 1.1 y tamaños woff2; H2 fallback `NEXT_PUBLIC_APP_URL` solo para typegen.

## Blast radius (codegraph)

> Este worktree fresco **no tiene `.codegraph/`** (el índice no se versiona) y el índice del workspace principal está desactualizado respecto de `51db9b5`; por eso el blast radius se verificó con `grep`/`read` directo sobre este worktree. En este worktree `codegraph init` habilitaría el grafo local.

### H1 — dbmate, schema y bases de test

**Versión y opción exactas verificadas:**
- `dbmate version 2.39.0`.
- `dbmate --help` confirma: `--no-dump-schema  don't update the schema file on migrate/rollback (default: false) [$DBMATE_NO_DUMP_SCHEMA]`.
- `.dbmate.yml:10` fija `schema_file: .cursor/skills/database/schema/schema.sql`.

**Barrido completo de invocaciones directas/indirectas a dbmate (grep `dbmate` en `scripts/`, `tests/`, `.cursor/`):**

| Archivo | Líneas clave | Qué hace hoy | Problema |
|---|---|---|---|
| `scripts/dbmate.mjs` | 148-165 (`buildDbmateSpawnSpec`), 176-219 (`assertDbmateTargetPolicy`), 240-260 (`main`) | Wrapper `node scripts/dbmate.mjs <cmd>`; no agrega `--no-dump-schema` en modo test. | Cualquier `up/down` en test dispara dump de esquema a `.cursor/skills/database/schema/schema.sql`. |
| `scripts/verify-migrations.mjs` | 150-176 (`runDbmate` con `migrationsDir`), 186-252 (`runPgSuite`) | Para SQL roto invoca `dbmate` directo con `--migrations-dir/--schema-file` sin `--no-dump-schema`; usa `shell: true`. | En una corrida puede reescribir `schema.sql` (el caso roto puede fallar antes de dump, pero el `up` feliz va por bootstrap). Aun así es invocación directa fuera del wrapper. |
| `scripts/pg-test-bootstrap.mjs` | 42-63 (`runDbmateUp`) | Ya pasa `--no-dump-schema` (línea 51) y usa `spawnSync` con `shell:false`. | Correcto; sirve de patrón para el wrapper. |
| `tests/cuenta/migration-0010.test.ts` | 40-55 | `up`, `down`, `up` vía wrapper sobre `resolveTestDatabaseUrl()` (BD compartida del worktree). | Corre `down/up` sobre BD compartida y sin `--no-dump-schema` → reescribe schema. |
| `tests/acceso/migration-0002.test.ts` | 32-44 | `up`, `down`, `up` vía wrapper sobre BD compartida. | Igual. |
| `tests/catalogo/migration-0003.test.ts` | 39-45, 65-72, 127-130 | `up`, asserts, `down`, `up` vía wrapper sobre BD compartida. | Igual. |
| `tests/checkout/migration-0004.test.ts` | 38-49, 90-103 | `status`/`up` vía wrapper sobre BD compartida (asume esquema y tasa FX ya aplicados por bootstrap ajeno). | Igual + acoplamiento a estado de BD compartida. |
| `tests/antifraud/migration-0006.test.ts` | 68-79 | `up` vía wrapper sobre BD compartida. | Igual. |
| `tests/acceso/google-migration-0021.test.ts` | 23 (`MIGRATION_DB = "playnex_google_migration_test"`), 34-39, 90-151 | BD llamada "efímera" pero con **nombre fijo global**; bootstrap + `down` de migraciones posteriores + `down/up` vía wrapper. | Nombre fijo colisiona entre worktrees/sesiones; además no se borra al terminar; `down/up` sin `--no-dump-schema`. |
| `tests/acceso/session.integration.test.ts` | 29-35 | `ensureSchemaOnce(url)` + `dbmate.mjs up` sobre BD compartida. | `up` vía wrapper sin `--no-dump-schema`; redundante con `ensureSchemaOnce` (que ya bootstrapea con flag) pero escribe schema. |
| `tests/support/google-test-db.ts` | 17-31 | `bootstrapGoogleTestDb(name)` usa nombres fijos `playnex_google_flows_test`, `..._unlink_test`, `..._registration_test` pasados por `tests/acceso/google-auth*.integration.test.ts` (30-32). | No invoca dbmate directo (va por bootstrap con flag), pero usa nombres fijos compartidos entre worktrees; no es efímero por sesión. |
| `scripts/pg-test-harness.mjs` | 31 (`PLAYNEX_TEST_DB_RE`), 124-134 (`withDatabaseName`), 415-432 (`resolveTestDatabaseUrl`), 625-650 (`ensureSchemaOnce`) | Crea/deriva BD y bootstrap; `ensureSchemaOnce` corre `pg-test-bootstrap.mjs` una vez por proceso. | No existe hoy helper de BD efímera por sesión ni drop seguro asociado. |
| `scripts/pg-test-db.mjs` | 94-104 (`assertDroppable`), 197-231 (drop) | Drop con guardas (`--yes`, `--force`, nunca dev sin confirm). | Reutilizable como patrón, hoy solo CLI. |
| Comentario en `tests/.../webhook-events-scrub` | línea 115 | Menciona "dbmate" en prosa; **no** invoca. | Sin acción. |

**Reproducción del bug (evidencia):**
- Hash inicial de ambos esquemas versionados en este worktree: `6eb15bf0438078fd301eaff2e74922484d96ea4cb7d8572f40baee2f3ce0428f` (`.cursor/skills/database/schema/schema.sql` y `db/schema.sql`).
- Al ejecutar `DATABASE_URL=…playnex_spechk2_test node scripts/dbmate.mjs down` en el worktree, dbmate imprimió `Writing .cursor/skills/database/schema/schema.sql` y el hash pasó a `2664d053…` con `schema.sql | 10 +-` (9 líneas eliminadas, incluyendo índice/entrada de `0024`). Un `up` posterior volvió al hash original `6eb15bf0…`.
- Al correr `tests/cuenta/migration-0010.test.ts` contra `playnex_spechk2_test`, `schema.sql` cambió de mtime a las 11:29:08 aunque el contenido final coincidió; el archivo queda sucio/vulnerable a commits accidentales.
- `PLAYNEX_TEST_DB_RE = /^playnex_(?:[a-z0-9]+_)*test$/` (harness:31) restringe los nombres válidos: todo derivado efímero debe cumplir esa regex.
- Base actual `playnex_spechk2_test`; los tests de migración comparten DDL entre sí (0002/0003/0004/0006/0010) y con la suite de sesión, por lo que el runner serializa `cuenta` y `catalogo` (comentarios en `scripts/run-cuenta-tests.mjs:3-6` y `scripts/run-catalogo-tests.mjs:3-6`).

### H2 — typecheck en worktree fresco

- `tsconfig.json:1-30` incluye `next-env.d.ts` y `.next/types/**/*.ts`.
- En este worktree fresco (node_modules hardlink, sin `.next`/`next-env.d.ts`) `npx tsc --noEmit` falla por falta de `next-env.d.ts` y de tipos `LayoutProps`/`PageProps` (usados en `src/app/layout.tsx:21` y páginas).
- `npx next typegen` sin variables falla con: `Error: [app-url] Falta NEXT_PUBLIC_APP_URL en el build de producción...` porque `next.config.ts` llama a `assertPublicAppUrl(process.env, { mode: "build" })` y Next evalúa config en fase `PHASE_PRODUCTION_BUILD` (typegen).
- `NEXT_PUBLIC_APP_URL=https://playnexstore.com npx next typegen` sale 0 y genera `next-env.d.ts` y `.next/types/routes.d.ts`; ambos están ignorados por git (`next-env.d.ts` en `.gitignore:33`, `.next` en `.gitignore:2`).
- `next.config.ts` y `src/lib/email/app-url.ts` son el guard que **no** debe debilitarse: sin URL pública el build real debe seguir fallando (fail-closed).

### H3 — audit-env y Variables de BUILD

- `scripts/audit-env.mjs:147-177` (`renderMarkdown`) emite solo las secciones “Variables que el código lee” y “Declaradas en .env.example…”. No lee `Dockerfile` ni incluye “Variables de BUILD”.
- `docs/ops/env-produccion.md:10-17` tiene la sección **escrita a mano** hoy: tabla con `NEXT_PUBLIC_APP_URL`, motivo y guard. `node scripts/audit-env.mjs --write` la borra porque reemplaza el archivo completo.
- `Dockerfile:13-23` etapa `builder`: `ARG NEXT_PUBLIC_APP_URL` (línea 19), `ENV NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL}` (línea 20); etapa `deps`/`base`/`runner` no tienen `ARG` de build (runner tiene `ENV NODE_ENV`, `NEXT_TELEMETRY_DISABLED`, `PORT`, `HOSTNAME`).
- `scripts/audit-env.mjs` no tiene test propio hoy (`ls scripts/*audit*`); `package.json` no expone `test:audit-env`.

### H4 — flake y limpieza de `load-resilience.test.ts`

**Causa 1 — colisión de `external_order_id` por prefijo de UUID (flake):**
- `fakeVemperStateful().createOrder` (`tests/vemper/load-resilience.test.ts:61-65`): `id: \`v-${req.orderId.slice(0, 8)}\`` y `external_order_id: req.orderId`.
- `seedOrder` (`:86-133`) arma `idempotency_key = \`${opts.keyPrefix ?? ""}${orderItemId}-1\`` y `orderId` se genera random; en fase 2 (`:268`) `keyPrefix: "c8f2"` y fase 3 (`:391`) `keyPrefix: "c8f3"`.
- En fase 2, `retryPendingOrders` crea `provider_orders` con `external_order_id = orderId`. El índice único parcial `uq_provider_orders_external (provider, external_order_id) WHERE external_order_id IS NOT NULL` (`schema.sql:2557`) rechaza duplicados con `23505`.
- `id` del proveedor es `v-` + `slice(0,8)` del `orderId`; con `keyPrefix = "c8f2"`, `req.orderId` empieza con `c8f2` + 4 hex? El orderId es UUID completo; `slice(0,8)` toma 4 hex? En cualquier caso los primeros 8 caracteres solo guardan 32 bits (o menos con prefijo), y 10 intents por fase dan probabilidad de colisión no despreciable en corridas repetidas; el fallo se manifiesta como `23505` en el tick, no como aserción de negocio. Además `code: C-${slice(0,8)}` replica el riesgo si se asserta unicidad de gift cards.
- Evidencia empírica del flake: corridas del gate `test:vemper` fallaron intermitentemente con `duplicate key value violates unique constraint "uq_provider_orders_external"` en la fase 2 (prefijo `c8f2`), coherente con `external_order_id` colisionando.

**Causa 2 — limpieza rota (huérfanos):**
- `seedOrder` devuelve `providerOrderId` (`:132`), pero fases 2/3 acumulan `ids.push(await seedOrder(...))` (`:260-268`, `:383-391`) y `clearDataAutocommit(p, ids)` (`:135-149`) trata cada `id` como `order_item_id`:
  - `DELETE FROM provider_orders WHERE order_item_id = $1` con `id = providerOrderId` → 0 filas.
  - `DELETE FROM order_items WHERE id = $1` → 0 filas (el id es de provider_orders).
  - `DELETE FROM orders WHERE id = (SELECT order_id FROM order_items WHERE id = $1)` → **NULL siempre** (y además, si se corrigiera el id, borrar `order_items` antes deja la subquery sin fila).
  - Igual para `product_variants` y `products`; `provider_variants` y `deliveries` nunca se borran.
- La pre-limpieza (`:263-265`, `:386-388`) solo borra `provider_orders` por `idempotency_key LIKE 'c8f2%' / 'c8f3%'`, no toca el resto.
- Evidencia en `playnex_spechk2_test` tras corridas del archivo: `products=45, product_variants=45, provider_variants=45, orders=45, order_items=45, deliveries=30, provider_orders=15, provider_accounts=0`; debería quedar todo en 0. FKs verificadas con `pg_constraint`: `deliveries.order_item_id → order_items(id)`, `provider_orders.order_item_id → order_items(id)`, `order_items.order_id → orders(id)`, `order_items.variant_id → product_variants(id)`, `product_variants.product_id → products(id)`, `product_variants.provider_variant_id → provider_variants(id)`. No hay FK de `provider_orders` a `provider_accounts`.
- Borrar `order_items` antes de `deliveries`/`provider_orders` violaría FK; el orden correcto es hijos → padres y usando los IDs capturados (no subqueries después de borrar).

### H5 — Sora: licencia, tamaño, CSP, build

- `src/app/layout.tsx:2,6-10`: `import { Sora } from "next/font/google"`, `Sora({ variable: "--font-sora", subsets: ["latin"], weight: ["400","600","700"] })`; `globals.css` consume `var(--font-sora)`.
- **Licencia verificada (no supuesta):** `https://raw.githubusercontent.com/google/fonts/main/ofl/sora/OFL.txt` (consultado 2026-12-14): `Copyright 2019 The Sora Project Authors (https://github.com/sora-xor/sora-font)`; `SIL Open Font License, Version 1.1`; no declara `Reserved Font Name` en el encabezado (solo la definición genérica de la licencia). Permite usar, copiar, fusionar, publicar, distribuir y vender copias del software tipográfico; exige conservar copyright + licencia y no vender la fuente por sí sola. `METADATA.pb` de `google/fonts/ofl/sora`: `license: "OFL"`, ejes `wght 100..800`, archivos fuente `Sora[wght].ttf`.
- **Peso verificado:** CSS oficial de Google Fonts v17 (`https://fonts.googleapis.com/css2?family=Sora:wght@400;600;700&display=swap`, UA Chrome) devuelve dos `.woff2` variables compartidos por 400/600/700: latin-ext `12,116 B` y latin `25,240 B` (total `37,356 B` ≈ 36.5 KiB). El build existente en el workspace principal tiene ambos en `.next/static/media/` (`18cf01…woff2` 12,116 B y `bc8ed4…woff2` 25,240 B). Con UA sin Chrome devuelve `.ttf` separados por peso (~más pesado); conviene fijar los `.woff2` de la CSS con UA de browser.
- **Build y red:** el gate `build` (`npm run build`) ya falló una vez esta semana por no poder descargar Sora desde Google Fonts. `next/font/google` descarga CSS/fuentes en build; `next/font/local` no hace red. Next 16 docs en `node_modules/next/dist/docs/01-app/03-api-reference/02-components/font.md:650-730`: `localFont({ src: string | Array<{path, weight?, style?}>, display, variable, fallback, adjustFontFallback, declarations })`; `weight` acepta rango (`"400 700"`) para fuentes variables. El loader local (`node_modules/next/dist/compiled/@next/font/dist/local/loader.js`) emite un `@font-face` por entrada de `src` sin `unicode-range` automático; un solo archivo latin evita ambigüedad de dos `@font-face` con los mismos descriptores.
- **CSP futura:** ambos enfoques (`google` y `local`) emiten fuentes self-hosted bajo `/_next/static/media`; en runtime no se contacta Google. Con `font-src 'self'` ambos funcionan; `local` además elimina la dependencia de red en build y facilita una CSP estricta sin dominios de Google en build. No hay CSP configurada hoy en `next.config.ts` (solo headers de seguridad propios, sin `font-src` externo).

### H6 — bypasses SDD (solo catálogo)

Revisados `.cursor/githooks/{pre-commit,pre-push,post-commit,post-checkout,post-merge}`, `.cursor/scripts/sdd/{sdd-gate.mjs,verify-receipt.mjs,check-receipt.mjs,read-proof.mjs}`, `.cursor/sdd.paths.json`, `.cursor/sdd.receipt.json`, `.cursor/sdd.readproof.json`.

Puntos donde un agente puede saltarse un control:
1. **`--no-verify`** en `git commit`/`git push`: saltea `pre-commit` (gate + recibo) y `pre-push`. `post-commit` solo **registra** en `specs/_bypass.log` si detecta señales; no bloquea; el log es editable/no automático. `pre-push` solo **avisa** de los bypass, no impide el push (`sdd-gate.mjs:236-256`).
2. **Hooks desinstalados / `core.hooksPath` cambiado:** `git config core.hooksPath` es local y no verificado; si no está `.cursor/githooks`, ni pre-commit ni post-commit corren y no queda rastro. El test de `receipt.test.mjs:99-108` solo valida modo `100755`, no que el repo tenga `core.hooksPath` configurado.
3. **`SDD_SIZE_EXCEPTION=1`:** `check-receipt.mjs:60` permite >400 líneas con cualquier valor truthy, sin motivo, hash ni registro. Cualquier agente puede exportarlo; queda aprobado por test existente (`receipt.test.mjs:87-97`).
4. **Config SDD editable por el agente:** `.cursor/sdd.paths.json` (globs `ignore`, `specRequired`), `.cursor/sdd.receipt.json` (gates, presupuesto) y `.cursor/githooks/**` viven en el repo y no tienen autoprotección: quitar una ruta de `specRequired`, agregar un `ignore`, borrar un gate o subir `maxLines` debilita el control sin exigir spec. Si falta `.cursor/sdd.paths.json`, `sdd-gate` avisa y sale 0 (`sdd-gate.mjs:34-38`); si falta `.cursor/sdd.readproof.json`, la prueba de lectura se **desactiva** con warning (`sdd-gate.mjs:164`), no falla.
5. **Recibo local no autenticado:** `.sdd/receipt.json` está gitignored y `check-receipt.mjs` confía en sus campos (`version/tree/head/gates[].cmd/exit`). Un agente puede escribir a mano un recibo con `exit: 0`, `cmd` copiado y `tree` actual; el test solo cubre “gates vacíos”, no un recibo completo forjado. No hay firma/HMAC ni re-ejecución de gates en `check-receipt`. Además `receipt.head` solo compara HEAD; no ata `budget.maxLines` ni el contenido de `sdd.paths.json`.
6. **`verify-receipt` confía en el estado del worktree/index:** chequea `git status --porcelain` (untracked/modified) antes de gates, pero un gate que modifica archivos versionados (justamente el bug H1 con `schema.sql`) después de ese chequeo no se detecta; `git write-tree` del index no cambia, y un `git add` posterior podría colar el cambio. (H1 lo cubre con guardia de esquemas; el patrón general queda como propuesta en H6.)
7. **`read-proof.mjs`:** `Lectura:` se excluye del hash de aprobación (`sdd-gate.mjs:98`), por diseño; un agente podría ejecutar `node .cursor/scripts/sdd/read-proof.mjs` o leer el script para obtener el código/hash sin leer la regla completa. Es atestación de proceso, no prueba criptográfica de lectura humana/agente.
8. **CI remoto:** ningún control de este repo se re-ejecuta del lado servidor; un `git push --no-verify` a una rama puede saltarse todo lo local hasta que un PR/CI lo revise. `.cursor/INICIO.md:63` documenta `--no-verify` como bypass consciente.

Propuestas priorizadas (detalle en `design.md`, **sin implementar en H6**):
- P1: CI autoritativo que re-ejecute `sdd:verify`/gates y la guardia de esquemas en PR; exigir `specs/_bypass.log` vacío o justificado en el rango del PR.
- P2: autoprotección de configuración SDD (paths/gates/hooks/readproof): cambios ahí disparan spec-required + hash del kit/recibo; faltante de `sdd.readproof.json` = fail-closed cuando hay señales.
- P3: reemplazar `SDD_SIZE_EXCEPTION` crudo por excepción con motivo firmado/registrado en `.sdd/receipt.json` y `specs/_bypass.log` (o eliminar el env y exigir split).
- P4: `check-receipt` valida hash de config/presupuesto en el recibo y que `core.hooksPath` apunte a `.cursor/githooks`; CI re-ejecuta igual.
- P5: guardia general post-gates en `verify-receipt` para cualquier archivo versionado modificado por gates (más allá de los dos schemas de H1), fallando el recibo si el worktree cambia respecto del snapshot inicial.

## Preguntas abiertas (máximo 3)

1. **H1 — nomenclatura/limpieza de BD efímeras:** ¿se acepta que cada test de migración cree y borre su propia BD con sufijo de sesión (`playnex_<slug>_<label>_u<suffix>_test`, drop en `finally`) y que las suites de Google flows también queden namespaced por worktree/sesión, o preferís dejar las bases Google flows con nombre fijo actual? (Recomendado: namespacing efímero + drop para todas las que invocan dbmate/bootstrap).
2. **H5 — alcance de subset:** ¿alcanza con versionar solo `sora-latin.woff2` (~25 KB, coherente con `subsets: ["latin"]` actual) o exigís paridad de glifos latin-ext incluyendo `sora-latin-ext.woff2` (~12 KB extra, requiere resolver `unicode-range` con `next/font/local`, que no lo asigna por entrada)? (Recomendado: solo latin; documentar deuda si algún día se necesita latin-ext).
3. **H6 — prioridad de guardias:** ¿qué propuesta querés que entre en un próximo ciclo (CI remoto, autoprotección de config SDD, excepción de tamaño registrada)? En HOUSEKEEPING-2 solo queda documentado, sin código.

## Paths en scope (resumen para spec)

Los globs concretos viven en `spec.md` (`## Paths en scope`). Este explore enumera el inventario completo leído: `scripts/dbmate.mjs`, `scripts/pg-test-harness.mjs`, `scripts/pg-test-bootstrap.mjs`, `scripts/pg-test-db.mjs`, `scripts/verify-migrations.mjs`, `scripts/audit-env.mjs`, `scripts/run-cuenta-tests.mjs`, `scripts/run-catalogo-tests.mjs`, `tests/{cuenta,acceso,catalogo,checkout,antifraud}/migration-*.test.ts`, `tests/acceso/google-migration-0021.test.ts`, `tests/acceso/session.integration.test.ts`, `tests/support/google-test-db.ts`, `tests/vemper/load-resilience.test.ts`, `.cursor/scripts/sdd/verify-receipt.mjs`, `.cursor/scripts/sdd/receipt.test.mjs`, `src/app/layout.tsx`, `docs/ops/env-produccion.md`, `.cursor/sdd.receipt.json`, `package.json`.
