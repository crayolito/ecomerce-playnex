# antifraude-pagina-propia-y-miniaturas — miniaturas fuera, portada horizontal y antifraude en página propia estilo Shopify

Paths: src/features/admin/**, src/app/(admin)/admin/configuracion/**, tests/admin/**
Estado: cerrada
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-22 sha256:89d80d5631d0 (sellado por agente; dev dijo: "ok")

## Specs

### S1 — Quitar las miniaturas del listado

Pedido textual: «esas miniaturas no las queire eliminalas» (señalado sobre `<img class="h-10 w-10 rounded-lg bg-bg object-cover">` dentro de una tabla `min-w-[720px]`).

- El elemento señalado es la miniatura de la columna **Imagen** de la tabla de **categorías** (`admin-categories-view.tsx:323`, tabla en `:285`). La tabla de productos (`admin-product-table.tsx`) ya vive sin miniaturas («Sin miniaturas ni precio/proveedor» en su comentario).
- Se elimina la **columna Imagen completa** (encabezado + celda con `<img>` + placeholder «—»): sin miniaturas, la columna queda vacía y no tiene sentido.
- Alcance solo listado admin: las imágenes de categoría siguen existiendo como dato y en el editor de categorías; no se toca storefront.

### S2 — Quitar las dos miniaturas de categoría del editor de producto

Pedido textual: «eliminalas» (señalado sobre `cursor-el-2` y `cursor-el-3` del formulario de producto).

- (a) Chip de categoría asignada: `<Image class="h-6 w-6 shrink-0 rounded-full bg-bg object-cover">` (`admin-product-drawer.tsx:1091`).
- (b) Opción del fieldset «Categoría de portada»: `<Image class="h-10 w-10 shrink-0 rounded-md bg-bg object-cover">` (`admin-product-drawer.tsx:1169`) y su placeholder «Sin img.».
- Quedan el radio + el nombre de la categoría; el editor sin ninguna miniatura.

### S3 — Vista previa de portada horizontal

Pedido textual: «esta imagne debe ser mas largo el horizontao que el algo es una de prota asi que se vea bien por favor» (señalado sobre `data-testid="admin-product-cover-preview"`, `aspect-[4/5]`, `admin-product-drawer.tsx:1189`).

- La preview de portada pasa a horizontal: `aspect-video` (16:9), patrón que el proyecto ya usa para previews horizontales (`admin-home-image-field.tsx:240`). `width`/`height` del `<Image>` acordes (224×126); la columna se ensancha un paso de la escala existente (`max-w-56` → `max-w-64`, grid `14rem` → `16rem`) para que se vea bien.
- No toca el PDP ni la imagen propia del producto (esas mantienen su proporción actual).

### S4 — Antifraude en página propia, estilo Shopify

Pedido textual: «toda la parte de frause nove ? queire un acaprt unica para eso en el admininitnra no dentor de confiuai y dejeron acutal est bien le gust pero detalle explcai pero esta feo dijeron que lo qquiere bonito como shopify puedes hacer eso ? … recalco todo el tema de NANTIFRAUDE».

- Página propia **`/admin/configuracion/antifraude`** (fuera de `/admin/configuracion`), con ítem de sidebar «Configuración de antifraude» siguiendo el patrón exacto de «Configuración de pagos» (`admin-sidebar.tsx` + `admin-ux-shell.test.ts`).
- Se conserva TODO el contenido que al dev le gusta: los 25 campos con labels/ayudas (`fraud-settings-fields.ts` **sin cambios**), la explicación «Cómo funciona el motor», el ejemplo con valores por defecto y la alerta de motor desactivado.
- Rediseño de presentación estilo Shopify (superficie producto, conformidad elevada): encabezado de página con título + descripción, cada grupo como sección propia con jerarquía clara (título, descripción, grilla responsive de campos), y barra de guardado clara. Cero tokens nuevos; mismos componentes (`ConfigCard`/`ConfigGroup`/`ConfigField`, `ADMIN_*_CLASS`).
- En `/admin/configuracion` la card Antifraude se reemplaza por una card enlazadora hacia la página nueva (patrón de las cards «Correo transaccional» / «Operación»).
- El action, la validación y el contrato NO cambian: mismo `updateFraudSettingsAction`, mismos CHECK del servidor, mismo rate limit.

### Tests existentes que cambian (declarado antes de tocar)

- `tests/admin/fraud-settings-ui.test.ts` (S10) lee la fuente de `admin-config-view.tsx` y aserta ahí el formulario y «Guardar antifraude». El formulario se muda de archivo: las aserciones de **ubicación** se actualizan a la página nueva. No se relaja ninguna aserción de contenido (los 25 campos con nombre y ayuda siguen exigidos).
- Se agregan aserciones: ítem de sidebar con `href: "/admin/configuracion/antifraude"` + icono del set; card enlazadora en la vista de configuración; `aspect-video` en `admin-product-cover-preview`; ausencia de miniaturas (S1/S2).

## Tasks

- [x] T1 · S1: quitar la columna Imagen (miniatura) del listado de categorías admin. RED → GREEN.
- [x] T2 · S2: quitar las dos miniaturas de categoría del editor de producto (chips y opciones de portada). RED → GREEN.
- [x] T3 · S3: preview de portada horizontal (`aspect-video`, dimensiones y columna acordes). RED → GREEN.
- [x] T4 · S4: página `/admin/configuracion/antifraude` + vista antifraude rediseñada + sidebar + card enlazadora en configuración; actualizar `fraud-settings-ui.test.ts` y sumar las aserciones nuevas. RED → GREEN.
- [x] T5 · Verificación final con `npm run sdd:verify` en la BD aislada de sesión, recibo registrado y commit.

## Log

- L1 — Pedido original (verbatim): «[DOM tabla] esas miniaturas no las queire eliminalas … [DOM portada] esta imagne debe ser mas largo el horizontao que el algo es una de prota asi que se vea bien por favor … los productos adema toda la parte de frause nove ? queire un acaprt unica para eso en el admininitnra no dentor de confiuai y dejeron acutal est bien le gust pero detalle explcai pero esta feo dijeron que lo qquiere bonito como shopify puedes hacer eso ? quedo claro duda s? recalco todo el tema de NANTIFRAUDE»
- L2 — Doc creado. Interpretaciones declaradas en Specs: S1 = columna Imagen de la tabla de categorías (la señalada); S4 = página propia siguiendo el patrón de `/admin/configuracion/pagos`. Pendiente OK del dev para sellar y codear.
- L3 — Dev aprobó ("ok"), gate selló `Aprobado por dev` (sha256:89d80d5631d0). Exploración de tests encontró una aserción adicional afectada que no estaba en la lista: `tests/admin/product-admin-s1-s2-ui.test.ts:67` codifica el `aspect-[4/5]` de la preview (spec de la feature anterior S1/S2). Se actualiza a `aspect-video` porque S3 de ESTE doc lo cambia explícitamente a pedido del dev; no se relaja nada más de ese test.
- L4 — Implementadas T1–T4 test-first: RED observado (5 fallas esperadas), luego GREEN. Durante GREEN otros 2 tests vecinos codificaban el comportamiento viejo (`product-cover-import.test.ts` y `product-drawer-editor-ui.test.ts`: chips con `category.imageUrl` y `aspect-[4/5]`): se actualizaron por S2/S3, sin relajar nada. El rediseño antifraude usa `ConfigGroup` como sección independiente con la superficie existente (evita cards anidadas). Typecheck cazó restos de la mudanza (setText/setBool huérfanos, import faltante): corregidos y re-verde. 65 tests UI verdes + typecheck/lint/arch verdes + rutas en vivo respondiendo con authz esperada.
- L5 — Primer recibo de la feature: build y todas las gates salvo `test:admin` pasaron; el fallo de `stock-inventory.test.ts` se debió al fixture persistente de `playnex_int14_test` (511 variantes propias, selector limitado a 500), no a esta feature. Sin borrar ni cambiar datos, la suite admin pasó 435/435 en la BD canónica `playnex_test` (174 variantes). El kit se separó y quedó commiteado como `f28202d`; grants de 0046 aplicados idempotentemente en `playnex_int14_test`. Recibo final de esta feature pendiente.
- L6 — Recibo final completo en `playnex_antifraude_test`; build con `NEXT_PUBLIC_APP_URL=https://playnexstore.com` temporal (sin cambiar `.env.local`). Commit de la feature: `de99f06`.

=== RECIBO SDD ===
tree 4fa09326fbafeaccf36aac015d7a5d11c2db1a41
head f28202d3944c403936c2314555839ed1cb018bcc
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
==================

Risk: none — UI admin interna; sin cambios de contrato, BD, auth ni pagos; los tests que fijan ubicación se actualizan siguiendo el cambio (declarado arriba).
