# ajustes-dic20 — ajustes de cuenta, dashboard admin, PDP y portada de proveedor

Objetivo: aplicar los ajustes pedidos por el dev el 2026-12-20 en tienda/cuenta y admin: quitar la flecha del enlace de retorno, unificar contenido digital en órdenes, etiquetar estados en el dashboard, agregar «Ver tienda» al admin, usar la imagen de la categoría como fondo del hero del producto y marcar la portada por defecto entre imágenes de proveedor. Branch: `feat/ajustes-dic20`. Delivery: `ask-on-risk`. Runner: `npm run typecheck`, `npm run lint`, `npm run test:storefront`, `npm run test:cuenta`, `npm run test:admin-suite`.

Paths: src/features/cuenta/**, src/app/(cuenta)/**, src/features/admin/components/admin-dashboard-view.tsx, src/features/admin/components/admin-sidebar.tsx, src/features/admin/components/admin-nav-icons.tsx, src/features/admin/components/admin-estado-badge.tsx, src/features/admin/components/admin-product-drawer.tsx, src/features/admin/data/catalog-admin-ops.ts, src/features/product-detail/**, data/product-detail.types.ts, src/lib/account/**, tests/storefront/**, tests/cuenta/**, tests/admin/product-dedicated-page.test.ts, tests/admin/product-editor-content.test.ts, tests/admin/admin-ux-shell.test.ts, odd/tasks/ajustes-dic20.md
Estado: abierta
Lectura: .cursor/rules/constitution-fases.mdc 932b5e9e
Aprobado por dev: 2026-12-20 sha256:8be7b90c2287 (sellado por agente; dev dijo: "dale avanz y create sub agenate necesiaro sin riesgo en el procesop para temianr rapido")

## Specs

- **S1 — Quitar la flecha `←` del enlace «Volver a la tienda» de `/cuenta`.** Pedido literal: «1. Si borra ese caracter visual no se queiren verlo». El enlace del sidebar/drawer de `/cuenta` conserva el href `/` y el texto `Volver a la tienda`, sin el carácter `←`. Se actualiza el assert que exigía el carácter en `tests/storefront/fase1-ui-group4.test.ts` porque S1 prohíbe ese carácter visible; no se relaja ninguna otra aserción.
- **S2 — Unificar contenido digital entregado dentro de `/cuenta/ordenes` y retirar `/cuenta/giftcards`.** Pedido literal: «2 si» a «Eliminar `/cuenta/giftcards` y pasar todo (revelar códigos/cuentas) a `/cuenta/ordenes` con filtros». `/cuenta/ordenes` lista las órdenes con filtros por estado (`?estado=todas|pendiente|pagada|completada|otra`), muestra el bloque de entregas digitales con revelado por ítem (mismo endpoint `POST /api/account/deliveries/:id/content`) y la navegación de `/cuenta` ya no muestra el ítem `Gift Cards`. `/cuenta/giftcards` redirige a `/cuenta/ordenes`; «Ver contenido» de una orden lleva a `/cuenta/ordenes?vista=entregas`. Se conserva la autorización por sesión y la allowlist de los DTO existentes.
- **S3 — Estados legibles en el dashboard admin.** Pedido literal: «5. arreglalo» sobre «`pending_payment` 1» en «Pedidos por estado». La tarjeta usa las etiquetas en español de `ORDER_STATUS_LABEL` (`Pendiente de pago`, `Pagado`, `En preparación`, `Completado`, `Expirado`, `Cancelado`) en lugar del identificador crudo de BD; un estado desconocido cae a su texto original sin romper.
- **S4 — Acceso «Ver tienda» en el panel admin.** Pedido literal: «6. Botón “Ver tienda” en el panel admin». El sidebar admin y el menú de usuario/topbar exponen un enlace visible `Ver tienda` hacia `/` (destino público real), sin tocar `/cuenta` ni la autorización del panel.
- **S5 — Fondo con la imagen de la categoría en el hero del producto.** Pedido literal: «atras de esto debe a ver una portada esa portad es de la caegoeri todo bonito atras». La consulta del PDP trae `categories.image_url`; `Product` expone `categoryImageSrc`. `ProductHero` pinta esa imagen como fondo decorativo del header (`aria-hidden`, `object-cover`, con velo para contraste) cuando existe, manteniendo encima la portada y el contenido actuales; si el producto no tiene categoría o la categoría no tiene imagen, el fondo queda como hoy.
- **S6 — Indicar la portada por defecto entre imágenes de proveedor.** Pedido literal: «en imagens del proveedor en editar el producto no me indinca cuale sta por default eso invoclucara a todos lo rpduco ya se creado por el admini o de proveedro». `listProductProviderImages` calcula `isEffectiveCover` cuando el producto no tiene ninguna `product_images.is_cover = true`: la primera imagen de proveedor según el mismo orden que usa la tienda es la efectiva; si hay portada explícita (propia o de proveedor), solo esa es `isCover`. La UI muestra «Portada actual» para la explícita y «Portada por defecto» para la efectiva, y permite elegirla como portada con la acción existente. No se modifica el esquema ni se escribe en productos existentes.
- **S7 — Riesgo y verificación.** `Risk: items 2 and 3` (autorización/sesión de cuenta y contratos de DTO/endpoints de cuenta/admin). Se corren tests focales y typecheck/lint; sin migraciones ni cambios de datos.

## Tasks

- [x] T1 — S1, S3, S4 — inline — Quitar `←`, etiquetar estados del dashboard y agregar «Ver tienda» en admin. Risk: item 3 (UI compartida del admin). Evidencia: `cuenta-shell.tsx`, `admin-dashboard-view.tsx`, `admin-estado-badge.tsx`, `admin-sidebar.tsx`, `admin-nav-icons.tsx`; `test:storefront` y `test:cuenta` verdes.
- [x] T2 — S2 — inline — Unificar entregas digitales en `/cuenta/ordenes` con filtros y redirigir `/cuenta/giftcards`. Risk: items 2 and 3 (sesión y contrato de cuenta). Evidencia: `ordenes/page.tsx`, `giftcards/page.tsx`, `order-actions.ts`, `account-orders.ts`; `test:cuenta` 102/102 y `test:storefront` 201 pass.
- [x] T3 — S5, S6 — inline/delegado — Fondo de categoría en PDP y portada efectiva en imágenes de proveedor. Risk: item 3 (DTO de producto/admin). Evidencia: `product-hero.tsx`, `product-queries.ts`, `product-detail.types.ts`, `catalog-admin-ops.ts` (`isEffectiveCover` alineado al orden real de la tienda), `admin-product-drawer.tsx`, `admin-product-draft.ts`; tests focales de admin 50/50 y PDP verde.

## Log

- **L1 — Original request:** «dale avanz y create sub agenate necesiaro sin riesgo en el procesop para temianr rapido». Pedidos previos que autorizan los alcances: S1 «Si borra ese caracter visual no se queiren verlo»; S2 «2 si» a unificar giftcards en órdenes con filtros; S3 «5. arreglalo» sobre `pending_payment`; S4 «6. es lo mismo ... si el adminitnr quier ir a ver al tiend»; S5 «atras de esto debe a ver una portada esa portad es de la caegoeri todo bonito atras»; S6 «en imagens del proveedor en editar el producto no me indinca cuale sta por default».
- **L2 — Verificación (2026-12-20):** `npm run typecheck` OK; `npm run lint` 0 errores (36 warnings preexistentes); `npm run test:storefront` 201 pass / 6 skip; `npm run test:cuenta` 102 pass; `npm run test:checkout` 186 pass; tests focales admin 50/50. `test:admin-suite` queda con la falla ajena `tests/admin/stock-inventory.test.ts:214` (el seed no aparece en `LIMIT 100` por acumulación de la BD de test; archivo no tocado). Ajuste del subagente: `listProductProviderImages` calcula la portada efectiva sobre la primera imagen real del producto (`is_cover DESC, position, created_at, id`), igual que la tienda.

=== RECIBO SDD ===
tree 36d24e623c7d43b821087fd9acf7264270aefafd
head 99b69a5b1fab09da3cdc4bef8b2895fdeb5ddd13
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
