# esquema-indice-paths

Documento ODD retroactivo para los 4 paths ya modificados en `chore/esquema-indice` (commit `322f313`). Branch: `chore/esquema-indice` · Runner: `npm run sdd:verify` / `node --test`.

Paths: .dbmate.yml, scripts/dbmate.mjs, scripts/pg-test-bootstrap.mjs, scripts/verify-migrations.mjs
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 291ae5bf
Aprobado por dev: 2026-12-15 sha256:ebc24bac0dbe (sellado por agente; dev dijo: "autorizo abrir y aprobar un documento ODD retroactivo que cubra solo los 4 paths ya modificados de esquema-indice (.dbmate.yml, scripts/dbmate.mjs, scripts/pg-test-bootstrap.mjs, scripts/verify-migrations.mjs); NO autorizo aprobar limpieza-esquema")

## Specs

- **S1** — `.dbmate.yml` cambia `schema_file` de `.cursor/skills/database/schema/schema.sql` a `db/schema.sql` (commit `322f313`).
- **S2** — El default `schema_file` de `scripts/dbmate.mjs` (`loadConfig`) cambia de `.cursor/skills/database/schema/schema.sql` a `db/schema.sql`; el resto de la política de destino y lectura de config no cambia.
- **S3** — `scripts/pg-test-bootstrap.mjs` actualiza `SCHEMA_FILE` a `db/schema.sql`; sigue pasando `--schema-file` + `--no-dump-schema` en `dbmate up`, sin cambio de comportamiento del bootstrap.
- **S4** — `scripts/verify-migrations.mjs` actualiza `schemaPath` (comparación baseline vs dump) y `schemaFile` de `runDbmate` (caso SQL roto) a `db/schema.sql`; la lógica de las migraciones y los asserts existentes no cambian.
- **S5** — Verificación: `npm run sdd:verify` con gates sensibles (se esperan 26/26) usando la BD de test `playnex_test` del contenedor `playnex-pg-test` (127.0.0.1:5433); self-test del kit y `schema-index --check` verdes; commit del documento sin trailers de IA; push de `chore/esquema-indice` a origin con el mismo nombre, sin force, con el documento abierto y aprobado.

## Tasks

- **T1** ✅ (S1–S5) — Verificación completa: `npm run sdd:verify` verde 6/6 gates (recibo final atado al tree `e3f1cd8bbb0ecfad1df24ef6e66efaac6048e070`, head `d27403ccae47c5ba7b431c9a85aca820847d36ac`, commit `2f73f49`; primera pasada sobre tree `d7d5161d68bc90651620ed6b185a2389a790a16e` antes de completar Tasks y Log) + 20/20 `gatesSensibles` exit 0 con los comandos exactos de `.cursor/sdd.receipt.json` (`NEXT_PUBLIC_APP_URL=https://playnexstore.com` de proceso, precedente de `gate-unit-sin-bd.md` L4 y `esquema-indice.md` L7) → 26/26 verdes. BD de test `playnex_test` en contenedor `playnex-pg-test` (127.0.0.1:5433, ya levantado; no se tocó ningún contenedor). Nota: `sdd-gate sensible` dio 0 porque lo stageado es solo `odd/tasks/esquema-indice-paths.md` (ignorado por `sdd.paths.json`), así que el recibo cubre los 6 gates rápidos; los 20 sensibles se corrieron aparte con los mismos comandos del recibo. Ruta: inline.
- **T2** ✅ (S5) — Commit del documento `2f73f49` (`docs(odd): abrir documento retroactivo de paths de esquema-indice`) y push de `chore/esquema-indice` a origin (`* [new branch]`, sin force, pre-push verde con documento abierto/aprobado). Ruta: inline.
- **T3** ✅ — Cerrar el documento (`Estado: cerrada`) tras el merge y el push de `main` a `origin` (`88dced5`); cierre aplicado en este commit, sin tocar `## Specs`. Ruta: inline.

## Log

- **L1** (autorización del dev, verbatim, 2026-12-15): "autorizo abrir y aprobar un documento ODD retroactivo que cubra solo los 4 paths ya modificados de esquema-indice (.dbmate.yml, scripts/dbmate.mjs, scripts/pg-test-bootstrap.mjs, scripts/verify-migrations.mjs); NO autorizo aprobar limpieza-esquema"
- **L2** — Nota retroactiva: el cambio se hizo bajo `odd/tasks/esquema-indice.md` (cerrada); el pre-push exige un documento abierto.
- **L3** (2026-12-15) — Diff main..HEAD de los 4 paths: solo commit `322f313`; todos son cambios de ruta `.cursor/skills/database/schema/schema.sql` → `db/schema.sql`, sin cambio de comportamiento (`pg-test-bootstrap` conserva `--no-dump-schema`; `verify-migrations` conserva asserts y lógica). Verificación: `npm run sdd:verify` exit 0 (6 gates) + 20 gatesSensibles exit 0 (build 9938 ms, test:pg-db-integration 666 ms, test:cuenta 6656 ms, test:email 3083 ms, test:theme 4860 ms, test:vemper 22555 ms, test:pg 1285 ms, test:entrega 5824 ms, test:pagos 13798 ms, test:antifraude 5761 ms, test:admin 17647 ms, test:storefront 5159 ms, test:checkout 9080 ms, test:acceso 6172 ms, test:ops 16162 ms, test:paginas 18283 ms, test:home-editable 18569 ms, test:migrations 436 ms, test:catalogo 4257 ms, test:pg-isolation 2074 ms) → 26/26 verdes.

=== RECIBO SDD ===
tree e3f1cd8bbb0ecfad1df24ef6e66efaac6048e070
head d27403ccae47c5ba7b431c9a85aca820847d36ac
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node --test .cursor/scripts/sdd/*.test.mjs
==================
- **L4** (2026-12-15) — Corrección de evidencia: el bloque pegado arriba corresponde al recibo final que verificó el commit `2f73f49` (tree `e3f1cd8b…`); la primera pasada (tree `d7d5161d…`) fue previa a completar Tasks y Log y no llegó a commitearse. T3 queda pendiente hasta que el merge a `main` esté pusheado: cerrar antes haría que el pre-push rechace el rango `e35568d..M` por documento cerrado.
- **L5** (2026-12-15) — Cierre: `main` avanzada por fast-forward desde `integ/2026-12-15` (`106a384`) y publicada a `origin/main` (`e35568d..88dced5`) con el documento `odd/tasks/tema-sweep-publicacion.md` abierto y aprobado; este documento pasa a `Estado: cerrada` en commit de unidad propio, sin tocar `## Specs`.
📚 Referencias cargadas: constitution-fases.mdc (291ae5bf), database/SKILL.md, verificacion/SKILL.md, constitution-codigo.mdc.
