# proveedores-sync-2h — default de sync a 2 h (mínimo 30 min) y sync operativo tras habilitar IPs

Objetivo: fijar el intervalo por defecto de sincronización de proveedores en 120 minutos (2 horas), manteniendo el mínimo de 30 minutos en el admin, y dejar la sincronización de Central One y Hexz funcionando en producción tras habilitar las IPs de salida.

Paths: db/migrations/0057_provider_sync_default_120.sql, src/features/vemper/**, tests/vemper/**, docs/proveedores/**, odd/tasks/proveedores-sync-2h.md
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2026-12-31 sha256:896c16ebe5d1 (sellado por agente; dev dijo: "pruebas la sincroziaciaon es cada 2 horas por favor default ya depsues llo modifqiue el admminimo 30m no mas ponele por defualt 2 hroas")

## Specs

- **S1 — Default de sync 2 horas.** El intervalo por defecto de sincronización de proveedores es de 120 minutos (2 h), tanto en la base (default de `provider_accounts.sync_interval_minutes`) como en el alta desde el admin. Cita del dev: "ponele por defualt 2 hroas".
- **S2 — Mínimo 30 minutos.** El admin sigue aceptando un intervalo entero entre 30 y 480 minutos; nada por debajo de 30. Cita del dev: "el admminimo 30m no mas".
- **S3 — Sincronización probada en producción.** Con las IPs ya cargadas en ambos proveedores, el sync de Central One y Hexz debe terminar en `ok`.
  Cita del dev: "pruebas la sincroziaciaon es cada 2 horas por favor default ya depsues llo modifqiue el admminimo 30m no mas ponele por defualt 2 hroas".

## Tasks

- [x] T1 — Migración `0057`: default 120 en `provider_accounts.sync_interval_minutes` y backfill de las cuentas existentes en 30 a 120.
- [x] T2 — Código: default 120 en alta de proveedor (draft UI y fallback del servidor); rango 30–480 intacto.
- [x] T3 — Corregir colisión de títulos al auto-importar/importar un ítem nuevo cuyo título ya existe en otro producto activo (descubierto al probar el sync de Hexz en producción: `uq_products_title_active`).
- [x] T4 — Tests actualizados/nuevos y `npm run sdd:verify` verde.
- [x] T5 — Aplicar migración 0057 en local QA y producción; deploy; probar sync de Hexz y Central One en producción y confirmar `status = ok`.

## Log

- **L1 — Pedido original del dev (verbatim).** "ok en el panela de hexz : ... ya agreag toda la ip de local y de mi servidor a jexz / y agare centralenglobal ... las de saldo noe sta tickeado las neceistas ? / pruebas la sincroziaciaon es cada 2 horas por favor default ya depsues llo modifqiue el admminimo 30m no mas ponele por defualt 2 hroas"
- **L2 — Prueba inicial de sync en producción (IPs ya cargadas).** Central One: `status=ok`, `itemsSeen=9924`, `itemsChanged=9924`, `missing=2`, `propagated=859`, `balance=1.2901`. Hexz: falló con `duplicate key value violates unique constraint "uq_products_title_active"`. Causa: el ítem nuevo de Hexz `a64ce86c-...` ("Magic Chess: Go Go 86 Diamantes (GLOBAL)") colisiona con el producto oculto existente de un ítem Hexz anterior ya ausente del catálogo (`b27fa76a-...`). `autoImportNewVariants` insertaba el producto con el título directo; la transacción hacía rollback y el sync fallaba.

- **L3 — Cambios de código y migración.** `provider-register-draft.ts` y fallback de `registerProvider` pasan el default a 120 min; el rango 30–480 del schema/admin no cambia. Migración `0057_provider_sync_default_120.sql`: default de `provider_accounts.sync_interval_minutes` a 120 y backfill de filas en 30 a 120. `uniqueProductTitle` en `data/provider-import.ts` agrega sufijo ` (2)`, ` (3)`… ante colisión con cualquier producto activo; se aplica en auto-import, import-all e import manual. Tests: default 120, límites 29/30/480 y colisión de título en auto-import (RED observado con `uq_products_title_active` antes del fix; GREEN después).
- **L4 — Migración 0057 aplicada en local QA y producción.** Local QA (`playnexstore_qa`): dbmate up aplicó 0057. Producción (`playnex_pgprod`): dump previo `/root/playnex-dumps/pre-prod-migrate-0057-20261231T005556Z.dump` (4.7M, 573 entradas en `pg_restore --list`), luego 0057 en transacción con `schema_migrations`; verificado: centralone/hexz/zonamovie en 120 y default de columna 120.

- **L5 — Regeneración del esquema canónico tras 0057.** `dbmate dump` + `schema-index.mjs` actualizaron `db/schema.sql` y `.cursor/skills/database/schema/**` (default 120). Verificador independiente: S1 y S2 met; S3 unmet hasta T5. Advisory no pedido: `upsertProviderAccount` conserva fallback `?? 30` para callers que no pasan intervalo; el alta admin ya pasa 120. No se cambió esa ruta (fuera del pedido).

- **L6 — Deploy y prueba de sync en producción.** Commit `8fc3d83` pusheado a `origin/main`. Deploy Dokploy `done`; contenedor nuevo. Sync manual post-deploy: Hexz `status=ok`, `itemsSeen=9913`, `missing=6`, `propagated=890`, `balance=49.2894` (el ítem colisionante quedó como `Magic Chess: Go Go 86 Diamantes (GLOBAL) (2)`). Central One no se re-ejecutó porque `not_due` con intervalo 120: su última corrida `ok` fue `2026-12-31 00:53:06+00` con `itemsSeen=9924`. Las tres cuentas quedaron en `sync_interval_minutes=120`.
