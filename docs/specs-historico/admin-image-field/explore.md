# Explore — admin-image-field (ImageField compartido)

> Feature: campo de imagen único y amigable para todo el admin (subir a Cloudinary o URL HTTPS externa, con vista previa antes de guardar).
> Base: `spec/admin-image-field` desde `origin/main` `90a009e7da37e24edd661c4494bbd4977b317fba`.
> Alcance de este ciclo: **solo `specs/**`**. No se toca `src/**` ni `tests/**`; la adopción por pantalla se lista como plan y enmiendas a specs selladas, sin editarlas.

## Propiedades del cambio

- **Qué se construye:** componente cliente compartido `ImageField` en `src/components/admin/image-field/` (estados vacío / cargando / error / reemplazar / quitar; campo `alt`; accesible por teclado; mobile-first) con dos modos: `upload-or-url` y `cloudinary-only` (para QR de pago y cualquier destino sensible).
- **Por qué:** hoy cada pantalla resuelve imagen distinto (o no la resuelve): productos pide `public_id` a mano sin upload ni quitar, categorías tiene `image_public_id` en backend pero no en UI, home/páginas/pagos tienen specs que definen UIs propias, y el storefront usa `next/image` con `unoptimized` en 11/13 usos. Un campo único evita drift de validación, duplica malas prácticas y deja el flujo seguro listo para reutilizar.
- **Seguridad:** URL externa solo `https`, longitud acotada, sin `data:`/`javascript:`/userinfo, sin hosts locales ni IPs privadas literales (RFC 1918 / loopback / link-local / metadatos `169.254.169.254`), sin descarga server-side (anti-SSRF); vista previa en el navegador con `referrerPolicy="no-referrer"`; subida directa a Cloudinary con firma del firmador existente `src/lib/cloudinary/sign-upload.ts` (HMAC en servidor; sin `apiSecret` en cliente) + validación cliente y revalidación servidor; progreso y cancelación con `XMLHttpRequest.abort()`.
- **Riesgo:** MEDIO-ALTO en seguridad (SSRF/XSS/upload/terceros) y contrato compartido; BAJO en runtime (componente nuevo, sin consumidores en este apply). Mitigación: validadores puros isomorfos reutilizables por server actions, tests de tabla/seguridad, sin tocar consumidores ni datos.
- **Runtime:** Next.js 16.4.6 App Router, self-hosted (`output: "standalone"`). El componente es cliente puro; no necesita Route Handler ni server action propia. La firma la aporta cada host vía prop `signUpload` (su action admin con `runAdminMutation` + authz/rate limit/audit + `signCloudinaryUpload`). Sin migración de datos ni cambios de esquema en esta feature.
- **Estado actual del repo:** `origin/main` ya tiene `src/lib/cloudinary/sign-upload.ts` (`1d0d284` / `2dca7cc`) y `tests/paginas/sign-upload.test.ts`; su allowlist de carpetas es `content|home` (`sign-upload.ts:12,30`). `HtmlEditor`, `content-image.ts` y `/admin/paginas` (G4/G5 de `paginas-html`) están aplicados en el worktree `../playnex-apply-paginas` (`feat/paginas-html`), **no mergeados** a `origin/main`. Las pantallas `/admin/home` y la sección Pagos/QR de `/admin/configuracion` tampoco existen aún en `origin/main` (specs selladas pendientes de apply).

## Memoria previa consultada

- `mem_context` (proyecto `playnexstore`, 2026-12-14): sin memorias para `admin-image-field`; devolvió el hilo de specs/merges recientes (admin-core, paginas-html, home-editable, pagos-config-admin).
- `mem_search` "image cloudinary admin upload preview": solo hit `#1738 [decision] Spec paginas-html sellada` (firmador compartido `sign-upload.ts`, `folderSuffix` content/home, `signContentImageUploadAction`, sin descarga de URL; deuda de CSP/E2E/RTL).
- `mem_search` "imagen admin" → `#1732 Spec admin-core sellada` (productos con portada por `public_id`, **sin upload ni quitar**), `#1740 Spec tema-sitio sellada` (tema sin imágenes editables), `#1742 Spec home-editable sellada` (D6 imágenes: drag/drop + URL https + assets locales; `ImageSource` asset/cloudinary/external), `#1757 Spec pagos-config-admin sellada` (D4 QR estático versionado con `signCloudinaryUpload` `folderSuffix: "payments"`, re-auth fresca, preview admin-only), `#1758 paginas-html G4/G5 aplicado en worktree apply-paginas` (HtmlEditor y actions aún fuera de main).
- Observaciones completas leídas con `mem_get_observation`: `#1742`, `#1757`, `#1758`. `#1738` resumida por memoria previa de la sesión de `paginas-html` (spec sellada, firmador y deuda de CSP/E2E/RTL).
- Regla de repo: el repo gana sobre memoria. Se verificó en este worktree que `sign-upload.ts` **sí está** en `origin/main` y que `HtmlEditor`/`/admin/home`/Pagos QR no.

## Blast radius (codegraph)

Indexado el worktree con `codegraph init .` (1.055 archivos, 16.791 nodos, 44.681 edges; `.codegraph/` ignorado por git). Consultas ejecutadas: `codegraph explore`, `codegraph impact buildCoverUrl`, `codegraph impact signCloudinaryUpload`, `codegraph impact AccountSettings`.

- **`buildCoverUrl` (src/features/category-listing/lib/cover-url.ts:23):** 22 símbolos afectados; callers directos/indirectos:
  - `src/features/category-listing/lib/cover-url.ts` (`resolveCover`), `catalog-queries.ts` (`toCard`), `src/features/product-detail/lib/product-queries.ts` (`queryProductShell`, `queryRelatedProducts`), `src/features/admin/data/catalog-admin-ops.ts` (`listProducts`), `src/features/admin/components/admin-product-drawer.tsx`, `admin-products-view.tsx`; tests: `tests/catalogo/store-catalog.test.ts`.
  - Implicación: **no** se refactoriza `buildCoverUrl` en esta feature. ImageField recibe `previewUrl` ya construido por el host/Cloudinary y no importa `features/**` (prohibido por dependency-cruiser `compartido-no-importa-features`).
- **`signCloudinaryUpload` (src/lib/cloudinary/sign-upload.ts:51):** 2 símbolos (`src/lib/cloudinary/sign-upload.ts`, `tests/paginas/sign-upload.test.ts`). No hay consumidores UI en `main`; el primer consumidor real será el host action de cada adopción. Cambiar su allowlist de `folderSuffix` es aditivo y queda para las enmiendas de `paginas-html`/`pagos-config-admin` + feature de adopción; **esta feature no lo toca**.
- **`AdminProductDrawer` (src/features/admin/components/admin-product-drawer.tsx:77):** 2 callers en `AdminProductsView`; sin tests en 3 hops. Es el consumidor principal a migrar en la adopción de productos (hoy `public_id` manual + preview + guardar portada; sin upload/quitar/alt).
- **`AccountSettings` (src/features/account/components/account-settings.tsx:27):** 1 símbolo, **sin callers**: componente huérfano con upload mock (`URL.createObjectURL`) que la ruta `/cuenta/ajustes` ya no monta; `tests/cuenta/account-ui.test.ts` (AC-P10) verifica que avatar no esté en `src/app/(cuenta)`. No se adopta ImageField ahí sin reabrir `specs/cuenta`.
- **Storefront:** `ProductCard` (4 callers), `HeroCarousel` (2 callers), `ProductHero`/`ProductTile` (PDP/carrito), `PaymentMethods`: renderizan `next/image` con `unoptimized`; no se tocan. `next/image` docs: URL externa absoluta "must be configured with remotePatterns" (`image.md:71`), pero `unoptimized` bypassa la Image Optimization API (`image.md:392-395`, `get-img-props.js:94-95`) — por eso el repo funciona hoy con Cloudinary/`/placeholders` sin `remotePatterns` en `next.config.ts`.

## Paths en scope

Propuesta para `spec.md` (verificada contra convenciones reales del repo):

- `src/components/admin/image-field/**`
- `tests/admin/image-field*.test.ts`

**Verificación de convenciones (hallazgo importante):** el pedido proponía `tests/admin/image-field/**`, pero `scripts/run-admin-tests.mjs:22-25` usa `readdirSync(tests/admin)` **no recursivo** y solo toma archivos top-level `*.test.ts`/`*.test.mjs`; por eso todos los tests de admin son planos (`tests/admin/*.test.ts`). Poner tests en subcarpeta los dejaría fuera de `npm run test:admin-suite` y del gate `test:admin` del recibo. Se ajusta a `tests/admin/image-field*.test.ts` (flat, sin tocar el runner ni agregar script), con 2+ segmentos literales (`tests`, `admin`) para el gate. Si se quisiera subcarpeta, habría que modificar el runner en otra feature.

Restricciones de arquitectura verificadas:
- `.cursor/dependency-cruiser.cjs`: `components/` y `lib/` **no pueden importar** `features/**` ni `app/**`; `src/components` es compartido. El componente no importará tipos/helpers de `features/admin` (se definen contratos propios en `image-field/types.ts`; los validadores puros se exportan para que las actions de cada feature los reutilicen).
- `src/components` usa componentes kebab-case (`alert-modal.tsx`, `status-modal.tsx`, `toast.tsx`, `word-mark.tsx`), Tailwind con tokens de `src/app/globals.css` y sin librería de iconos externa (SVGs inline propios). No hay `@testing-library/react`/Playwright/RTL: los tests de UI son `node:test` con helpers puros + aserciones estáticas sobre el fuente (patrón `tests/admin/email-templates-ui.test.ts`, `tests/admin/authz-matrix.test.ts`).
- `next/image` en el repo: 13 imports, 11 usos con `unoptimized` (checkout `payment-method-card.tsx:81`, account `account-product-logo.tsx:32`/`account-round-avatar.tsx:45`, cart `product-tile.tsx:32`, PDP `product-tile-mini.tsx:26`/`product-hero.tsx:28,55`, home `hero-carousel.tsx:182`/`payment-methods.tsx:33`/`product-card.tsx:30`, admin `admin-product-drawer.tsx:326`); 2 logos locales estáticos sin `unoptimized` (`store-header.tsx:109-116`, `store-footer.tsx:25-31`). `next.config.ts` **no** define `images.remotePatterns` ni `unoptimized` global.

## Inventario — Admin (subida, URL, vista previa)

> "Tipo": U=subida real, URL=texto/URL/public_id manual, PV=preview. "Estado": real en `origin/main`, mock, o futuro según spec sellada.

| Archivo:línea | Qué hace hoy | Tipo / Estado | Adopción ImageField |
|---|---|---|---|
| `src/features/admin/components/admin-product-drawer.tsx:3` | importa `next/image` | PV / real | se reemplaza por `ImageField` en adopción (products) |
| `admin-product-drawer.tsx:73-75` | doc "portada por `public_id` (sin upload ni borrado)" | contrato / real | enmienda `admin-core` + `catalogo` |
| `admin-product-drawer.tsx:92,98-100` | `coverPublicId` estado + `buildCoverUrl(cloudName, publicId, null)` preview | URL+PV / real | `ImageField` recibe `previewUrl` del host (mismo helper) |
| `admin-product-drawer.tsx:141-158` | `saveCover` llama `setProductCoverAction({productId, publicId})` | URL / real | host adapta a `ImageFieldValue` (cloudinary/external) + `alt`; quitar/reemplazar requieren backend nuevo en adopción |
| `admin-product-drawer.tsx:316-345` | sección Portada: preview 40×40 `Image unoptimized` (:326), input `public_id` (:330-336), botón Guardar portada (:338), aviso sin cloudName (:341-343) | URL+PV / real | reemplazo por `ImageField` modo `upload-or-url` (o `cloudinary-only` si el dev recorta) |
| `src/features/admin/components/admin-product-table.tsx:48-61` | preview portada 40×40 con `<img>` nativo desde `row.coverSrc`; placeholder `—` | PV / real | no usa ImageField (celda de tabla); seguirá consumiendo `coverSrc`/fallback |
| `src/features/admin/data/catalog-admin-ops.ts:59,64-102` | categorías: `CATEGORY_COLUMNS` con `image_public_id`; create/update escriben `imagePublicId` | URL/persistencia / real | backend de categoría ya soporta imagen; falta UI y soporte external/alt |
| `catalog-admin-ops.ts:127-136,147-152` | `CategoryRowDTO.imagePublicId` y listado lo devuelve | persistencia / real | insumo para `ImageField` en gestor de categorías |
| `catalog-admin-ops.ts:235-256` | `setProductCover`: desmarca anterior e inserta nueva `product_images` (`is_cover=true`); nunca borra filas | persistencia / real | adopción debe decidir "Quitar portada" (columna/fila o `is_cover=false`) y URL externa/alt en esquema |
| `catalog-admin-ops.ts:318-320,345-352,372-374` | `ProductRowDTO` cover publicId/version; lateral de portada; `buildCoverUrl(CLOUDINARY_CLOUD_NAME, ...)` | persistencia+URL / real | host seguirá resolviendo preview; si hay external, extender resolución |
| `src/features/admin/data/catalog-schemas.ts:12` | `PUBLIC_ID_RE = /^[A-Za-z0-9][A-Za-z0-9/_-]{0,199}$/` | validación / real | `validate-image.ts` replica el mismo contrato (no importa features por arch rule) |
| `catalog-schemas.ts:32-47` | `categoryCreate/UpdateSchema.imagePublicId` (regex + nullable) | validación / real | host revalida `ImageFieldValue`; agregar `externalUrl`/`alt` en migración de adopción |
| `catalog-schemas.ts:103-111` | `productCoverSchema` (`publicId`, `version`, `width`, `height`, `format`); doc "sin widget de upload" | validación / real | enmienda contrato para `external`/`alt`/quitar |
| `src/features/admin/actions/product-actions.ts:17-20` | `setProductCoverAction` | action / real | host de firma/guardado de portada en adopción |
| `src/features/admin/actions/category-actions.ts:6-20` | create/update/list categoría (pasan `raw` a `catalogCommands`) | action / real | reutiliza allowlist actual; faltan tests/UI de imagen |
| `src/features/admin/components/admin-category-manager.tsx:18-26,63-87` | `Draft` y payload de create/update **omiten** `imagePublicId` | gap / real | agregar `ImageField` + persistencia en adopción (enmienda `admin-core`) |
| `admin-category-manager.tsx:124-157,176-200` | lista sin preview de imagen; form sin campo imagen | gap / real | preview en lista (opcional) + campo en form |
| `src/features/admin/components/admin-products-view.tsx:20,114-125` | recibe `cloudName` y lo pasa al drawer | plumbing / real | `ImageField` no necesita cloudName si recibe `previewUrl`; host puede seguir usándolo |
| `src/app/(admin)/admin/productos/page.tsx:67` | `cloudName={process.env.CLOUDINARY_CLOUD_NAME ?? null}` | plumbing / real | server page; no cambia en esta feature |
| `src/features/admin/components/admin-config-view.tsx:206-...` | Configuración: umbral/contacto/moneda/antifraude; **sin campo de imagen** | sin imagen / real | futuro host de Pagos/QR (`pagos-config-admin`) |
| `src/features/admin/components/admin-import-modal.tsx:185-186` | input file solo CSV de stock | no imagen | excluido |
| `src/features/admin/components/admin-email-templates-view.tsx:521-530` | preview iframe de correo; sin picker de imagen | no imagen / real | no adopta ImageField (logo del correo es estático por `appUrl`) |
| `src/lib/cloudinary/sign-upload.ts:12,30` | `folderSuffix: "content" \| "home"` + `ALLOWED_FOLDER_SUFFIXES` | firmador / real | host actions consumen `signCloudinaryUpload`; allowlist aditiva para `payments`/`products`/`categories` en enmiendas + adopción |
| `sign-upload.ts:39-49,51-85` | `readCloudinaryUploadConfig` (env) + HMAC-SHA1 sobre `allowed_formats,folder,max_file_size,timestamp[,transformation]` | firmador / real | contrato de firma que `ImageField` espera (camelCase → snake_case en FormData) |
| `src/lib/errors/codes.ts:129-131,242-244,365-367` | `IMAGE_UPLOAD_NOT_CONFIGURED` (503), `IMAGE_TYPE_NOT_ALLOWED` (422), `IMAGE_TOO_LARGE` (422) | errores / real | ImageField reutiliza esos códigos para subida; códigos UI nuevos de URL/modo quedan locales/para registrar en adopción |
| `tests/paginas/sign-upload.test.ts` | tests unitarios del firmador (HMAC, carpetas, sin secret) | test / real | no se toca; sirve de contrato para host actions |
| **Futuro sellado (no en main):** `specs/paginas-html/spec.md:48,210-212,414-418` | `HtmlEditor` + `signContentImageUploadAction` (file picker/URL propios, inserta `<img>`; G4/G5 en `apply-paginas`) | U+URL+PV / futuro | adoptar `ImageField` dentro de "Insertar imagen" (enmienda `paginas-html`) |
| **Futuro sellado:** `specs/home-editable/spec.md:138-147,351` | Dropzone drag/drop + pegar URL https; preview + `alt`; `ImageSource` asset/cloudinary/external | U+URL+PV / futuro | adoptar `ImageField` para cloudinary/external; `asset` local queda del host (enmienda `home-editable`) |
| **Futuro sellado:** `specs/pagos-config-admin/spec.md:91,103,264-266` | QR estático versionado: firma `folderSuffix:"payments"`, validación tipo/tamaño/dimensiones, preview admin-only, re-auth | U+PV / futuro | adoptar `ImageField mode="cloudinary-only"` + constraints + wrapper de re-auth (enmienda `pagos-config-admin`) |

(No hay otros campos de imagen en admin en `origin/main`; `AdminConfigView`, `AdminInventoryView`, `AdminCustomersView`, `AdminOrders*`, `AdminRefunds*`, `AdminEntregas*` no manejan imágenes.)

## Inventario — Storefront y otros (render/URL/vista previa)

| Archivo:línea | Qué hace hoy | Tipo / Estado | Adopción |
|---|---|---|---|
| `data/shop-home.ts:84-119` | slides del hero con `imageSrc` placeholders locales (SVG) | fixture/data | home-editable reemplazará por `ImageSource`; no ahora |
| `data/shop-home.ts:625-658` | `paymentMethods` con `imageSrc` placeholders (`/placeholders/pay-*.svg`) | fixture/data | items read-only según `home-editable` D14; QR real será `pagos-config-admin` |
| `data/shop-home.types.ts:42,85,99,126,140-145` | tipos con `imageSrc`/`slides`/`paymentMethods` | contrato de vista | sin cambio en esta feature |
| `src/app/(shop)/page.tsx:2,53,68-70,83-109` | home usa `shopHomeMocks` para slides/pagos y destacados reales vía `loadFeaturedProducts` | render / real | no toca ImageField |
| `src/features/shop-home/data.ts:8-14` | destacados salen de `loadCatalogPage` (portada real Cloudinary) | datos / real | sin cambio |
| `src/features/shop-home/components/store-header.tsx:109-116` | logo estático `/brand/logo.jpeg` con `next/image` (optimizado local) | render / real | sin cambio (home-editable definirá logo editable) |
| `src/features/shop-home/components/store-footer.tsx:25-31` | logo estático `/brand/logo.jpeg` con `next/image` | render / real | sin cambio |
| `src/features/shop-home/components/hero-carousel.tsx:177-185` | slides con `Image unoptimized`; fondo gradiente (:129-136) no es imagen | render / real | home-editable; al haber external: `unoptimized` + privacy/CSP (ver trade-offs) |
| `src/features/shop-home/components/product-card.tsx:25-32` | portada de producto con `Image unoptimized` | render / real | si productos aceptan external, sigue `unoptimized`; validar dead link/fallback en adopción |
| `src/features/shop-home/components/payment-methods.tsx:28-35` | iconos de métodos con `Image unoptimized` | render / real | sin cambio v1 |
| `src/features/shop-home/components/promo-banner.tsx:21` | banner solo gradiente (sin imagen) | render / real | fuera de inventario de imágenes |
| `src/features/category-listing/lib/cover-url.ts:1-8` | `COVER_PLACEHOLDER` local `/placeholders/...` | URL / real | fallback existente; ImageField no lo importa |
| `cover-url.ts:23-32` | `buildCoverUrl(cloudName, publicId, version)` → `https://res.cloudinary.com/<cloud>/image/upload/f_auto,q_auto[/v<version>]/<publicId>`; `null` si falta cloudName | URL / real | host seguirá construyendo `previewUrl` desde Cloudinary; no duplicar en `components/` |
| `cover-url.ts:34-46` | `resolveCover(row, cloudName, size)` → `{src,width,height}` del placeholder si no hay public_id/cloudName | URL / real | sin cambio |
| `src/features/category-listing/lib/catalog-queries.ts:3,85-100,120-139` | `resolveCover` en `toCard`; lateral de `product_images` (`public_id,version,width,height`) | datos+URL / real | si hay external, extender consulta/resolución en adopción |
| `src/features/category-listing/components/category-product-grid.tsx:14-18` | grilla de catálogo renderiza `ProductCard` | render / real | indirecto |
| `src/features/product-detail/lib/product-queries.ts:3,61-68,93-99,117,149-166` | lateral `COVER_LATERAL` + `resolveCover` para PDP y relacionados | datos+URL / real | si hay external, extender en adopción |
| `src/features/product-detail/data.ts:61-63,93-96` | pasa `cloudName` y mapea `imageSrc/imageAlt/imageWidth/imageHeight` | datos / real | sin cambio |
| `src/features/product-detail/components/product-hero.tsx:23-30,50-58` | tile 144px y fondo hero con `Image unoptimized` (`priority` en hero) | render / real | sin cambio |
| `src/features/product-detail/components/product-tile-mini.tsx:21-27` | miniatura en PDP/checkout con `Image unoptimized` | render / real | sin cambio |
| `product-detail/components/product-detail-client.tsx:100-107` | fondo decorativo con `radial-gradient` (no imagen) | render / real | fuera de inventario de imágenes |
| `src/features/cart-view/lib/cart-state.ts:16-23,78-101` | `CartDisplay.imageUrl` es snapshot string validado en `localStorage` (`pnx.cart.v1`) | URL / real | acepta cualquier string; external no rompe; privacy/CSP en storefront |
| `src/features/cart-view/lib/cart-view-model.ts:14-16,41` | mapea `display.imageUrl` → `imagenUrl` | datos / real | sin cambio |
| `src/features/cart-view/components/cart-item.tsx:62` | `<ProductTile src={item.imagenUrl} .../>` | render / real | indirecto |
| `src/features/cart-view/components/product-tile.tsx:27-34` | `Image unoptimized` para ítem de carrito/checkout | render / real | sin cambio |
| `data/checkout-pago.ts:13-35` | métodos de pago mock: icono `image` `/placeholders/pay-qr.svg` / SVG stroke | fixture/data | pagos-real pasará a versión vigente (pagos-config-admin) |
| `src/features/checkout/components/payment-method-card.tsx:71-84` | `MethodIcon` con `Image unoptimized` si `icon.kind === "image"` | render / real | sin cambio v1 |
| `src/features/checkout/components/qr-code-display.tsx:15-29` | muestra `displayPayload` como texto; sin imagen de QR | render / real | `pagos-config-admin` AC-PC-19 mostrará imagen versionada; `qr_bob` v1 sigue texto |
| `src/features/checkout/components/qr-payment-view.tsx:135-139` | monta `QrCodeDisplay` | render / real | indirecto |
| `src/features/account/components/account-product-logo.tsx:27-34` | logo de producto 40/48px con `Image unoptimized` | PV / real | sin cambio |
| `src/features/account/components/account-round-avatar.tsx:40-47` | avatar redondo con `Image unoptimized` | PV / real | sin cambio |
| `src/features/account/components/account-summary.tsx:35,52` / `account-sidebar.tsx:136-137` | avatar `user.avatarUrl ?? pickMichiAvatar(...)` | render / real | avatar retirado de `/cuenta` por `specs/cuenta` AC-P10; no adoptar |
| `src/features/account/components/account-settings.tsx:27,52-69,138-164` | **mock huérfano**: file input `accept="image/*"`, preview con `URL.createObjectURL` y `revokeObjectURL`, botón toast sin backend | U+PV / mock sin callers | **no** se migra: ruta `/cuenta/ajustes` no lo importa; `tests/cuenta/account-ui.test.ts` exige sin avatar; requiere reabrir `specs/cuenta` |
| `src/features/order-confirmation/components/account-access-item.tsx:40` | `AccountProductLogo` | PV / real | sin cambio |
| `src/features/order-confirmation/components/order-info-bar.tsx:23-32` | logo de producto en barra de pedido | PV / real | sin cambio |
| `src/features/account/components/order-list-item.tsx:37` / `giftcard-item.tsx:27` | logos desde fixtures `data/account.ts:17-92` | PV / real | sin cambio |
| `data/account.ts:168,260` | fixtures `avatarUrl` + `avatarPresets` | mock/data | no alimenta `/cuenta` real; no tocar |
| `src/features/auth-pages/components/auth-brand-logo.tsx:14-21` | logo estático local (SVG/PNG) | render / real | sin cambio |
| `src/lib/email/render.ts:187,203` | logo del correo: `${appUrl}/brand/logo.jpeg` en `<img>` | render / real | no es campo admin; sin cambio |
| `src/features/vemper/domain/provider-validator.ts:88-92` | exige `imageUrl` https para Vemper | validación / real | imagen de API, no picker admin; no adopta ImageField |
| `src/features/vemper/domain/vemper-shape.ts:115-116,124-135,187` | normaliza `images.square\|rectangular\|smallSquare`; reescribe `http://` a `https://` | datos / real | sin cambio; `specs/vemper` D5 dice re-subir a Cloudinary (hoy estas líneas solo normalizan; no es campo de admin) |
| `src/features/vemper/application/sync-catalog.ts:238,357-358` | pasa `imageUrl` (Vemper) / `null` (ZonaMovie) al candidato | datos / real | sin cambio en esta feature |

## Plan de adopción feature por feature (sin modificar nada ahora)

Orden recomendado; cada fase es una feature con su propia spec/enmienda y apply (no se hace en esta spec):

1. **F0 — Componente compartido (esta spec):** `ImageField` + validadores puros + transporte XHR + tests en `src/components/admin/image-field/**` y `tests/admin/image-field*.test.ts`. No toca consumidores.
2. **F1 — Admin productos y categorías** (enmienda `admin-core` + `catalogo`):
   - Reemplazar en `AdminProductDrawer` el input `public_id` por `ImageField` (`upload-or-url`), con `alt` (fallback `product.title` si se decide no migrar alt) y acciones `Reemplazar`/`Quitar`.
   - Agregar `ImageField` al `AdminCategoryManager` (hoy backend acepta `imagePublicId` y la UI no lo expone).
   - Firmas: acciones admin propias (`runAdminMutation`/`runAdminRead` → authz + rate limit + audit + `signCloudinaryUpload`), `folderSuffix` nuevos (`products`, `categories` o un `"catalog"` único; a definir en la enmienda) y rate limit de firma. **No** en esta spec.
   - Persistencia: migración aditiva para external URL + alt + quitar (hoy `product_images` solo guarda `public_id` y `setProductCover` nunca desactiva/borra; `categories` solo `image_public_id`). `Quitar` debe definir semántica (p. ej. `is_cover=false`/columna nula) sin borrar assets de Cloudinary; el borrado de assets sigue diferido según `catalogo` #2.
   - Storefront: actualizar `resolveCover`/consultas/PDP/home para resolver `cloudinary | external | placeholder`, con fallback a placeholder si falla o está vacío; cart snapshot compatible.
3. **F2 — Home editable** (enmienda `home-editable`, después de mergear `feat/home-editable`):
   - Adoptar `ImageField` para logo/slides/promos (modo `upload-or-url`), conservando `ImageSource.kind: "asset"` del host para assets locales allowlist (no editable como URL arbitraria).
   - `signHomeImageUpload` sigue como adaptador delgado sobre `signCloudinaryUpload`; mapear `maxFileSize` del firmador real al contrato del editor (el spec sellado habla de `maxBytes` en línea 331 → enmienda de contrato).
   - Reemplazar D6/UI por el componente (preview antes de guardar, `alt` obligatorio ≤160, URL ≤500 pasada como `constraints.maxUrlLength`, sin drag/drop propio o drag/drop como enhancement del host); endurecer URL validation con las reglas del ImageField (localhost/IP privadas) y ajustar el schema server.
4. **F3 — Páginas HTML + descripción de producto** (enmienda `paginas-html`; requiere mergear G4/G5 de `feat/paginas-html` o coordinar rama `apply-paginas`):
   - En `HtmlEditor` "Insertar imagen" reemplazar file picker + URL inline por `ImageField` (preview/alt antes de insertar; `constraints.allowedFormats` incluye `avif` si se mantiene el contrato de 4 tipos; `upload-or-url`).
   - La inserción sigue generando `<img src alt loading="lazy" decoding="async">`; el sanitizador debe aceptar las mismas URLs https y rechazar `http/data/javascript` + hosts locales/privados (ampliar validación actual).
   - `signContentImageUploadAction` sigue siendo el host del `signUpload`; no duplicar HMAC.
5. **F4 — Pagos / QR estático** (enmienda `pagos-config-admin`, en su apply):
   - Montar `ImageField mode="cloudinary-only"` en la sección Pagos de `/admin/configuracion`; constraints: JPEG/PNG/WebP, ≤5 MiB, 256×256..4096×4096, ≤16 MP; `alt` para el QR (p. ej. "QR de pago <método>") o texto asociado accesible.
   - `signUpload` debe envolver la action admin-only + **proof de re-auth fresca** (D3/AC-PC-15): si falta proof → la action devuelve `REAUTH_REQUIRED`/`PASSWORD_NOT_SET`/`RATE_LIMITED`; el host abre su modal de re-auth y reintenta; el componente muestra el error sin exponer internals. La action firma con `folderSuffix: "payments"` (enmienda aditiva compartida con `paginas-html`).
   - Persistencia/validación server: revalidar `public_id` de carpeta `payments`, formato/tamaño/dimensiones, `sha256`, versión borrador y preview admin-only (AC-PC-16/17). El checkout muestra solo la versión vigente (AC-PC-19) vía URL Cloudinary/route server existente; nunca URL externa ni borrador.
6. **F5 — Endurecimiento transversal storefront/seguridad** (spec de seguridad/CSP, fuera de esta feature):
   - Mantener `unoptimized` en storefront (o decidir `remotePatterns` solo si se acepta fetch server-side con allowlist; no recomendado para URLs arbitrarias). Para external: `referrerPolicy="no-referrer"` donde aplique, fallback a placeholder en `onError`, revisar accesibilidad de `alt`.
   - CSP futura: `img-src 'self' https://res.cloudinary.com` para superficies Cloudinary-only; si se permiten URLs externas arbitrarias, decidir `img-src https:` (amplio) o allowlist de hosts; `connect-src 'self' https://api.cloudinary.com` en páginas admin que suban; `proxy.ts` hoy solo emite `Cache-Control`/`Referrer-Policy` (no CSP).
7. **F6 — Proveedores/Vemper (no adopta ImageField):** imágenes vienen de la API (validación https); si se concreta el rehost a Cloudinary de `specs/vemper` D5, es un job de ingesta, no un campo de admin. No requiere el componente.
8. **No adoptan:** `/cuenta` (avatar retirado por AC-P10; `account-settings.tsx` huérfano), correo (logo estático), configuración no-Pagos.

## Specs selladas a enmendar (solo listado; no se editan acá)

| Spec sellada | Conflicto concreto (archivo:línea) | Enmienda propuesta |
|---|---|---|
| `specs/admin-core/spec.md` | L71 "Upload de portada… no objetivos"; L131 "portada por `public_id`"; L140 "Preview de portada si `CLOUDINARY_CLOUD_NAME`"; L177 "Portada: input `public_id` + Guardar; sin upload ni quitar"; L426 AC-PROD-06 "…no sube archivos"; no hay campo imagen en categorías (backend `catalog-admin-ops.ts:59-46`/`catalog-schemas.ts:32-47` ya soporta `imagePublicId`). | Enmienda: reemplazar la sección Portada por `ImageField` (`upload-or-url`, `alt`, reemplazar/quitar); agregar `ImageField` a categorías; actualizar AC-PROD-06/AC-PROD-10 y paths de apply (host actions, migración aditiva de external/alt, tests). Mantener no borrado de assets Cloudinary. |
| `specs/catalogo/spec.md` | L80 A2 "Admin productos: … `public_id`/cover. **SIN** upload widget. **SIN** borrar `product_images`"; L136 Won't "Upload widget Cloudinary"; L254 diferido #2 job Cloudinary. | Enmienda: permitir subida firmada/URL en admin con `ImageField`; aclarar que "quitar portada" no borra `product_images` ni assets (solo desmarca/actualiza), y que el job de purga sigue diferido; ampliar modelo de cover para external/alt si el dev acepta URLs externas en producto. |
| `specs/paginas-html/spec.md` | L48 dueño de `src/lib/cloudinary/sign-upload.ts`; L96 P6 "No hay subida de imágenes"; L114/212/414-418 `HtmlEditor` con file picker/URL propios, sin preview/alt antes de insertar; L143/419 "portada de producto (`public_id` manual) queda fuera"; L417/418 límites y `folderSuffix` actual `content\|home` (`sign-upload.ts:12,30`), sin `payments`/`products`/`categories`. | Enmienda: (a) adoptar `ImageField` en "Insertar imagen" (preview+alt antes de insertar; sanitizador alineado a la misma allowlist URL); (b) retirar "portada no cambia" (pasa a `admin-core`/catálogo); (c) ampliar `CloudinaryUploadParams["folderSuffix"]`/allowlist de forma aditiva con las carpetas de las adopciones (mínimo `"payments"` pedido por `pagos-config-admin`, y las de productos/categorías a definir), manteniendo HMAC/params/secret server-only; (d) coordinar con G4/G5 en `apply-paginas` antes de aplicar la adopción. |
| `specs/home-editable/spec.md` | L138-147 D6: drag/drop propio, URL ≤500, alt obligatorio; L140-143 firma/flujo; L199 "URL 500", "alt 160"; L213-215 seguridad; L302-305 `ImageSource` (asset/cloudinary/external); L331 `signHomeImageUpload` devuelve `maxBytes` (el firmador real devuelve `maxFileSize`, `sign-upload.ts:26`); L351 dropzone con "pegar URL HTTPS" propio. | Enmienda: D6/UI delegan en `ImageField` para `cloudinary`/`external` (preview antes de guardar, alt, estados error/reemplazar/quitar, validación URL endurecida: prohibido localhost/IP privada literal/userinfo/data/javascript); `asset` local sigue siendo del host (allowlist); adapter `signHomeImageUpload` mapea `maxFileSize` y delega en el firmador; `constraints.maxUrlLength=500`; actualizar paths para incluir el componente y la enmienda del firmador si aplica; drag/drop queda como enhancement del host o se retira del texto. |
| `specs/pagos-config-admin/spec.md` (sellada 2026-12-14 `f77d437a04ce`) | L91 D4 y L103 Must 4: UI de subida con firmador `folderSuffix:"payments"`, validación tipo/tamaño/dimensiones, preview admin-only; L264 AC-PC-15 firma admin-only + proof re-auth; L265 AC-PC-16 valida public_id/carpeta/dimensiones/sha256; L266 AC-PC-17 preview draft; no menciona componente compartido ni modo `cloudinary-only`. | Enmienda: la UI de QR usa `ImageField mode="cloudinary-only"` con constraints (JPEG/PNG/WebP, ≤5 MiB, 256..4096, ≤16 MP); el `signUpload` del componente envuelve la action con proof de re-auth (errores `REAUTH_REQUIRED`/`PASSWORD_NOT_SET`/`RATE_LIMITED` manejados por el host); revalidación server con validadores compartidos + checks de carpeta/asset; `folderSuffix:"payments"` sigue requiriendo la enmienda aditiva de `paginas-html`; `alt` del QR definido en el host. |
| `specs/cuenta/spec.md` | Enmienda 2 / AC-P10 (L12, L110, L134, L273-274, L460): avatar retirado de la UI de `/cuenta`; `src/features/account/components/account-settings.tsx` quedó huérfano con un upload mock (`URL.createObjectURL`). | Sin enmienda para esta feature: **no** se adopta ImageField en cuenta; si en el futuro se quiere avatar editable, nueva feature reabre contrato (backend + storage) y recién ahí usa el componente. |
| `specs/vemper/spec.md` | D5 (L67) imágenes de proveedor se descargan y re-suben a Cloudinary (hoy `vemper-shape.ts`/`sync-catalog.ts` solo normalizan https; no hay job de rehost). | Sin enmienda para esta feature: no es campo de admin ni usa ImageField; registrar la brecha existente en la spec de Vemper (fuera de alcance). |
| `specs/storefront/spec.md` | L71 el carrito guarda `display.imageUrl` como snapshot string; no hay contrato para URLs externas ni CSP. | Sin enmienda para esta feature; cuando F5 decida CSP/external en storefront, actualizar contrato de imágenes/fallback y CSP en spec de seguridad. |

## Trade-offs decididos (resumen; detalle en `design.md`)

1. **`next/image` con `remotePatterns` vs `unoptimized`:**
   - El repo ya usa `unoptimized` en 11/13 `next/image` y no tiene `remotePatterns` en `next.config.ts`; con `unoptimized` el navegador carga directo desde el `src` (Next 16.4.6 `get-img-props.js:94-95` no genera URL de optimizer), sin fetch server-side.
   - `remotePatterns` con allowlist solo Cloudinary haría imposible una URL externa arbitraria; con wildcard `https://**`, el optimizer de Next **descargaría la URL en el servidor** → SSRF, caché de terceros y fuga de IP del servidor, justo lo que el requisito prohíbe.
   - **Decisión:** ImageField renderiza la vista previa con `<img>` nativo (sin optimizer), `referrerPolicy="no-referrer"`, `decoding="async"`, sin `loading="lazy"` en la preview del admin (feedback inmediato; el preview está en viewport) y un contenedor de aspect ratio fijo para evitar CLS. Storefront mantiene `next/image unoptimized` (no se toca). No se agrega `remotePatterns`.
2. **Privacidad:** con URL externa el navegador del admin (y luego el de cada visitante en storefront) conecta al host de terceros, que ve IP y User-Agent; `referrerPolicy="no-referrer"` oculta el path/referrer, **no** la IP. Cloudinary como camino por defecto concentra la exposición en el proveedor elegido; la UI muestra aviso de privacidad junto al campo URL y el botón de subida es la acción primaria. En storefront, external expone IP de visitantes a terceros: se documenta y recomienda Cloudinary (o allowlist de hosts en una spec de seguridad).
3. **Enlaces que mueren:** el servidor no hace fetch de la URL (sin SSRF) y por lo tanto no puede verificar disponibilidad al guardar; la verificación es del navegador (preview `onError` antes de commitear el valor) y el host debe renderizar placeholder/alt si la URL muere después (hotlink blocking, borrado). Cloudinary evita el problema; no hay job de chequeo periódico (sería SSRF).
4. **CSP futura:** hoy `next.config.ts` no define `headers()`/CSP y `src/proxy.ts` solo emite `Cache-Control`/`Referrer-Policy` (`specs/paginas-html/spec.md:94`). Cuando exista CSP: `img-src 'self' https://res.cloudinary.com` para superficies Cloudinary-only; la subida directa requiere `connect-src 'self' https://api.cloudinary.com` (XHR a `api.cloudinary.com`). Permitir URLs externas arbitrarias obliga a `img-src https:` (amplio, permite beacons a cualquier host) o a una allowlist de hosts; decisión recomendada: allowlist/Cloudinary por defecto y `https:` solo si el dev acepta el riesgo. `referrerpolicy` no reemplaza CSP.
5. **Firma y revalidación:** subida directa navegador→Cloudinary con firma del firmador existente (el servidor nunca recibe el archivo ni descarga la URL); validación cliente (UX) **replicada** en servidor: la action de firma revalida MIME/tamaño/constraints antes de firmar y Cloudinary aplica `allowed_formats`/`max_file_size` firmados; al persistir, el host revalida `public_id`/formato/bytes/dimensiones/URL y rechaza referencias inválidas. El componente no implementa HMAC ni conoce el secret.
6. **Modos:** `upload-or-url` (default) para productos/home/páginas; `cloudinary-only` para QR de pago porque una URL externa permitiría que un tercero cambie la imagen y desvíe pagos; se refuerza en UI **y** en validadores server-side del host (el modo UI no es frontera).
7. **Comportamiento "antes de guardar":** el valor solo se emite (`onChange`) cuando la selección quedó válida y con preview cargada: archivo validado/subido OK, o URL https válida cuya preview cargó OK; una URL rota o archivo inválido muestra error y **no** reemplaza el valor previo. `onBusyChange` permite al host deshabilitar su botón Guardar mientras hay carga/preview pendiente.

## Riesgos, deuda y datos no verificados

- **No verificado en este ciclo:** integración real con Cloudinary (requiere credenciales/red; los tests serán con fake XHR + tests existentes del firmador), comportamiento de `max_file_size` como parámetro firmado (ya marcado "verificar en apply" en `paginas-html`), y si el dev quiere URLs externas para portada de producto/categoría (implica migración de esquema y cambios en resolución storefront).
- **Deuda heredada que afecta adopción:** `tests` de UI son estáticos (sin RTL/E2E); `sign-upload.ts` no permite todavía `payments`/`products`/`categories`; `HtmlEditor` y `/admin/home` no están en main; `pagos-config-admin` sellada en worktree `playnex-design-pagoscfg`; `catalogo`/`admin-core` prohíben upload y quitar portada; `account-settings.tsx` es código huérfano con upload mock; CSP inexistente.
- **Sin cambios destructivos:** esta feature no borra datos, no toca DB, no toca `db/schema.sql` ni `.cursor/skills/database/schema/schema.sql` (no hay migración). El apply de las adopciones que agreguen columnas deberá respetar dump/aviso previo y regenerar schema en su propia unidad.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
