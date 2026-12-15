# Tasks — Home editable (chrome y home desde DB)

> Feature: `specs/home-editable/` · Fase: `tasks` · Estado: **borrador para checkpoint (NO sellado)**.
> Insumos: `specs/home-editable/spec.md` (sellado `d894a54ed677`), `specs/home-editable/design.md` (D1–D11, objeciones O1–O3, preguntas Q1–Q3), `specs/home-editable/explore.md`.
> Base: `origin/main` @ `ef26dae` · worktree `../playnex-design-home` · rama `spec/home-editable-design`.
> Esta sesión escribe **solo** `specs/**`; no toca `src/**`, `db/**`, `emails/**`, `tests/**`, `package.json` ni ejecuta `apply`.
> **No sella** design ni tasks: el apply lo inicia el dev tras OK explícito.
> **BD de tests:** `playnex_designhome_test` en `playnex-pg-test` (`127.0.0.1:5433`), `DATABASE_URL_TEST` exportada. La spec nombra `playnex_spechome_test`; el apply usa el DSN del entorno y lo documenta como desvío operativo en el recibo.
> **Unidad de trabajo** = comportamiento entregable con sus tests; cada unidad debe quedar verde sola (build = typecheck, lint, suite correspondiente). No se agrupa por archivo.

## Cómo leer / reglas de ejecución

- Orden recomendado: Grupo 1 → Grupo 2 → Grupo 3 → Grupo 4. Las unidades marcadas **[BLOQ]** no se implementan sin respuesta del dev (preguntas Q1/O1/O3).
- **[BLOQ-Q1]** = depende del merge/contrato de `paginas-html` (firmador, `getPublishedLegalLinks`, lectura `content_pages`).
- **[PATH-DEBT]** = toca un archivo fuera de `Paths en scope` de la spec; no se implementa sin enmendar el contrato (O1/O3).
- Cada unidad lista sus AC; la tabla final cubre AC-HE-01..AC-HE-35 completa.
- Comandos de verificación esperados en apply: `npm run build`, `npm run lint`, `npm run test:migrations`, `npm run test:pg`, `npm run test:pg-grants`, `npm run test:home-editable` (nuevo), `npm run test:admin-suite`, `npm run test:catalogo`, `npm run test:storefront`, `npm run test:unit`, `npm run test:email`, `npm run test:integration`, `npm run sdd:verify`.

---

## Grupo 1 — Contrato, migración, seed y lecturas base (T-01..T-08)

> ~95 líneas · AC: 01–06, 25, 26, 31 (lectura), 34 (base), 35 (base)

### T-01 — Códigos de error de dominio
- **Qué:** agregar a `src/lib/errors/codes.ts`: `HOME_INVALID` (422), `HOME_CONFLICT` (409), `HOME_VERSION_NOT_FOUND` (404), `HOME_UPLOAD_UNAVAILABLE` (503), `HOME_IMAGE_INVALID` (422), en `ERROR_HTTP_STATUS` y `DEFAULT_TITLES`; sin renombrar existentes.
- **Dónde:** `src/lib/errors/codes.ts`.
- **Test:** unit de contrato de códigos (status/título); asegurar que el mapa sigue siendo exhaustivo con el patrón existente.
- **AC:** 27 (parcial).

### T-02 — Tipos públicos y constantes del contrato
- **Qué:** `data/home-editable.types.ts` con `HomeContent`, `HeroSlide`, `PromoItem`, `Feature`, `MenuLink`, `HeaderPromo`, `Destination`, `ImageSource`, `CategoryIconId`, `FooterSocialNetwork` exactamente como §Modelo de datos de la spec (`schemaVersion:1`, `sections` 4 tipos, `chrome.header/footer`); `data/home-editable.ts` con `DEFAULT_HOME_CONTENT` (mínimo seguro sin IDs: hero/footer/why_us/payments estáticos, promociones/categorías vacías, promo null, `schemaVersion:1`), `HOME_LIMITS` (§D12), `ASSET_ALLOWLIST` (`/brand/logo.jpeg`, `/placeholders/*.svg`), `PAGE_FIXED_MAP` (`home`/`catalogo`/`soporte`/`carrito`/`login`/`cuenta`), `PAYMENT_METHOD_ITEMS` read-only derivada de los métodos actuales del mock (sin precios), y `HOME_PAGE_SLUG = "home"`.
- **Dónde:** `data/home-editable.types.ts`, `data/home-editable.ts`; no se borra `data/shop-home.ts` (sigue como fixture/seed).
- **Test:** unit del default (pasa el schema, sin IDs/precios/label de moneda; smoke `shopHomeMocks.products` 24–30 intacto).
- **AC:** 04, 06, 11, 12 (parcial), 25, 31.

### T-03 — Schema Zod estricto y canonicalización
- **Qué:** `src/features/shop-home/content/schema.ts` (Zod 4, `.strict()` en todo objeto, `schemaVersion: z.literal(1)` con mensaje claro si >1, secciones únicas permitidas en cualquier orden, límites exactos §D12, IDs regex `^[A-Za-z0-9_-]{8,64}$`, regex de `publicId` segura sin `..`, UUIDs, labels no vacíos, `url` https sin userinfo/`#`/`//`/`javascript:`/`data:`); `content/validate.ts` con `validateHomeContent(raw)` → `{ ok:true, value } | { ok:false, errors:[{path,message}] }` + `precheckForbiddenKeys(raw)` (rechaza `price|amount|precio|currency|moneda|importe|monto|cash|cost|discount|descuento` a cualquier profundidad con path); `content/canonical.ts` con `canonicalizeHomeContent` + `contentHash` sha256 hex (server-only split si hace falta) y tamaño UTF-8 ≤256 KB.
- **Dónde:** `src/features/shop-home/content/{schema,validate,canonical}.ts`.
- **Test:** unit tabla de límites (0/máx/exceso), claves extra, `schemaVersion` 2, IDs inválidos, claves de precio en raíz/hoja/array, URLs maliciosas, round-trip canónico, hash estable, JSON >256 KB.
- **AC:** 01, 02, 04 (validación), 06.

### T-04 — Migración aditiva `NNNN_home_editable.sql`
- **Qué:** crear `db/migrations/NNNN_home_editable.sql` (siguiente libre al mergear; `main` hoy en `0024`) con las 3 columnas `revision integer NOT NULL DEFAULT 1`, `change_kind text NOT NULL DEFAULT 'save'`, `restored_from_version integer NULL` y los checks de spec (`revision > 0`, `change_kind IN ('seed','save','publish','restore')`, `restored_from_version > 0`), **sin datos** y sin `DROP`/`TRUNCATE`; documentar rollback (drop de columnas nuevas exige dump previo + OK). Actualizar `db/schema.sql` y `.cursor/skills/database/schema/schema.sql`; documentar en `db/SCHEMA-NOTES.md`. Verificar que el guard de migraciones calcula la última dinámicamente (no fija número).
- **Dónde:** `db/migrations/NNNN_home_editable.sql`, `db/schema.sql`, `.cursor/skills/database/schema/schema.sql`, `db/SCHEMA-NOTES.md`; `tests/acceso/google-migration-0021.test.ts` si hardcodea última.
- **Test:** `npm run test:migrations`, `npm run test:pg`, `npm run test:pg-grants`; migración aplica/rollback documentado; round-trip schema.
- **AC:** 26.

### T-05 — Cache tag y lector de contenido publicado
- **Qué:** `src/lib/cache/home-tags.ts` (`HOME_PUBLISHED_TAG = "home:published"`, `revalidateHomePublished()` con `revalidateTag(tag, { expire: 0 })` + log si falla); `src/features/shop-home/data/home-published.ts`: `getPublishedHome()` con `unstable_cache` (tags `[HOME_PUBLISHED_TAG]`, `revalidate: 300`), query por `slug='home' AND status='published'`, parseo con `validateHomeContent` (inválido → log `home.content.invalid` + `null`), wrapper try/catch **fuera** del callback para no cachear fallos (log `home.published.error` con `correlationId`), `React.cache` por request; tipos `{ version, content, publishedAt } | null`.
- **Dónde:** `src/lib/cache/home-tags.ts`, `src/features/shop-home/data/home-published.ts`.
- **Test:** integración PG: publicada devuelta; sin fila → null; contenido inválido → null + log; fallo DB simulado → null + log y recuperación tras volver DB; cache hit no consulta DB (contador); invalidación funciona.
- **AC:** 07 (base), 16 (base), 31 (base).

### T-06 — Resolución de destinos y settings/legal en lote
- **Qué:** `src/features/shop-home/data/destinations.ts`: `resolveDestinations(inputs)` batch y deduplicado por request (`React.cache`): `product` (visibilidad de Catálogo: activo, no borrado, categoría nula/activa, ≥1 variante habilitada; devuelve slug/visible/agotado), `category` (activa/no borrada → slug), `page` (mapa fijo → ruta; si no, `content_pages` publicado → `/<slug>`; nunca path arbitrario), `url` (revalida https y devuelve href con `rel` seguro), `none` (sin href). Lectura `content_pages` solo si hay destinos `page` (cache tag `content-pages`; a alinear con `paginas-html` en Q1). `src/lib/support/contact.ts` expone `getShopSupportWhatsapp()` usando `getSupportContact` + `buildSupportChannels` (try/catch con log `home.support.error` → null). Adaptador `src/features/shop-home/data/legal.ts` que envuelve `getPublishedLegalLinks()` de `paginas-html` **[BLOQ-Q1]** (rastro en un único archivo; fallback `[]` si falla).
- **Dónde:** `src/features/shop-home/data/{destinations,legal}.ts`, `src/lib/support/contact.ts`.
- **Test:** unit/integración: producto borrado/oculto/categoría oculta/agotado, categoría borrada, page fija/publicada/borrador/inexistente, url inválida, none; settings null → sin WhatsApp; legal sin publicadas → `[]`; sin N+1 (1 query por tipo).
- **AC:** 03, 08, 09 (resolución), 12 (WhatsApp/legal), 34 (resolución), 35 (lectura de activos).

### T-07 — Seed día 1 idempotente
- **Qué:** `scripts/seed-home-editable.mts` + `npm run seed:home-editable`; en TX única: si ya existe cualquier versión de `home` → no-op total; si no: crea `storefront_pages('home','Home')` si falta, asegura las 8 categorías del mock por slug si faltan (sin pisar nombres/posiciones), lee destacados reales `is_featured` ≤8 (si no hay productos, lista vacía), arma `HomeContent` desde `shopHomeMocks` (links `#`→`none`, `/catalogo`→`page: catalogo`, promo→`category` `gift-cards` si existe, slides/features/payments/footer/header), persiste v1 `published` (`change_kind='seed'`, `published_at`, `revision=1`) + v2 `draft` copia (`change_kind='save'`, `revision=1`); no inventa productos ni toca `store_settings`; no siembra links legales. Valida con Zod antes de insertar.
- **Dónde:** `scripts/seed-home-editable.mts`, `package.json` (script).
- **Test:** integración en BD test: DB vacía → home/v1/v2/8 categorías/destacados/chrome; 2ª corrida no cambia revisiones ni duplica; snapshot paridad secciones/chrome/textos con mock; links `#` = 0 (`none`); no toca settings; no inventa productos.
- **AC:** 25.

### T-08 — Helper de datos de imágenes/URLs (contrato, sin upload)
- **Qué:** `src/features/shop-home/lib/image-source.ts`: resolver `ImageSource` → `{ src, width, height, alt }` (asset allowlist → ruta local; cloudinary → `resolveCover`/`buildCoverUrl` con `CLOUDINARY_CLOUD_NAME`, si falta/inválido → fallback local; external → url validada https); validador `validateImageSource` para Zod (allowlist, regex public_id, límites width/height, alt); `validateExternalImageUrl` (https ≤500 sin userinfo/`#`/`javascript:`/`data:`).
- **Dónde:** `src/features/shop-home/lib/image-source.ts` (usado por T-03 schema y render T-10).
- **Test:** unit de allowlist/rechazos, cloudName ausente → fallback, public_id con `..` rechazado, URL inválida rechazada, asset permitido/denegado.
- **AC:** 05 (validación), 11 (logo fallback), 29 (URLs).

---

## Grupo 2 — Precios batch, home pública, chrome y páginas (T-09..T-17)

> ~90 líneas · AC: 04, 07–14, 16, 30–32

### T-09 — Resolución de precios en lote (misma math del resolver)
- **Qué:** en `src/features/product-detail/lib/price-resolver.ts` agregar `resolveUnitPricesBatch({ variantIds, session, currency, db })` con ≤3 queries totales (1 slots+derivación SQL por allowlist de columnas, 1 FX si se necesita, 1 margen mínimo para manuales con costo) reutilizando `convertCostToCurrency`, `assertNotBelowCost`, cálculo SQL idéntico a `evaluateMarginRisk` y reglas de `resolveUnitPrice`; devolver por variante `ResolvedUnitPrice` o error de dominio de precio (no lanza por variante); helper puro `pickLowestDisplayPrice` (reutilizar/exportar si existe; agregar si falta). No cambiar `resolveUnitPrice` ni exports de catálogo.
- **Dónde:** `src/features/product-detail/lib/price-resolver.ts` (y módulo puro si se separa).
- **Test:** contract test batch vs `resolveUnitPrice` variante por variante (manual/derived, BOB/USD, client/reseller, FX, margen en riesgo, piso de costo, incompleto, variante inexistente); contador de queries ≤3 para 0/4/8 productos; assert que ningún export de precio lleva `'use cache'`.
- **AC:** 04, 09, 16, 31 (fallo de precio).

### T-10 — Resolución de la vista Home (`getHomeView`)
- **Qué:** `src/features/shop-home/data/home-view.ts`: lee `getPublishedHome()` (o `DEFAULT_HOME_CONTENT` si null + bootstrap de destacados reales sin mocks cuando no hay publicada), `getNewsletter...` no aplica; resuelve en batch: destinos de slides/menu/promo/footer, categorías header (items content × categorías DB; ocultas/borradas omitidas, tope 4 nav + “Ver todas”), productos promo (≤8, query batch con regla de visibilidad, categoría actual, cover, variantes, `is_available`; ocultos omitidos; agotados conservados), precios batch con `resolveUnitPricesBatch` para rol/moneda efectiva de la request, `PAYMENT_METHOD_ITEMS` read-only, `{year}` del copyright; devuelve `HomeViewData` tipado con secciones ordenadas y resueltas + advertencias de destinos rotos para preview.
- **Dónde:** `src/features/shop-home/data/home-view.ts` (+ `promo-products`/query helper si se separa).
- **Test:** integración PG: orden/visibilidad de secciones; todas ocultas → view con h1 únicamente; promo 0/4/8 mismo nº de queries; producto oculto/borrado omitido; agotado presente con `Agotado` + precio; BOB vs USD distinto; rol reseller vs client; categoría actual cambia; fallo de precio/producto → sección oculta/estado de error sin lanzar.
- **AC:** 04, 07, 08, 09, 10, 11, 12, 31, 32 (datos).

### T-11 — `HomeView` y secciones ordenadas
- **Qué:** `src/app/(shop)/page.tsx` pasa a `Suspense` + body que obtiene `getHomeView()` y renderiza `<HomeView data=.../>` (sin chrome; `main` proviene del layout); `HomeView` (`src/features/shop-home/components/home-view.tsx`) recorre `content.sections` en orden y omite `visible:false`/vacías; `h1` sr-only siempre (texto fijo accesible de la tienda o del hero, nunca vacío); monta `HeroCarousel`, `ProductsSection` (promo), `WhyUsSection`, `PaymentMethods` con datos resueltos; secciones sin ítems no se montan; estado seguro si todo oculto (200 + chrome + h1).
- **Dónde:** `src/app/(shop)/page.tsx`, `src/features/shop-home/components/home-view.tsx`, `products-section.tsx`, `why-us-section.tsx`, `payment-methods.tsx` (si necesitan adaptar props a tipos resueltos).
- **Test:** RTL/render: orden respetado, omitir visibles false/vacías, 200 con todas ocultas, h1 presente, sin chrome duplicado; a11y básica de landmarks/headings.
- **AC:** 07, 14, 30.

### T-12 — Carrusel accesible con `durationMs` y slides activos
- **Qué:** adaptar `HeroCarousel` (`src/features/shop-home/components/hero-carousel.tsx`) a slides resueltos (`{ id, src, alt, width, height, href|null, durationMs, active }`, `autoplay` global): filtra `active:false`; solo `active` pasan; autoplay usando `durationMs` del slide activo; `prefers-reduced-motion` desactiva/alarga autoplay; pausa hover/focus (conservar); flechas/dots solo con >1; teclado (`ArrowLeft/Right`); `aria-live`/roledescription existentes; `priority` solo primer slide; resto lazy; sin CLS (`width/height` persistidos); slide con destino `none`/roto no clickeable (imagen sin `<a>`); destino roto omitido por `getHomeView`.
- **Dónde:** `src/features/shop-home/components/hero-carousel.tsx` (y tipos de props).
- **Test:** componente: 0/1 slide sin controles; inactivos no render; `durationMs` respetado (fake timers); reduced-motion sin autoplay; pausa hover/focus; teclado; imagen priority solo primera; `none` sin anchor; `javascript:` nunca render.
- **AC:** 08, 13, 30.

### T-13 — Tarjetas de promoción con ribbon y precio batch
- **Qué:** `src/features/shop-home/components/product-card.tsx` admite props opcionales `ribbon: string | null` y `displayPrice` (precio batch resuelto/estado de error) sin romper el catálogo (sin `displayPrice` sigue montando `PriceSlot`); `ProductsSection` recibe ítems resueltos (producto, ribbon, precio) y muestra sección solo si hay renderizables; tarjeta muestra imagen/alt, nombre, categoría actual, ribbon como cinta superior (≤40, sin reemplazar badge), precio real server-side formateado con el mismo formateador del sitio, “Agotado”/“En stock”, link al PDP (sin CTA de compra directa); si precio falla, mismo estado de error de catálogo o ítem según política sin inventar monto; grid responsive.
- **Dónde:** `src/features/shop-home/components/product-card.tsx`, `products-section.tsx`.
- **Test:** RTL: ribbon, agotado visible con precio y link PDP, oculto no aparece, precio BOB/USD y rol coincide con resolver, estado de error de precio, sin `PriceSlot` en home (mock/spy), catálogo sigue con `PriceSlot`; a11y alt/labels.
- **AC:** 04, 07, 08, 09, 30.

### T-14 — `StoreHeader` real (categorías, logo, promo, menú, saldo real, móvil)
- **Qué:** adaptar `src/features/shop-home/components/store-header.tsx` (y `category-nav.tsx`, `header-utility-bar.tsx`, `promo-banner.tsx`) para recibir props resueltas por el layout: `categories` (labels DB + icon/description content, hasta 4 + “Ver todas” → `/catalogo`, ocultas omitidas, bloque oculto si `visible:false`/0), `menu` (≤6 links resueltos, ocultar si destino roto, `none` no ancla), `promo` (activa/null; inactiva no renderiza; `none` sin anchor), `logo` con fallback local `onError`, `logoAlt`, `currencyLabel` efectivo, `sellableCurrencies`, `walletBalanceCentavos: number | null` (null oculta; real formateado; sin mock), `cartCount` client-side desde `cart-store` (conservar). Mobile: drawer con mismas categorías/menú, `aria-expanded/controls`, focus trap, Escape/click fuera/retorno de foco, scroll interno; desktop nav igual que hoy. Búsqueda/selector de moneda existentes sin cambios de contrato.
- **Dónde:** `src/features/shop-home/components/{store-header,category-nav,header-utility-bar,promo-banner}.tsx` (tipos de props propios, sin importar `data/shop-home`).
- **Test:** RTL: categorías orden/ocultas/tope 4 + ver todas; visible false; promo activa/inactiva; logo fallback (fireEvent error); guest sin saldo; logueado con saldo real; label moneda efectiva; menú roto oculto; links `none` sin `<a>`; drawer teclado/Escape/focus; sin overflow 375/768/1280 (revisión UI/E2E); sin `href="#"` generado.
- **AC:** 08, 10, 11, 30, 32.

### T-15 — `StoreFooter` real (grupos, none, redes, legales, WhatsApp, `{year}`)
- **Qué:** adaptar `store-footer.tsx` a props resueltas: `logo`, `description`, `groups` con links resueltos `{ label, href|null }` (destino `none` → texto `<span>`; roto oculto; `https` con `rel="noopener noreferrer"`; grupos sin links/red omitidos), `socials` (`url:null` → icono sin `<a>` con `aria-label`; network del set con iconos existentes/creados sin emoji), `copyright` con `{year}` reemplazado, `supportWhatsapp` desde settings (`null` oculta), `WordMark` conservado; **links legales** agregados desde `getPublishedLegalLinks()` (grupo Legal solo si hay ≥1; publicada visible, no publicada oculta; nunca `#`; dedupe con content); mobile columna única apilada, targets ≥44px, `min-w-0 break-words`, sin overflow.
- **Dónde:** `src/features/shop-home/components/store-footer.tsx` (+ `footer-icons` si hace falta).
- **Test:** RTL: `none` como texto sin anchor; grupo vacío oculto; red null sin link; URL externa rel; WhatsApp E.164 → `wa.me` y null → oculto; legal 2/1/0 publicadas (contract con helper); `{year}` reemplazado; no hay `href="#"` en HTML; mobile sin overflow.
- **AC:** 08, 12, 30, 35 (consumo legal).

### T-16 — Layout `(shop)` dueño único del chrome + migración de 11 páginas
- **Qué:** `src/app/(shop)/layout.tsx` async: obtiene `getShopChrome()` (publicada/default, support, legal, sesión, moneda efectiva/vendibles, saldo real SQL `ROUND(balance*100)::bigint` solo logueado o null), resuelve destinos del chrome y renderiza `SkipLink` + `StoreHeader` + `<main id="contenido" className="flex w-full flex-1 flex-col">` + `StoreFooter`; `export const dynamic = "force-dynamic"` o `await connection()` para no prerenderizar con label/sesión; verificar build de rutas dinámicas. Quitar `StoreHeader`/`StoreFooter` y props `shopHomeMocks` de las 11 páginas de `(shop)` (home, catálogo, categoría, producto, carrito, checkout, checkout/pago, checkout/pago/[token]/qr, pedido/[token], pedido/recuperar, soporte), sin duplicar `<main>` ni cambiar contenido de cada página; en `soporte/page.tsx` conservar `supportMocks` propio y canales de `getSupportContact`; `checkout/page.tsx` reemplaza `paymentMethods` mock por `PAYMENT_METHOD_ITEMS` (mantener APIs existentes de componentes; ver T-24/O1 para legal). `shopHomeMocks` queda solo fixture/seed (sin imports runtime de chrome en `(shop)`).
- **Dónde:** `src/app/(shop)/layout.tsx`, `src/app/(shop)/page.tsx` y las otras páginas de `(shop)`; `src/features/shop-home/data/chrome.ts`.
- **Test:** grep: `StoreHeader`/`StoreFooter` solo en layout/home components/UI tests (0 en páginas hijas); render/HTTP de muestra (`/`, `/catalogo`, `/productos/<slug>`, `/checkout`, `/pedido/<token>`, `/soporte`) con un solo header/footer y sin hydration errors; skip link; main único; `proxy` test HTTP `/` y `?_rsc=` con `Cache-Control: no-store`; assert estático sin `'use cache'` en exports de precio/moneda; presupuesto contador chrome ≤2 hit / ≤3 miss.
- **AC:** 14, 16, 28 (parcial), 30, 32, 35 (chrome no duplicado).

### T-17 — Footer/legal y WhatsApp en correos: verificación (sin cambios)
- **Qué:** **[BLOQ-O3 / solo verificación]** confirmar con `rg` que `TU_NUMERO`, `WHATSAPP_PHONE_NUMBER`, `buildWhatsAppHref`, `WHATSAPP_PREFILL_MESSAGE` y `shopHomeMocks` no aparecen en `src/`, `data/`, `emails/` (chrome); correr `npm run test:email`. No editar `emails/**` (O3). Si el dev aprueba O3, se crea una unidad aparte con enmienda de `specs/plantillas-correo` + prop `legalLinks` y cableado en renderer productivo; no está en este plan base.
- **Dónde:** solo verificación; sin diff de `emails/**`.
- **Test:** `rg` + `test:email`.
- **AC:** 12 (`rg`/emails), 28 (correos compilan).

---

## Grupo 3 — Admin: acciones, imágenes, editor y preview (T-18..T-26)

> ~105 líneas · AC: 01–06, 15, 17–24, 27, 29, 30, 33–35

### T-18 — Extensión aditiva de `runAdminMutation` + auditoría home
- **Qué:** en `src/features/admin/data/admin-mutation.ts`: `AdminValidationError` acepta `code` opcional (default `VALIDATION_FAILED`); `MutationSpec` suma `errorCodes?: { validation?: ErrorCode; conflict?: ErrorCode; unavailable?: ErrorCode }` (defaults actuales) y `afterCommit?: () => void` (tras `COMMIT`, try/catch con log si falla); mapear `23505` al conflict configurado. Agregar `auditBeforeAfter` con `{ version, revision, contentHash, sections: string[] }` y `entityType='storefront_page'`; sin contenido completo ni PII. Verificar que los callers existentes no cambian.
- **Dónde:** `src/features/admin/data/admin-mutation.ts`.
- **Test:** unit/integración: defaults preservan `VALIDATION_FAILED`/`CATALOG_CONFLICT` para catálogo; home usa `HOME_INVALID`/`HOME_CONFLICT`; `afterCommit` corre tras commit y no rompe respuesta si lanza; audit en TX con shape acotado.
- **AC:** 17, 18, 24 (base), 27.

### T-19 — DAL admin de home (save/publish/restore/editor data)
- **Qué:** `src/features/admin/data/home.ts`:
  - `getHomeEditorData()`: draft/published/versiones (`version,status,created_by,created_at,published_at,change_kind,restored_from_version,revision`; autor/last editor desde JOIN users + `audit_log`), categorías (activas/ocultas no borradas) para selector, `supportWhatsapp` actual desde `getSupportContact` (solo lectura), productos seleccionados con precio actual de catálogo en solo lectura (resolver server-side para rol/moneda del admin), `nextVersion`/estado; authz admin.
  - `saveHomeDraft({ content, revision })`: Zod completo + precheck precio; TX con `SELECT ... FOR UPDATE` draft/fila; validación de existencia de destinos (productos/categorías no borrados → oculto warning; page fija o `content_pages` publicada; si no 422 `HOME_INVALID` con `fields`); canonicalizar + hash; `UPDATE page_versions SET content=$1::jsonb, revision=revision+1, change_kind='save' WHERE id=$draftId AND status='draft' AND revision=$expected RETURNING ...` (0 filas → 409 `HOME_CONFLICT`); `UPDATE storefront_pages SET updated_at=now()`; audit `home.draft_save`; devolver `{ revision, savedAt }`; no tocar published, no invalidar tag.
  - `publishHome({ revision })`: lock página/draft; `revision` mismatch → 409; revalidar Zod+dests → 422; guardia no-op (draft con mismo `contentHash` que publicada vigente → 409 HOME_CONFLICT, evita doble publish concurrente AC-HE-20); archivar publicada, promover draft a published (`published_at=now()`, `change_kind='publish'`), crear nuevo draft copia (`version=MAX+1`, `status='draft'`, `revision=1`, `change_kind='save'`, `created_by=actor`); `storefront_pages.updated_at`; audit `home.publish`; devolver `{ publishedVersion, newDraftVersion }`; `afterCommit` invalida `home:published` + `revalidatePath("/")`.
  - `restoreHomeVersion({ version, revision })`: lock; `revision` mismatch → 409; versión de `home` inexistente → 404 `HOME_VERSION_NOT_FOUND`; validar content origen → 422; archivar draft actual; insertar nuevo draft copia con `version=MAX+1`, `status='draft'`, `revision=1`, `change_kind='restore'`, `restored_from_version=$version`, `created_by=actor`; audit `home.restore` con `before` resumido / `after` `{restoredFrom, newDraftVersion, revision:1, contentHash, sections}`; publicada intacta; no invalidar tag público; devolver `{ draftVersion, restoredFrom }`.
  - `searchHomeProducts(query)` (o en `home-products.ts`): authz admin + rate limit + `q` 2..60/`limit ≤20`; SQL parametrizado ILIKE escapado, `deleted_at IS NULL`, incluye ocultos, devuelve `{id,title,slug,status,category,isFeatured,image}`; no cambia contratos admin-core.
- **Dónde:** `src/features/admin/data/home.ts`, `home-products.ts` (si se separa).
- **Test:** integración PG nivel 3: round-trip save; validación destinos (oculto warning, borrado/inexistente 422, page borrador 422, page publicada OK); canonical/audit shape; publish atómico y nuevo draft rev 1; restore draft/restaurado/publicada intacta/histórico inmutable/404/409; concurrencia real dos conexiones: saves misma rev → 1 OK+409, publish vs publish → 1, save vs publish → 1, sin doble draft/published, perdedor no audita; rollback ante fallo inyectado; `audit_log` inmutable; no DELETE.
- **AC:** 01, 02, 03, 04, 06, 17, 18, 19, 20, 21, 22 (datos), 24, 27, 34 (guardado).

### T-20 — Firma de subida delegada a `paginas-html`
- **Qué:** **[BLOQ-Q1]** `src/features/admin/data/home-image.ts` + `signHomeImageUpload` en actions: `runAdminMutation` (authz admin, rate limit 10/min bucket `admin:home_image_sign:<userId>`, audit `home.image_sign` acotado sin firma/secreto); delega en el firmador compartido `src/lib/cloudinary/sign-upload.ts` (nombre/export según Q1), sin HMAC propio ni lectura de `CLOUDINARY_API_SECRET` fuera de lo que haga el firmador; devuelve `{ cloudName, apiKey, timestamp, folder, allowedFormats, maxBytes, signature }`; formatos `jpg,png,webp`, max 5 MB, folder/transformation de saneo; faltante de env → 503 `HOME_UPLOAD_UNAVAILABLE`; nunca devuelve/loguea `api_secret`. Validación de `ImageSource` cloudinary al guardar (public_id regex sin `..`, format allowlist, width/height >0, URL construida empieza con `https://res.cloudinary.com/<cloudName>/`).
- **Dónde:** `src/features/admin/data/home-image.ts`, `src/features/admin/actions/home.ts` (o `home-image.ts` action).
- **Test:** test de action: admin OK (shape sin secreto), faltante env → 503, no-admin 401/403, rate limit 429 + Retry-After; assert estático de que no hay HMAC/`createHmac`/`CLOUDINARY_API_SECRET` duplicado en `src/features/shop-home`/`admin/data/home-image`; unit de validación public_id/imagen; checklist manual de upload real (fuera CI) documentado en verify.
- **AC:** 05, 23, 24 (`home.image_sign`), 29, 33, 35 (delegación).

### T-21 — Server Actions de home y errores RFC 9457
- **Qué:** `src/features/admin/actions/home.ts` (`"use server"`): `getHomeEditorData`, `searchHomeProducts`, `saveHomeDraft`, `publishHome`, `restoreHomeVersion`, `signHomeImageUpload`; todas usan `adminDeps()`/`runAdminMutation`/`requireAdmin` con logs de seguridad existentes; devuelven `ActionResult` del repo (`ok/data` o `error:{code, correlationId, fields?}`), 401/403 sin escribir ni auditar, 429 con Retry-After, 404/409/422 según contrato; sin filtrar SQL/stack/internals.
- **Dónde:** `src/features/admin/actions/home.ts`.
- **Test:** unit/contract de mapeo de errores y `ActionErrorShape`; test de authz 401/403 por action (sin escritura/audit); `sdd:arch` sin violaciones de capas.
- **AC:** 15, 23, 27, 29.

### T-22 — Vista previa `/admin/home/preview` (401/403/200, `?version`, noindex/no-store)
- **Qué:** **[diseño D8/O2]** `src/app/(admin)/admin/home/preview/route.ts`: `getSession()`; sin sesión → 401, no admin → 403 (logs `authn_missing`/`authz_denied`); valida `?version` (entero ≥1; inválido → 404/422 claro); admin → `NextResponse.rewrite` a `/admin-preview/home` con query preservada + headers `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`. Página interna `src/app/(preview)/admin-preview/home/page.tsx` (`dynamic="force-dynamic"`, metadata robots noindex): revalida sesión admin (defensa); lee draft actual o `?version=N` de `home` (o publicada si no hay draft; `DEFAULT_HOME_CONTENT` si ninguna) **sin caché** (`getPublishedHome` no se usa para draft); renderiza chrome + `HomeView` completo en modo preview con banner “Vista previa — no publicado”, marcas de destinos rotos/no publicados, links no navegables/no mutaciones; pública jamás lee draft/query/cookie preview.
- **Dónde:** `src/app/(admin)/admin/home/preview/route.ts`, `src/app/(preview)/admin-preview/home/page.tsx`, componente preview (`src/features/admin/components/admin-home-preview.tsx` o en shop-home con prop `preview`).
- **Test:** HTTP con cookies: sin sesión 401 (o según contrato; exactamente 401 del handler), customer/reseller 403, admin 200 con centinela del draft; pública no contiene centinela; headers no-store/noindex; `?version=N` admin 200 y customer 403; versión inexistente 404; no hay lectura de draft desde `/`.
- **AC:** 15, 18 (preview), 22 (“Ver”), 23 (preview), 27, 29, 30.

### T-23 — UI editor `/admin/home` + historial
- **Qué:** ruta `src/app/(admin)/admin/home/page.tsx` (`dynamic="force-dynamic"`, authz servidor + `getHomeEditorData`), `src/features/admin/components/admin-home-view.tsx` y subcomponentes `admin-home-*.tsx`:
  - estado visible “Publicado vN” + “Borrador (revisión R)” + “Cambios sin guardar”; Guardar borrador / Vista previa (link `/admin/home/preview`) / Publicar (deshabilitado si cambios sin guardar, errores o sin cambios vs publicada) / Historial; `aria-live` al guardar/publicar/publicar error.
  - secciones: reordenar con botones subir/bajar etiquetados (teclado), toggle visible; hero slides (alta/baja/reorden, activo, durationMs 2000..15000, imagen/alt, destino); promociones con buscador server-side `searchHomeProducts` (debounce, limit ≤20, estado activo/oculto “se ocultará en el home”, categoría actual, ribbon ≤40, precio actual en solo lectura con leyenda “precio de catálogo, no editable”, sin inputs de precio/moneda); why_us (visible/título/subtítulo/features 1..6); payments (visible/label; ítems read-only); header (logo/logoAlt, menú ≤6 con editor de destinos, promo, categorías ≤8 icon/description); footer (descripción, grupos ≤6/links ≤8 con destinos, redes ≤6 con `url` nullable, copyright con ayuda `{year}`); WhatsApp solo lectura con link a `/admin/configuracion`.
  - editor de destinos por tipo (`none/product/category/page/url`) con validación inline y errores de servidor por path; errores por campo con `aria-describedby` + resumen `role="alert"`; 409 banner “Recargar versión” + conservar copia local solo comparación; dropzone Cloudinary (drag/click, progreso, rechazo tipo/tamaño, preview+alt; deshabilitado con explicación si `HOME_UPLOAD_UNAVAILABLE`; “pegar URL https” con carga de imagen para width/height y error si no carga).
  - Historial: tabla versión/estado/autor/fecha/`change_kind`/`restored_from_version`; “Ver” → `/admin/home/preview?version=N`; “Restaurar” con confirmación → `restoreHomeVersion` (crea draft); sin “Borrar”.
  - nav admin: agregar `/admin/home` a `src/features/admin/components/admin-shell.tsx`/sidebar/iconos existentes; estilo con lenguaje visual admin actual (sin componentes nuevos de diseño).
- **Dónde:** `src/app/(admin)/admin/home/page.tsx`, `src/features/admin/components/admin-home-*.tsx`, nav admin.
- **Test:** RTL: validaciones inline/`role=alert`, reorder teclado, toggles, sin inputs price/currency, WhatsApp solo lectura link CFG, conflict UI, dropzone deshabilitado/URL, historial Ver/Restaurar sin Borrar; E2E local flujo guardar→preview→publicar→público; a11y label/foco/roles; sin overflow 375/768/1280; sin `any`.
- **AC:** 02, 03, 04 (UI sin precio), 05 (UI), 17, 18, 19, 20 (UI), 21 (UI), 22, 27, 30, 33 (estado editor).

### T-24 — Links legales en checkout documental **[BLOQ-O1 / PATH-DEBT]**
- **Qué:** reemplazar en `checkout/page.tsx:41-42` y `checkout/pago/page.tsx:43-45` la derivación desde `shopHomeMocks.footerGroups` por `getPublishedLegalLinks()` **[BLOQ-Q1]**; pasar hrefs publicados a `CheckoutViewClient`/`CheckoutPaymentClient`. Para “no publicada = oculto, nunca `#`” se requiere enmienda de scope para `src/features/checkout/components/checkout-view-client.tsx` y `checkout-payment-client.tsx` (props `termsHref?: string|null`, `privacyHref?: string|null` + render condicional sin anchor). **No ejecutar sin decisión del dev (O1/Q2).** No pasar `"#"`.
- **Dónde:** `src/app/(shop)/checkout/page.tsx`, `src/app/(shop)/checkout/pago/page.tsx`; `[PATH-DEBT]` componentes checkout si se aprueba.
- **Test:** HTTP con `terminos` publicada/borrador: link visible solo si publicada, 0 `href="#"`; no regresión checkout/checkout-pago.
- **AC:** 12 (legal en checkout), 28 (checkout verde), 34.

### T-25 — Documentación de entorno y scripts
- **Qué:** verificar/actualizar `.env.example` con `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` comentados/vacíos (sin valores, API_SECRET server) si faltara documentación; agregar scripts `seed:home-editable`, `test:home-editable` y `scripts/run-home-editable-tests.mjs` (patrón de `run-*-tests.mjs`: preflight `DATABASE_URL_TEST`, guardas de DSN de test, BD test). No agregar dependencias.
- **Dónde:** `.env.example` (si aplica), `package.json`, `scripts/run-home-editable-tests.mjs`.
- **Test:** `npm run test:home-editable` corre en BD test y falla claro sin DSN; `test:env`/`audit-env` existente si aplica; check `NEXT_PUBLIC_*` sin secretos.
- **AC:** 28, 33.

### T-26 — Suite `tests/home-editable/**` (nivel 1/2/3 + seguridad + UI)
- **Qué:** implementar tests de todos los niveles según design D11: unit (schema/límites/forbidden keys/destinos/imágenes/canonical/hash/carrusel/footer/header/batch prices), integración PG (migración/seed idempotente/save-publish-restore/concurrencia/audit/authz/fallbacks/presupuesto contador con 0/4/8 promos y guest/logged/preview 401-403-200/noindex/no-store/legal helper contract/WhatsApp data), seguridad (mass assignment, IDOR page/version, XSS/url, secreto ausente, rate limit, CSRF patrón, logs sin PII), componente/UI/a11y, `rg` de limpieza (`TU_NUMERO`/`buildWhatsAppHref`/`shopHomeMocks` en chrome, sin `dangerouslySetInnerHTML` nuevo, sin `'use cache'` en precio/moneda). Tests de no-regresión de catálogo/admin/storefront/checkout/email.
- **Dónde:** `tests/home-editable/**`, `tests/admin/**` (si extiende), `scripts/run-home-editable-tests.mjs`.
- **Test:** suite verde completa + `EXPLAIN` de queries nuevas registrado en verify; comparar presupuesto.
- **AC:** 01–35 (cobertura integral; ver tabla).

---

## Grupo 4 — Verificación, regresiones y cierre (T-27..T-30)

> ~45 líneas · AC: 28, 29, 30, 32, 33, 34, 35 (verificación)

### T-27 — Seguridad estática y revisión de cumplimiento
- **Qué:** auditar código implementado contra AC-HE-29/23/24/33/35: `rg` de `dangerouslySetInnerHTML`, `TU_NUMERO`, `buildWhatsAppHref`, `CLOUDINARY_API_SECRET`/`api_secret` en cliente/respuestas, `createHmac` fuera del firmador compartido; assert de que `signHomeImageUpload` delega en `src/lib/cloudinary/sign-upload.ts` y el footer consume `getPublishedLegalLinks()` (sin sanitizer/SiteFooter/HMAC propios); confirmar que `paginas-html` no fue tocado por esta feature; revisar logs/audit sin PII/contenido completo/secreto; IDOR (`pageId` inexistente en actions); CSRF/rate limits; sin fetch server-side de URLs.
- **Dónde:** revisión + tests estáticos en `tests/home-editable/**`.
- **Test:** asserts estáticos + suite de seguridad; `test:pg-grants`.
- **AC:** 23, 24, 29, 33, 35.

### T-28 — Rendimiento y no-store
- **Qué:** correr contador de queries con home anónimo/logueado (≤14/≤16), chrome hit/miss (≤2/≤3), promos 0/4/8 (mismo número: ≤2 productos + ≤3 precios); p95 local de datos (registrar, no gate si ruidoso); `EXPLAIN` de queries nuevas; verificar cache hit de contenido 0 queries y TTL 300 s; test HTTP/RSC `/` y `?_rsc=` con `Cache-Control: no-store`; assert de que `Vary: Cookie` solo no se usa como mecanismo; BOB vs USD respuestas distintas request-time.
- **Dónde:** `tests/home-editable/**` + reporte de verify.
- **Test:** falla si supera presupuesto; registro de mediciones en `verify.md`.
- **AC:** 16, 32, 04 (moneda/rol), 07 (0/8 promos).

### T-29 — Regresiones completas y build
- **Qué:** correr `npm run build`, `npm run lint`, `npm run sdd:arch`, `npm run test:unit`, `npm run test:integration`, `npm run test:admin-suite`, `npm run test:catalogo`, `npm run test:storefront`, `npm run test:migrations`, `npm run test:pg`, `npm run test:pg-grants`, `npm run test:email`, `npm run test:home-editable`; smoke catálogo `shopHomeMocks.products` 24–30; verificar que correos compilan sin `buildWhatsAppHref`/`TU_NUMERO`; higiene: si una suite deja modificados los `schema.sql` canónicos, devolverlos a HEAD con `git show HEAD:<ruta> > <ruta>` (solo esos 2 archivos) y reportarlo; no debilitar asserts ni agregar `any`.
- **Dónde:** sin código nuevo; evidencia en recibo/verify.
- **Test:** todos los gates verdes.
- **AC:** 28 (y regresión transversal).

### T-30 — Verificación SDD, sellos y cierre documental
- **Qué:** `sdd-verify` con `verify.md` (matriz AC-HE-01..35 ↔ tarea ↔ test/evidencia), sellos antes/después de `spec.md` (no re-sellar design/tasks salvo que el flujo lo exija), desvíos (BD test `playnex_designhome_test` vs nombre de spec, decisiones O1/O2/O3/Q1), deuda técnica y preguntas abiertas; `npm run sdd:verify` sobre lo stageado; commit sin atribución a IA y con solo `specs/**` si esta unidad es documental; para apply, commits por unidad solo con archivos del scope y sin trailers.
- **Dónde:** `specs/home-editable/verify.md` (fase posterior), recibo.
- **Test:** `npm run sdd:verify` verde.
- **AC:** cierre de todas.

### T-31 — Unidades condicionales si el dev aprueba enmiendas
- **Qué:** **solo si** el dev responde afirmativamente: (a) O1/Q2 → ampliar scope checkout components y desbloquear T-24; (b) O3/Q3 → enmienda `specs/plantillas-correo` y unidad `EmailShell legalLinks` + renderer; (c) Q1 → fijar imports exactos de `paginas-html` y ajustar T-06/T-20/T-24; (d) O2 → si rechaza Route Handler, ampliar scope `admin/layout.tsx` o aceptar redirect 307 documentando desvío. Sin respuesta, estas quedan como deuda explícita y T-17/T-24 permanecen bloqueadas.
- **Dónde:** según decisión.
- **Test:** los de la unidad que corresponda.
- **AC:** 12/34/35/15 según decisión.

---

## Trazabilidad AC → tarea(s)

| AC | Tarea(s) primaria(s) | Evidencia de test |
|---|---|---|
| AC-HE-01 esquema estricto | T-03, T-19, T-26 | unit schema + integración save 422/fields sin audit |
| AC-HE-02 límites | T-02, T-03, T-26 | tabla límites 0/máx/exceso, JSON >256KB |
| AC-HE-03 destinos | T-03, T-06, T-19, T-26 | unit + integración producto/categoría oculto vs borrado |
| AC-HE-04 precio no editable | T-02, T-03, T-09, T-10, T-13, T-23 | negativos `price` en cualquier profundidad, precio real server rol/moneda, sin importes en JSON/audit, batch parity |
| AC-HE-05 imágenes | T-08, T-20, T-23, T-26 | action firma sin secreto, formatos/tamaño, URL inválida, asset allowlist, public_id, alt, logo fallback |
| AC-HE-06 schemaVersion/forward | T-02, T-03, T-19 | unit schemaVersion 2 mensaje claro; seed escribe 1 |
| AC-HE-07 orden/visibilidad | T-10, T-11, T-26 | render orden/ocultas/vacías; 200 con todas ocultas + h1 sr-only |
| AC-HE-08 destino roto | T-06, T-10, T-11, T-12, T-13, T-14, T-15 | integración/render producto borrado/categoría oculta entre guardar y render; `none` sin ancla |
| AC-HE-09 promo agotada | T-06, T-09, T-10, T-13 | render agotado con precio real + categoría + PDP, no oculto |
| AC-HE-10 categorías header | T-10, T-14 | RTL desktop/móvil orden, tope 4 + Ver todas `/catalogo`, oculta/visible false omitida |
| AC-HE-11 header | T-08, T-10, T-14, T-16 | logo/alt/fallback, menú ≤6, promo activa, moneda efectiva, saldo real guest null sin 125_500, cart client |
| AC-HE-12 footer | T-06, T-10, T-15, T-17, T-24 | grupos/links/none/redes null, WhatsApp settings/null, `rg` sin TU_NUMERO, legal helper 2/1/0, `{year}`, grupo vacío |
| AC-HE-13 carrusel | T-12, T-26 | componente durationMs/autoplay/reduced-motion/pausa/0-1/priority/sin CLS |
| AC-HE-14 chrome 11 páginas | T-11, T-16, T-26 | grep 0 imports chrome en páginas hijas + HTTP muestra 1 header/footer sin hydration errors |
| AC-HE-15 preview | T-22, T-26 | HTTP cookies 401/403/200 centinela, pública sin centinela, noindex/no-store, `?version` |
| AC-HE-16 no-store/query budgets | T-05, T-09, T-16, T-28 | contador queries, HTTP `/` y `?_rsc=` no-store, `rg` sin `'use cache'` en precio/moneda |
| AC-HE-17 editor | T-19, T-23, T-26 | UI guardar/publicar/historial/preview, estado draft/published/revisión, reorder teclado |
| AC-HE-18 draft aislado | T-05, T-19, T-22, T-23 | guardar no toca published; pública nunca muestra draft/centinela |
| AC-HE-19 publicar atómico | T-19, T-26 | integración TX: archiva/promueve/nuevo draft rev1/audit; fallo revierte todo; solo tras commit público cambia |
| AC-HE-20 concurrencia 409 | T-19, T-26 | PG dos conexiones: saves/publishes/save-vs-publish → 1 efecto, perdedor 409 sin audit, sin doble draft/published |
| AC-HE-21 restaurar | T-19, T-23, T-26 | integración restore draft change_kind/restored_from/revision1, pública intacta, histórico inmutable, 404/409 |
| AC-HE-22 historial | T-19, T-22, T-23, T-26 | lectura versiones con autor/fecha/tipo; Ver/Restaurar; sin Borrar; 1 audit por acción |
| AC-HE-23 authz | T-20, T-21, T-22, T-23, T-27 | tests actions/HTTP 401/403/429 sin escritura/audit; logs authn/authz |
| AC-HE-24 auditoría | T-18, T-19, T-20, T-26, T-27 | integración 1 fila TX por acción, before/after resumido sin PII/JSON, 409/422 sin audit, UPDATE/DELETE fallan |
| AC-HE-25 seed | T-07, T-26 | integración DB vacía/idempotencia/snapshot paridad/8 categorías/destacados/sin settings/sin productos inventados |
| AC-HE-26 migración | T-04, T-25 | `test:migrations`, `test:pg`, grants, schema actualizado, sin DROP/TRUNCATE/datos, número dinámico, rollback documentado |
| AC-HE-27 errores | T-01, T-18, T-19, T-21, T-23 | contrato códigos 409/422/404/503, `fields`/`correlationId`, UI clara sin internals |
| AC-HE-28 sin regresiones | T-16, T-17, T-24, T-29 | `build`, `lint`, suites catálogo/admin/storefront/checkout/entrega, smoke `shopHomeMocks.products` 24–30, correos compilan |
| AC-HE-29 seguridad | T-03, T-08, T-20, T-21, T-22, T-23, T-26, T-27 | XSS/URLs, sin `dangerouslySetInnerHTML`, sin fetch URL usuario, sin secreto respuesta/DOM/log, sin IDOR, CSRF/rate limit, logs sin PII |
| AC-HE-30 accesibilidad/visual | T-11–T-15, T-23, T-26 | revisión UI/a11y AA, teclado reorder, labels/aria-live/foco, sin CLS, 375/768/1280 sin overflow, carrusel accesible |
| AC-HE-31 degradación | T-05, T-06, T-10, T-26 | sin publicada → default 200; DB caída → default+log 200; WhatsApp null oculta; fallo promo oculta/error; Cloudinary sin secreto → dropzone off + URL HTTPS |
| AC-HE-32 no-store y shell | T-10, T-16, T-28 | JSON cacheado sin importes/label; test HTTP `/` + `?_rsc=` no-store; documenta `Vary: Cookie` no alcanza |
| AC-HE-33 env | T-20, T-23, T-25, T-27 | `.env.example` sin valores, 503 fail-closed, `NEXT_PUBLIC_*` sin secretos, editor explica estado |
| AC-HE-34 destino page → content_pages | T-03, T-06, T-19, T-24, T-26 | unit/integración/render: publicada OK `/terminos`, borrador/despublicada/inexistente 422, despublicada entre guardar y render oculta, fix map OK, sin paths arbitrarios |
| AC-HE-35 consumo activos paginas-html | T-06, T-15, T-16, T-20, T-27 | assert estático sin sanitizer/SanitizedHtml/HMAC propios; footer consume helper; `signHomeImageUpload` delega; `paginas-html` no toca footer/11 páginas |

## Archivos fuera de scope (deuda de paths abierta)

| Archivo | Tarea | Motivo | Decisión |
|---|---|---|---|
| `src/features/checkout/components/checkout-view-client.tsx` | T-24 | Hacer `termsHref`/`privacyHref` nullable para ocultar link legal no publicado (O1) | **Pendiente dev**; no ejecutar hasta enmendar scope o aceptar deuda |
| `src/features/checkout/components/checkout-payment-client.tsx` | T-24 | Ídem | **Pendiente dev** |
| `src/features/checkout/lib/email/**`, `emails/**` | T-17 (solo verificación) / T-31 | Enlace legal de correo pertenece a `plantillas-correo` + `paginas-html` (O3) | Recomendación: solo verificación; no editar |
| `src/app/(admin)/admin/layout.tsx` | T-22 alternativa | Solo si el dev rechaza el Route Handler de preview y exige 403 tocando layout (O2) | Recomendación: Route Handler + rewrite (no tocar layout) |
| `src/features/paginas-html`/`content-pages` (si el design de `paginas-html` difiere de la lectura directa) | T-06, T-20, T-24 | Dependencia Q1 | Alinear imports al mergear `paginas-html` |

## Lectura (prueba)

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
Lectura: .cursor/rules/sdd-pipeline.mdc 1a6e1e24

## Checkpoint

Tasks **no selladas**, pendientes de aprobación del dev junto con `design.md`. No se inicia `apply` hasta OK explícito y respuesta a O1/O2/O3/Q1 (o aceptación documentada de las deudas/bloqueos).
