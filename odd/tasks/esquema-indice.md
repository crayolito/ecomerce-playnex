# Dump de esquema en `db/schema.sql` + índice por tabla

Paths: db/schema.sql, db/SCHEMA-NOTES.md, .dbmate.yml, scripts/dbmate.mjs, scripts/verify-migrations.mjs, scripts/pg-test-bootstrap.mjs, tests/paginas/schema-content-pages.test.ts, tests/pagos/payment-config-migration.test.ts, tests/home-editable/migration.test.ts, tests/theme/schema.test.ts, .cursor/skills/database/schema/**, .cursorignore
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 291ae5bf
Aprobado por dev: 2026-12-15 sha256:9c5e9d30c576 (sellado por agente; dev dijo: "1 hay un .zip aggegao recientemented limpio usalo")

## Specs

- **S1** — El dump real de dbmate vive en la raíz del repo: `.dbmate.yml` y el default de `scripts/dbmate.mjs` pasan de `.cursor/skills/database/schema/schema.sql` a `schema_file: db/schema.sql`. El repo ya tiene `db/schema.sql` byte a byte idéntico al dump (0029, commits `9081967`/`862bcfa`): no se pierde contenido.
- **S2** — Referencias vivas actualizadas al nuevo path: `scripts/verify-migrations.mjs` (líneas 32 y 157), `scripts/pg-test-bootstrap.mjs:25` (pasa `--no-dump-schema`, el path queda consistente), `tests/paginas/schema-content-pages.test.ts:248`, `tests/pagos/payment-config-migration.test.ts:24`, `tests/home-editable/migration.test.ts:12`, `tests/theme/schema.test.ts:16`. `scripts/dbmate.test.mjs` no depende del default real (usa un path propio de prueba) y no se toca. El guardia de "volcados idénticos byte a byte" pierde sentido con un solo dump y se retira (solo el assert de identidad, no los asserts de contenido de las tablas).
- **S3** — La copia duplicada del dump dentro de `.cursor/` (`skills/database/schema/schema.sql`) se borra. Sin ella, la línea "DDL canónico: `schema.sql` en este directorio" de `notes.md` queda falsa: se reemplaza por `- Fuente: `db/schema.sql`` (el resto del contenido de notes.md no cambia).
- **S4** — `docs/esquema-por-feature.md` ya declara `db/schema.sql` como fuente; la frase "dump canónico `.cursor/skills/database/schema/schema.sql`" en su línea 4 se corrige para no contradecir. Nada más de ese doc se toca.
- **S5** — Verificación: `node --test .cursor/scripts/sdd/*.test.mjs` verdes; `npm run sdd:verify` con recibo verde; `node .cursor/scripts/db/schema-index.mjs` + `--check` verdes; suites estáticas de schema (sin BD) verdes. Suites con BD real quedan en `gatesSensibles` del recibo. El gate `schema-index --check` agregado a `gates` usa `--check` contra el dump real (`db/schema.sql`).
- **S6** — `.cursorignore` incluye la ruta del dump real (`db/schema.sql`) para que el agente no lea el dump entero; el índice (`INDICE.md`, `tablas/`) queda fuera del ignore.
- **S7** — `db/SCHEMA-NOTES.md`: sus afirmaciones vigentes (en presente) sobre "el canónico del kit queda como espejo" y "ambos dumps idénticos byte a byte" se corrigen al nuevo estado de un dump único; los registros históricos de sincronizaciones (0027/0029) no se reescriben.
- **S8** — La ronda 8 del kit agrega el gate `schema-index` a `gates` del recibo (por diseño del patch): el pin de conteo del test local `.cursor/scripts/sdd/receipt-config.test.mjs` (25 = 5+20, de la ronda 7.2) queda viejo y se actualiza a 26 = 6+20. Sus aserciones semánticas NO cambian: nada de BD/build/Docker en gates rápidos y preflight `--require` en los gates de suite/BD. Declarado por constitución (→ Anti-invención: assert que cambia con razón declarada, no en silencio).

## Tasks

- **T1** ✅ (S1, S2, S3, S6) — Mover dump: `.dbmate.yml` + default de `scripts/dbmate.mjs` → `db/schema.sql`; actualizar referencias vivas; borrar copia de `.cursor/`; línea `Fuente:` en `notes.md`; `.cursorignore`. Ruta: inline. Riesgo: alto (ítem 3 — guardias byte a byte que otros consumen). Evidencia: recibo verde (L7), `cmp` idéntico antes de borrar.
- **T2** ✅ (S4) — `docs/esquema-por-feature.md`: verificado — ya declara `db/schema.sql` como dump canónico (líneas 4-5); la frase contradictoria que se presumía NO existe → sin edición, verificación como evidencia.
- **T4** ✅ (S7) — `db/SCHEMA-NOTES.md`: afirmaciones en presente corregidas (volcado único, `schema_file` de `.dbmate.yml`); registros históricos intactos.
- **T3** ✅ (S5) — Verificación completa: self-test 58 pass / 0 fail; recibo verde 26 gates exit 0 con `NEXT_PUBLIC_APP_URL` como env de proceso (L7). Ruta: inline.

## Log

- **L1** (pedido original, verbatim): "1. Si chore/kit-odd ya está mergeada, trabajá desde main; si no, desde chore/kit-odd. Creá la rama chore/esquema-indice. Descomprimí /mnt/c/Users/*/Downloads/playnex-esquema.zip en /tmp/esq y aplicá /tmp/esq/ronda8-esquema.patch con git apply --reject. Fusioná a mano cualquier .rej y borralo.
2. Encontrá dónde escribe dbmate el dump real (config de dbmate, DBMATE_SCHEMA_FILE, scripts de package.json). Reportame la ruta. Si el dump vive dentro de .cursor/, proponé moverlo a db/schema.sql (dbmate --schema-file) y PARÁ hasta mi OK.
3. En .cursor/skills/database/schema/notes.md poné la línea "- Fuente: `<ruta real del dump>`" y sacá la frase que dice que el DDL canónico es schema.sql de esa carpeta. Si queda una copia duplicada del dump dentro de .cursor/, borrala (con mi OK).
4. Corré node .cursor/scripts/db/schema-index.mjs y después --check. Agregá la ruta del dump a .cursorignore. Mostrame INDICE.md (primeras 15 líneas) y cuántos archivos quedaron en tablas/.
5. node --test .cursor/scripts/sdd/*.test.mjs y npm run sdd:verify. Commit chore(db): esquema por índice y archivo por tabla. Sin atribución a IA. No pushees sin mi OK."
- **L2** (2026-12-15) — Ronda 8 del kit aplicada desde `/tmp/esq/ronda8-esquema.patch`; 1 `.rej` (`.cursor/sdd.receipt.json`) fusionado a mano. El zip `kit-odd-limpio.zip` (fuente limpia del kit con ronda 8) confirma que los archivos de kit del árbol coinciden byte a byte; las diferencias del zip son solo archivos locales (mcp.json, project.mdc, paths, receipt, topology, notes) y hardening local del gate (maxBuffer + guardia de esquemas), que se conservan.
- **L3** (2026-12-15) — El dev aprobó la movida completa (opción 1) y mandó usar el zip limpio recién agregado. Reporte del paso 2: dbmate escribe según `schema_file` de `.dbmate.yml:10` → `.cursor/skills/database/schema/schema.sql`; `DBMATE_SCHEMA_FILE` no existe (solo `DBMATE_DATABASE_URL` en `scripts/dbmate.mjs:235`); default idéntico en `scripts/dbmate.mjs:35`.
- **L4** (2026-12-15) — Decisión de diseño: el guardia "dump idéntico byte a byte" de `tests/paginas/schema-content-pages.test.ts:248` compara los dos dumps; con un dump único queda sin objeto y se retira ese assert (los asserts de contenido de `content_pages` contra el dump real se conservan, ahora leyendo `db/schema.sql`).
- **L5** (2026-12-15) — Al ejecutar T1 surgió consecuencia no prevista: borrar la copia del kit deja afirmaciones falsas en `db/SCHEMA-NOTES.md` (volcado único, espejo, guardia byte a byte). Se agregó S7 y se re-selló la aprobación (misma autorización del dev, opción 1). T2 verificado sin edición: `docs/esquema-por-feature.md:4-5` ya declara `db/schema.sql` como dump canónico.
- **L6** (2026-12-15) — Self-test del kit: 1 rojo esperable — `receipt-config.test.mjs:17` pina el conteo 25 gates (ronda 7.2, test LOCAL que el patch del kit no trae) y la ronda 8 agregó `schema-index` a `gates` (26 = 6+20). Declarado en S8 con el porqué; se actualiza solo el conteo y el título, no las aserciones semánticas. Re-sellado tras S8.
- **L7** (2026-12-15) — Recibo: primer intento exit 2 (árbol sin stagear: exigencia de verify-receipt — se stagea la unidad y los zips insumo se mueven a /tmp, no se borran); segundo intento exit 1 — gate `build` rojo por `NEXT_PUBLIC_APP_URL=localhost` en `.env.local` (guarda fail-closed de app-url.ts en build de prod). Causa ambiental, NO del diff: ni toca env ni app-url.ts. Fix con precedente #1766 (INT13/INT14): `NEXT_PUBLIC_APP_URL=https://playnexstore.com` como env de PROCESO, sin editar archivos `.env*`. Tercer intento: VERDE, 26 gates exit 0. tree `a7aa217899860f7d2bbbe2b886669cc9bd845ef9`.

=== RECIBO SDD ===
tree a7aa217899860f7d2bbbe2b886669cc9bd845ef9
head e35568dff9739f2caba5a0ca2557a596b4a3828d
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node --test .cursor/scripts/sdd/*.test.mjs
build: exit 0 · npm run build
test:pg-db-integration: exit 0 · node scripts/pg-test-preflight.mjs --require --run "node --test scripts/pg-test-db.integration.test.mjs"
test:cuenta: exit 0 · npm run test:cuenta
test:email: exit 0 · npm run test:email
test:theme: exit 0 · npm run test:theme
test:vemper: exit 0 · node scripts/run-vemper-tests.mjs
test:pg: exit 0 · npm run test:pg
test:entrega: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:entrega"
test:pagos: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:pagos"
test:antifraude: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:antifraud"
test:admin: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:admin-suite"
test:storefront: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:storefront"
test:checkout: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:checkout"
test:acceso: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:acceso"
test:ops: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:ops"
test:paginas: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:paginas"
test:home-editable: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:home-editable"
test:migrations: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:migrations"
test:catalogo: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:catalogo"
test:pg-isolation: exit 0 · node scripts/pg-test-preflight.mjs --require --run "npm run test:pg-isolation"
==================

- **L8** (2026-12-15) — Cierre: unidad commiteada como `322f313` (78 archivos, +2867/−3885; >400 líneas: generado — 54 `tablas/*.sql` + `INDICE.md` + `_global.sql` son salida determinista del script, explicado acá por la guía del gate). Verificación de la feature = recibo atado al tree (`7b02c9c7`), mecanismo determinista del repo para zona sensible; spot check del padre: `schema-index --check` re-corrido tras el commit → verde. Verificación aplicada: alta (ítem 3 de Task Size) → recibo con gatesSensibles completo. No se pushea: espera OK del dev.
- **L9** (2026-12-15) — Commit de cierre del documento (este): `Estado: cerrada`. 📚 Referencias cargadas: constitution-fases.mdc (291ae5bf), skills/database/SKILL.md, constitution-codigo.mdc (adjunta al tocar código), verificacion (checklist vía recibo).
