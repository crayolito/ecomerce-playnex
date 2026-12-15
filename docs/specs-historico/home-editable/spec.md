# Spec — Home editable (PlayNexStore)

> **Fase:** SDD `spec` (sesión de solo artefactos). **No** hay `design.md`, `tasks.md` ni `apply` en esta sesión; no se toca `src/**`.
> **Worktree:** `../playnex-spec-home` · **Rama:** `spec/home-editable` · **Base:** `origin/main` @ `d81cb8e`.
> **Reconciliación:** 2026-12-14 en `/root/proyectos/playnex-recon-specs` (rama `spec/reconciliacion`, base `16a0956`), solo `specs/**`. Aplica R1–R6 (consumo de sanitizer/`SanitizedHtml`/firmador compartido y helper legal de `paginas-html`; footer propiedad de `home-editable`; `storefront_pages`/`page_versions` reservadas a esta feature; destino `page` contra `content_pages` publicadas; migración sin número fijo; `support_whatsapp` ya existente). Re-sello autorizado por escrito por el dev.
> **BD de tests de esta feature:** `playnex_spechome_test` (la del arnés local; no se usa producción).
> **Sello:** lo aplica el DEV con `node .cursor/scripts/sdd/sdd-gate.mjs approve specs/home-editable` cuando los gates de spec pasan (autorización escrita en el pedido original y en la reconciliación 2026-12-14). El agente no escribe la línea de aprobación salvo autorización escrita de sello.
> **Autorización del DEV (textual en el pedido):** “sella la spec al terminar cuando los gates de spec pasen; decisiones abiertas = tu recomendación documentada, sin parar a preguntar”.
> **Regla de cierre:** ningún commit atribuye a IA; el commit de reconciliación contiene solo `specs/**`.

## Problema

El home actual **no es editable**: `src/app/(shop)/page.tsx` compone `StoreHeader`, `HeroCarousel`, `FeaturedProducts`, `WhyUsSection`, `PaymentMethods` y `StoreFooter` a partir de `shopHomeMocks` (`data/shop-home.ts`). El header y el footer se repiten, con los mismos props mock, en **11 páginas** de `(shop)` (**22 callers** si se cuentan los body components; `grep -rl "StoreHeader\\|StoreFooter" src/app src/features` → 11 páginas de `(shop)`). Consecuencias verificadas en `explore.md`:

1. **Contenido congelado en código.** Cambiar un slide, una categoría del nav, un texto del footer o el orden de secciones exige deploy y tocar `src/**`.
2. **Datos de negocio falsos en el chrome.** El header muestra `walletBalanceCentavos = 125_500` de `accountMocks` a cualquier visitante (incluido un guest), y el footer muestra redes/enlaces `#` y `TU_NUMERO` como WhatsApp.
3. **Home y chrome incompletos.** El home solo tiene “destacados” (`is_featured`, tope 8); no hay forma de elegir productos, poner un cartel, ordenar slides, ni editar header/footer.
4. **Sin ciclo editorial.** No hay borrador, vista previa del home completo, publicación atómica, historial, restauración ni auditoría. `storefront_pages`/`page_versions` existen en el baseline (`db/schema.sql:711-724`, `:1187-1193`) pero están **sin uso** (grep vacío en `src/`); **R3:** quedan **reservadas para `home-editable`** (dueña de esas tablas y de `src/features/shop-home/**`; `paginas-html` no las toca).
5. **Riesgo de contrato.** Un campo `price` en el contenido o un enlace externo sin validar permitiría fijar precios desde el CMS o abrir `javascript:`; el home debe seguir mostrando **solo** el precio del resolver del servidor y la **moneda efectiva** (`specs/moneda-region`), sin caché compartida entre monedas.

**Outcome:** el admin edita todo el home (secciones, categorías del header, carrusel, promociones, header y footer) con borrador, preview completa, publicación, versionado, restauración y auditoría; el público ve solo la versión publicada, con destinos rotos ocultos y precios reales del servidor; el día 1 se migra desde los mocks con un seed idempotente; el chrome deja de estar duplicado en 11 páginas (22 callers).

## Outcome (verificable)

1. `/admin/home` permite editar, guardar borrador y publicar; el público cambia **solo** al publicar.
2. `/admin/home/preview` renderiza el home completo con el borrador, solo para admin; un visitante/customer no lo ve.
3. Cada publicación/restauración queda versionada y auditada; se puede restaurar una versión anterior sin mutar la historia.
4. El seed deja el día 1 un home equivalente a los mocks (secciones, chrome y textos), usando la DB real para categorías y productos; no inventa productos.
5. Destino roto (producto/categoría inexistente, borrado o no visible) y sección vacía **se ocultan**; nunca 404. Un producto agotado **no** se oculta: se muestra “Agotado” con su precio real.
6. El contenido **no puede** fijar precio; el precio de la promo sale del resolver server-side por rol/moneda; no hay caché compartida de precios entre BOB y USD.
7. El WhatsApp del footer sale de `store_settings.support_whatsapp` (**ya existe** en `db/schema.sql:1234`, con CHECK E.164 `ck_settings_support_whatsapp_e164` en `:1237`; R6: no se crea ni se asume que falta); `TU_NUMERO` desaparece del sitio y de los correos. Los links legales del footer salen de páginas publicadas vía el footer de `home-editable` (helper `getPublishedLegalLinks` de `paginas-html`); no publicada = oculto.
8. El home anónimo queda en **≤ 14 consultas** y el logueado en **≤ 16** (presupuesto medido y fijado en §Caché y consultas).

## Paths en scope

- `specs/home-editable/**`
- `specs/catalogo/spec.md`
- `specs/moneda-region/spec.md`
- `specs/admin/spec.md`
- `specs/admin-core/spec.md`
- `specs/admin-soporte/spec.md`
- `specs/storefront/spec.md`
- `specs/plantillas-correo/**`
- `db/migrations/NNNN_home_editable.sql`
- `db/schema.sql`
- `.cursor/skills/database/schema/schema.sql`
- `data/shop-home.ts`
- `data/shop-home.types.ts`
- `data/home-editable.ts`
- `data/home-editable.types.ts`
- `data/support.ts`
- `src/features/shop-home/**`
- `src/features/product-detail/lib/price-resolver.ts`
- `src/features/entrega/data/settings.ts`
- `src/app/(shop)/layout.tsx`
- `src/app/(shop)/page.tsx`
- `src/app/(shop)/**`
- `src/app/(preview)/**`
- `src/features/admin/**`
- `src/app/(admin)/admin/home/**`
- `src/lib/errors/codes.ts`
- `src/lib/cache/**`
- `src/lib/support/**`
- `src/lib/currency/**`
- `src/proxy.ts`
- `emails/components/email-shell.tsx`
- `emails/lib/email-links.ts`
- `tests/home-editable/**`
- `tests/admin/**`
- `scripts/seed-home-editable.mts`
- `scripts/run-home-editable-tests.mjs`
- `package.json`

## Dependencias y fuentes leídas

- **`specs/catalogo`** (`2eb9e1360ed3`, vigente; enmienda de reconciliación 2026-12-14): resolver `PriceSlot`/`resolveUnitPrice`, visibilidad de producto/categoría, `is_featured` (solo Catálogo/seed), `store_settings` de redondeo. El home **consume** el resolver; no crea precios. La propiedad de `src/features/shop-home/**`, `data/shop-home*` y `src/app/(shop)/page.tsx` pasa a `home-editable` (L5 enmendada).
  - Nota: el encabezado histórico de esa spec dice “PENDIENTE”, pero la línea de aprobación `2eb9e1360ed3` valida el hash del contenido con el mismo algoritmo del gate (verificado). Manda la línea.
- **`specs/moneda-region`** (`b0a6dd868640`, vigente; enmienda de reconciliación 2026-12-14): **D6** — ninguna respuesta con importes/label se sirve compartida entre monedas; `Vary: Cookie` no alcanza; el home medido hoy con `s-maxage=31536000`/`HIT` es la línea base a corregir; `AC-MR-24..27` aplicados al home editable; cede `src/features/shop-home/**`/`data/shop-home*` a esta spec. Incluye AC-MR-22 implementado (rama `feat/moneda-ac-mr-22`, sin integrar).
- **`specs/admin`** (`0ea0ae23d68c`, vigente; enmienda de reconciliación 2026-12-14): **AC-CFG-1/2** — `support_email`/`support_whatsapp` son de Admin CFG, no se duplica el editor; **AC-CFG-6** — E.164 o `NULL`; se agrega `/admin/home` a superficies/nav.
- **`specs/admin-core`** (`8c945a41d84d`, vigente; enmienda de reconciliación 2026-12-14): `listProducts`/`listCategories` admin; el selector de productos reutiliza la capa admin (nueva lectura aditiva `searchHomeProducts`, sin cambiar esos contratos).
- **`specs/admin-soporte`** (`9ea82097dd47`, vigente; enmienda de reconciliación 2026-12-14): **A-4** — se elimina `WHATSAPP_PHONE_NUMBER = "TU_NUMERO"`, `buildWhatsAppHref`, `SUPPORT_EMAIL`, `SUPPORT_HOURS` y el canal mock; `/soporte`/`/pedido` leen `store_settings`. Esta feature extiende esa limpieza al footer y a los correos; el `rg` de verificación incluye `emails/`.
- **`specs/storefront`** (`1fc008122b26`, vigente; enmienda de reconciliación 2026-12-14): `src/proxy.ts` emite headers de `/pedido`, `/checkout/pago` y `/api/orders`; el no-store del home se coordina ahí (§Enmiendas).
- **`specs/plantillas-correo`** (**ya en `main`**, enmienda de reconciliación 2026-12-14): versiones, borrador, publicación atómica, `409` optimista, auditoría append-only; se usa como patrón. La enmienda ya está aplicada: `EmailShell` deja de leer `shopHomeMocks.footerGroups`, consume `getPublishedLegalLinks()` (links legales) y el WhatsApp de `store_settings`, y omite lo no publicado.
- **`specs/paginas-html`** (R1, R2, R4): dueña de `content_pages`/`content_page_versions`, del sanitizer, de `SanitizedHtml`, del firmador Cloudinary compartido (`src/lib/cloudinary/sign-upload.ts`) y de `getPublishedLegalLinks()`. `home-editable` **consume** esos activos: no crea sanitizer ni `SanitizedHtml` ni firmador propios; `signHomeImageUpload` **delega** en el firmador compartido; el footer consume `getPublishedLegalLinks()`; el destino `page` resuelve contra `content_pages` publicadas. El footer es propiedad de `home-editable` (R2); `paginas-html` no crea `SiteFooter` ni toca las 11 páginas/layouts.
- **Baseline:** `storefront_pages` (`slug` único, `title`) y `page_versions` (`page_id`, `version`, `status` draft/published/archived, `content jsonb`, `created_by`, `published_at`; índices parciales `uq_page_one_draft`/`uq_page_one_published`) ya existen; **no** hay filas de `home` hoy. **R3:** quedan reservadas para `home-editable` (esta spec es su dueña).
- **Cloudinary:** `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` y `CLOUDINARY_API_SECRET` están comentados en `.env.example:55-58`; los dos últimos son solo server. Si falta el secreto, la subida se deshabilita y queda el enlace HTTPS (no se inventa una subida). El firmador compartido es propiedad de `paginas-html`; `signHomeImageUpload` delega en él (R1).
- **`next/image` + Cloudinary:** el catálogo ya usa `unoptimized` con URLs de Cloudinary (`cover-url.ts`) y no declara `remotePatterns`; el home sigue ese patrón (sin fetch server-side de URLs de usuario → sin SSRF).

## Decisiones de arquitectura y negocio

> El DEV autorizó que las decisiones abiertas queden como recomendación documentada. Las que recortan el pedido literal están además en **§Pedido incompleto — deuda aceptada**.

### D1 — Persistencia: reutilizar `storefront_pages` + `page_versions` (no crear tablas nuevas)

- Fila `storefront_pages` con `slug = 'home'` (única) y `title = 'Home'`.
- Versiones en `page_versions` (`page_id`, `version`, `status`, `schema_version = 1`, `content` JSONB). Se agregan **solo** tres columnas aditivas:
  - `revision integer NOT NULL DEFAULT 1` (lock optimista por fila; `CHECK (revision > 0)`).
  - `change_kind text NOT NULL DEFAULT 'save'` (`CHECK IN ('seed','save','publish','restore')`).
  - `restored_from_version integer NULL` (`CHECK (restored_from_version IS NULL OR restored_from_version > 0)`).
- Estados e índices existentes: **un** draft y **un** published por página (`uq_page_one_draft`/`uq_page_one_published`), historia en `archived`. No se borran versiones (append-only).
- `content` es la **única** fuente del home editable; no se agregan tablas de slides/links/footer. El JSON se valida con Zod (allowlist estricta) antes de escribir.

### D2 — Alcance del “home” y propiedad del chrome

- **Secciones del cuerpo (4, tipos únicos):** `hero`, `promotions`, `why_us`, `payments`. Se pueden mostrar/ocultar y reordenar; no se agregan tipos nuevos en v1.
- **Chrome editable:** header (logo, menú extra, promo, **categorías del nav**) y footer (descripción, grupos/enlaces, redes, copyright). El header/footer **no** se reordenan como secciones: tienen posición fija (arriba/abajo).
- **Footer (R2):** el footer es **propiedad de `home-editable`** (grupos y links editables). Consume `getPublishedLegalLinks()` de `paginas-html` para los links legales: salen de páginas publicadas (`content_pages`), no publicada = oculto, nunca `#`; no crea un wrapper `SiteFooter` ni duplica el helper. `paginas-html` no toca el footer ni las 11 páginas/layouts.
- **Categorías:** la “sección de categorías” es el bloque de navegación del **header** (hoy es el único lugar donde el home muestra categorías). Se elige cuáles (IDs), orden y `visible`; el nav muestra hasta 4 + “Ver todas”, como hoy. **No** se crea una grilla de categorías en el cuerpo en v1 (ver §Deuda).
- **Chrome global:** `StoreHeader`/`StoreFooter` pasan a `src/app/(shop)/layout.tsx`; las 11 páginas dejan de instanciarlos y de pasar props mock. El `(preview)` y `(admin)`/`(auth)`/`(cuenta)` no usan este layout.
- **`StoreHeader`/`StoreFooter` conservan sus componentes** (client) y reciben props ya resueltas por el layout; no se reescriben desde cero.

### D3 — “Productos en promoción”: lista manual, no `is_featured`

- `promotions.items` es una lista ordenada de hasta **8** `{ productId, ribbon }`; reemplaza a `loadFeaturedProducts` como fuente del home.
- Se puede elegir **cualquier producto no borrado** (activo u oculto), venga de API o creado a mano; no hay distinción de origen. El selector muestra estado y categoría; los ocultos se marcan “se ocultará en el home”.
- La tarjeta muestra: imagen/alt, nombre, **categoría actual del producto** (de la DB), precio real del servidor (`PriceSlot`/resolver), disponibilidad y el `ribbon` opcional (texto plano, ≤ 40 caracteres).
- `is_featured` **sigue existiendo** para Catálogo (smoke/flag admin) pero el home **no** lo lee después del seed; el seed inicial lo usa una sola vez para migrar los destacados actuales.
- El `ribbon` no reemplaza badges del producto; si ambos existen, el ribbon se muestra como cinta superior y el badge del producto sigue en su lugar (decisión visual en design; sin cambiar el precio).

### D4 — Destinos, secciones vacías y fallos

- `Destination` es una unión cerrada: `none` \| `product(productId)` \| `category(categoryId)` \| `page(pageKey)` \| `url(https)`.
- **`page(pageKey)` (R4):** `pageKey` es una clave del mapa fijo (`home`, `catalogo`, `soporte`, `carrito`, `login`, `cuenta`) **o** el slug de una fila `content_pages` **publicada** (p. ej. `terminos`, `privacidad`; tablas dueñas `paginas-html`, R1). Al guardar se valida contra el mapa fijo o `content_pages` con `status='published'`; un slug inexistente/no publicado → 422. En render, si la página se despublica o borra, el ítem se oculta (destino roto, nunca 404). No se acepta un path arbitrario.
- En **render**, un destino roto (producto/categoría inexistente, borrado o no visible) **oculta el ítem** (slide, tarjeta, link, promo); si el ítem era el único, se oculta la sección/grupo. Nunca se responde 404 por un destino del CMS.
- `none` no es roto: se renderiza **sin enlace** (texto en footer; imagen no clickeable en hero); no produce `href="#"`.
- Sección sin ítems renderizables (o `visible:false`) → no se monta. Si **todas** las secciones están ocultas, el home sigue respondiendo **200** con el chrome y el `h1` sr-only; no hay página vacía ni 404.
- Fallo de datos/DB al leer contenido → `DEFAULT_HOME_CONTENT` (chrome mínimo) y log; fallo de productos/precios de la promo → la sección se oculta (o muestra el estado de error de catálogo) sin tumbar el home. `store_settings` nulo → WhatsApp oculto, sin placeholder.
- Producto **agotado** ≠ destino roto: se muestra con “Agotado” y precio real; no se oculta y no se puede comprar desde la tarjeta (la tarjeta lleva al PDP).

### D5 — Precio: solo servidor, sin edición y sin caché compartida

- El contenido **no tiene** campos de precio/moneda. La validación rechaza `price`, `amount`, `precio`, `currency` o equivalentes en cualquier profundidad; el editor **no** ofrece inputs de precio.
- El precio de la promo se resuelve server-side con el mismo contrato de Catálogo (`resolveUnitPrice`/`ResolvedUnitPrice`) para el rol (`client`/`reseller`) y la **moneda efectiva** de `specs/moneda-region` (cookie/default), request-time.
- BOB y USD pueden diferir; no se cachea un precio compartido entre monedas ni se sirve una respuesta con importes/label desde caché compartida. El contenido (JSON sin importes) **sí** puede cachearse por tag (§Caché).
- El home **no** monta un `PriceSlot` por tarjeta (N+1): resuelve los precios de todos los ítems en lote y los pasa a la tarjeta; `PriceSlot` sigue siendo el precio del catálogo. El precio de la tarjeta y el del PDP deben coincidir en la misma request.
- El header resuelve la moneda efectiva para el **label**; el saldo de billetera del header debe ser real (`null` para guest, sin mostrar `125_500` mock). No se permite un saldo mock en runtime.

### D6 — Imágenes: Cloudinary firmado + enlace HTTPS + assets locales

- **Subida:** drag-and-drop en el editor → pide una **firma** a un Server Action admin-only; el navegador sube directo a Cloudinary. El servidor **nunca** ve el archivo ni devuelve `api_secret`. `signHomeImageUpload` **delega en el firmador Cloudinary compartido** `src/lib/cloudinary/sign-upload.ts` (propiedad de `paginas-html`, R1); `home-editable` no crea un firmador ni HMAC propio y no duplica el secreto.
  - Formatos aceptados: **JPEG/PNG/WebP**; tamaño máximo **5 MB**; se rechazan GIF/SVG/AVIF/HEIC (SVG solo se permite en los assets locales de confianza).
  - La firma incluye `folder`, `timestamp`, `allowed_formats`, `max_file_size` y `transformation` de saneo; el resultado debe ser `https://res.cloudinary.com/<cloud_name>/...` y `public_id` con regex segura (sin `..`).
  - Se persiste `{kind:'cloudinary', publicId, version, format, width, height}`; la URL se construye con `resolveCover`/helper (no se guarda una URL mutable).
- **Enlace:** se pega una URL `https` (≤ 500 chars, host válido, sin userinfo, sin `javascript:`/`data:`); el servidor valida la forma; **no** hace fetch (sin SSRF). El navegador obtiene `width`/`height` al cargar; si no carga, no se puede guardar (el editor muestra error).
- **Assets locales:** `kind:'asset'` con allowlist (`/brand/logo.jpeg`, `/placeholders/*.svg`); son los del seed y no se aceptan rutas arbitrarias.
- `alt` obligatorio (≤ 160) en logo/slides; los iconos de features/sociales usan `aria-label`/texto. Sin imágenes de tracking no verificables.
- El logo mantiene fallback local si la imagen externa no carga (`onError`), sin ícono roto.

### D7 — Borrador, preview, publicación, versiones, restauración y auditoría (patrón plantillas-correo)

- **Draft:** exactamente una fila `status='draft'` por página; guardar actualiza su `content` y `revision++`; **no** toca la publicada.
- **Preview:** `/admin/home/preview` renderiza el **home completo** (chrome + secciones) con el draft; admin-only, `noindex`, `no-store`; `?version=N` permite ver una versión histórica (admin-only). La pública **jamás** renderiza draft.
- **Publicar:** en **una TX**: archiva la publicada actual (`status='archived'`), promueve el draft a `published` (`published_at=now()`), crea un **nuevo draft** copia del publicado (`revision=1`) y audita. El público ve el cambio recién después del commit; un fallo revierte todo.
- **Concurrencia:** `revision` es el lock optimista. Guardar/publicar/restaurar con una `revision` vieja → **409** `HOME_CONFLICT`; el perdedor no escribe ni audita. Los índices únicos parciales son el cinturón de seguridad (violación → 409, nunca dos draft/publicados).
- **Restaurar:** archiva el draft actual (si existe), copia el `content` de la versión elegida a un **nuevo draft** (`change_kind='restore'`, `restored_from_version=N`, `revision=1`); la pública no cambia hasta publicar; la fila histórica no se muta. Audita.
- **Historial:** lista versiones (draft/published/archived) con versión, estado, autor (`created_by`; el último editor sale del `audit_log`), fecha, `change_kind` y `restored_from_version`; “Ver” abre preview de esa versión; “Restaurar” copia. No hay borrado de versiones.
- **Auditoría:** `home.draft_save`, `home.publish`, `home.restore` (y `home.image_sign` si se firma) en la **misma TX** del cambio, vía `runAdminMutation`; `before/after` con `{version, revision, contentHash, sections:[...]}` — **nunca** el JSON completo ni datos personales. `contentHash` = sha256 del JSON canónico. La tabla `audit_log` es append-only (sin UPDATE/DELETE para la app).
- **Un solo dueño:** el editor de home **no** edita `support_whatsapp`; muestra el número actual en solo lectura y enlaza a `/admin/configuracion` (AC-CFG-1/2). Evita duplicar el editor de Admin.

### D8 — WhatsApp de soporte: `store_settings` es la única fuente

- El footer (y el correo) leen `store_settings.support_whatsapp` vía `getSupportContact` (o helper compartido en `src/lib/support`), con validación E.164 ya existente. `NULL` → no se muestra WhatsApp (ni “sin canal” inventado). **R6:** `store_settings.support_whatsapp` **YA existe** en `db/schema.sql:1234` con CHECK E.164 `ck_settings_support_whatsapp_e164` (`:1237`); esta feature **no** crea la columna ni asume que falta, solo la lee.
- Se elimina `WHATSAPP_PHONE_NUMBER = "TU_NUMERO"` y `buildWhatsAppHref` de `data/support.ts` (A-4); no se reintroduce un default. Los correos que hoy usan `buildWhatsAppHref` pasan al helper/`getSupportContact` o omiten el canal.
- El enlace `wa.me` se construye con los dígitos del E.164; sin texto prefill obligatorio (A-4 elimina `WHATSAPP_PREFILL_MESSAGE`). `rel="noopener noreferrer"` en externos.

### D9 — Header/footer globales y fin de los mocks en runtime

- `src/app/(shop)/layout.tsx` (server) lee la versión publicada + `store_settings` + sesión/moneda/saldo una vez; pasa props a `StoreHeader`/`StoreFooter`; los children no repiten chrome.
- Las 11 páginas pierden `StoreHeader`/`StoreFooter` y los props de `shopHomeMocks`; conservan su `main`/`h1`/contenido. El home renderiza `HomeView` (secciones publicadas) sin chrome.
- `shopHomeMocks` **no** se borra: queda como fixture del smoke de catálogo y como fuente del seed (categorías/slides/features/payments/footer). Deja de ser fuente runtime del home.
- Si no hay versión publicada (bootstrap), el layout usa `DEFAULT_HOME_CONTENT` (chrome mínimo sin IDs) y el home un estado seguro; el seed es el que crea la versión “día 1”. No se muestran productos mock.

### D10 — Caché, moneda y no-store

- El **contenido publicado** (JSON sin importes) puede cachearse con tag `home:published` (`unstable_cache`/`cacheTag` del repo) e invalidarse en publicar/restaurar-publicado/seed; el borrador **no** se cachea.
- Las páginas que muestran importes o label de moneda (`/` incluida) resuelven request-time y se sirven con `Cache-Control: no-store`/`private` (o clave por moneda); `Vary: Cookie` solo **no** se acepta. El shell cacheado, si existiera, **no** contiene importes ni label.
- Ningún export que resuelva/devuelva precio lleva `'use cache'`; `src/proxy.ts` suma `/` al no-store (coordinado con Storefront) o se demuestra con test HTTP/RSC que el home no se cachea compartido.
- El JSON del contenido no guarda `currencyLabel` ni precios; el seed **no** migra el `currencyLabel` mock.

### D11 — Migración y seed “día 1”

- **Migración `NNNN_home_editable.sql`** (aditiva): las 3 columnas + checks; sin datos; sin `DROP/TRUNCATE`. **R5:** ninguna spec fija número: `NNNN` es el **siguiente libre al mergear** (main hoy llega a `0023`); los tests **calculan** el número de la última migración en lugar de asumirlo. Actualiza `db/schema.sql` y `.cursor/skills/database/schema/schema.sql`. Rollback documentado (drop de columnas nuevas, con dump previo si se ejecuta).
- **Seed idempotente** (`scripts/seed-home-editable.mts`, `npm run seed:home-editable`): crea `storefront_pages('home')` si falta; crea **v1 published** (`change_kind='seed'`) y **v2 draft** copia; asegura las **8 categorías** del mock por slug si faltan (no pisa nombres/posiciones existentes); migra los destacados actuales (`is_featured`, ≤8) a `promotions.items`; migra slides/features/payments/footer/header/promo del mock (destinos `#` → `none`; `/catalogo` → `page`; promo → categoría `gift-cards` si existe); los links legales del footer no se inventan ni se siembran a `#`: los resuelve el render con `getPublishedLegalLinks()` (no publicada = oculto, R2); no inventa productos; no toca `store_settings`.
- **Idempotencia:** si ya existe una versión para `home`, el seed **no** crea ni pisa nada (bootstrap once); una segunda corrida no duplica ni cambia revisiones.
- **Fallback:** `DEFAULT_HOME_CONTENT` es el mínimo seguro sin IDs (hero/footer/why-us/payments estáticos, promociones/categorías vacías, promo null); no pretende ser el día 1. El día 1 es la versión publicada del seed.
- **Paridad día 1:** secciones/chrome/textos equivalentes a los mocks; los productos de la promo son los reales `is_featured` (si no hay, la sección queda oculta); los links `#` quedan como texto (`none`), sin `href="#"`. Se documenta la diferencia de productos en §Deuda.

### D12 — Límites y validación (números cerrados)

| Elemento | Límite |
|---|---|
| Secciones | exactamente 4 tipos únicos; `visible` libre; orden = array |
| Slides | 0..8; activos 0..8; `durationMs` 2000..15000 |
| Categorías del header | 0..8; el nav muestra hasta 4 + “Ver todas” |
| Menú extra del header | 0..6 links |
| Promociones | 0..8 productos |
| Features “Por qué elegirnos” | 1..6 (si `why_us.visible`) |
| Grupos del footer | 0..6; links por grupo 0..8; redes 0..6 |
| Textos | título 80, subtítulo 160, label 60, descripción 240, ribbon 40, copyright 160, alt 160, URL 500 |
| JSON del contenido | ≤ 256 KB (UTF-8) |
| Imagen subida | JPEG/PNG/WebP, ≤ 5 MB; `width/height` > 0 |

- El esquema es **estricto**: claves desconocidas, tipos extra, `schemaVersion ≠ 1`, UUID inválidos, `page` fuera del mapa fijo o de `content_pages` publicadas (R4), URL no `https`, `#`, `//`, userinfo, `javascript:`/`data:`, labels vacíos o límites excedidos → `422` con `fields` (no se guarda).
- En guardar se valida que producto/categoría **existan y no estén soft-deleted**; un producto/categoría **oculto** se acepta con advertencia (el render lo oculta si sigue así). El render tolera que se borre/oculte después.
- El editor no permite publicar si el draft no pasa validación; el servidor revalida siempre (el cliente no es frontera).

### D13 — Autorización, auditoría y seguridad

- **Solo admin** en `/admin/home`, acciones, firma de subida, búsqueda de productos y preview. Sin sesión → 401; customer/reseller → 403; logs de seguridad (`authn_missing`/`authz_denied`) como el resto de Admin.
- Mutaciones con `runAdminMutation` (sesión → rol → rate limit → Zod → TX mutación+audit → invalidar tag). Rate limit 30/min admin (el existente) y firma de subida con límite propio (p. ej. 10/min) + auditoría.
- **IDOR/BOLA:** el editor solo opera sobre `slug='home'`; no recibe un `pageId` libre para editar otras páginas. La preview solo lee `home` (y versiones de `home`).
- **XSS:** todo texto se renderiza por React (sin `dangerouslySetInnerHTML`); URLs validadas; `alt`/labels escapados. **R1:** `home-editable` no crea sanitizer ni `SanitizedHtml` propios; el contenido estructurado del home no admite HTML crudo. Si alguna vez se persiste/renderiza HTML (p. ej. de una `content_page` o descripción), se consume el sanitizer server-only y `SanitizedHtml` (dueños `paginas-html`), con el único sink permitido. **SSRF:** no se hace fetch de URLs de usuario.
- **Imágenes:** sin `api_secret` en respuesta/DOM/logs; la firma no permite subir a otra cuenta/carpeta arbitraria; el `public_id` se valida al guardar.
- **CSRF/origen:** Server Actions con verificación de origen/`Host` (patrón del repo); no hay mutaciones por GET. **Datos personales:** el audit no guarda contenido ni PII; la IP se sanitiza (`sanitizeIp`).
- **Secretos:** `CLOUDINARY_API_SECRET` solo server; `NEXT_PUBLIC_*` no se usa para secretos. El editor muestra el estado “subida no configurada” si falta el secreto; no falla el guardado por enlace.

### D14 — Fuera de alcance (Won't v1)

- Editar los **ítems** de “Métodos de pago” (solo show/hide/order y label; los ítems siguen el mock/rieles). Ver §Deuda.
- Grilla de categorías en el cuerpo; mega-menú; múltiples homes por idioma/país; segmentación por usuario; A/B testing.
- Precio/moneda editables en el home; cupones; descuentos por slide; snapshots de precios históricos.
- Borrar versiones; publicar desde un link sin admin; preview compartible sin sesión.
- Subida a otro proveedor que no sea Cloudinary; editor WYSIWYG/HTML; import de contenido desde archivo.
- Crear productos desde el editor de home (se enlaza al alta de Admin de productos).

## Modelo de datos

### Tablas existentes (baseline, sin cambios de contrato)

```text
storefront_pages(id uuid pk, slug text unique, title text, created_at, updated_at)
page_versions(id uuid pk, page_id fk, version int, status draft|published|archived,
              schema_version int, content jsonb, created_by fk users, created_at,
              published_at, unique(page_id,version))
-- índices parciales: uq_page_one_draft, uq_page_one_published
```

### Migración `NNNN_home_editable.sql` (aditiva; siguiente libre al mergear, main hoy `0023`)

```sql
ALTER TABLE page_versions
  ADD COLUMN revision integer NOT NULL DEFAULT 1,
  ADD COLUMN change_kind text NOT NULL DEFAULT 'save',
  ADD COLUMN restored_from_version integer NULL;

ALTER TABLE page_versions
  ADD CONSTRAINT page_versions_revision_check CHECK (revision > 0),
  ADD CONSTRAINT page_versions_change_kind_check
    CHECK (change_kind IN ('seed','save','publish','restore')),
  ADD CONSTRAINT page_versions_restored_from_check
    CHECK (restored_from_version IS NULL OR restored_from_version > 0);
```

- Sin `DROP`, sin `TRUNCATE`, sin backfill destructivo; las filas existentes toman defaults. No se insertan datos en la migración.
- `db/schema.sql` y `.cursor/skills/database/schema/schema.sql` se regeneran/actualizan; `test:migrations` y `test:pg`/grants deben pasar.

### `content` (schemaVersion 1) — contrato JSON

```ts
type HomeContent = {
  schemaVersion: 1;
  sections: [                 // exactamente estos 4 tipos, en este array; el orden es el de render
    { type: "hero"; visible: boolean; autoplay: boolean; slides: HeroSlide[] },
    { type: "promotions"; visible: boolean; title: string; subtitle: string; items: PromoItem[] },
    { type: "why_us"; visible: boolean; title: string; subtitle: string; features: Feature[] },
    { type: "payments"; visible: boolean; label: string } // items read-only (no en content)
  ];
  chrome: {
    header: {
      logo: ImageSource | null;       // null → /brand/logo.jpeg
      logoAlt: string;
      menu: MenuLink[];               // 0..6
      promo: HeaderPromo | null;      // destino obligatorio; null = sin franja
      categories: {
        visible: boolean;
        items: { categoryId: string; icon: CategoryIconId; description: string }[]; // 0..8
      };
    };
    footer: {
      description: string;
      groups: { title: string; links: { label: string; destination: Destination }[] }[]; // 0..6 / 0..8
      socials: { network: "instagram"|"x"|"youtube"|"facebook"|"tiktok"; label: string; url: string | null }[]; // url null = icono sin link
      copyrightText: string;          // admite {year}; el render lo reemplaza
    };
  };
};

type HeroSlide = { id: string; image: ImageSource; alt: string; destination: Destination; durationMs: number; active: boolean };
type PromoItem = { id: string; productId: string; ribbon: string | null };
type Feature = { id: string; icon: CategoryIconId; title: string; description: string };
type MenuLink = { id: string; label: string; destination: Destination };
type HeaderPromo = { message: string; ctaLabel: string; destination: Destination; icon: CategoryIconId; active: boolean };

type Destination =
  | { type: "none" }
  | { type: "product"; productId: string }
  | { type: "category"; categoryId: string }
  | { type: "page"; page: "home"|"catalogo"|"soporte"|"carrito"|"login"|"cuenta" | string }
    // pageKey: clave del mapa fijo o slug de content_pages publicada (R4); validado al guardar y al render
  | { type: "url"; url: string };  // https absoluta

type ImageSource =
  | { kind: "asset"; path: string }                                  // allowlist
  | { kind: "cloudinary"; publicId: string; version: number|null; format: "jpg"|"png"|"webp"; width: number; height: number }
  | { kind: "external"; url: string; width: number; height: number };
```

- `payments.items` **no** vive en `content`: se derivan en render del catálogo de métodos actual (seed/constante read-only); el editor solo edita `visible` y `label`.
- Los `id` de slides/items/links son UUID/nanoid seguros (regex `^[A-Za-z0-9_-]{8,64}$`), estables para keys y para el diff.
- El contrato TypeScript público se expone en `data/home-editable.types.ts`; el schema Zod en `src/features/shop-home/content/schema.ts` (server/client compartido, sin `any`).

## Contrato Admin

### Rutas y pantallas

| Ruta | Qué |
|---|---|
| `/admin/home` | Editor: estado (borrador/publicado), secciones (orden/visible), hero (slides), promociones (selector/ribbon), why-us, payments (visible/label), header (logo/menú/promo/categorías), footer (descripción/grupos/links/redes/copyright). Botones **Guardar borrador**, **Vista previa**, **Publicar**, **Historial**. |
| `/admin/home/preview` | Home **completo** con el draft (chrome + secciones); admin-only; `noindex`; `no-store`; `?version=N` para una versión histórica. |
| `/admin/configuracion` | Único dueño de `support_whatsapp`; el editor de home solo muestra el número en lectura y enlaza ahí. |

### Acciones server-side (contrato)

| Acción | Entrada | Salida / errores |
|---|---|---|
| `getHomeEditorData()` | — | draft + published + versiones + categorías + estado del número; 401/403 |
| `searchHomeProducts(query)` | `q` (2..60), `limit ≤ 20` | productos (id, title, slug, status, category, isFeatured, image) incl. ocultos; no borrados; 401/403/429 |
| `saveHomeDraft(input)` | `{ content, revision }` | `{ revision, savedAt }`; 422 `HOME_INVALID` + `fields`; 409 `HOME_CONFLICT`; 401/403/429 |
| `publishHome(input)` | `{ revision }` | `{ publishedVersion, newDraftVersion }`; 409; 422; 401/403/429 |
| `restoreHomeVersion(input)` | `{ version, revision }` | `{ draftVersion, restoredFrom }`; 404 `HOME_VERSION_NOT_FOUND`; 409; 401/403/429 |
| `signHomeImageUpload()` | — | `{ cloudName, apiKey, timestamp, folder, allowedFormats, maxBytes, signature }`; delega en el firmador compartido `src/lib/cloudinary/sign-upload.ts` (R1); 503 `HOME_UPLOAD_UNAVAILABLE` si falta config; 401/403/429 |

- **Validación:** Zod estricto en server; el cliente valida para UX, nunca como frontera. El `content` se valida **completo** (no patch parcial) y se guarda canónico.
- **Concurrencia:** `UPDATE page_versions SET content=$1, revision=revision+1 WHERE id=$2 AND status='draft' AND revision=$3 RETURNING ...`; 0 filas → `HOME_CONFLICT`. Publicar/restaurar hacen `SELECT ... FOR UPDATE` sobre la página/draft y verifican la revisión; los únicos parciales son el backstop.
- **Auditoría:** `runAdminMutation` con `action` `home.draft_save`/`home.publish`/`home.restore`; `before/after` acotado; sin contenido completo. La publicación invalida `home:published` después del commit; si falla la invalidación, el dato ya está publicado y se loguea (no se reporta como fallo del write).
- **Rate limit:** 30/min admin (reutiliza `ADMIN_MUTATION_LIMIT`); firma de subida 10/min; `429` con `Retry-After`.
- **Preview:** lee el draft (o `?version`) con `getSession` + rol admin; si no hay draft, usa la publicada; si no hay ninguna, `DEFAULT_HOME_CONTENT`; no comparte caché. La página pública no acepta `?preview` ni cookies de draft.

### Errores (contrato RFC 9457, extensión del repo)

- Nuevos codes en `src/lib/errors/codes.ts`: `HOME_INVALID` (422), `HOME_CONFLICT` (409), `HOME_VERSION_NOT_FOUND` (404), `HOME_UPLOAD_UNAVAILABLE` (503), `HOME_IMAGE_INVALID` (422). Se agregan a `ERROR_HTTP_STATUS` y `DEFAULT_TITLES`; no se renombran los existentes.
- `VALIDATION_FAILED`/`HOME_INVALID` devuelve `fields` con paths (`sections.0.slides.2.image.url`) para que el editor marque el campo; el mensaje de UI es claro y no filtra internos.
- El 409 no cambia datos ni audita; la UI ofrece “Recargar versión” y conserva el draft local solo como copia para comparar (sin sobrescribir).

### UI (Admin) — requisitos

- Estado visible: “Publicado vN” + “Borrador (revisión R)” + “Cambios sin guardar”. El botón Publicar exige draft guardado y sin errores.
- Reordenar secciones/slides/categorías/links con **teclado** (botones subir/bajar o drag accesible) y `aria-live` al guardar/publicar.
- Selector de productos con búsqueda server-side (debounce), paginado/limitado, estado (activo/oculto) y categoría; los ocultos muestran “se ocultará en el home”.
- Editor de destinos con tipo + selector (producto/categoría/página) o URL; el error de destino se muestra inline; no se puede guardar un UUID inválido.
- Dropzone de imagen: drag/drop o click; progreso; rechazo por tipo/tamaño; al terminar, preview y `alt`; también “pegar URL HTTPS”. Si Cloudinary no está configurado, el dropzone queda deshabilitado con explicación y el enlace sigue disponible.
- Historial: tabla con versión/estado/autor/fecha/tipo; “Ver” (preview `?version`) y “Restaurar” (confirmación; crea draft); no hay “Borrar”.
- El editor no muestra inputs de precio/moneda; muestra el precio real de cada producto seleccionado en **solo lectura** (para el admin actual) con la leyenda “precio de catálogo, no editable”.
- El número de WhatsApp se muestra en solo lectura con enlace a `/admin/configuracion` (no se duplica el editor).

## Contrato público

### Layout y home

- `src/app/(shop)/layout.tsx` (server): lee la versión publicada (`getPublishedHome` cacheada por tag), `getSupportContact`, sesión/moneda/saldo y pasa props a `StoreHeader`/`StoreFooter`; renderiza `children` entre ambos. Un solo chrome por request.
- `src/app/(shop)/page.tsx`: lee la publicada, resuelve datos de vista (categorías, productos de promo, precios en lote) y renderiza `HomeView` (sin header/footer). Si no hay publicada, usa `DEFAULT_HOME_CONTENT` + fallback de destacados (solo bootstrap) sin productos mock.
- Las 11 páginas de `(shop)` ya no importan `StoreHeader`/`StoreFooter` ni `shopHomeMocks` para el chrome; el contenido de cada página no cambia.
- `HomeView` recorre `sections` en orden, omite `visible:false`/vacías, y renderiza `HeroCarousel` (con `durationMs` por slide), `ProductsSection` (promo), `WhyUsSection`, `PaymentMethods`; el `h1` sr-only siempre está.
- `StoreHeader` recibe `categories` resueltas (label de DB + icon/description de content), `menu`, `promo`, `logo`, `logoAlt`, `currencyLabel` (efectiva), `walletBalanceCentavos: number | null`, `cartCount`; el saldo `null` se oculta (guest), el real se muestra; no hay mock.
- `StoreFooter` recibe `logo`, `description`, `groups` resueltos (links con `href` o `none`), `socials`, `copyright` (con `{year}`), `supportWhatsapp` (de settings; null oculto). El `WordMark` se mantiene. **R2:** el footer es de `home-editable` y consume `getPublishedLegalLinks()` de `paginas-html` para los links legales (Términos/Privacidad solo si publicadas; no publicada = oculto; nunca `#`); `paginas-html` no crea `SiteFooter` ni toca las páginas/layouts.

### Resolución de destinos y datos

- `product` → `/productos/<slug>` si el producto sigue visible (no borrado, `status='active'`, categoría activa/no borrada, ≥1 variante habilitada — misma regla que Catálogo); si no, el ítem se oculta.
- `category` → `/categoria/<slug>` si la categoría sigue visible (`status='active'`, no borrada); si no, se oculta.
- `page` → si `pageKey` es del mapa fijo (`/`, `/catalogo`, `/soporte`, `/carrito`, `/login`, `/cuenta`), esa ruta; si es slug de `content_pages` **publicada** (dueña `paginas-html`, R1/R4), `/<slug>`; si no está publicada/despublicada/inexistente, el ítem se oculta (destino roto). Nunca un path arbitrario.
- `url` → `https` validada; se renderiza con `rel="noopener noreferrer"`; no se usa para imágenes (las imágenes tienen su propio tipo).
- `none` → texto/imagen sin ancla; no `href="#"`.
- La **categoría actual** de cada producto de promo se lee de `products/categories` (no se guarda en content); si cambia/desaparece, se actualiza/oculta.
- El precio de promo se resuelve en lote para las variantes de todos los productos; si una variante falla (`PRICE_MARGIN_AT_RISK`, `FX_RATE_MISSING`, etc.), el ítem muestra el estado de precio de catálogo o se oculta según la política de Catálogo; el home no inventa un monto.
- Agotado (`v_variant_availability` sin ninguna variante disponible) → tarjeta con “Agotado”, precio real y enlace al PDP; no se oculta.

### Imágenes y performance

- `next/image` con `unoptimized` para Cloudinary/externo (patrón del catálogo); `width`/`height` persistidos evitan CLS; hero `priority` solo el primer slide; el resto lazy; `sizes` adecuado; fallback de logo.
- El contenido JSON no incluye importes ni label de moneda; el render resuelve label/importes request-time.
- El carrusel respeta `prefers-reduced-motion` (sin autoplay o con intervalo largo), pausa en hover/focus, controles solo con >1 slide, teclado y `aria-live` ya existentes.

## Caché, moneda y presupuesto de consultas

### Caché

- `home:published`: tag del JSON publicado (sin importes/label); se invalida en publish/restore-publicado/seed. El draft no se cachea.
- La respuesta del home (y de cualquier página de `(shop)` con header que muestra label/saldo) es **no-store/private**; `src/proxy.ts` suma `/` o se demuestra con test HTTP/RSC que no hay cache compartido. `Vary: Cookie` solo no alcanza.
- Sin `'use cache'` en exports de precio/moneda (`src/features/shop-home/**`, `src/features/product-detail/lib/price-resolver.ts`, `src/lib/currency/**`); assert estático + test de respuesta.
- El shell que se cachee (si PPR existiera) no contiene importes ni label; hoy `cacheComponents` no está en el repo (verificado), así que el riesgo es el CDN, no PPR.

### Presupuesto de consultas (fijado)

Medición base de `explore.md`: home actual **18–26** consultas típicas (10 mínimas, ~74 peor caso); no hay presupuesto. Se fija:

| Escenario | Presupuesto duro |
|---|---|
| Home anónimo (layout + page) | **≤ 14** consultas SQL |
| Home logueado (customer/reseller) | **≤ 16** |
| Chrome en cualquier otra página `(shop)` | **≤ 3** (cache miss de contenido + settings + sesión; cache hit ≤ 2) + consultas propias de la página |
| Sección de promociones con 0 / 4 / 8 productos | **mismo** número (≤ 2 de productos + ≤ 3 de precios; no N+1 por tarjeta) |
| Home HTTP p95 local (BD de test) | objetivo ≤ 500 ms de datos; se registra en verify (no gate si el entorno es ruidoso) |

- Contador de consultas en tests (wrapper del `Pool`), render con 0/4/8 promos y con/sin sesión; **falla** si supera. `EXPLAIN` de las consultas nuevas en verify; sin `SELECT *` ni scans evitables.
- La caché de contenido por tag no cachea precios: BOB/USD se re-resuelven por request.

## Enmiendas a specs sellados

> **Reconciliación 2026-12-14 (R8):** estas enmiendas se aplicaron en una sola sección `## Enmiendas (reconciliación 2026-12-14)` en las 9 specs selladas listadas por `paginas-html`/`home-editable` (`catalogo`, `admin`, `admin-core`, `admin-soporte`, `storefront`, `_done/product-detail`, `checkout-ui`, `moneda-region`, `plantillas-correo`) y se re-sellaron por autorización escrita del dev. La tabla queda como registro; `plantillas-correo` ya está en `main`.

| Spec (sello vigente) | Enmienda propuesta | Motivo |
|---|---|---|
| `specs/catalogo` (`2eb9e1360ed3`) | Reemplazar **L5** (“Home: solo destacados (`is_featured`, tope 8). Hero/footer siguen fixture”): el home pasa a `home-editable`; `is_featured` queda solo para Catálogo/seed; `loadFeaturedProducts` deja de ser fuente del home. Ceder la propiedad de `src/features/shop-home/**`, `data/shop-home.ts`, `data/shop-home.types.ts`, `src/app/(shop)/page.tsx` a esta spec. | Evita dos dueños del home y un AC que contradice el editor. |
| `specs/moneda-region` (`b0a6dd868640`) | Ceder `src/features/shop-home/**`/`data/shop-home*` a esta spec; **mantener** D6 y AC-MR-24..27 aplicados al home editable: el `content` no guarda precio/label; el shell no los cachea; `/` al no-store. Registrar AC-MR-22 implementado (rama `feat/moneda-ac-mr-22`, sin integrar): `loadOrderCurrencyRail` en `src/features/checkout/lib/order-currency-rail.ts` y guarda en `create-order.ts` tras la idempotencia y antes de `freezeFxRateToBob` (`sellable` de `loadStoreCurrencyConfig` mezcla riel y FX y convertiría “riel ON sin tasa” 503 `FX_RATE_MISSING`, AC-MR-11, en 422). | La nueva spec toma el chrome/home; la regla de moneda no cambia; documenta el AC implementado. |
| `specs/admin` (`0ea0ae23d68c`) | Agregar `/admin/home` a la matriz de superficies/nav; **AC-CFG-1/2 se mantienen**: `support_whatsapp` sigue siendo de CFG, el editor de home lo muestra en solo lectura; no se duplica el editor. | Nueva superficie admin sin romper el dueño único de settings. |
| `specs/admin-core` (`8c945a41d84d`) | Agregar la lectura admin aditiva `searchHomeProducts` (búsqueda global de productos, incl. ocultos, sin cambiar `listProducts`/`listCategories`). | El selector de promociones necesita buscar fuera de una categoría. |
| `specs/admin-soporte` (`9ea82097dd47`) | Extender **A-4**: el footer y los correos consumen `getSupportContact`/helper; `buildWhatsAppHref`/`WHATSAPP_PHONE_NUMBER`/`TU_NUMERO` se eliminan también de `emails/`; el `rg` de verificación incluye `emails/`. | Cierra el placeholder en todo el sitio, no solo `/soporte`/`/pedido`. |
| `specs/storefront` (`1fc008122b26`) | `src/proxy.ts` suma `/` (home) al `no-store` (o el test HTTP/RSC demuestra que no se cachea); sin otros cambios en `/pedido`/checkout. | D6 exige que el home con label/importes no se sirva compartido. |
| `specs/plantillas-correo` (**ya en `main`**) | El `EmailShell` deja de leer `shopHomeMocks.footerGroups`; consume `getPublishedLegalLinks()` (links legales; omitir no publicadas) y el WhatsApp de `store_settings`; sin `TU_NUMERO`. | El email no puede depender de un mock que deja de ser runtime. |
| `specs/paginas-html` (**reconciliación 2026-12-14**) | Contrato de consumo cruzado: `home-editable` consume sanitizer/`SanitizedHtml`/firmador compartido (`signHomeImageUpload` delega) y `getPublishedLegalLinks()`; el footer es de `home-editable` (R2); el destino `page` resuelve contra `content_pages` publicadas (R4); `storefront_pages`/`page_versions` reservadas a `home-editable` (R3). | Evita duplicación de sanitizer/firmador/footer y fija dueños. |
| `specs/build-cachecomponents` (`eb43dc3516f7`) | Sin enmienda: se cumple (no se reintroduce `cacheComponents`/`use cache`). | D6 se implementa sin PPR. |
| `specs/checkout` (`00360afe828d`) / `specs/checkout-ui` (`aaece54378e9`) | Sin enmienda de contrato del checkout: el chrome pasa al layout; tests de no regresión de `/checkout` y `/pedido`. (`checkout-ui` sí recibe enmienda de links legales desde `paginas-html`/R2.) | Cambia el host del chrome, no el checkout. |
| `specs/base` (`1d555c8e3ed7`) | Sin enmienda: la migración sigue convenciones. | — |

## Pedido incompleto — deuda aceptada

> El DEV autorizó que las decisiones abiertas queden documentadas con recomendación. Estos recortes **no** se hacen en silencio:

```text
🛑 El pedido tal cual deja deuda:
- Falta / se saltea: editar los ÍTEMS de “Métodos de pago” (solo se editan visible/orden/label).
  Costo después: el admin no puede cambiar logos/nombres; un riel nuevo no aparece solo.
  Para cerrarlo: derivar la sección de payment_methods/rieles reales y permitir solo lo verificable.
- Falta / se saltea: grilla de categorías en el cuerpo (la “sección de categorías” es el nav del header).
  Costo después: el home no gana una vidriera de categorías; el día 1 no cambia.
  Para cerrarlo: nueva sección `categories_grid` (tipo nuevo) con su AC y seed.
- Falta / se saltea: seed de los 30 productos mock (no se inventan productos).
  Costo después: si la DB no tiene productos/destacados, la promo se oculta y el day-1 no es idéntico al mock.
  Para cerrarlo: cargar el catálogo real; el seed usa `is_featured` una vez.
- Falta / se saltea: precios históricos en la preview de versiones viejas (muestra precios actuales).
  Costo después: una versión vieja no reproduce el precio de esa fecha.
  Para cerrarlo: snapshot de precios solo para preview (nunca para la pública) o aceptar la diferencia.
- Falta / se saltea: preview compartible sin sesión admin.
  Costo después: el DEV no puede mandar un link de preview a un tercero.
  Para cerrarlo: token de preview firmado/expirable (nueva feature de seguridad).
```

## Acceptance Criteria

### Contenido, validación y contrato

1. **AC-HE-01 (esquema estricto)** Un `content` válido (seed) pasa y round-trips; `schemaVersion != 1`, tipo de sección desconocido, clave extra en cualquier nivel, `id` inválido, `page` fuera de allowlist, URL `#`/`//`/`javascript:`/`data:`/`http:`/con userinfo, label vacío, UUID inválido → **422** `HOME_INVALID` con `fields`; nada se escribe ni audita. Test unitario + integración.
2. **AC-HE-02 (límites)** Se aceptan los bordes de §D12 (0 y máximos); un elemento de más, un texto de más o un JSON > 256 KB → 422 con el path exacto; el editor no permite enviar y el servidor revalida. Test de tabla de límites.
3. **AC-HE-03 (destinos)** Se aceptan `product`/`category`/`page`/`url`/`none` válidos; en guardar, un producto/categoría soft-deleted o inexistente → 422; uno oculto → guarda con advertencia; `url` https se acepta y `rel` seguro en render. Test unitario + integración.
4. **AC-HE-04 (precio no editable)** Un `content` con `price`/`amount`/`precio`/`currency` en cualquier profundidad → 422; el editor no tiene input de precio; el precio de la promo es el de `resolveUnitPrice` para el rol/moneda de la request; BOB≠USD cuando corresponde; el JSON guardado y el `audit_log` no contienen importes. Test de contrato + HTTP.
5. **AC-HE-05 (imágenes)** La firma es admin-only y no devuelve `api_secret`; acepta JPEG/PNG/WebP ≤ 5 MB y rechaza otros tipos/tamaño; un enlace `https` válido se acepta y uno inválido se rechaza; `asset` fuera de allowlist se rechaza; `alt` vacío se rechaza; el `public_id` seguro se valida; el render de una URL rota no rompe el header (fallback de logo). Tests unitarios + integración de la action.
6. **AC-HE-06 (schemaVersion/forward)** Un `content` con `schemaVersion` mayor a 1 se rechaza con un mensaje claro (no se interpreta a ciegas); el seed escribe 1. Test.

### Render público, destinos y bordes

7. **AC-HE-07 (orden/visibilidad)** El home público respeta el orden de `sections` y omite `visible:false`; una sección con cero ítems renderizables no se monta; si todas se ocultan, la respuesta es **200** con chrome + `h1` sr-only (no 404, no página en blanco). Test HTTP/RSC.
8. **AC-HE-08 (destino roto)** Producto/categoría inexistente, soft-deleted o no visible → el ítem/slide/link/promo se oculta y no hay `href` roto; si era el único, se oculta la sección/grupo; la respuesta sigue 200. `none` se renderiza sin ancla (nunca `#`). Test con producto borrado y categoría oculta entre guardar y render.
9. **AC-HE-09 (promo agotada)** Un producto de promo con todas sus variantes no disponibles se muestra con “Agotado”, precio real del servidor, categoría actual y enlace al PDP; **no** se oculta ni se marca como roto; no hay CTA de compra directa. Test de render + precio.
10. **AC-HE-10 (categorías del header)** Se muestran las categorías elegidas, en orden, hasta 4 + “Ver todas”; una categoría oculta/borrada se omite; `visible:false` o 0 ítems ocultan el bloque completo; “Ver todas” apunta a `/catalogo` y no queda `#`; funciona en desktop y menú móvil. Test UI.
11. **AC-HE-11 (header)** Logo y `alt` desde content (fallback local); menú extra ≤ 6 con links válidos y ocultos si el destino se rompe; promo activa/inactiva (inactiva/null no renderiza); el label de moneda es la efectiva y el saldo es real (`null` en guest, sin `125_500`); el badge del carrito sigue siendo client-side. Test de render + HTTP.
12. **AC-HE-12 (footer)** Grupos/links/textos/redes desde content; `none` se ve como texto; red con `url:null` se ve como icono sin link; WhatsApp desde `store_settings.support_whatsapp` (E.164) y `NULL` lo oculta; **no** aparece `TU_NUMERO` en HTML ni en `emails/`; **links legales:** salen de páginas publicadas vía el footer de `home-editable` (helper `getPublishedLegalLinks()` de `paginas-html`), publicada = visible, no publicada = oculto, nunca `#`; `{year}` se reemplaza por el año actual; un grupo sin links se oculta; si no hay grupos, quedan logo/descripción/copyright. Tests de render + `rg` + contract test del helper.
13. **AC-HE-13 (carrusel)** `durationMs` por slide (2000..15000) y `autoplay` se respetan; `prefers-reduced-motion` desactiva o alarga el autoplay; hover/focus pausa; con 0/1 slide no hay flechas/dots; slides inactivos no se muestran; orden y `priority` del primero; sin CLS. Tests de componente + UI.
14. **AC-HE-14 (chrome en 11 páginas / 22 callers)** `StoreHeader`/`StoreFooter` se renderizan **una** vez desde `(shop)/layout`; las 11 páginas ya no los importan ni pasan props mock; home, `/catalogo`, `/productos`, `/checkout`, `/pedido` y `/soporte` siguen mostrando el chrome; no hay doble header/footer ni errores de hidratación. Test de grep + render/HTTP de una muestra y del layout.
15. **AC-HE-15 (preview)** `/admin/home/preview` muestra el home completo con el draft; sin sesión → 401/redirect; customer/reseller → 403; admin → 200 con un texto centinela del draft; la pública **nunca** contiene el centinela; `noindex` y `no-store`; `?version=N` solo admin. Tests HTTP con cookies.
16. **AC-HE-16 (caché/moneda)** Misma URL `/` con cookie USD vs BOB devuelve label/importes distintos; `?_rsc=` incluido; `Cache-Control` no es `public`/`s-maxage` en la respuesta con precios/label; no se sirve desde caché compartida; `Vary: Cookie` solo no se acepta; el JSON cacheado no tiene importes/label; ningún export de precio lleva `'use cache'`; `src/proxy.ts` cubre `/` o el test demuestra lo contrario. Tests HTTP/RSC + assert estático.
17. **AC-HE-17 (presupuesto de consultas)** Home anónimo ≤ 14, logueado ≤ 16; chrome en otra página ≤ 3 (cache miss) / ≤ 2 (hit) + página; 0/4/8 promos no cambian el número (sin N+1); el test con contador de `Pool` falla si se supera; `EXPLAIN` de las consultas nuevas no muestra scans evitables. Test de integración.

### Admin, versiones, concurrencia y auditoría

18. **AC-HE-18 (guardar borrador)** Guardar persiste el content, incrementa `revision` y audita `home.draft_save` en la misma TX; la pública no cambia; un content inválido → 422 sin escritura ni audit; rate limit 429. Test de integración.
19. **AC-HE-19 (publicar)** Publicar archiva la publicada, promueve el draft, crea un draft nuevo y audita `home.publish` en una TX; el público ve el nuevo content; un fallo a mitad revierte todo (sin dos publicados/draft); `published_at` seteado; se invalida `home:published`. Test de integración + HTTP.
20. **AC-HE-20 (concurrencia 409)** Dos saves con la misma `revision` → uno OK y otro 409 `HOME_CONFLICT`; dos publishes → uno; save vs publish → uno; no quedan dos drafts/publicados ni escrituras parciales; el perdedor no audita; la UI muestra recarga. Test de concurrencia real (dos conexiones).
21. **AC-HE-21 (restaurar)** Restaurar una versión archiva el draft actual y crea un draft copia (`change_kind='restore'`, `restored_from_version=N`, `revision=1`); la pública no cambia; la versión histórica no se muta; audita `home.restore`; versión inexistente → 404; revisión vieja → 409. Test de integración.
22. **AC-HE-22 (historial)** La lista muestra versiones draft/published/archived con versión, estado, autor, fecha, `change_kind`, `restored_from_version`; no hay borrado; “Ver” (`?version`) y “Restaurar” funcionan; el audit de cada acción existe una vez. Test de lectura + UI.
23. **AC-HE-23 (authz)** Sin sesión → 401; customer/reseller → 403 en guardar/publicar/restaurar/preview/búsqueda/firma; admin → OK; los 401/403 no escriben ni auditan; se emiten logs de seguridad (`authn_missing`/`authz_denied`). Tests de action + HTTP.
24. **AC-HE-24 (auditoría)** Cada save/publish/restore inserta **una** fila en `audit_log` en la TX, con actor/IP/action/entity y `before/after` resumido (versión/revisión/hash/secciones), sin content completo ni PII; `UPDATE`/`DELETE` sobre `audit_log` fallan para la app; un 409/422 no audita. Test de integración + grants.
25. **AC-HE-25 (seed)** Correr el seed en una DB vacía crea `home`, v1 published + v2 draft, las 8 categorías por slug si faltan, los destacados ≤8 y el chrome del mock (links `#`→`none`, `/catalogo`→page); correrlo dos veces no duplica ni pisa (idempotente); no inventa productos ni toca `store_settings`; el home público resultante coincide en secciones/chrome/textos con el mock (salvo productos/links). Test de integración + snapshot.
26. **AC-HE-26 (migración)** `NNNN_home_editable.sql` (siguiente libre al mergear; main hoy llega a `0023`; R5) es aditiva y pasa `test:migrations`, `test:pg` y grants; `db/schema.sql` y el schema canónico quedan actualizados; no hay `DROP/TRUNCATE` ni datos en la migración; el rollback (drop de columnas nuevas) está documentado y exige dump previo. Los tests **calculan** el número de la última migración en vez de asumirlo. Tests.
27. **AC-HE-27 (errores)** Los códigos nuevos mapean a 409/422/404/503; las actions devuelven RFC 9457 con `correlationId` y `fields`; la UI muestra copy claro; no se filtran internos ni SQL. Test de contrato.
28. **AC-HE-28 (sin regresiones)** `typecheck`, `lint`, `build`, unit y las suites de catálogo/admin/storefront/checkout/entrega siguen verdes; no se agrega `any` ni se debilita un assert; el smoke de catálogo (`shopHomeMocks.products` 24–30) sigue pasando; los correos compilan sin `buildWhatsAppHref`/`TU_NUMERO`. Gate del recibo.
29. **AC-HE-29 (seguridad)** Texto escapado por React; sin `dangerouslySetInnerHTML`; URLs `javascript:`/`data:` rechazadas; no hay fetch server-side de URLs de usuario; el `api_secret` no aparece en respuesta/DOM/log; el editor no permite IDOR a otra página; CSRF/origen y rate limit activos; logs sin secretos ni PII. Tests de seguridad + revisión.
30. **AC-HE-30 (accesibilidad/visual)** Editor y público usan el lenguaje visual existente (tokens, sin emoji como icono, motion <300 ms), AA de contraste, teclado para reordenar/operar, labels/`aria-live`, foco visible, sin CLS; 375/768/1280 sin overflow; carrusel accesible. Revisión UI + tests de a11y.
31. **AC-HE-31 (degradación)** Sin versión publicada → `DEFAULT_HOME_CONTENT` (200); DB de contenido caída → default + log (200); `support_whatsapp` null → sin WhatsApp; fallo de precio/producto de promo → sección oculta/estado de error, no 500; Cloudinary sin secreto → subida deshabilitada, enlace HTTPS funciona. Tests de fallo.
32. **AC-HE-32 (no-store y shell)** El shell que se cachee no contiene importes ni label; la respuesta del home con precios/label no es cacheable compartida; el test documenta que `Vary: Cookie` solo no alcanza; `?_rsc=` también. Se solapa con AC-HE-16 (mismo test, distinto assert).
33. **AC-HE-33 (env)** `CLOUDINARY_CLOUD_NAME`/`API_KEY`/`API_SECRET` documentados en `.env.example` (sin valores); el server falla cerrado (subida 503) si faltan; `NEXT_PUBLIC_*` no contiene secretos; el editor explica el estado. Test de config.
34. **AC-HE-34 (destino página → `content_pages` publicadas, R4)** Un destino `{type:"page", page:"terminos"}` con `terminos` publicada se acepta al guardar y renderiza `/terminos`; con `terminos` en borrador/despublicada/inexistente → 422 al guardar (`HOME_INVALID`); si se despublica entre guardar y render, el ítem/link se oculta (nunca `href="#"` ni 404); una clave del mapa fijo (`home`/`catalogo`/`soporte`/`carrito`/`login`/`cuenta`) sigue funcionando; ningún path arbitrario se acepta. Test unitario + integración + render.
35. **AC-HE-35 (consumo de activos de `paginas-html`, R1/R2)** `home-editable` no define sanitizer ni `SanitizedHtml` ni firmador Cloudinary propios: `signHomeImageUpload` delega en `src/lib/cloudinary/sign-upload.ts` y el footer consume `getPublishedLegalLinks()`; `paginas-html` no crea `SiteFooter` ni toca el footer/las 11 páginas. Assert estático + test de la action.

## Testing (fuente única: constitución → Testing)

- **Nivel 1 (unit):** schema estricto/límites/destinos/URLs/imágenes; resolución de secciones vacías/rotas; footer/header; carrusel por slide; `{year}`; `none` vs roto; `HomeContent` round-trip. Casos borde de §D12.
- **Nivel 2 (integración PG, `playnex_spechome_test`):** seed idempotente; save/publish/restore/concurrencia 409; auditoría en TX; versiones; preview/authz; no-store BOB/USD; query budget; migración/grants. Sin mocks de DB para las acciones.
- **Nivel 3 / invariantes:** el home **no** crea lógica de dinero; consume el resolver de Catálogo (ya nivel 3 + mutation). Invariante propio: “el content no puede fijar precio” (property/negativos + revisión) y “ningún draft llega a la pública” (test HTTP centinela).
- **UI/E2E:** editor (reorder, show/hide, slide, dropzone mock/URL, promo picker, conflict, preview, history, restore), público (secciones, carrusel, footer, header, móvil), a11y. Browser local.
- **Seguridad:** 401/403, IDOR, XSS/URL, upload sin secreto, CSRF/rate limit, audit sin PII; `rg` de `TU_NUMERO`/`buildWhatsAppHref` = 0 en `src`, `data`, `emails`.
- **Mutation:** no obligatoria para este módulo (no hay camino de dinero nuevo); si el gate de mutation del repo corre, se acota a `schema`/`destination` (seguridad) y se reporta. El invariante de precio se prueba con negativos.
- **Comandos:** `npm run test:home-editable` (nuevo), `npm run test:admin-suite`, `npm run test:catalogo`, `npm run test:storefront`, `npm run test:unit`, `npm run sdd:verify`. El `tests/home-editable` usa la BD `playnex_spechome_test` y el contador de queries.

## Runbook / rollout

1. **Migración:** `npm run dbmate up` (`NNNN_home_editable.sql`, siguiente libre al mergear; main hoy `0023`) en la BD; verificar `db/schema.sql` y el schema canónico; `npm run test:migrations`.
2. **Seed (una vez):** `npm run seed:home-editable` con `DATABASE_URL`; es idempotente; no pisa ediciones; crea v1/v2. Si la DB ya tiene versiones de `home`, no hace nada.
3. **Env:** `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` (server); `CLOUDINARY_CLOUD_NAME` público para el upload directo. Sin secreto → solo enlace HTTPS. `store_settings.support_whatsapp` se configura en `/admin/configuracion` (no en el seed).
4. **Deploy:** el layout lee la publicada (cache tag); el primer request tras publicar invalida; smoke: `/` (secciones/chrome), `/admin/home`, preview, historial, `/catalogo`/`/checkout`/`/pedido` con chrome único, BOB/USD.
5. **Rollback de código:** el código viejo vuelve a los mocks; las columnas nuevas son inocuas. **Rollback de contenido:** restaurar la versión anterior desde el editor (nunca editar la DB a mano). **Rollback de migración:** solo con dump previo y ventana; las columnas nuevas se pueden dejar (no rompen el código viejo) — recomendado no dropear en caliente.
6. **Datos:** no hay operación destructiva; el seed inserta. Si se ejecuta el rollback de columnas (drop), **dump antes** y avisar (regla de datos destructivos).
7. **Commit:** solo `explore.md` + `spec.md`; mensaje sin atribución a IA; el sello lo escribe el DEV con `sdd-gate approve`. El commit de specs también pasa por el recibo: `npm run sdd:verify` sobre lo stageado; si el entorno local no está disponible, se declara `SDD_BYPASS_REASON` y queda en `specs/_bypass.log` (no se commitea sin recibo ni bypass declarado).

## Supuestos y no verificado

- **Verificado:** tablas/índices baseline; 11 páginas de `(shop)` con chrome (22 callers); `is_featured` tope 8; `PriceSlot`/resolver; `store_settings.support_whatsapp` **ya existe** con E.164 (`db/schema.sql:1234`, `:1237`; R6); `CLOUDINARY_CLOUD_NAME` en el catálogo; `cacheComponents` no está en el repo (removido); no hay filas de `home`; `page_versions.content` sin uso; `specs/plantillas-correo` y `specs/paginas-html` existen y la reconciliación fijó dueños/consumos (R1–R4).
- **Asumido:** Cloudinary tendrá `API_KEY`/`API_SECRET` en el deploy (si no, la subida queda deshabilitada, no se inventa); la DB de producción tendrá categorías/productos reales (el seed no los inventa); el DEV acepta el no-store en `/` (costo de performance de D6); el correo y `paginas-html` se coordinan vía helper/contrato de reconciliación (plantillas-correo ya en `main`).
- **No verificado / no se inventa:** cantidad real de destacados en producción; tráfico/p95 real; credenciales Cloudinary; contenido de las páginas legales (el seed no las inventa; el helper decide visibilidad y `none`/oculto si no hay publicadas); si el CDN respeta `no-store` (se testea). Cualquier dato faltante queda `null`/`none`, nunca un valor plausible.

## Evidencia

- `specs/home-editable/explore.md` (inventario, blast radius, presupuesto base 18–26, riesgo ALTO).
- `codegraph_explore` sobre `ShopHomePage`, `StoreHeader`, `StoreFooter`, `HeroCarousel`, `ProductsSection`, `PriceSlot`, `resolveUnitPrice`, `runAdminMutation`, `page_versions` (ver explore).
- Baseline: `db/schema.sql:711-724`, `:1187-1193`; `db/migrations/0001_baseline.sql:653-674`; índices `uq_page_one_*`.
- Greps: 11 páginas de `(shop)` con chrome (22 callers); `storefront_pages`/`page_versions` sin uso en `src/`; `TU_NUMERO` en `data/support.ts`; `shopHomeMocks` en home/header/footer/emails.
- Gates: `sdd-gate.mjs` requiere `## Paths en scope`, sello válido y pruebas de lectura; `check-receipt` exige recibo de los 12 gates para **cualquier** commit (también el de specs).

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

Aprobado por dev: 2026-12-14 sha256:d894a54ed677
