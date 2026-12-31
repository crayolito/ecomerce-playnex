# admin-tabla-home-rapido — publicar el home en un paso y operar ofertas/categorías desde la tabla

Objetivo: en `/admin/home` un solo **Publicar**; en `/admin/productos` meter/sacar ofertas del home, asignar categorías de la tienda y ver proveedor + todas las categorías en la misma fila. Branch: `feat/admin-tabla-home-rapido`. Entrega: commits de unidad en la rama. Runner: `npm run test:home-editable` + `npm run test:admin-suite` + `npm run test:catalogo`.

Paths: src/features/admin/**, src/app/(admin)/admin/home/**, src/app/(admin)/admin/productos/**, tests/home-editable/**, tests/admin/**, tests/catalogo/**, odd/tasks/admin-tabla-home-rapido.md
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 792e262d
Aprobado por dev: 2026-12-31 sha256:bb3d22c7c3a8 (sellado por agente; dev dijo: "go")

## Specs

Tamaño: grande (varios entregables; zona sensible `src/features/admin/**`). Riesgo: item 3 (cambia el contrato de publicar el home y agrega mutaciones admin de catálogo/home) e item 4 (la tabla y el editor pueden tocar el mismo home). Rollback: revertir la rama; no hay migración.

- **S1** — Pedido: «si publicas» / «quita esto mas simple directo publica nomas que ha nada de v18 o borrador». En `/admin/home` queda un único CTA primario **Publicar**. Se ocultan **Guardar borrador**, los badges de borrador/revisión/versión publicada (`Publicado v18`, `Borrador (revisión N)`) y el texto «versión actual del editor». **Publicar** guarda el contenido actual y lo publica en la tienda en el mismo gesto. Si no hay cambios respecto de lo ya publicado, el botón queda deshabilitado. El guard de cambios sin guardar se mantiene. Las actions internas de borrador pueden seguir existiendo; la UI del home no las expone.
- **S2** — Pedido: «oferta del home rapido». En la tabla de `/admin/productos` cada fila tiene un botón para meter o sacar ese producto de **Ofertas destacadas** del home, sin entrar a `/admin/home`. Tope: `HOME_LIMITS.maxPromoItems` (8). Si ya está el tope, el alta se rechaza con error visible. El cambio se publica en el home (la tienda lo refleja). No usa `products.is_featured`. Authz admin; sin sesión 401/`UNAUTHENTICATED`; no-admin 403/`FORBIDDEN`.
- **S3** — Pedido: «Asignar al producto las categorías de la tienda/home (Gift Cards, Recargas, etc.), varias a la vez». Desde la misma tabla se pueden elegir varias categorías del producto, sin entrar a Editar. El selector prioriza categorías **activas** de la tienda. Tras guardar, la fila muestra todas las categorías asignadas y `/admin/home` deja de decir «Sin categoría» cuando el producto tiene al menos una categoría activa. Reusa `updateProduct` / `categoryIds`.
- **S4** — Pedido: «en una misma fila proveedor y categoria» / «si fue creado por el admin». En la fila, junto a las categorías, se muestra el origen: **Admin** si `provider` es `null`; si no, el proveedor (`hexz`, `centralone`, `zonamovie` u el valor que ya trae el listado). No se inventan proveedores nuevos.
- **S5** — Seguridad: mutaciones nuevas o ampliadas validan input (zod), autorizan admin en servidor, allowlist de campos, queries parametrizadas, auditoría de mutación admin. Tests: sin sesión y rol no-admin no mutan; happy path + tope de 8 ofertas + producto inexistente.
- **S6** — Tests y UI: actualizar asserts que exigen «Guardar borrador» en el editor del home, con motivo = S1. Verificar en local `/admin/home`, `/admin/productos` y la home/catálogo de la tienda. `Risk: item 3 (contrato de publishHome y mutaciones admin nuevas) + item 4 (editor y tabla sobre el mismo home)`.

## Tasks

- [x] **T1** (S1, S6) — RED/GREEN: `/admin/home` publica en un paso; UI sin borrador/vN. Route: inline.
- [x] **T2** (S2, S5, S6) — RED/GREEN: botón de oferta del home en la tabla; tope 8; publica. Route: inline.
- [x] **T3** (S3, S4, S5, S6) — RED/GREEN: categorías múltiples + proveedor/Admin en la fila; home deja de mentir «Sin categoría» si hay categoría activa. Route: inline.
- [x] **T4** (S6) — Verificar local (admin + tienda) y suites focales. Route: inline.

## Log

- **L1** — Pedido original (2026-12-30): «Ok me acaba de decir el panel adm el home no funciona nada vas tene rque probar en local todo no se peude sbir nada no se refleja un monton de cosas … quita esot ma simpel directo publcia nomas que ha nada de v18 o borrador … crearon un produco le piseon en 3 cateogira lo quisi agrega a oferatr destacadas … en el home de adm oferat decar sin cateogri … en la talba de producots … quire sun boton directo que te diga hace click como destadao … para no estar en tran en editar si preio deastaco listao … quiere indeintin el prduco de quien es … en una misma fial provveod y categoria … si fue creao pro el adm»
- **L2** — Confirmación (2026-12-30): «1. si publicas 2. oferta del home rapido 3. va pdoer seleciaon las caeogira favoritas peus en el home tambine que este desde la tabla rapido 4, si»
- **L3** — Aclaración punto 3 (2026-12-30): eligió «Asignar al producto las categorías de la tienda/home (Gift Cards, Recargas, etc.), varias a la vez».
- **L4** — Zona sensible: `src/features/admin/**` exige este documento aprobado **antes** de codear. Espejo Engram: `odd/admin-tabla-home-rapido/tasks` (#1959).
- **L5** — T4 local (2026-12-31, `playnexstore_qa` en `127.0.0.1:5433`, sin deploy): `/admin/home` solo **Publicar**, sin borrador/vN; Publicar deshabilitado sin cambios. Con 8 ofertas fantasma (IDs Vemper borrados) el alta de Steam devolvió `HOME_PROMO_LIMIT: Ya hay 8 ofertas destacadas en el home`. Esos IDs impedían guardar (`DESTINATION_DELETED`); se quitaron y se publicó. Alta de Steam: admin home muestra título + `Gift Cards`; `/` muestra la oferta; baja la saca; `/catalogo` lista 9 productos. Fila Steam: `Gift Cards` + `Admin`; asignar Recargas mostró `Gift Cards, Recargas` y se revirtió. Filas ocultas: `centralone` / `hexz`. Suites: `test:home-editable` 118 pass; `test:admin-suite` 479 pass; `test:catalogo` 176 pass; typecheck exit 0.
- **L6** — Hallazgo T4: tras `HOME_INVALID`, **Publicar** quedaba trabado porque los errores de campo no se limpiaban al editar. Fix: `markEdited` limpia errores. Motivo S1.
- **L7** — Verificador independiente: S1–S5 met. Blocker B1: el toggle de la tabla pisaba un borrador no publicado (ítem 4). Fix: publicar solo el alta/baja sobre lo publicado y reaplicar esa membresía al borrador. Recheck B1/B2 met. `npm run sdd:verify` quedó en exit 2 hasta stagear la unidad. No se desplegó.
- **L8** — Recibo. Primer `npm run sdd:verify` con `.env.local` (`NEXT_PUBLIC_APP_URL=http://localhost:3000`) → exit 1 solo en `build` (guard de producción). Reintento como features previas, sin tocar `.env.local`: `env -u NODE_ENV -u DATABASE_URL -u CLOUDINARY_CLOUD_NAME NEXT_PUBLIC_APP_URL=https://playnexstore.com PLAYNEX_TEST_DB=playnex_admintabla_test npm run sdd:verify` → exit 0. Pegar este bloque cambia el árbol: el commit usa el recibo de la re-corrida. `Estado` queda abierta hasta el merge.

```
=== RECIBO SDD ===
tree 582abbade00adc553494b110c7fe7d5e8ec89312
head 8884fe2196fb7e6b96d452b62f3cdee7d499258f
schema-index: exit 0 · node .cursor/scripts/db/schema-index.mjs --check
typecheck: exit 0 · npm run typecheck
lint: exit 0 · npm run lint
arch: exit 0 · node .cursor/scripts/sdd/arch-guard.mjs src
unit: exit 0 · npm run test:unit
sdd-self-test: exit 0 · node .cursor/scripts/sdd/kit-self-test.mjs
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
escrito /root/proyectos/ecommerce/.sdd/receipt.json
==================
```

- **L9** — Commit de unidad `a7af7be` en `feat/admin-tabla-home-rapido`. Recibo del árbol commiteado: `tree c6ab2c7f7cd1f317490d65f36a60e066f8e6630a`, `head 8884fe2196fb7e6b96d452b62f3cdee7d499258f`, 26/26 gates exit 0. 907 líneas stageadas > guía de 400: no se partió porque Publicar, el botón de ofertas, categorías/origen en la fila y sus tests son un solo flujo admin pedido junto. Sin push, PR, merge ni deploy.
- **L10** — Cierre por merge verificado a `main` (2026-12-31): el dev eligió mergear esta feature antes de arrancar la feature nueva `ajustes-admin-tabla-chat-marca`. Se marca `Estado: cerrada` y se actualiza el espejo Engram.
