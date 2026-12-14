# Explore — Home editable desde Admin

> Feature: `home-editable` · Worktree: `/root/proyectos/playnex-spec-home` (rama `spec/home-editable`, base `origin/main` @ `d81cb8e`).
> Fase: `sdd-explore` — solo lectura sobre `src/`, `data/`, `db/`, `emails/`, `tests/`, `specs/`. Única escritura: este archivo.
> Runtime declarado: **Next.js 16.4.6 self-hosted** (`next.config.ts:5` → `output: "standalone"`, Dockerfile multi-stage, 1 réplica en Dokploy, **sin CDN**). Next es 16.4.6 (`package.json` dependencies) — dentro de soporte.
>
> **Reconciliación 2026-12-14 (R1–R6):** `specs/paginas-html` ya existe y es dueña de `content_pages`/`content_page_versions`, sanitizer, `SanitizedHtml`, firmador Cloudinary compartido (`src/lib/cloudinary/sign-upload.ts`) y `getPublishedLegalLinks()`. `home-editable` los consume: no crea sanitizer/SanitizedHtml/firmador propios (`signHomeImageUpload` delega en el firmador compartido; R1). El footer es propiedad de `home-editable` (grupos y links editables) y consume el helper legal; `paginas-html` no crea `SiteFooter` ni toca las 11 páginas/layouts (R2). `storefront_pages`/`page_versions` quedan reservadas a `home-editable` (R3). El destino `page` resuelve contra `content_pages` publicadas (R4). Ninguna migración fija número: `NNNN_home_editable.sql`, siguiente libre al mergear (main hoy `0023`); los tests calculan el número (R5). `store_settings.support_whatsapp` **YA existe** con CHECK E.164 en `db/schema.sql:1234,1237`; no se crea ni se asume que falta (R6). `specs/plantillas-correo` **ya está en `main`** y su enmienda quedó aplicada.

## Memoria previa consultada

- **#335 Storefront explore (riesgo ALTO)** → el backend de venta real existe con tests, pero el chrome del sitio (`StoreHeader`/`StoreFooter`) y el home se alimentan de `data/shop-home.ts`. Consecuencia: **el contenido del home es 100 % mock en runtime**; hacerlo editable no toca el camino de dinero, pero sí el borde público. Confirmado en el repo (ver PASO 0).
- **#310 Header CategoryNav + catálogo** → el header muestra `categories.slice(0, 4)` + "Ver todas", selector de moneda + saldo, y `PromoBanner`. Verificado: `category-nav.tsx:6` (`HEADER_CATEGORY_LIMIT = 4`), `store-header.tsx:114-116,130-160`, `promo-banner.tsx:12`. Implica: cualquier contenido editable del header choca con el alto fijo de esa fila.
- **#263/#270 shop-home archivado** → Header/Footer se **reusan** en todas las páginas y no se editan en esa feature. Verificado: 22 consumidores de cada uno (blast radius abajo). Implica: tocar su contrato de props toca 22 páginas, no una.
- **#1727/#1731/#1733/#1735 `plantillas-correo`** → patrón borrador/versiones/auditoría que el dev pide replicar. Verificado contra `specs/plantillas-correo/spec.md` (D1–D14, `email_templates` + `email_template_versions`, audit, conflicto 409). Implica: hay un molde escrito y reciente para una pantalla de contenido editable.
- **#1729 `moneda-region`** → moneda efectiva (cookie > default configurable) y, clave acá, **D6: el shell cacheado no puede contener el label de moneda ni importes**. Verificado en `specs/moneda-region/spec.md:207-221`. Implica: si el home pasa a ser data-driven, el punto de caché se vuelve parte del problema, no un detalle.
- **#1732 admin-core integrado a main 2026-12-13** → `/admin/productos`, `/admin/clientes`, variantes, categorías y FX con datos reales; `runAdminMutation` es el orquestador único. Verificado: `src/features/admin/data/admin-mutation.ts:144`, `catalog-admin-commands.ts:30-110`. Implica: la pantalla nueva debe colgarse de ese patrón, no inventar otro.
- **Sin resultados** para `"home editable storefront contenido"` en Engram (búsqueda directa, `project=playnexstore`). No hay memoria previa de esta feature.

## Resumen ejecutivo

El home actual es un **render estático de mocks**: `src/app/(shop)/page.tsx` compone `StoreHeader → HeroCarousel → FeaturedProducts → WhyUsSection → PaymentMethods → StoreFooter`, y **todo** sale de `data/shop-home.ts` salvo los productos destacados (que sí vienen de PostgreSQL vía `loadFeaturedProducts`) y el precio de cada tarjeta (que entra por `PriceSlot` dinámico).

Hallazgo mayor: **el esquema para lo que el dev pide ya existe desde la migración `0001`** — `storefront_pages` (fila `home`/`Inicio`) + `page_versions` (`status draft|published|archived`, `content jsonb`, `version`, `published_at`, índices únicos `uq_page_one_draft`/`uq_page_one_published`) — y **cero líneas de código lo usan** (`grep storefront_pages|page_versions` en `src/`, `data/`, `emails/`, `tests/`, `scripts/` → vacío). Es un borrador/publicado por JSON ya migrado, sin grants de app declarados y sin UI.

Segundo hallazgo: el contenido que el dev quiere editar (header, hero, features, métodos de pago, footer) **no vive en un layout**: cada una de las 22 páginas del shop instancia `StoreHeader`/`StoreFooter` a mano, con props tomadas de `shopHomeMocks`. Cualquier fuente data-driven de chrome se ejecuta por request en 22 páginas, no en una.

Tercero: hay un choque declarado con `moneda-region` D6. El label de moneda del header (`shopHomeMocks.currencyLabel = "BOB"`, `data/shop-home.ts:16`) está hoy **dentro del HTML del home**. `specs/moneda-region/spec.md:207-221` exige que "el shell cacheado por PPR **no** contiene importes ni el label de moneda", y mide la línea base: `cache-control: s-maxage=31536000`, `x-nextjs-cache: HIT`, `x-nextjs-prerender: 1` (`docs/ops/dokploy-estado.md:56-58`, `specs/moneda-region/explore.md:88-92`). Hacer el home editable **agranda** ese hueco si el contenido editable incluye el label de moneda o una promo con importes.

## Blast radius (codegraph)

Salida resumida de `codegraph impact` (índice en `/root/proyectos/ecommerce`, `.codegraph/` presente; código idéntico a `origin/main` @ `d81cb8e` para home/header/footer/admin).

| Símbolo | Afectados | Consumidores que importan |
|---|---|---|
| `shopHomeMocks` (`data/shop-home.ts:14`) | 15 símbolos | **10 páginas** (`/`, `/catalogo`, `/categoria/[slug]`, `/carrito`, `/checkout`, `/checkout/pago`, `/checkout/pago/[token]/qr`, `/pedido/[token]`, `/pedido/recuperar`, `/soporte`, `/productos/[slug]`) **+ `emails/components/email-shell.tsx:12,23`** (lee `footerGroups` para los links legales del correo) y `emails/*.tsx`. Es la dependencia más ancha de la feature después de `StoreHeader`. |
| `StoreHeader` (`store-header.tsx:50`) | 34 símbolos / **22 callers** | Páginas + funciones: `ShopHomePage`, `CatalogoPage`, `CategoriaPage`, `ProductDetailPage`, `CartPage/Body`, `CheckoutPage/Body`, `CheckoutPagoPage/Body`, `CheckoutPagoQrPage`, `PedidoPage`, `PedidoRecuperarPage`, `SupportPage`. Rutas: `/`, `/catalogo`, `/categoria/:slug`, `/productos/:slug`, `/soporte`, `/carrito`, `/checkout`, `/checkout/pago`, `/checkout/pago/:token/qr`, `/pedido/:token`, `/pedido/recuperar`. **Sin tests dentro de 3 hops.** |
| `StoreFooter` (`store-footer.tsx:12`) | 34 símbolos / **22 callers** | Los mismos 22. **Sin tests dentro de 3 hops.** |
| `HeroCarousel` (`hero-carousel.tsx:20`) | 2 callers | Solo `src/app/(shop)/page.tsx:38`. Sin tests. |
| `ProductsSection` (`products-section.tsx:10`) | 2 callers | `page.tsx:89` (y el símbolo de sección). Sin tests. |
| `ProductCard` (`product-card.tsx:14`) | 9 símbolos / 4 consumidores | `ProductsSection:40`, `category-product-grid.tsx:8` (grid del catálogo), `catalog-listing.tsx:42`. **Compartido con catálogo/categoría**: cambiar su contrato toca el listing, no solo el home. |
| `PriceSlot` (`price-slot.tsx:50`) | 7 símbolos | `ProductCard:54` y `category-product-grid.tsx` → cualquier cambio en el precio del home se replica en catálogo/categoría. |
| `loadFeaturedProducts` (`shop-home/data.ts:8`) | 4 símbolos | Solo `page.tsx:68` (`FeaturedProducts`). |
| `loadCatalogPage` (`category-listing/data.ts:31`) | 10 símbolos | `loadFeaturedProducts`, `catalog-listing.tsx:32,42`, `/catalogo`, `/categoria/[slug]`. Es el DAL del listado: si el home empieza a pedir "productos elegidos a mano", este es el punto de extensión o de divergencia. |
| `runAdminMutation` (`admin-mutation.ts:144`) | **129 símbolos** | Núcleo de toda mutación admin (categorías, productos, variantes, FX, settings, refunds, clientes, stock). Tocar su orden (sesión → rol → rate limit → validación → TX{mutación+audit} → invalidar) rompe todo el panel. |
| `insertAudit` (`src/lib/audit/insert-audit.ts:21`) | 58 símbolos | Chat, entrega, cuenta, auth Google, admin. Fuente única del INSERT en `audit_log`. |
| `updateSupportContact` (`admin/application/config.ts:90` + `admin/data/settings.ts:102`) | 7 + 6 símbolos | `update-settings.ts:13` (Server Action), `admin-config-view.tsx:149`, `tests/admin/settings.test.ts`. Es el patrón exacto de "leer/escribir un campo de `store_settings` con audit". |
| `updateSettings` (`catalog-admin-ops.ts:418`) | 28 símbolos | `catalog-admin-commands.ts:97`, `settings-actions.ts:6,10`, `/admin/configuracion`, tests catálogo/admin. |

Lectura del blast radius: **el home en sí tiene blast radius chico** (2 callers), pero **el chrome tiene blast radius máximo** (22 páginas, 0 tests). La asimetría define el riesgo: editar contenido del home ≠ tocar `StoreHeader`.

## Propiedades del cambio

| Propiedad | Pregunta | Respuesta (evidencia) |
|---|---|---|
| **Reversible** | ¿Se revierte con un revert o deja estado migrado? | **Parcial / no reversible en datos.** El código se revierte con un PR, pero un editor persiste contenido en DB. Si se reutiliza `page_versions` (ya migrada, `0001_baseline.sql:653-674`) **no hay migración nueva**; si se agrega modelo propio (p. ej. tablas por sección) sí hay migración y contenido escrito por el admin que sobrevive al revert. Riesgo mínimo **MEDIO** por infra. |
| **Quién consume** | ¿Alguien externo al repo depende de la respuesta/evento? | **No hay consumidor externo hoy.** El contrato es HTML público (SEO) y lo consume el browser. **Pero** `shopHomeMocks.footerGroups` también alimenta el correo (`emails/components/email-shell.tsx:23`): si el footer pasa a DB y el correo sigue leyendo el mock, quedan dos verdades de "links legales". No es contrato externo, es **divergencia interna**: hay que decidirla explícitamente. |
| **Cuándo corre** | ¿Corre sin humano? | **No en la lectura** (request-time render). Sí hay invalidación de caché al publicar (`revalidateTag`/`invalidateCatalog`, `src/lib/cache/catalog-cache.ts:9-16`) si el contenido se cachea. Sin cron. |
| **Qué volumen** | ¿Filas hoy / 12 meses? | Home: **1 página**, ~5 secciones, 3 slides, 3 features, 4 métodos de pago, 3 grupos de footer, 8 categorías en el nav (`data/shop-home.ts`). Productos: el home pide **hasta 8** (`HOME_FEATURED_LIMIT = 8`, `shop-home/data.ts:5`). Versiones: 1 borrador + 1 publicado por página (`uq_page_one_draft` / `uq_page_one_published`), historial acotado por uso. **No crece con datos de negocio**; crece con la edición. |
| **Dinero / auth / datos sensibles** | ¿Toca saldo, precio, permisos, sesión, PII? | **Indirectamente dinero y auth.** Dinero: el home muestra precios vía `PriceSlot` (resueltos en servidor) y el header muestra **saldo de billetera** (`walletBalanceCentavos`, `store-header.tsx:153-159`) y **selector de moneda** (`store-header.tsx:130-160`). Auth: todo el editor admin va detrás de `requireAdmin`. **NO** toca el resolver de precios ni el saldo si el editor se limita a copy/enlaces/destinos. Si el editor permitiera tocar "qué producto es destacado" o "qué precio se muestra", **sí** entraría al camino de dinero → riesgo ALTO. |
| **Infra** | ¿Migraciones/esquema/arranque/deploy? | **Depende de la decisión.** Reutilizar `storefront_pages`/`page_versions` (ya en `0001` y en `db/schema.sql:708-723`) → sin migración; **falta verificar grants** del rol app sobre esas tablas (los grants de `0001` son un bloque comentado, `0001_baseline.sql:768-772`). Modelo nuevo → migración aditiva + grants + `db/schema.sql`. En ambos casos se toca `src/features/admin/**` y `db/migrations/**`, que son **señales de gate** (`.cursor/sdd.paths.json:12,34`). |

## PASO 0 — inventario del home, header y footer actuales

### Orden real de render (`/`)

`src/app/(shop)/layout.tsx:1-7` **no** renderiza chrome: solo un `div` contenedor. El chrome lo pone la página.

| # | Sección | Componente (archivo:línea) | Props / datos | Origen de datos | Condición de render |
|---|---|---|---|---|---|
| 1 | Utility bar | `HeaderUtilityBar` (`header-utility-bar.tsx:16`) dentro de `StoreHeader` (`store-header.tsx:91`) | `UTILITY_MESSAGES` 3 textos hardcodeados (`:5-9`), `ROTATE_MS = 4000` (`:11`) | **Hardcode en componente** (no mock, no DB) | Siempre; con `prefers-reduced-motion` muestra los 3 juntos (`:44-48`) |
| 2 | Fila principal del header | `StoreHeader` (`store-header.tsx:50`) | `categories`, `currencyLabel`, `walletBalanceCentavos`, `cartCount`, `activePromo` (`:39-48`) | `shopHomeMocks` (desde `page.tsx:14-26`) | Siempre. Logo (`:99-111`), `CategoryNav` solo `lg:` (`:114-116`), buscador toggle (`:119-128,196-222`), selector moneda+saldo (`:130-160`), carrito (`:162-173`), Login (`:175-180`), menú móvil (`:182-191,224-250`) |
| 3 | Nav de categorías | `CategoryNav` (`category-nav.tsx:13`) | `categories.slice(0, 4)` (`:6,15`), layout `row`/`stack` | `shopHomeMocks.categories` (8 ítems, `data/shop-home.ts:18-75`) | Siempre (dentro del header); "Ver todas" → `/catalogo` (`:41-49`) |
| 4 | Promo banner | `PromoBanner` (`promo-banner.tsx:12`) | `HeaderPromo` (`activePromo`, `data/shop-home.ts:76-83`) | Mock | `null` o `active: false` → **no renderiza** (`:13`) |
| 5 | Hero carrusel | `HeroCarousel` (`hero-carousel.tsx:20`), invocado en `page.tsx:38` con `autoplayMs={6000}` | `slides` (3, `data/shop-home.ts:84-109`), `autoplayMs = 0` por defecto (`:20`) | Mock | `slides.length === 0` → `null` (`:110-112`). Flechas/dots solo con `>1` slide (`:25`, arrows `:194-211`, tablist `:217-247`) |
| 6 | Productos destacados | `FeaturedProducts` (`page.tsx:68`) → `ProductsSection` (`products-section.tsx:10`) | `title`/`subtitle` **hardcodeados** (`page.tsx:90-91`), `products` | **DB** vía `loadFeaturedProducts` (`shop-home/data.ts:8`) → `loadCatalogPage({pageSize: 8, featuredOnly: true})` → `products.is_featured` | `BusinessError` → `CatalogErrorState` (`page.tsx:78-84`); **lista vacía → no renderiza** (`:86`) |
| 7 | Tarjeta de producto | `ProductCard` (`product-card.tsx:14`) | `CatalogCardProduct` (`data/shop-home.types.ts:34-49`) | DB (card) + **precio dinámico** por `PriceSlot` (`:54`) | Precio: `PriceSlot` → `resolveVariantPrices` → `pickLowestPrice`; error → texto por `code` (`price-slot.tsx:24-31`) |
| 8 | Por qué elegirnos | `WhyUsSection` (`why-us-section.tsx:17`), invocado `page.tsx:47-51` | `title`/`subtitle` hardcodeados (`page.tsx:48-49`), `features` (3, `data/shop-home.ts:602-624`) | Mock | Siempre |
| 9 | Métodos de pago | `PaymentMethods` (`payment-methods.tsx:9`), invocado `page.tsx:53-56` | `label` hardcodeado (`page.tsx:54`), `methods` (4, `data/shop-home.ts:625-658`) | Mock (`/placeholders/pay-*.svg`, `unoptimized`, `:28-35`) | Siempre (lista vacía → `<ul>` vacío, sin guarda) |
| 10 | Footer | `StoreFooter` (`store-footer.tsx:12`), invocado `page.tsx:59-63` | `description`, `groups`, `copyright` (`:6-10`) | Mock (`data/shop-home.ts:659-687`) | Siempre. Logo+WordMark (`:21-33`), descripción (`:34`), **redes sociales hardcodeadas a `href="#"`** (`:38,47,56`), grupos (`:67-85`), barra copyright (`:89-94`) |

### `data/shop-home.ts` — inventario campo por campo

| Campo | Líneas | Contenido | ¿Editable hoy? |
|---|---|---|---|
| `cartCount` | 15 | `0` | No (y es solo default SSR; el badge real lo hidrata el store del carrito, `store-header.tsx:68-76`) |
| `currencyLabel` | 16 | `"BOB"` | No. **Es el label de moneda que `moneda-region` D6 prohíbe cachear** |
| `walletBalanceCentavos` | 17 | `accountMocks.user.saldoCentavos` = `125_500` (`data/account.ts:169`) | No. **Saldo de billetera mostrado a todos, incluidos invitados** |
| `categories` | 18-75 | 8 ítems: `gift-cards`, `streaming`, `recargas`, `gaming`, `billeteras`, `software`, `musica`, `entretenimiento`; cada uno `id/label/href/icon/description`; `href = /categoria/<id>` | No |
| `activePromo` | 76-83 | `promo-xbox-gift-week`, `active: true`, `href /categoria/gift-cards` | No |
| `slides` | 84-109 | 3 slides; `imageSrc /placeholders/slide-*.svg`, `href: "#"`, `1200×480` | No |
| `slidesSingle` | 110-119 | 1 slide — **fixture de verificación, sin ningún uso en app ni tests** (`grep slidesSingle` → solo `data/shop-home.ts` y el tipo) | No |
| `products` | 120-601 | **30 productos** mock (`prod-*`) con `price`, `stock`, `badge`, `platform`, `soldCount` | No. **El home no los usa** (los destacados salen de DB); los usa `filter-sort-products.smoke.mjs:87` |
| `features` | 602-624 | 3 (`feat-security`, `feat-qr`, `feat-support`), `icon` + `title` + `description` | No |
| `paymentMethods` | 625-658 | 4 (`transfer`, `qr`, `card`, `wallet`), SVG placeholder | No |
| `footerGroups` | 659-684 | 3 grupos: **Tienda** (`/catalogo`, `#`, `#`), **Cuenta** (`#`×3), **Legal** (`#`×3) | No. **Consumido también por el correo** |
| `footerDescription` | 685-686 | copy de marca | No |
| `copyright` | 687 | `"© 2026 PlayNexStore..."` (año fijo) | No |

### Comportamiento actual que la feature no puede romper

- **Carrusel**: `autoplayMs` por defecto `0`, el home pasa `6000` (`page.tsx:38`). Autoplay **se apaga** con `prefers-reduced-motion` (`hero-carousel.tsx:36-43,57-61`) y **pausa** con hover/focus (`:119-126`). El scroll usa `scrollIntoView` sobre el contenedor con scroll-snap; `handleScroll` recalcula el índice (`:92-108`). Teclado ←/→ (`:80-90`). **Con 1 slide no hay flechas ni dots** (`:25`) y el slide ocupa `w-full` (`:172`).
- **Destacados**: `loadFeaturedProducts` (`shop-home/data.ts:8-15`) delega en `loadCatalogPage` con `featuredOnly: true`; el filtro real es `AND (NOT $2::boolean OR p.is_featured)` + visibilidad (`catalog-queries.ts:59-67`): `p.deleted_at IS NULL`, `p.status='active'`, categoría activa o sin categoría, `≥1` variante habilitada. Límite 8 (`data.ts:5`). **Sin destacados → la sección no existe** (`page.tsx:86`).
- **Precio**: `PriceSlot` es el **único** punto dinámico de la tarjeta (`price-slot.tsx:13-17`); `getRequestPriceContext` (sesión+cookie) está memoizado con `React.cache` por render (`request-price-context.ts:13-16`); el resolver corre **una vez por variante** (`request-prices.ts:29-32`) y elige el menor (`:66-84`). Prohibido `'use cache'` (`request-prices.ts:11-12`, test `tests/catalogo/price-cache-leak.test.ts`).
- **Header**: saldo formateado con `formatBs` (`store-header.tsx:82`); moneda: `storedCurrency ?? parseStoreCurrency(currencyLabel)` (`:77`) → SSR usa el prop, cliente usa cookie, y al cambiar hace `router.refresh()` (`:140-144`). Buscador es un `<form>` que hace `preventDefault` (`:205`) → **no busca** (no hay ruta de búsqueda). Login es un `<a href="/login">` (`:175`).
- **Footer**: redes a `#` (`:38,47,56`); links de grupos a `#` salvo `/catalogo` (`data/shop-home.ts:659-684`); copyright año fijo.
- **Soporte (precedente)**: `/soporte` ya lee `store_settings` en cada request con `export const dynamic = "force-dynamic"` (`src/app/(shop)/soporte/page.tsx:12-13,30`) y oculta el canal si es `NULL` (`:33-38`). **Este es el patrón existente de "contenido desde store_settings en una página pública"**.

### `data/support.ts` + `emails/lib/email-links.ts`

- `WHATSAPP_PHONE_NUMBER = "TU_NUMERO"` (`data/support.ts:7`), `SUPPORT_EMAIL = "soporte@playnexstore.example"` (`:17`), `buildWhatsAppHref` (`:22-27`), usados por `supportMocks.channels[0].href` (`:51`) y por `emails/lib/email-links.ts:24-29`.
- En la UI viva, `/soporte` **no** usa esos valores: construye `https://wa.me/<digits>` desde `store_settings.support_whatsapp` (`soporte/page.tsx:31-38`) y agrega un canal `email` desde `store_settings.support_email` (`:39-48`).
- `getSupportContact` (`src/features/entrega/data/settings.ts:17-27`) lee `support_email`/`support_whatsapp` de la fila única.
- **Conclusión**: `store_settings.support_whatsapp`/`support_email` **YA existen** (migración `0007_entrega_chat.sql:23-30`; confirmado en `db/schema.sql:1234` `support_whatsapp text` y `:1237` CHECK E.164 `ck_settings_support_whatsapp_e164`; `support_email` en `:1233`) y **llegan a `/soporte` pero no al home ni al footer**. **R6:** la feature no crea ni asume que falten; solo los lee. El placeholder `TU_NUMERO` sobrevive solo en `data/support.ts` y en `supportMocks`.

### Admin: qué patrón exacto se reusa

- **Orquestador**: `runAdminMutation(deps, raw, spec)` (`admin-mutation.ts:144-204`). Orden fijo documentado en `:20-23`: `requireAdmin` → rate limit 30/min por admin (`:25-27,88-105`) → Zod `safeParse` → **una TX** `BEGIN {mutate; INSERT audit_log; COMMIT}` (`:160-180`) → invalidación post-commit (`:196-203`). Error de negocio → `toActionError` con `code`+`correlationId` (`:130-142`); `23505` → `CATALOG_CONFLICT` (409).
- **Autorización**: `requireAdmin` interno (`:74-85`) lanza `UNAUTHENTICATED`/`FORBIDDEN` y emite `authn_missing`/`authz_denied` al sink. Además authz en la página (`/admin/configuracion/page.tsx:32-36`: `getSession` → `redirect`) y en el layout (`(admin)/admin/layout.tsx:16-18`). Defensa en profundidad, 3 capas.
- **Audit**: `insertAudit` (`src/lib/audit/insert-audit.ts:21-39`) — o `INSERT` inline dentro de `runAdminMutation`. `audit_log` es **append-only** por trigger (`0001_baseline.sql:696-698`, `forbid_mutation()`).
- **Deps reales**: `adminDeps()` (`admin-runtime.ts:9-17`): `getSession`, `getIp` desde `x-forwarded-for`, `getPool()`, `invalidateCatalog`.
- **Settings**: lectura `readConfigOverview` (`admin/data/settings.ts:48-75`) + escritura `updateSupportContact` (`:102-135`, `FOR UPDATE` + `UPDATE` + `updated_by`) envuelta por `runAdminMutation` en `application/config.ts:90-100` con `action: "settings.update"`, `entityType: "store_settings"`, `invalidate: null`. Validación Zod `strictObject` + `clearable` (vacío/null limpia, ausente no toca) (`config.ts:25-42`).
- **Página**: `dynamic = "force-dynamic"`, carga overview + fraud + prices + fx, errores inline por `code`/`correlationId` (`configuracion/page.tsx:15-62`).
- **Sidebar/nav**: `NAV_ITEMS` array en `admin-sidebar.tsx:30-85`; íconos en `admin-nav-icons.tsx` (export functions, `:24-215`). Agregar pantalla = agregar ítem + ícono + ruta bajo `(admin)/admin/`.
- **Tests**: `test:admin-suite` = `scripts/run-admin-tests.mjs` → `tests/admin/**` con harness PG local, `--experimental-strip-types`, concurrencia 1. `tests/admin/settings.test.ts` es el molde de test de una mutación de settings (savepoint pool, auditoría, `SETTINGS_INVALID` 422).

### Esquema: qué existe y qué falta

| Tabla | Columnas relevantes | Evidencia |
|---|---|---|
| `store_settings` | fila única (`id boolean PK CHECK(id)`), `support_email citext`, `support_whatsapp text` + CHECK E.164, `updated_by uuid`, `updated_at` | `db/schema.sql:1233-1237` (confirmado `support_whatsapp` existente; R6), `0001_baseline.sql:108-121`, `0007_entrega_chat.sql:23-30` |
| `audit_log` | `id bigint identity`, `actor_type user|system|webhook`, `actor_user_id`, `action`, `entity_type`, `entity_id text`, `before/after jsonb`, `ip inet`, `created_at`; índices `(entity_type,entity_id,created_at)` y `(created_at)`; **trigger append-only** | `0001_baseline.sql:682-698` |
| `products` | `is_featured bool`, `status active|hidden`, `deleted_at`, `position`, `category_id`, `is_new` | `db/schema.sql:857-873` |
| `product_variants` | `is_enabled`, `deleted_at`, `position`, 4 slots de precio (`*_mode`, `*_amount`, `*_margin_pct`) | `0003_catalogo_precios.sql:4-20` |
| `product_images` | `public_id`, `version`, `width`, `height`, `format`, `is_cover`, `position` | `catalog-admin-ops.ts:245` (`IMAGE_COLUMNS`) |
| `categories` | `name`, `slug`, `image_public_id`, `position`, `status`, `deleted_at` | `db/schema.sql:347-358` |
| **`storefront_pages`** | `id uuid`, `slug text UNIQUE` (**fila `home`/`Inicio` ya insertada**), `title`, `created_at`, `updated_at`; **R3: reservada para `home-editable`** (dueña; `paginas-html` no la toca) | `0001_baseline.sql:653-660`, `db/schema.sql:1187-1193` |
| **`page_versions`** | `page_id → storefront_pages`, `version int >0`, `status draft|published|archived`, `schema_version int default 1`, **`content jsonb NOT NULL`** (`{"sections":[{"type":"hero","settings":{...}}]}`), `created_by`, `published_at`, `UNIQUE(page_id,version)`, CHECK published⇒published_at; **únicos parciales `uq_page_one_draft` y `uq_page_one_published`**; **R3: reservada para `home-editable`** | `0001_baseline.sql:662-674`, `db/schema.sql:708-723,2319,2326` |

- **Migraciones**: al momento del relevamiento la última era `0021_google_login.sql`; **a la fecha de reconciliación `main` hoy llega a `0023`** (incluye `plantillas-correo`). Convención dbmate (`-- migrate:up` / `-- migrate:down`), numeración incremental, `db/schema.sql` regenerado con `dbmate dump`. **R5:** esta feature usa `NNNN_home_editable.sql` con el siguiente libre al mergear; los tests calculan la última migración dinámicamente, no asumen número. `test:migrations` = `scripts/verify-migrations.mjs`.
- **Grants**: **no están en migraciones**. `0001_baseline.sql:767-772` deja un bloque *comentado* con la política recomendada (`REVOKE DELETE, TRUNCATE ON ALL TABLES` + `GRANT DELETE` a `product_images, jobs, provider_requests`). El `DELETE` está denegado por defecto para el rol app; **INSERT/UPDATE/SELECT** se asumen por owner/rol. `scripts/pg-grants.test.mjs` verifica CONNECT por rol y la allowlist de DELETE, **no** permisos por tabla nueva.
- **Qué faltaría (si no se reutiliza lo existente)**: tablas de contenido por sección + versiones + grants + `db/schema.sql`. **Nada de esto hace falta si se usa `storefront_pages`/`page_versions`**, salvo verificar grants y que el trigger `set_updated_at()` esté aplicado a `storefront_pages` (el loop de `0001_baseline.sql:755-763` corre sobre un array de tablas; **no verifiqué que incluya `storefront_pages`** — ver NO VERIFICADO).

## Exploración específica — evidencia por punto

1. **Admin** — cubierto arriba. Patrón exacto a reusar: `runAdminMutation` + Zod `strictObject` + `audit_log` en la misma TX + `invalidate` post-commit; página server con authz propia; Server Actions en `actions/*` que instancian `catalogCommands(adminDeps())` o `application/*`.
2. **Esquema** — cubierto. Lo importante: **`page_versions` ya resuelve draft/published/archived con unicidad por página**; lo que **no** trae es validación de contenido, allowlist de secciones, ni concurrencia optimista por `version` en el UPDATE (el `UNIQUE` garantiza unicidad, no conflicto 409 explícito).
3. **Precio/moneda/caché** — ver sección de presupuesto y "Hallazgos". Regla vigente: el shell cacheado no lleva importes ni label (`moneda-region` D6); hoy el home **sí** lleva el label (`data/shop-home.ts:16`) y `s-maxage=31536000` fue medido (`dokploy-estado.md:56`).
4. **Catálogo/productos** — `loadCatalogPage` (`category-listing/data.ts:31-38`) valida y llama `queryCatalogPage` (`catalog-queries.ts:102-143`); visibilidad en `ELIGIBLE_PRODUCTS_CTE` (`:49-67`); "despublicado" = `status='hidden'` o `deleted_at` o categoría oculta o **0 variantes habilitadas** → desaparece del listado. **Producto inexistente** en PDP → `PRODUCT_NOT_FOUND` (`store-catalog.test.ts` lo cubre). **Alta manual de producto SÍ existe** (`createProduct`, `catalog-admin-ops.ts:172-196`) — el admin crea título/slug/categoría/descripcion/estado/destacado y las variantes con sus 4 slots. No hay seed de productos en migraciones (`grep INSERT INTO products db/migrations` → vacío): **todo producto en prod nació del admin o de un import de proveedor**.
5. **Cloudinary** — `buildCoverUrl` (`cover-url.ts:24-32`) arma URL con `cloud_name` validado + `public_id` + `version`; sin `CLOUDINARY_CLOUD_NAME` devuelve `null` y se usa `COVER_PLACEHOLDER` (`:4-8,36-42`). **No hay upload**: el drawer guarda `public_id` (`admin-product-drawer.tsx:75`), el schema lo exige (`catalog-schemas.ts:103-111`). `unoptimized` en todas las imágenes remotas (`product-card.tsx:30`, `payment-methods.tsx:33`, `hero-carousel.tsx` slide). `.env.example:55-58` declara `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` y `CLOUDINARY_UPLOAD_FOLDER`. Subir archivo requeriría: ruta server (Route Handler o Server Action), validación de tipo/tamaño, y firma de subida (`api_secret`) — **sin agregar dependencia** (la API de Cloudinary es HTTP/`multipart`), pero **no existe hoy nada de eso**.
6. **Destinos** — rutas internas reales (`find src/app -name page.tsx`): `/` , `/catalogo`, `/categoria/[slug]`, `/categorias/[slug]` (redirect legacy → `/categoria/<slug>`), `/productos/[slug]`, `/carrito`, `/checkout`, `/checkout/pago`, `/checkout/pago/[token]/qr`, `/pedido/[token]`, `/pedido/recuperar`, `/soporte`, `(cuenta)` `/cuenta`, `/cuenta/ajustes|billetera|giftcards|ordenes|soporte-garantias`, `(auth)` `/login`, `/register`, `/recuperar-contrasena`, `/verificar-correo`, `(admin)` `/admin/**`. **No existen páginas legales** (`/terminos`, `/privacidad`, `/reembolsos`): el footer y el correo apuntan a `#` (`data/shop-home.ts:678-682`, `email-shell.tsx:23-31`). **No existe helper de validación de URL** para contenido editable: lo más cercano es `resolvePublicHref` (`email-links.ts:35-44`), que ancla paths y deja pasar solo `http(s)`/`#` — pero transforma en path cualquier cosa, no rechaza (`javascript:` → `/javascript:...`). Un editor necesita validación explícita (allowlist de scheme + `URL` parse + bloqueo de `userinfo`) **y** decidir si `#` sigue permitido o se prohíbe.
7. **Patrón plantillas-correo** — `specs/plantillas-correo/spec.md` (sellada por instrucción explícita del dev): D1 eventos, D4 modelo `email_templates` (fila activa) + `email_template_versions` (**append-only**, `UNIQUE(template_key,version)`, `change_kind publish|reset`, `trigger forbid_mutation`, grants sin UPDATE/DELETE), D6 allowlist de variables + escape + límites, D10 Admin con `runAdminMutation`/`requireAdmin` + **concurrencia optimista por `version` → `TEMPLATE_CONFLICT` (409)**, D11 renderer puro con tests, D12 footer desde `store_settings`, audit `email_templates.publish|reset|test_send` con `after` solo metadata. **Se replica**: modelo activo+versiones append-only, audit en la misma TX, 409 por versión, allowlist/validación server, UI con preview + historial, defaults en archivo + reset. **Cambia acá**: (a) el borrador debe ser **persistente y editable sin publicar** (el de correo solo publica), (b) el preview es **el home completo** (no un email), (c) publicar es una acción separada con su propia versión, (d) el contenido no es texto con `{{variables}}` sino **secciones estructuradas** (el `content jsonb` de `page_versions` ya sugiere `{"sections":[{type,settings}]}`).
8. **Specs selladas relacionadas** (sellos verificados por `grep`):

   | Spec | Sello verificado | Qué sección se toca | Enmienda necesaria |
   |---|---|---|---|
   | `specs/storefront` | `spec.md:339` → `1fc008122b26` | **Nada del chrome**: su scope (`spec.md:31-40`) no incluye `shop-home` ni `(shop)/page.tsx`. Sí comparte `PriceSlot`/`ProductCard` con el home. | Ninguna, salvo que el cambio toque el precio de la tarjeta (no debería). |
   | `specs/catalogo` | `spec.md:274` → sello vigente `2eb9e1360ed3`; enmienda de reconciliación 2026-12-14 aplicada | **Scope explícito**: `src/features/shop-home/**` (`:19`) y `data/shop-home.ts`/`.types.ts` (`:31-32`) | **Sí**: la enmienda cedió la propiedad del home a `home-editable`, actualizó L5 y re-selló. |
   | `specs/admin` | `spec.md:397` → `0ea0ae23d68c` | AC-CFG-1/2/4/6 (`:212-218`): `support_email`/`support_whatsapp` son **de esta spec** en `/admin/configuracion`; `settings.update` con `before/after` acotado | **Solo si** la pantalla nueva toca CFG. Si vive en pantalla propia, la enmienda es de tabla de propiedad ("ninguna pantalla duplica el editor de otra", `:212`). |
   | `specs/admin-core` | `spec.md:555` → `8c945a41d84d` | AC-PROD-01..13 (productos/categorías reales) — el editor puede necesitar **elegir productos/categorías** | Enmienda si agrega un selector de productos que consume `listProducts`/`listCategories`. |
   | `specs/admin-soporte` | `spec.md:486` → `9ea82097dd47` | A-4/D6 (`:99,174,384`): `/admin/configuracion` edita contacto; **`/soporte` ya lee `store_settings`** | Si el footer pasa a mostrar WhatsApp/email reales, hay que declararlo acá o en la spec nueva (misma fuente, `NULL` = oculto). |
   | `specs/moneda-region` | `spec.md:809` → `b0a6dd868640` | **D6 (`:207-221`)**: shell cacheado sin importes ni label; `/`, `/catalogo`, `/categoria`, `/productos`, `/carrito` request-time | **Sí, conflicto directo**: su scope incluye `src/features/shop-home/**` y `data/shop-home.ts` (`:25,34-35`) y su D6 fija la regla de caché del home. La spec nueva debe respetarla o enmendarla con re-sello. |
   | `specs/paginas-html` | **existe en `main`** (reconciliación 2026-12-14); dueña de `content_pages`/`content_page_versions`, sanitizer, `SanitizedHtml`, firmador Cloudinary compartido y `getPublishedLegalLinks()` | Contrato de consumo (R1/R2/R4): `home-editable` consume esos activos; footer propiedad de `home-editable`; destino `page` contra `content_pages` publicadas | Integración fijada en la spec de `home-editable` (no es enmienda a una spec sellada de otro ciclo). |

9. **Tests** — scripts: `test:storefront` (`scripts/run-storefront-tests.mjs` → `tests/storefront/**`, 18 archivos), `test:catalogo` (`tests/catalogo/**`, 6), `test:admin-suite` (`tests/admin/**`, 23), `test:pg` (harness/grants), `mutation:*` por dominio (Stryker; **no hay `mutation:home`**).
   - **No existe ningún test que renderice el home, el header o el footer** (`grep HeroCarousel|StoreHeader|StoreFooter|ProductsSection|header-promo|price-slot` en `tests/` → solo `tests/catalogo/price-cache-leak.test.ts`, que testea el resolver, no el componente).
   - `src/features/category-listing/lib/filter-sort-products.smoke.mjs:74-88` importa `shopHomeMocks` como **fixture** (asserts de volumen 24–30 y densidad de categorías).
   - `emails` lee `shopHomeMocks.footerGroups` sin test de paridad.

## Flujos conectados

| Flujo conectado | ¿El cambio lo TOCA? (contrato/firma/evento/fila-clave) | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| `/` home (`src/app/(shop)/page.tsx`) | **Sí** — pasa a leer contenido de DB/editor en vez de `shopHomeMocks` | **No** (ningún test de render) | **Sin tests / nivel 2** (flujo con lógica: fallback, secciones vacías, error de DB) |
| `/catalogo`, `/categoria/[slug]` | **Sí indirecto** — consumen `StoreHeader`/`StoreFooter` y comparten `ProductCard`/`PriceSlot`; si el chrome cambia de props, cambian | Parcial: `tests/catalogo/store-catalog.test.ts` (DAL, no UI); `tests/catalogo/price-cache-leak.test.ts` (fuga de precios) | happy path + errores (DAL) / **nivel 2** para la UI del chrome |
| `/productos/[slug]` (PDP) | **Sí indirecto** — mismo chrome | Parcial (`tests/storefront/pdp-cta.test.ts`, `store-catalog`) | happy path / nivel 2 |
| `/carrito`, `/checkout`, `/checkout/pago`, `/checkout/pago/[token]/qr` | **Sí indirecto** — mismo chrome; **sensible** (dinero) | `tests/storefront/*` (carrito, quote, payment) + `tests/checkout/*` | happy+errores en backend; chrome sin tests |
| `/pedido/[token]`, `/pedido/recuperar` | **Sí indirecto** — mismo chrome; **sensible** (token opaco, PII) | `tests/storefront/order-access*.test.ts`, `order-read.test.ts` | happy+errores / nivel 2-3 |
| `/soporte` | **Sí** — ya lee `store_settings`; si el footer/header muestra WhatsApp/email, duplica o unifica la fuente | `tests/cuenta/soporte.integration.test.ts`, `tests/admin/settings.test.ts` | happy+errores / nivel 2 |
| `emails/*` (`email-shell.tsx`) | **Sí** — consume `shopHomeMocks.footerGroups` para links legales; si el footer se hace editable, el correo queda con el mock | **No** (sin test de paridad correo↔footer) | sin tests / **nivel 1-2** |
| `runAdminMutation` (129 símbolos) | **Sí** — la pantalla nueva se cuelga de acá; tocarlo afecta todo el admin | `tests/admin/authz*.test.ts`, `cfg-7-*`, `reseller-pricing`, etc. | happy+errores+concurrencia (nivel 2-3) / nivel 3 |
| `store_settings` (fila única) | **Sí** si el contenido se guarda como columnas nuevas; **no** si va a `page_versions` | `tests/admin/settings.test.ts`, `tests/cuenta/soporte.integration.test.ts` | happy+errores / nivel 2 |
| `audit_log` (append-only) | **Sí** — cada publicación/edición escribe auditoría | `tests/admin/settings.test.ts` (audit de settings), `tests/vemper/audit-log-egress.test.ts` | happy+errores / nivel 2 |
| `storefront_pages` / `page_versions` | **Sí** — hoy **sin ningún consumidor**; pasa a ser el almacén | **No** (cero tests; la tabla existe desde `0001` y nunca se ejercitó) | sin tests / **nivel 2-3** (concurrencia de publicación) |
| `PriceSlot` / `resolveVariantPrices` | **Sí indirecto** — el home sigue mostrando precios; el editor **no** debe tocarlos | `tests/catalogo/price-cache-leak.test.ts`, `price-resolver.test.ts` | happy+errores+bordes / nivel 3 |
| `loadCatalogPage` (DAL del listado) | **Sí** si el editor permite elegir "productos destacados" a mano (hoy el criterio es `products.is_featured`) | `tests/catalogo/store-catalog.test.ts`, `admin/catalog-products-list.test.ts` | happy+errores / nivel 2 |
| `src/proxy.ts` (headers no-store) | **Sí** si `moneda-region` D6 suma `/` y `/catalogo` al matcher | `tests/storefront/headers.test.ts` | happy+control negativo / nivel 2 |
| Cache tags / `invalidateCatalog` | **Sí** — publicar contenido debe invalidar lo cacheado | Indirecto (`price-cache-leak` cubre tags de precio) | nivel 2 |

**Flujos que el cambio toca y HOY NO tienen test (candidato #1 a romperse en silencio):**

1. **`/` home como composición de secciones** — cero tests de render; el `page.tsx` no tiene ningún assert de orden, fallback ni "sin contenido".
2. **`StoreHeader` / `StoreFooter` en las 22 páginas** — cero tests; un cambio de props compila o no, pero nada verifica que las 22 sigan renderizando (ni el modo móvil, ni el saldo, ni el promo).
3. **`emails/components/email-shell.tsx` ↔ footer** — sin test de paridad; los links legales del correo salen del mock del home.
4. **`storefront_pages`/`page_versions`** — tablas sin ejercitar; el único `UNIQUE` que existe no está probado, y no hay test de "dos publicaciones simultáneas".
5. **`filter-sort-products.smoke.mjs`** depende de `shopHomeMocks.products` y `categories`: si el dev "limpia" mocks del home, **ese smoke rompe** (assert `products.length ∈ [24,30]`).

## Riesgo

**Nivel: ALTO.**

Justificación (sin derive de tamaño):

- **Toca dinero y auth en el borde**: el header muestra **saldo** (`store-header.tsx:153-159`) y **selector de moneda** (`:130-160`), y el home muestra **precios** (`PriceSlot`). Un editor con superficie demasiado amplia (p. ej. "elegir producto destacado" o "texto con importe") puede alterar lo que el usuario ve de dinero. El editor en sí es admin-only (`requireAdmin`), pero `moneda-region` D6 aplica igual.
- **Cruza un contrato cacheado**: el home se sirvió `s-maxage=31536000`/`HIT` (`dokploy-estado.md:56-58`) y `moneda-region` D6 fija que el shell no puede llevar label de moneda. Hacer el home data-driven **sin** resolver caché/invalidación repite el incidente que esa spec está corrigiendo.
- **Blast radius desproporcionado al tamaño**: 22 páginas por chrome, 129 símbolos por `runAdminMutation`, 58 por `insertAudit`, y un consumidor **no obvio** (`emails/`) del mock del footer.
- **Infra/señales de gate**: `src/features/admin/**`, `db/migrations/**` y el diffPattern `use cache|cacheComponents` disparan el gate (`.cursor/sdd.paths.json:12,34,60-63`). Migración ⇒ riesgo mínimo MEDIO. **Reutilizar `page_versions` evita migración pero no la decisión de grants.**
- **No reversible en datos**: el contenido publicado y el historial de versiones sobreviven al revert del código.

Tamaño (eje distinto): **Grande** — `src/features/shop-home/**`, `src/app/(shop)/page.tsx`, `src/features/admin/**` (pantalla+acciones+data), `data/shop-home.ts` (+tipos), posible `db/migrations/**`, `emails/components/email-shell.tsx`, `src/proxy.ts` (si se toca caché), tests nuevos en 3 suites.

Tipo: **feature nueva montada sobre legacy** (el chrome es legacy con blast radius alto). Si el plan decide migrar el chrome a un layout compartido, es **refactor de legacy de riesgo alto** → `propose` debe usar plan escalonado por pasos, nunca big-bang.

## Estado de tests

Escala de la constitución (1 CRUD trivial / 2 flujo con lógica / 3 camino crítico).

| Flujo | Nivel actual | Nivel requerido | Hueco |
|---|---|---|---|
| Home (composición, fallbacks, secciones vacías) | **sin tests** | 2 | **Deuda visible**: sección nueva sin red. |
| `StoreHeader`/`StoreFooter` (22 páginas) | **sin tests** | 2 | **Deuda visible**. Afecta páginas de dinero/auth. |
| `HeroCarousel` (autoplay, reduced-motion, 1 slide) | **sin tests** | 2 (tiene lógica: timers, a11y, teclado) | **Deuda visible**. |
| Promo banner / categorías (4+ver todas) | **sin tests** | 1-2 | Deuda visible. |
| Destacados (`loadFeaturedProducts` → DAL) | happy path + errores (vía `store-catalog.test.ts` + `price-cache-leak`) | 2 | Aceptable; falta caso "0 destacados". |
| Precio (`PriceSlot`/`resolveVariantPrices`) | happy+errores+bordes | 3 (dinero) | Cubierto (incluye fuga por rol/moneda). |
| Admin settings (`updateSupportContact`/`updateLowStockThreshold`) | happy+errores (422, audit, sin sesión/rol) | 3 | Falta concurrencia explícita (dos updates simultáneos a la fila única). |
| `runAdminMutation` (authz/rate limit/audit) | happy+errores+algo de concurrencia (`AC-CLI-08` serializa por `FOR UPDATE`) | 3 | Cubierto para clientes; **no** para "publicar contenidos". |
| `audit_log` append-only | Indirecto (`forbid_mutation` en migración; tests de egress) | 2 | Test explícito de UPDATE/DELETE rechazado no lo vi (buscar en `tests/vemper/audit-log-egress.test.ts`). |
| `storefront_pages`/`page_versions` | **sin tests** | 2-3 | **Deuda total**: tablas sin ejercitar desde `0001`. |
| Correo ↔ footer (links legales) | **sin tests** | 1-2 | Deuda visible. |
| Caché del home (no-store / stale) | **sin tests** (`headers.test.ts` cubre solo las rutas de `proxy.ts`) | 2 | Deuda: no hay test de "el home no sirve contenido compartido entre monedas". |

**Segundo eje — dimensión en flujos críticos ya existentes:**

| Señal | Presente hoy | Test |
|---|---|---|
| **Concurrencia** | `store_settings` es fila única con `FOR UPDATE` (`data/settings.ts:84-88,109-113`); `page_versions` tiene `uq_page_one_draft`/`uq_page_one_published` → **la unicidad de "un solo publicado" ya es un guard de DB**, pero **publicar es read-then-write** (`archivar el vigente primero, en la misma transacción`, comentario `0001_baseline.sql:673`) y **no tiene test de carrera** | ❌ **Deuda de dimensión**: dos publicaciones simultáneas pueden chocar con `23505` (→ 409 si se mapea) o dejar estado inconsistente si no van en TX. |
| **Cruza un contrato** | El contenido publicado es contrato de render para **22 páginas** + `emails/` | ❌ Deuda: sin test de paridad ni de shape del `content jsonb`. |
| **Depende del tiempo** | `published_at` (CHECK published⇒published_at) y `updateSettings` (`updated_at` por trigger) | ✅ cubierto por constraints; sin test. |
| **Muta invariante de dinero/estado** | El editor **no debería** mutar precios; hoy el orden/destacado se define por `products.is_featured` (DB), no por el editor | ⚠️ Frontera a declarar: si el editor permite reordenar/elegir productos destacados, **sí** muta el escaparate de dinero → sube a nivel 3. |

## Presupuesto de consultas del home — medición base

**Línea base por construcción** (conteo sobre el código, no medido contra una DB en esta fase):

Camino actual de un request a `/` (asumiendo render request-time):

| Paso | Consultas | Evidencia |
|---|---|---|
| `getRequestPriceContext` (React.cache, una vez por render) | `getSession()` → 1 (`SELECT sessions JOIN users`) + `touchLastSeen` → 1 si hay sesión; **0** si no hay cookie | `request-price-context.ts:13-16`, `get-session.ts:17-40` |
| `loadFeaturedProducts` → `loadCatalogPage` → `queryCatalogPage` | **2** (`count(*)` + página) | `catalog-queries.ts:112-118,121-135` |
| `PriceSlot` por tarjeta (hasta 8) → `resolveVariantPrices` **por variante, secuencial** | **1 a 3 por variante**: `loadSlot` (1) + `loadLatestUsdToBobRate` (1, **no cacheado**, se repite por variante) + `deriveAmount` (1, con subselect a `store_settings`) | `request-prices.ts:29-32`, `price-resolver.ts:74-95,98-106,115-124` |
| Header / footer / categorías / features / métodos de pago | **0** (todo mock) | `data/shop-home.ts`, `page.tsx:14-26` |

**Números base** (8 tarjetas, variantes por producto = V, todos `manual` sin costo):

- Mínimo (8 tarjetas × 1 variante, manual, anónimo): **2 + 8 = 10 queries**.
- Típico (8 tarjetas × ~2 variantes, algunas `derived` con costo): **2 + 8×(2..3) ≈ 18–26 queries**.
- Peor caso (8 × 3 variantes × 3 queries): **≈ 74 queries**.

Contraste con el presupuesto por defecto del proyecto: **endpoint público p95 ≤ 500 ms** (`.cursor/skills/database/runtime/topology.md`, "Presupuestos por defecto"); pool de app **`max: 5`** y `statement_timeout 15 s` (`src/lib/db/pool.ts:10-13`).

**Si el chrome pasa a ser data-driven** (header/footer/categorías/settings en DB), el costo **se replica en las 22 páginas**: +1 categorías, +1 settings/contacto, +1 footer ⇒ **+2 a +3 queries por request en cada página del sitio**, incluidas checkout/pedido/carrito.

**Cómo se mide (receta, para el apply/verify):**

1. **Modo de render**: `npm run build` y leer el resumen de rutas (`○` estático / `ƒ` dinámico) para `/`; hoy **no hay `dynamic`/`revalidate`** en `(shop)/page.tsx`. Confirmar si el `cookies()` de `PriceSlot` fuerza `ƒ`.
2. **Headers reales**: `next start` local + `curl -I localhost:3000/` → `cache-control`, `x-nextjs-cache`, `x-nextjs-prerender`, `vary`. (En prod: `dokploy-estado.md:52-60`, **solo lectura, agente no se conecta**.)
3. **Conteo de queries**: instrumentar `pg.Pool.prototype.query` en un script descartable (fuera del repo productivo) o `ALTER SYSTEM SET log_statement='all'` en la **BD local de tests** (`127.0.0.1:5433`, `playnex_test`, `scripts/pg-test-up.mjs`), renderizar `/` con y sin cookie USD, y contar `statement: SELECT` por request. Prohibido medir contra VPS (topology → "Agente: NUNCA").
4. **Costo por query**: `EXPLAIN (ANALYZE, BUFFERS)` de `queryCatalogPage`, `loadSlot`, `loadLatestUsdToBobRate`, `deriveAmount` con los volúmenes reales declarados.
5. **Fijar presupuesto** en la spec: N queries/request para el home **y** para "cada página con chrome dinámico", más el criterio de caché (`no-store` vs clave por moneda) que exige `moneda-region` D6.

## Hallazgos para la spec (decisiones abiertas — el padre resuelve)

1. **Ya existe el modelo de borrador/publicado.** `storefront_pages` + `page_versions` (draft/published/archived, `content jsonb`, `version`, dos índices únicos parciales) están en `0001` y **no se usan**. Opciones: (a) reutilizar tal cual (sin migración; verificar grants y trigger), (b) extendérselas (migración aditiva: `schema_version`, allowlist, checks), (c) modelo propio. **El repo tiene la respuesta a "cómo se guarda" en un 80 %; la spec debe decidir si la acepta.**
2. **`content jsonb` sin contrato.** No hay validador de secciones ni allowlist de tipos (`hero`, `features`, `paymentMethods`, `footer`…). Plantillas-correo resolvió lo análogo con allowlist por evento + renderer puro + límites. Falta decidir: ¿allowlist fija de secciones, o secciones con `settings` libres?
3. **Borrador persistente + preview del home completo** es lo que el dev pide y **no** es lo que hace plantillas-correo (que publica directo con preview de email). Decisión abierta: ¿el draft vive en `page_versions(status='draft')` y el preview renderiza el árbol del site con el content del draft? Eso implica un modo "preview" del home (posiblemente `?preview=` o ruta `/admin/home/preview`).
4. **El chrome no está en un layout.** 22 páginas instancian `StoreHeader`/`StoreFooter`. Opciones: (a) mover a `(shop)/layout.tsx` (una lectura de contenido para todo el sitio, pero el layout hoy no tiene chrome y varias páginas tienen layouts propios — revisar `(cuenta)`, `(auth)`), (b) dejar las 22 páginas y leer contenido en cada una (N lecturas idénticas), (c) cachear el contenido del chrome por tag. Cada opción cambia el presupuesto de queries de **todo** el sitio.
5. **Conflicto con `moneda-region` D6.** El label de moneda vive en `shopHomeMocks.currencyLabel` y está en el HTML. Decisión abierta: ¿el label queda fuera del contenido editable (y se resuelve request-time, como exige D6) o la spec nueva enmienda D6?
6. **Saldo en el header.** `walletBalanceCentavos` es un mock (`125_500`) mostrado a **todos**, incluidos invitados. El editor no debería poder tocarlo; pero si el chrome se hace data-driven, hay que decidir **de dónde** sale el saldo (hoy es ficción).
7. **Footer ↔ correo.** El footer editable y `email-shell.tsx` comparten los links legales vía `shopHomeMocks`. Decisión: ¿el correo lee el footer publicado (una fuente) o se declara que el correo usa defaults estáticos?
8. **Destinos y validación de URL.** No hay páginas legales ni helper de validación. Decisión: allowlist de destinos internos (rutas reales listadas arriba) + URL externa `https` con rechazo de `javascript:`/`data:`/`userinfo`; y qué hacer con `#` (hoy todos los links muertos son `#`).
9. **Imágenes.** El hero y los métodos de pago usan SVG de `/placeholders`; Cloudinary está solo para portadas de producto (por `public_id`, sin upload). Decisión: ¿el editor del home admite imágenes por `public_id` (consistente con producto) o se agrega upload (validación tipo/tamaño + firma, sin dependencia nueva)?
10. **Categorías del header.** Hoy son 8 mock; `loadActiveCategories` existe y devuelve las reales (`catalog-queries.ts:146-152`). Decisión: ¿el nav sale de `categories` (DB) o del contenido editable? (si sale de DB, `{slice(0,4)}` ya está resuelto).
11. **Productos destacados.** Hoy el criterio es `products.is_featured` (DB, editable en `/admin/productos`). Decisión: ¿el editor del home elige productos a mano (nuevo contrato, posible N+1) o se queda con `is_featured` y el home solo edita el **título/subtítulo** de la sección?
12. **Métodos de pago.** Los 4 son mock con SVG. ¿El editor los hace editables, o se derivan de los rieles reales (`method-matrix.ts`: BOB→qr_bob/wallet, USD→binance_pay)?
13. **Concurrencia.** Plantillas-correo resolvió con `expectedVersion` → 409. `page_versions` ya tiene `uq_page_one_draft`/`uq_page_one_published`; falta decidir si se expone conflicto optimista explícito y si publicar reutiliza el `23505` → `CATALOG_CONFLICT`.
14. **Audit.** Convención observada: `catalog.*`, `settings.update`, `admin.*`, `email_templates.*` (nueva). Decisión: nombres de las acciones (p. ej. `storefront.home.draft_save` / `publish`) y qué va en `after` (metadata, nunca el JSON completo si puede crecer).
15. **Gate y paths.** La feature toca señales (`src/features/admin/**`, `db/migrations/**`, diffPattern `use cache|cacheComponents`). `specs/catalogo` ya declara `src/features/shop-home/**` y `data/shop-home.ts` en su scope; `specs/moneda-region` también. La spec nueva debe declarar **superposición** y las enmiendas (o el dev decide que la spec nueva pasa a ser dueña y se enmiendan las otras).

## NO VERIFICADO

- **Modo de render real de `/` en `main@d81cb8e`**: `next.config.ts` **no** tiene `cacheComponents` (fue removido en `7ebbe42` "fix(build): quitar cacheComponents para build de Turbopack"), pero el código usa `connection()`/Suspense como si estuviera. No hice build. Consecuencia: **no sé si el home se sirve estático (HIT) o dinámico hoy**. Lo medido (`s-maxage=31536000`, `HIT`, `prerender:1`) es de un deploy del **2026-12-02**, **anterior** a `PriceSlot` (commit `6a2f2e8`, 2026-12-04).
- **Contradicción de docs**: `specs/moneda-region/explore.md:94` afirma "PPR/cacheComponents (`next.config.ts:6`)" y `specs/storefront/explore.md:3` declara `cacheComponents: true`; el archivo real (`next.config.ts`) **no** lo tiene. Gana el repo. Anotado como hallazgo para `mem_review`, no lo corregí.
- **Grants reales del rol app sobre `storefront_pages`/`page_versions`**: los grants están como bloque **comentado** en `0001_baseline.sql:768-772` y no hay SQL de grants en `docs/`. No puedo confirmar si `playnex_app_prod` tiene INSERT/UPDATE sobre esas tablas. **Bloqueante si la spec decide reutilizarlas.** La spec decidió reutilizarlas (D1) y queda a verificar en apply; **R3:** reservadas para `home-editable`.
- **Trigger `set_updated_at()` sobre `storefront_pages`**: el loop de `0001_baseline.sql:755-763` corre sobre un array de tablas que no leí completo; no confirmé si incluye `storefront_pages`.
- **Número de variantes por producto en prod** (para cerrar el presupuesto de queries): no hay seed en migraciones y no me conecto a prod. El rango 1..3 es estimación, no medición.
- **Config de Traefik/Dokploy** para `x-forwarded-for` (relevante para audit IP de la pantalla nueva): documentado en `docs/ops/dokploy-estado.md:69-77` como `TRUST_PROXY_HOPS=1`, no verificado en runtime.
- **Cobertura de `tests/vemper/audit-log-egress.test.ts`** sobre UPDATE/DELETE rechazado en `audit_log`: no lo abrí completo.
- **`specs/paginas-html`**: existe en `main` al 2026-12-14; define sanitizer, `SanitizedHtml`, firmador compartido y `getPublishedLegalLinks()`. `home-editable` los consume (R1/R2/R4) — ver contrato en `spec.md`.
- **Upload a Cloudinary**: no existe ningún endpoint/ acción en main; el firmador compartido lo implementa `paginas-html` y `signHomeImageUpload` delega en él (R1). No verifiqué límites de cuenta ni config del deploy además de `.env.example`.
- **Si `/soporte`'s `force-dynamic` es el patrón aceptado** para el home editable (implicaría perder el shell estático): no hay decisión escrita; solo el precedente de una página. La spec de reconciliación mantiene no-store/request-time en `/` (D10) coordinado con `specs/storefront`.

---

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
