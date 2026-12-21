# producto-imagen-propia-y-portada — imagen propia del producto (admin + storefront) separada de la portada de categoría y vista previa vertical

Objetivo: cada producto creado por el admin tiene su propia imagen (subida a Cloudinary o importada desde URL https, con vista previa), visible en el admin y en el storefront (tarjetas y PDP), separada de la portada de categoría; la vista previa de portada del admin pasa a vertical 4:5. Branch: `feat/producto-imagen-propia-y-portada`. Delivery: `ask-on-risk`. Runner: `npm run typecheck`, `npm run lint`, `npm run test:admin-suite`, `npm run test:catalogo`, `npm run test:storefront`, `npm run test:unit`.

Paths: src/features/admin/**, src/features/category-listing/**, src/features/product-detail/**, src/features/shop-home/**, src/features/checkout/**, src/app/(admin)/admin/productos/**, tests/admin/**, tests/catalogo/**, tests/storefront/**, tests/checkout/**, odd/tasks/producto-imagen-propia-y-portada.md
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-21 sha256:e9d9b3a22850 (sellado por agente; dev dijo: "1. cada produco creado por el admin se debe subir la imagen del produco no la veo para nad ni a nivel admn ni a lo que era el comprador otra cosa arregal lo de la prota es una cosa la iimgen del produco es otra quedo claro ? dale acorreglolo por favo")

## Specs

- **S1 — Imagen propia del producto en el admin, separada de la portada.** Pedido literal: «cada produco creado por el admin se debe subir la imagen del produco no la veo para nad ni a nivel admn ni a lo que era el comprador otra cosa arregal lo de la prota es una cosa la iimgen del produco es otra quedo claro ? dale acorreglolo por favo». El editor de producto (drawer y página `/admin/productos/nuevo` y `/admin/productos/[id]`) muestra una sección «Imagen del producto» con vista previa vertical (`aspect-[4/5]`): subir archivo (JPG/PNG/WebP/AVIF, máx. 5 MB) con `signProductCoverUploadAction` + POST directo a Cloudinary (mismo contrato legado que Admin → Categorías), o importar URL https con `importProductCoverFromUrlAction` (vista previa de la URL y botón «Importar URL»). Al crear el producto, si hay un `public_id` subido pendiente (`pendingCoverPublicId`), se persiste con `setProductCoverAction({ productId, publicId })` después de `createProductAction`; al editar, el `public_id` pendiente se guarda con `setProductCoverAction` («Guardar imagen» o al enviar el formulario). No se borran imágenes previas (contrato existente de `setProductCover`). La sección «Categorías y portada» sigue eligiendo la categoría cuya `image_url` es la portada y se aclara que la portada es de la categoría, distinta de la imagen del producto. `ProductRowDTO` agrega `productImageSrc: string | null` (imagen propia = cover de `product_images` resuelta con `CLOUDINARY_CLOUD_NAME`; `null` si no hay imagen o falta la variable); `coverSrc` conserva su significado actual (portada de categoría con fallback a imagen propia). La miniatura de la tabla admin de productos usa `productImageSrc ?? coverSrc`. Las páginas server de producto pasan `cloudName` (`process.env.CLOUDINARY_CLOUD_NAME ?? null`) al editor para la vista previa del `public_id` pendiente. Las imágenes de proveedor (Vemper) siguen fuera de la UI.

- **S2 — Storefront: la imagen del producto es la propia y la portada de categoría es el fondo.** Pedido literal: «cada produco creado por el admin se debe subir la imagen del produco no la veo para nad ni a nivel admn ni a lo que era el comprador»; «es una cosa la portada, la imagen del producto es otra». `resolveProductCover` invierte su precedencia: primero la imagen propia del producto (`product_images`, cover `is_cover` resuelta con `buildCoverUrl` + `CLOUDINARY_CLOUD_NAME`); si el producto no tiene imagen propia utilizable, cae a la imagen de la categoría de portada (`categories.image_url` vía `PRODUCT_COVER_IMAGE_URL_SQL`); si ninguna existe, `COVER_PLACEHOLDER`. Esto aplica a tarjetas del catálogo, búsqueda, home/promos, hero, PDP (`imageSrc`), relacionados, repetición de compra y lecturas del admin. El fondo del PDP (`categoryImageSrc`), el tile de categoría del home y la regla de visibilidad no cambian. La portada de categoría (`cover_category_id`, `categories.image_url`) mantiene su selección y significado.

- **S3 — Vista previa de portada vertical 4:5.** Pedido literal: «perdon de largo es recatangil sera las prota el alrgo siemrpe seara mas que el anchho»; «esto esta rectanagual deberi verse bien para una protada». La vista previa de la portada de categoría en «Categorías y portada» y la vista previa de la imagen del producto usan `aspect-[4/5]` (vertical, alto > ancho), no `aspect-square`. Las URLs de picsum de las categorías locales de `playnexstore_qa` se actualizan a proporción vertical `1000x1250` (dato local, no se commitea).

- **S4 — Pruebas, regresión y riesgo.** Tests actualizados/nuevos: `tests/admin/product-drawer-editor-ui.test.ts` y `tests/admin/product-cover-import.test.ts` dejan de exigir «sin subida de portada» y afirman la sección «Imagen del producto», las actions de subida/URL/guardado y la vista previa vertical 4:5; `tests/catalogo/multicategoria-portada.test.ts` fija la nueva precedencia (imagen propia gana sobre la imagen de categoría; sin imagen propia cae a categoría; sin ambas a placeholder); `tests/catalogo/admin-catalogo-shopify.test.ts` / `tests/admin/catalog-products-list.test.ts` cubren `productImageSrc` en el DTO admin (null sin Cloudinary; URL con Cloudinary); se conservan los asserts existentes de `coverSrc`. `Risk: item 2` (UI de subida admin sobre actions existentes con authz y validación; sin cambios en el backend de subida), `Risk: item 3` (contrato compartido: nuevo campo del DTO admin y cambio de precedencia de `resolveProductCover` consumido por storefront y admin). Verificación independiente al cerrar.

## Tasks

- [x] T1 — S1 (DTO `productImageSrc` + `productRowFromCreatedData` + `cloudName` en páginas admin) y S2 (precedencia de `resolveProductCover`) con tests. Ruta: inline. Evidencia: RED en `tests/catalogo/multicategoria-portada.test.ts` (imagen propia vs categoría) y `tests/catalogo/admin-catalogo-shopify.test.ts` (`productImageSrc` undefined) → GREEN 19/19; `catalog-admin-ops.ts` (`productImageSrc`), `admin-product-draft.ts`, `cover-url.ts` (`resolveProductCover`), páginas `nuevo` y `[id]` con `cloudName`.
- [x] T2 — S1, S3 (UI del editor: sección «Imagen del producto» con subida/URL/guardado, preview vertical 4:5 de portada e imagen, miniatura de tabla admin) con tests UI. Ruta: inline. Evidencia: `admin-product-drawer.tsx` (sección «Imagen del producto», `aspect-[4/5]` en ambas previews, subida firmada/URL/`setProductCoverAction` en crear y editar), `admin-product-table.tsx` (`productImageSrc ?? coverSrc`, columna «Imagen»), tests `product-drawer-editor-ui.test.ts`, `product-cover-import.test.ts` y `admin-variant-fields-ui.test.ts` → 40/40.
- [x] T3 — S4 (integración: correr suites, `npm run sdd:verify`, actualizar `tests/catalogo/multicategoria-portada.test.ts` y tests UI del drawer, recibo SDD) y datos locales de picsum verticales. Ruta: inline. Evidencia: `NEXT_PUBLIC_APP_URL=https://playnexstore.com PLAYNEX_TEST_DB=playnex_prodimg_test npm run sdd:verify` → 27/27 gates verdes, recibo tree `c09e4fd65ce3`; commit `7862569`.

## Log

- L1 (2026-12-20): Pedido literal: «1. cada produco creado por el admin se debe subir la imagen del produco no la veo para nad ni a nivel admn ni a lo que era el comprador otra cosa arregal lo de la prota es una cosa la iimgen del produco es otra quedo claro ? dale acorreglolo por favo». Contexto previo del mismo chat: el dev aclaró «perdon de largo es recatangil sera las prota el alrgo siemrpe seara mas que el anchho a hroa mi duda es ok es la rptada donde esta la imagne del produco para que se peuda subir ?» y señaló la vista previa cuadrada como «esto esta rectanagual deberi verse bien para una protada». Se crea la rama `feat/producto-imagen-propia-y-portada` desde `main` al día.
- L2 (2026-12-20): T1 GREEN — `productImageSrc` en `ProductRowDTO` (cover propio en `product_images` resuelto con `CLOUDINARY_CLOUD_NAME`), `resolveProductCover` ahora prioriza la imagen propia y cae a la portada de categoría y luego a placeholder; `cloudName` viaja de las páginas server al editor. Tests: `multicategoria-portada.test.ts` (nueva precedencia) + `admin-catalogo-shopify.test.ts` (DTO con/sin Cloudinary) 19/19. Se declara el cambio de asserts de los tests S1 que exigían «sin subida de portada» en `product-drawer-editor-ui.test.ts` y `product-cover-import.test.ts` (la spec S4 lo autoriza); se ajusta `assert.doesNotMatch(DRAWER, /\bSubir\b|\bBajar\b/)` a botones sueltos porque el drawer ahora tiene «Subir imagen».
- L3 (2026-12-20): T2 GREEN — sección «Imagen del producto» en el editor (subida JPG/PNG/WebP/AVIF máx. 5 MB vía `signProductCoverUploadAction` + POST a Cloudinary, import URL https, «Guardar imagen» y persistencia al crear/editar), previews `aspect-[4/5]` para portada e imagen, miniatura admin con `productImageSrc ?? coverSrc` y columna «Imagen». UI verificada en navegador local (`/admin/productos/nuevo` renderiza «Imagen del producto» con preview vertical, URL e import; sin errores de compilación). Datos locales `playnexstore_qa`: 12 `categories.image_url` de picsum actualizadas de `1200/800` a `1000/1250` (vertical 4:5). Suites: admin 411/411, catálogo 133/133, storefront 215/215 (6 skipped), checkout 188/188; typecheck y eslint verdes.
- L4 (2026-12-20): T3 GREEN — verificación completa sobre BD de test limpia aislada `playnex_prodimg_test` (creada con `node scripts/pg-test-db.mjs ensure playnex_prodimg_test`, sin borrar datos de `playnex_test`, que arrastra páginas `acc-*` residuales de `content-actions.test.ts` — deuda ambiental preexistente reportada) y override público de build `NEXT_PUBLIC_APP_URL=https://playnexstore.com` (el `.env.local` local apunta a localhost y el guard de `next.config.ts` rechaza el build). 27/27 gates verdes; recibo atado al árbol `c09e4fd65ce3`. Se pasó la guía de 400 líneas (577 stageadas) porque el cambio es un contrato coherente (DTO + precedencia del resolver + editor + tabla + tests) que no conviene partir en commits que dejen el storefront o el admin a medias. Pendiente de decisión del dev: push/PR/merge a `main` (no se hizo).
- L5 (2026-12-20, cierre): commit de verificación `7862569`; `Estado: cerrada`. Recibo SDD:
```
=== RECIBO SDD ===
tree c09e4fd65ce35a5f05e0626125098fb1923c7c57
head f4f8018a3405e1dcbd32fd09db5a4ca8190e4d6a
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

- L6 (2026-12-21, merge a main): merge integrado en `main` con `git merge --no-ff --no-commit` (commit de merge `7cc8d09`); durante la verificación del merge el documento se mantuvo `Estado: abierta` para el gate de pre-commit y se volvió a `cerrada` en este commit docs-only. `npm run sdd:verify` completo en verde sobre el árbol del merge (BD de test aislada `playnex_merge1_test`, `NEXT_PUBLIC_APP_URL=https://playnexstore.com`).
