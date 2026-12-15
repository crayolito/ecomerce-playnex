# Design — Páginas HTML administrables + editor compartido de descripción

> Feature: `paginas-html` · Fecha: 2026-12-14 · Worktree: `/root/proyectos/playnex-design-paginas` · Rama: `spec/paginas-html-design` · Base: `origin/main` @ `ecc4970d` (spec original sobre `ef26dae`; apply sobre `ecc4970d`).
> Insumos: `specs/paginas-html/spec.md` (sellada; sello original `sha256:5073c3166a38`, resellada con `## Enmienda 2026-12-14` = `sha256:1538a5450648`, AC-PG-01..25, D1–D20) + `specs/paginas-html/explore.md` (riesgo ALTO).
> Esta sesión escribe **solo** `specs/paginas-html/design.md` y `specs/paginas-html/tasks.md`. No toca `src/**`, `db/**`, `tests/**` ni los sellos de la spec.
> **No sella**: cierre en `## Aprobado por dev: PENDIENTE`. Sella el dev en el checkpoint.

## Nota de base (verificada, no bloqueante)

La spec declara base `d81cb8e` y "main hoy llega a 0023". El apply corre sobre `origin/main` @ `ecc4970d` (el diseño original se hizo en `ef26dae`), que ya incluye `0024_entrega_chat_inbox_index.sql`; sin migraciones adicionales al aplicar, la numeración real es **0025_content_pages.sql** y **0026_seed_legal_pages.sql** (se confirma contra `origin/main` en apply y se renumera si hace falta). El guard `tests/acceso/google-migration-0021.test.ts` en esta base **ya** no hardcodea la última migración: calcula `migrationsAfter0021()` con `readdirSync` y revierte las posteriores para probar el rollback de 0021. Por lo tanto no hay un assert a relajar; apply solo verifica que sigue dinámico y agrega el test de las migraciones CMS por nombre/patrón dinámico. Se reporta como desvío de base en el cierre.

No hay `.codegraph/` en este worktree: la evidencia es lectura directa + `rg` (igual que `explore.md`).

---

## 0. Lectura del repo (evidencia)

| Hecho verificado | Evidencia |
|---|---|
| `runAdminMutation` ordena authz → rol → rate limit → precheck → Zod → TX {mutate + audit} → invalidación; siempre inserta `audit_log` si el mutate devuelve | `src/features/admin/data/admin-mutation.ts:136-236` |
| `precheck` corre antes de Zod y después del rate limit | `admin-mutation.ts:164-171` |
| `AdminDeps.invalidate` solo acepta `CatalogInvalidationKind` (`price`/`fx`) | `admin-mutation.ts:30-37`; `src/lib/cache/catalog-tags.ts` |
| `invalidateCatalog` usa `revalidateTag(tag, { expire: 0 })` solo en Server Actions/Handlers | `src/lib/cache/catalog-cache.ts:1-13` |
| Next 16 exige `revalidateTag(tag, profile)`; la forma de 1 argumento está deprecada | `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/revalidateTag.md:35,61` |
| `unstable_cache(fn, keyParts, { tags, revalidate })` cachea promesas resueltas; la key/tags por argumento se logra con closure + key que incluye el argumento | `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/unstable_cache.md` |
| `BusinessError` acepta `fields`; `runAdminMutation` mapea `AdminValidationError`/`BusinessError` y cualquier unique `23505` a `CATALOG_CONFLICT` | `src/lib/errors/problem.ts`; `admin-mutation.ts:138-150` |
| Códigos: constantes + `ERROR_HTTP_STATUS` + `DEFAULT_TITLES`; el tipo `AccesoError.code` es `string` | `src/lib/errors/codes.ts:1-255` |
| `productUpdateSchema`/`productCreateSchema` son `z.strictObject` con `description` plano; el drawer envía `description`; `updateProduct` lockea y audita la fila completa | `src/features/admin/data/catalog-schemas.ts:61-100`; `catalog-admin-ops.ts:203-229`; `admin-product-drawer.tsx:53-135` |
| `ProductInfo` es cliente y hoy renderiza `<p>{panelText}</p>` | `src/features/product-detail/components/product-info.tsx:1-79` |
| `queryProductShell` selecciona `p.description`; `loadProductDetail` tiene `"server-only"` y `await connection()` | `product-queries.ts:78-133`; `src/features/product-detail/data.ts:1-104` |
| `proxy.ts` solo emite `no-store` + `no-referrer` para `NO_STORE_PREFIXES`; la lista `config.matcher` es literal y está asserted en tests | `src/proxy.ts:1-68`; `tests/storefront/headers.test.ts` |
| `forbid_mutation()` ya existe; 0023 usa trigger append-only + grants condicionales por rol | `db/migrations/0023_email_templates.sql:47-80`; `0001_baseline.sql` |
| `.dbmate.yml` apunta `schema_file` a `.cursor/skills/database/schema/schema.sql`; `db/schema.sql` es un espejo viejo (0007) y `db/SCHEMA-NOTES.md` su nota | `.dbmate.yml`; `db/SCHEMA-NOTES.md:1-12` |
| `CLOUDINARY_*` están en `.env.example:61-65`; en `src/` solo se lee `CLOUDINARY_CLOUD_NAME`; no hay HMAC saliente | `rg CLOUDINARY src`; `cover-url.ts:29-46` |
| `next.config.ts` no tiene `headers()`; no hay CSP global | `next.config.ts`; `src/proxy.ts` |
| Tokens CSS existentes: `--color-brand/bg/surface/text/muted/action/success/warning/danger`, `--elevation-sm/md/lg` | `src/app/globals.css:3-22` |
| El runner de suites usa `--import ./scripts/stub-server-only.mjs --experimental-strip-types --test --test-concurrency=1` y `loadLocalPgEnvIfNeeded()` | `scripts/run-storefront-tests.mjs`; `scripts/pg-test-harness.mjs` |
| Rutas estáticas de primer nivel actuales y assets `public/brand`, `public/michis`, `public/placeholders` | `find src/app -name page.tsx`; `ls public` |

---

## 1. Mapa de capas y propiedad (R1/R2)

Dirección de dependencias: `app/ → features/ → lib/`; `lib/` nunca importa `features/` ni `app/` (`dependency-cruiser`). La UI cliente **no** importa `server-only`, `pg` ni el sanitizador.

### 1.1 Compartido (`src/lib/**`)

| Archivo | `server-only` | Exporta / responsabilidad |
|---|---|---|
| `src/lib/html/constants.ts` | No (isomorfo) | `PAGE_HTML_MAX_BYTES = 131_072`, `PRODUCT_DESCRIPTION_HTML_MAX_BYTES = 20_480`, `PAGE_TITLE_MAX_LENGTH = 200`, `PAGE_SLUG_MAX_LENGTH = 80`, `SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/`, `MAX_STYLE_LENGTH = 1_000`, `RESERVED_SLUGS` (lista D14 + `home`), `isReservedSlug(slug)`, `LEGAL_PAGE_SLUGS = ["terminos","privacidad"]`, `LEGAL_LINK_LABELS`, `CLOUDINARY_IMAGE_MAX_BYTES = 5_242_880`, `CLOUDINARY_CONTENT_FORMATS`, `CLOUDINARY_HOME_FORMATS` |
| `src/lib/html/sanitize.ts` | **Sí** | `sanitizePageHtml(raw)`, `sanitizeProductDescriptionHtml(raw)`, `sanitizeContentHtml(raw, { maxBytes })`, `SanitizeResult` (`{ok:true, html, bytes, sha256} \| {ok:false, code:"CONTENT_HTML_TOO_LARGE"}`), `sha256Hex` (interno) |
| `src/lib/html/plain-text.ts` | **Sí** | `htmlToPlainText(sanitizedHtml, maxChars)` (entrada ya sanitizada; salida string plano, nunca HTML), `plainTextFromHtml` alias interno si conviene |
| `src/lib/cache/content-tags.ts` | No | `CONTENT_PAGES_TAG = "content-pages"`, `contentPageTag(slug) => "content-page:" + slug`, `CONTENT_CACHE_TTL_SECONDS = 300` |
| `src/lib/cloudinary/sign-upload.ts` | **Sí** | `readCloudinaryUploadConfig(env?)`, `cloudinaryUploadFolder(suffix, env?)`, `signCloudinaryUpload(params, env?)`, tipos `CloudinaryUploadConfig`, `CloudinaryUploadParams`, `CloudinaryUploadSignature`; única lectura de `CLOUDINARY_API_SECRET` y único HMAC |
| `src/lib/errors/codes.ts` | No | 10 códigos nuevos D19 + status + títulos |

### 1.2 Feature nueva `src/features/content-pages/**`

| Archivo | Capa | Exporta |
|---|---|---|
| `components/sanitized-html.tsx` | UI neutral (sirve server y client) | `SanitizedHtml({ html, className? })` — único `dangerouslySetInnerHTML` de `src/`; **no** sanitiza; recibe HTML ya sanitizado |
| `data/published-page.ts` | data (server-only) | `PublishedContentPage`, `queryPublishedPageRow(db, slug)`, `loadPublishedContentPage(db, slug)` (query + sanitize + log fail-closed), `createPublishedPageReader({db, cacheImpl?})`, `getPublishedContentPage(slug)` |
| `data/legal-links.ts` | data (server-only) | `LegalPageSlug`, `PublishedLegalLink`, `queryPublishedLegalLinks(db)`, `loadPublishedLegalLinks({query, logger?})`, `createLegalLinksReader({db, cacheImpl?})`, `getPublishedLegalLinks()` |
| `data/public-preview.ts` | data (server-only) | `PreviewContent`, `loadPreviewContent(db, {id, version?})` (borrador o snapshot de **la misma** página; sin cache), `renderPreviewHtml(rawHtml)` (sanitiza y fail-closed) |
| `data/cache.ts` | infra server-only | `invalidateContentPageCache({ slug, pageId })` (`revalidateTag(tag, { expire: 0 })` + `revalidatePath`), `safeInvalidateContentPageCache(...)` (loguea y no rompe el write ya commiteado) |

### 1.3 Admin (`src/features/admin/**`) y rutas

| Archivo | Capa | Responsabilidad |
|---|---|---|
| `data/content-pages-schemas.ts` | validación | Zod `strictObject` de todas las actions + `assertHtmlBytesWithinLimit` (precheck por campo) |
| `data/content-pages.ts` | data/repositorio | DTOs, `listContentPages`, `readContentPage`, `readContentPageHistory`, `lockPage`, `getSnapshot`, inserciones/updates, `auditMeta` (sin HTML) |
| `data/content-pages-commands.ts` | aplicación | `contentPageCommands(deps: AdminDeps)` y `signContentImageUpload(deps, raw)` con `runAdminMutation`/`runAdminRead`; invalidación de caché se hace en la action tras `ok:true` |
| `actions/content-pages.ts` | `"use server"` | 8 actions de páginas + lectura; delegan y llaman `safeInvalidateContentPageCache` solo si `result.ok` |
| `actions/content-image.ts` | `"use server"` | `signContentImageUploadAction` |
| `components/html-editor.tsx` | client | Editor HTML compartido (textarea + toolbar + contador UTF-8 + imagen firmada/URL https); lo usan página y drawer de producto |
| `components/admin-content-pages-view.tsx` | client | Listado paginado 20, estado, botón "Nueva página" (alta simple) y navegación a editar |
| `components/admin-content-page-editor.tsx` | client | Título, slug (bloqueado si `slugLocked`), badge, botones guardar/preview/publicar/despublicar, banner 409 + recargar, contador de bytes |
| `components/admin-content-page-history.tsx` | client | Historial 20/página, "Ver" (`?version=N`), "Restaurar" con confirmación; nunca recibe HTML |
| `components/admin-content-page-preview.tsx` | client | `<iframe sandbox="" title="Vista previa" referrerPolicy="no-referrer" src="/admin-preview/<id>[?...]">`; sin `srcDoc`, sin `allow-*` |
| `components/admin-sidebar.tsx` | client | Item `Páginas` (`/admin/paginas`) |
| `components/admin-nav-icons.tsx` | UI | `AdminPagesIcon` con el set SVG (`base(className)`, sin emoji) |
| `app/(admin)/admin/paginas/page.tsx` | RSC `force-dynamic` | getSession/rol → listado + view; errores con `code` + `defaultTitleForCode` + `correlationId` |
| `app/(admin)/admin/paginas/[id]/page.tsx` | RSC `force-dynamic` | getSession/rol → lectura + historial; `notFound()` si la página no existe; monta editor |
| `app/(preview)/admin-preview/[id]/page.tsx` | RSC `force-dynamic` | Admin-only (404 uniforme); borrador o `?version=N`; banda "Vista previa — no publicada"; `cms-content`; `SanitizedHtml` |
| `app/(shop)/[slug]/page.tsx` | RSC `force-dynamic` | Valida slug; `getPublishedContentPage`; 404 uniforme; `<article className="cms-content">` con `<h1>{title}</h1>` + `<SanitizedHtml>`; `generateMetadata` |
| `app/(shop)/[slug]/not-found.tsx` | RSC | 404 branded con link a `/` |
| `src/proxy.ts` | borde | `isPreviewPath` + matcher `/admin-preview/:path*` + 4 headers acotados; no toca el público |
| `src/app/globals.css` | estilos | `.cms-content` con tokens existentes |

### 1.4 Producto y cambios aditivos

| Archivo | Cambio |
|---|---|
| `db/migrations/NNNN_content_pages.sql` | tablas `content_pages`, `content_page_versions`, FK circular diferida, `products.description_html`, trigger/grants |
| `db/migrations/NNNN_seed_legal_pages.sql` | seeds `terminos`/`privacidad` en draft con placeholder; `down` guardado |
| `src/features/admin/data/catalog-schemas.ts` | `productCreateSchema`/`productUpdateSchema`: se reemplaza `description` por `descriptionHtml: z.string().nullable().optional()` (strict sigue rechazando `description` y extras) |
| `src/features/admin/data/catalog-admin-ops.ts` | `createProduct`/`updateProduct` sanitizan `descriptionHtml`, derivan `description` plano, guardan ambos; `ProductRowDTO` agrega `descriptionHtml`; `PRODUCT_COLUMNS` incluye `description_html`; auditoría sin HTML |
| `src/features/admin/components/admin-product-drawer.tsx` | textarea de descripción → `HtmlEditor`; aviso de legacy textual; payload `descriptionHtml` |
| `src/features/product-detail/lib/product-queries.ts` | `ProductShell.descriptionHtml`, SELECT `p.description_html` |
| `src/features/product-detail/data.ts` | sanitiza `description_html` con límite 20.480; fallo → log + fallback `null` (usa plano); arma `Product.descriptionHtml` |
| `src/features/product-detail/components/product-info.tsx` | descripción con `descriptionHtml` → `<SanitizedHtml>`; si no, `<p>{description}</p>` actual |
| `data/product-detail.types.ts` | `Product.descriptionHtml?: string | null` |

**Frontera con `home-editable` (R1/R2):** `paginas-html` no toca header/footer, `StoreHeader`, `StoreFooter`, `(shop)/layout.tsx`, `(auth)/layout.tsx` ni las 11 páginas shop. Solo exporta `SanitizedHtml`, el sanitizador, el firmador y `getPublishedLegalLinks()` para que `home-editable` y el correo los consuman. La ruta pública se renderiza dentro del chrome que provee el layout de `home-editable`; esta página no instancia header/footer propio.

---

## 2. Decisiones de diseño y trade-offs

### 2.1 Sanitización de HTML escrito por admin

**Decisión:** `sanitize-html` (dependencia nueva, versión fijada en `package-lock.json`; `@types/sanitize-html` en dev) dentro de `src/lib/html/sanitize.ts` con `import "server-only"`. Allowlist explícita de D8/D9. Se aplica **dos veces**:

1. **Al guardar** (en la TX, después del lock y antes del `UPDATE`/`INSERT`): canónico en `content_pages.html`, `content_page_versions.html` y `products.description_html`.
2. **Al renderizar** (DAL público, preview, `loadProductDetail`, y también al publicar el borrador antes de crear el snapshot): defensa contra una fila envenenada por SQL directo. El único sink es `SanitizedHtml`; un test estático falla si aparece `dangerouslySetInnerHTML` en cualquier otro archivo de `src/` (excepción: el propio `sanitized-html.tsx`).

**Allowlist concreta:**

- **Tags permitidos:** `a, abbr, b, blockquote, br, caption, code, col, colgroup, dd, div, dl, dt, em, figcaption, figure, h2, h3, h4, h5, h6, hr, i, img, li, ol, p, pre, s, section, small, span, strong, sub, sup, table, tbody, td, tfoot, th, thead, tr, u, ul, button`.
- `h1` se acepta en input solo para **transformarlo a `h2`** (`transformTags`), nunca sale un `h1` en el fragmento. `main/header/footer/nav/aside` no están permitidos (el chrome aporta landmarks).
- **Tags descartados con su contenido (`nonTextTags`):** `script, style, iframe, object, embed, applet, form, input, textarea, select, option, link, meta, base, html, head, body, svg, math, template, noscript, video, audio, source, track, canvas, portal`. Se descarta el tag y su contenido para que un `<noscript>`/`<template>`/`<svg>` no reintroduzca payloads ocultos. Los tags desconocidos no permitidos se descartan como tag; el texto inerte puede quedar.
- **Atributos por tag** (no se usa allowlist global):
  - Todos los permitidos: `style` (filtrado), `id` (solo `^sec-[a-z0-9-]{1,64}$`; si no cumple se elimina), `title` (en `a, abbr, blockquote, code, img, span, td, th`).
  - `a`: `href, target, rel`; `img`: `src, alt, width, height, loading, decoding`; `td/th`: `colspan, rowspan, scope` (scope solo en `th`); `ol`: `start`; `button`: `type` (forzado a `"button"`).
  - `class`, `data-*`, `aria-*`, `on*`, `srcdoc`, `form*`, `name`, `value` nunca están en la allowlist.
- **URLs (`href`/`src`):** validación en `transformTags` sobre el valor ya normalizado por el parser, además de `allowedSchemes`/`allowedSchemesByTag`/`allowProtocolRelative: false`. Reglas exactas:
  - `a href`: `https://…`, `mailto:…`, `tel:…`, `#…` o `/…` (una sola `/`, nunca `//`). Se rechazan `http`, `javascript`, `data`, `vbscript`, `blob`, `file`, barras invertidas, caracteres de control/espacios y cualquier esquema no listado. Si el valor no cumple, se **elimina `href`** (queda el texto del enlace, inerte).
  - `img src`: solo `https://…` o `/…` (sin `//`, sin `data:`). Si no cumple, se elimina el `<img>` completo (`exclusiveFilter`) para no dejar imágenes rotas ni atributos residuales.
  - `a target`: solo `_blank` exacto; cualquier otro target se elimina. Si `target="_blank"`, se fuerza `rel="noopener noreferrer"`; si no, se elimina `rel`. `rel` se permite en la allowlist solo porque el `transformTags` lo sobrescribe siempre con el valor seguro (verificar orden transform→allowlist en apply; si el filtro lo quitara, se inyecta en un transform posterior/`exclusiveFilter` y se testea).
  - **Enlaces externos:** se permiten `https` con `target` opcional; los `http` se descartan. `_blank` siempre con `rel` forzado. No hay `iframe` (inner ni outer embebido): se descartan; un admin que necesite un video usa un enlace o imagen.
- **Estilos inline (`style=""`):** `<style>` y `<link rel=stylesheet>` prohibidos. Se parsea el atributo en declaraciones `prop: value` separadas por `;` (sin `url(`, sin comillas, sin barras invertidas, sin comentarios CSS). Si el `style` crudo supera 1.000 caracteres se descarta completo (no se trunca a mitad de declaración). Propiedades permitidas exactas: `color, background-color, font-size, font-weight, font-style, line-height, letter-spacing, text-align, text-decoration, text-transform, margin, margin-top, margin-right, margin-bottom, margin-left, padding, padding-top, padding-right, padding-bottom, padding-left, border, border-top, border-right, border-bottom, border-left, border-width, border-style, border-color, border-radius, width, max-width, height, max-height, display, vertical-align, list-style-type, opacity, box-shadow`. Valores: regex estricto por propiedad (colores hex/rgb()/rgba()/hsl()/hsla()/named básicos; longitudes `0` o número con unidad `px/rem/em/%/vh/vw/pt/ch`; palabras clave acotadas por propiedad; `box-shadow` solo longitudes/color/`inset`/`none`; `display` solo `block|inline|inline-block|none`). Rechazo en valor (case-insensitive): `position`, `top/right/bottom/left` como propiedad (no están en allowlist), `z-index`, `float`, `transform`, `filter`, `clip-path`, `background-image`, `content`, `behavior`, `expression`, `-moz-binding`, `url(`, `@import`, `!important`, `javascript:`, `var(`, cualquier `\`. Declaraciones inválidas se eliminan; si no queda ninguna, se quita `style`. La salida se normaliza (`prop: value; prop2: value2`) para que `sanitize(sanitize(x)) === sanitize(x)`.
- **`img`:** sin `alt` → `alt=""`; se fuerzan `loading="lazy"` y `decoding="async"` (ignorando valores del input). `width`/`height` solo enteros positivos de hasta 4 dígitos. `colspan`/`rowspan` enteros 1..100; `scope` en `row|col|rowgroup|colgroup`; `start` entero 1..9999.
- **`button`:** `type="button"` forzado, sin `form`, `formaction`, `name`, `value`; no ejecuta nada (CTA real = `<a>`).
- **Comentarios/doctypes:** `allowComments: false`; se eliminan comentarios y `<!doctype>` dentro del fragmento (test del corpus).
- **Límites:** entrada y salida se miden en **bytes UTF-8** (`Buffer.byteLength`). El límite se valida (a) en `precheck` antes de Zod/TX con el string crudo (chequeo barato, corta payloads enormes antes de abrir transacción), (b) en el sanitizador sobre la **salida** (agregar atributos como `loading`/`decoding` puede hacer crecer el HTML) y (c) en la DB con `CHECK octet_length(...)`. Borde exacto: 131.072 pasa / 131.073 falla; 20.480 pasa / 20.481 falla; error `CONTENT_HTML_TOO_LARGE` (422), sin escritura parcial. `sha256` y `bytes` se calculan de la salida sanitizada para auditoría.
- **Fallos:** el sanitizador no captura excepciones internas para devolver el original: si `sanitize-html` lanza, el error sube (save → 500 sin escritura; render público/preview → log estructurado y 404 fail-closed; PDP → log y fallback a `description` plano). Nunca se sirve HTML crudo.

**Por qué y trade-offs:**

- **Acoplamiento:** un único módulo server-only y un único componente sink evitan que cada feature invente su política; `home-editable` consume los mismos y no duplica. El costo es que el sanitizador queda como dependencia compartida: cualquier cambio de allowlist afecta páginas y PDP. Se mitiga con la allowlist en constantes + corpus de tests y versionado fijado.
- **Modos de fallo:** fail-closed en render/save (nunca HTML crudo); fail-soft en PDP (cae al texto plano que React escapa) porque el PDP ya tiene contrato de descripción textual; el log estructurado (`content.page.render_error`, `content.preview.render_error`, `product.description_html.render_error`) incluye slug/id/versión/motivo/correlationId, nunca HTML.
- **Reversibilidad:** el sanitizador y el sink son reemplazables sin tocar datos; la allowlist es configurable en un archivo. Los snapshots guardan HTML ya sanitizado, por lo que un endurecimiento futuro se aplica en el próximo render (re-sanitización) sin migración destructiva.
- **Mutación (Enmienda 2, U-12m):** por ser código de seguridad, `src/lib/html/sanitize*.ts` (incluidos los estilos inline del mismo módulo) exige Stryker dedicado (`stryker.paginas.config.json`, mutate `src/lib/html/sanitize*.ts`, `thresholds.break = 100`) antes de la ruta pública (G6). Los mutantes equivalentes se marcan con pragma `// Stryker disable next-line <mutador>: <justificación>` en el código; el resto se mata con tests nuevos en `tests/paginas/sanitize-mutation.test.ts`. El puntaje real se reporta en el cierre.
- **Mantenimiento a 2 años:** `sanitize-html` tiene API estable de allowlist y sin DOM; el riesgo es una CVE del parser → dependencia fijada en lock, una sola importación en todo `src/`, tests de corpus ejecutables en cada PR. Prohibir `<style>`/`iframe`/`svg`/`form` reduce drásticamente la superficie y evita necesitar `DOMPurify`/jsdom en el bundle o en el servidor.
- **Libertad vs seguridad de estilos:** limitar `position/z-index/url()` evita que una página rompa el layout del chrome o exfiltre por CSS; el costo es que el admin no puede hacer layouts flotantes ni fondos por CSS (puede usar tablas/estilos permitidos). Los estilos inline sobreviven porque son requisito funcional (Must 2).

### 2.2 Versionado, publicación, despublicación y rollback

Modelo de dos capas (D3):

- `content_pages` guarda el **borrador activo** (`title`, `html`, `version`) y el puntero `published_version_id` (`NULL` si nunca publicada o despublicada), más `status`.
- `content_page_versions` guarda **snapshots publicados** inmutables (`UNIQUE (page_id, version)` + trigger `forbid_mutation()` + grants sin UPDATE/DELETE).

**Invariante de versión (resuelve la contradicción de D3):** `version` sube en `create` (nace 1), `save_draft`, `unpublish`, `restore`; **publish NO la incrementa**. El snapshot que crea publish usa la `version` vigente del borrador. Esto es lo que satisfacen AC-PG-07 ("snapshot con la `version` actual", publicar sin cambios `version == published_version.version` es no-op idempotente) y AC-PG-08/UI ("Cambios sin publicar" cuando `page.version != snapshot.version`). Si publish incrementara `version`, una página recién publicada aparecería con cambios sin publicar y el no-op sería imposible. D3 queda enmendado en `specs/paginas-html/spec.md` (`## Enmienda 2026-12-14`): `publish` no incrementa `version`, solo `save`/`unpublish`/`restore`; el snapshot usa la versión actual del borrador.

**Comandos (todos dentro de la TX de `runAdminMutation`, con `SELECT … FOR UPDATE` por `id` y `expectedVersion`):**

| Acción | Lock/validación | Efecto | Audit action |
|---|---|---|---|
| `create` | Zod `{title, slug}`; slug regex/longitud (Zod) y reservado (`PAGE_SLUG_RESERVED`); unique `23505` → `PAGE_SLUG_TAKEN` | INSERT borrador `version=1`, `html=''`, `status='draft'`, `published_version_id=NULL`, `created_by/updated_by=actor` | `content.page.create` |
| `save_draft` | Zod strict; precheck bytes; lock `FOR UPDATE`; `row.version !== expectedVersion` → `PAGE_CONFLICT`; si cambia slug: reservado/inmutable/unique; sanitize dentro de TX (tras lock) | UPDATE `title, slug?, html, version=version+1, updated_by, updated_at`; no toca status/pointer ni snapshots | `content.page.save_draft` |
| `publish` | pre-chequeo **antes** del wrapper vía `runAdminRead` (misma authz/rol/rate limit) + Zod; si ya `status='published'` y `snapshot.version === row.version` → **no-op** devuelve estado actual sin abrir TX/audit. Entra al wrapper solo si no era no-op: lock; expectedVersion → `PAGE_CONFLICT`; si el lock detecta `status='published'` y `snapshot.version === row.version` (otro publish concurrente ganó) → `PAGE_CONFLICT`; valida título/HTML no vacíos (sanitized `trim()` no vacío) → `VALIDATION_FAILED` 422; re-sanitiza borrador | INSERT snapshot (`page_id, version=row.version, title, html, restored_from_version?, created_by`); UPDATE `status='published', published_version_id=snapshot.id, updated_by` (sin cambiar `version`) | `content.page.publish` |
| `unpublish` | lock; expectedVersion; si `status !== 'published'` → `PAGE_NOT_PUBLISHED` 409 sin escritura | UPDATE `status='draft', published_version_id=NULL, version=version+1, updated_by`; conserva snapshots | `content.page.unpublish` |
| `restore` | lock; expectedVersion; snapshot `WHERE page_id=$1 AND version=$2` → si no existe/es de otra página `PAGE_NOT_FOUND` 404; re-sanitiza snapshot | UPDATE borrador `title, html` del snapshot, `version=version+1, updated_by`; status/pointer intactos (lo público no cambia); no crea snapshot | `content.page.restore` |

- **Slug inmutable:** se rechaza `PAGE_SLUG_IMMUTABLE` (409) si el slug cambia y `status='published'` **o** existe al menos un snapshot en `content_page_versions` para esa página. El criterio "una vez publicada" debe cubrir también una página despublicada con historial: renombrarla rompería la URL histórica y no hay redirects (D14). El DTO de lectura expone `slugLocked: boolean` para que el editor lo deshabilite; un borrador nunca publicado puede renombrarse validando regex/reservado/único.
- **Publish no-op sin audit (enmienda 2026-12-14):** `src/features/admin/data/admin-mutation.ts` **no se modifica**. El comando `publish` hace un pre-chequeo con `runAdminRead` (que comparte authz/rol/rate limit/lectura de sesión con `runAdminMutation`, sin insertar audit ni abrir la TX de mutación) + validación Zod strict; si la página ya está publicada con `version == snapshot.version`, devuelve `{ ok: true, data: estadoActual }` sin llamar a `runAdminMutation` (no-op idempotente, AC-PG-07). Si no es no-op, llama a `runAdminMutation` normal; dentro de la TX, si el lock encuentra `status='published'` con `snapshot.version === row.version` (carrera: otra publicación ganó entre el pre-chequeo y el lock), lanza `PAGE_CONFLICT` (AC-PG-09) sin snapshot ni audit. Se conserva rate limit 1:1 (el pre-chequeo consume el mismo bucket que consumiría la mutación; el wrapper no se ejecuta en el no-op) y la verificación de permisos no se duplica en otro orquestador.
- **`restoredFromVersion`:** el restore devuelve `restoredFromVersion` a la UI; el editor lo conserva en memoria y el siguiente publish lo manda como metadata opcional del snapshot. El servidor valida (si viene) que exista un snapshot de esa misma página con esa versión; si no → `VALIDATION_FAILED` (fields `restoredFromVersion`). En un publish no-op se ignora (no hay snapshot nuevo que metadata).
- **Concurrencia:** `FOR UPDATE` serializa dos saves/publish/restore/unpublish con el mismo `expectedVersion`; el segundo lee `version` incrementada y devuelve `PAGE_CONFLICT` (409) sin escribir ni auditar. `UNIQUE (page_id, version)` es el backstop; si un publish choca con unique (por ejemplo, un snapshot ya existente de la misma versión) se traduce a `PAGE_CONFLICT`. Tests N=2 y N=4 con `Promise.all` (1 éxito, N-1 conflictos, un solo audit de la mutación ganadora).
- **Historial:** solo publicaciones crean filas; saves de borrador no (evita bloat). La lista se pagina 20/página (`LIMIT/OFFSET` con `COUNT(*)`), no selecciona `html` (devuelve `bytes = octet_length(html)` + metadata). "Ver" abre `/admin-preview/<id>?version=N`; "Restaurar" copia al borrador y luego el editor recarga; publicar es un paso separado.
- **Auditoría:** `before/after` de páginas = `{ slug, title, status, version, publishedVersion, htmlSha256, htmlBytes }` (nunca HTML). `publishedVersion` es el número de versión del snapshot vigente o `null`. Para `catalog.product.update` con `descriptionHtml`, `before/after` usan el mismo shape acotado con `slug/title/status` del producto, `version: null`, `publishedVersion: null`, `htmlSha256/htmlBytes` de `description_html` antes/después (sin HTML ni descripción completa).
- **Reversibilidad:** "Restaurar vN" es una copia al borrador (no publica directo): un error de restauración nunca cambia lo público; publicar de nuevo o restaurar otra versión revierte. Despublicar oculta (404) sin borrar snapshots. No hay borrado duro (D20).

### 2.3 Migraciones y esquema

- **Archivos:** `db/migrations/NNNN_content_pages.sql` y `db/migrations/NNNN_seed_legal_pages.sql`, con el siguiente número libre al mergear (hoy `0025` y `0026` si `origin/main` sigue en `0024`; se confirma y renumera antes de aplicar; en tests se buscan por patrón `*_content_pages.sql`/`*_seed_legal_pages.sql`, nunca por número fijo).
- **Separación migración/código:** son DDL/seed aditivos, sin cambios de boot (`next start`/Dockerfile no migran; `scripts/dbmate.mjs` sigue siendo paso de deploy separado). El seed va en migración aparte de la tabla para poder aplicar el esquema primero y el contenido legal después; ambas son idempotentes en `up` (`CREATE TABLE` sin IF NOT EXISTS en migración normal de dbmate; `INSERT ... ON CONFLICT (slug) DO NOTHING` en seed).
- **`content_pages`:** columnas/CHECKs de la spec:

```sql
CREATE TABLE content_pages (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  slug                 text NOT NULL CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND char_length(slug) BETWEEN 1 AND 80),
  title                text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  html                 text NOT NULL DEFAULT '' CHECK (octet_length(html) <= 131072),
  status               text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  version              integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  published_version_id uuid,
  created_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_content_pages_slug UNIQUE (slug),
  CONSTRAINT ck_content_pages_published_pointer CHECK (status <> 'published' OR published_version_id IS NOT NULL)
);
CREATE INDEX ix_content_pages_status ON content_pages(status);
```

  `updated_at` lo mantiene el trigger existente `set_updated_at()` (se crea `trg_content_pages_updated_at` con el mismo molde de 0001). El CHECK del slug fuerza minúsculas; no hace falta índice sobre `lower(slug)`.

- **`content_page_versions`:** `id uuid PK DEFAULT uuidv7()`, `page_id uuid NOT NULL REFERENCES content_pages(id) ON DELETE RESTRICT`, `version integer NOT NULL CHECK (version >= 1)`, `title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200)`, `html text NOT NULL CHECK (octet_length(html) <= 131072)`, `restored_from_version integer NULL CHECK (restored_from_version IS NULL OR restored_from_version >= 1)`, `created_by uuid NULL REFERENCES users(id) ON DELETE SET NULL`, `created_at timestamptz NOT NULL DEFAULT now()`, `UNIQUE (page_id, version)` (`uq_content_page_versions`). Índice `ix_content_page_versions_history ON content_page_versions(page_id, version DESC, created_at DESC)` para el historial. Trigger `trg_content_page_versions_append_only BEFORE UPDATE OR DELETE … EXECUTE FUNCTION forbid_mutation()`.
- **FK circular:** `content_pages` se crea sin la FK de `published_version_id`; luego de crear versiones se agrega `ALTER TABLE content_pages ADD CONSTRAINT fk_content_pages_published_version FOREIGN KEY (published_version_id) REFERENCES content_page_versions(id) ON DELETE RESTRICT;`. El publish inserta la versión primero y actualiza el puntero después dentro de la misma TX.
- **Grants:** DO block condicional por rol `playnex_app_prod`/`playnex_app_qa`: `GRANT SELECT, INSERT, UPDATE ON content_pages`; `GRANT SELECT, INSERT ON content_page_versions` (append-only). Sin DELETE para ninguna de las dos en v1.
- **`products.description_html`:** `ALTER TABLE products ADD COLUMN description_html text NULL CHECK (octet_length(description_html) <= 20480);` sin backfill/default. `description` existente no se toca; Vemper sigue escribiendo solo `description` y el PDP cae al plano si `description_html IS NULL`.
- **Seed (`NNNN_seed_legal_pages.sql`):** `INSERT INTO content_pages (slug, title, html, status) VALUES ('terminos', 'Términos y condiciones', '<p>Contenido pendiente de aprobación legal.</p>', 'draft'), ('privacidad', 'Política de privacidad', '<p>Contenido pendiente de aprobación legal.</p>', 'draft') ON CONFLICT (slug) DO NOTHING;` (defaults: `version=1`, puntero NULL, `created_by/updated_by NULL`, sin snapshot). No inventa texto legal.
- **`down` del seed:** bloque PL/pgSQL que aborta con `RAISE EXCEPTION 'rollback_blocked: dump y OK del dev'` si alguna de las dos filas existe con versiones, `status <> 'draft'`, puntero no nulo, o título/html distintos del placeholder (incluye cualquier edición); si están intactas (o ausentes), borra solo `slug IN ('terminos','privacidad')` con esas condiciones. Es atómico: si una está editada no borra la otra.
- **`down` del esquema:** destructivo; el comentario de la migración documenta dump previo + OK del dev. Orden: `ALTER TABLE content_pages DROP CONSTRAINT IF EXISTS fk_content_pages_published_version; DROP TABLE IF EXISTS content_page_versions; DROP TABLE IF EXISTS content_pages; ALTER TABLE products DROP COLUMN IF EXISTS description_html;` (el trigger se va con la tabla). **No** toca `storefront_pages` ni `page_versions` (reservadas para `home-editable`); `db/SCHEMA-NOTES.md` lo anota.
- **Dump canónico (enmienda 2026-12-14):** `.dbmate.yml` define `schema_file: .cursor/skills/database/schema/schema.sql`; `dbmate dump`/`up` regenera ese archivo. En apply se actualizan **ambos** `.cursor/skills/database/schema/schema.sql` (canónico del skill) y `db/schema.sql` (espejo), más `db/SCHEMA-NOTES.md` con la nota de cuál usa dbmate; un test/guardia en `tests/paginas/schema-content-pages.test.ts` verifica que ambos volcados son idénticos byte a byte. No se edita a mano el SQL generado.
- **Relación con `storefront_pages`:** no se reutiliza ni migra (R3); conviven dos modelos a propósito.

### 2.4 Caché y revalidación de páginas publicadas

- **Tags:** `CONTENT_PAGES_TAG = "content-pages"` (lista/legal links/cualquier página) y `contentPageTag(slug) = "content-page:<slug>"` (página puntual). Viven en `src/lib/cache/content-tags.ts` (isomorfo, sin `next/cache`, para que cualquier capa importe las constantes).
- **Lectura pública (`getPublishedContentPage(slug)`):** `unstable_cache` con key `["content-page", slug]`, tags `[CONTENT_PAGES_TAG, contentPageTag(slug)]`, `revalidate: 300` (TTL de respaldo). La función cacheada hace **1 query** (join `content_pages × content_page_versions` por `published_version_id` con `status='published'`), sanitiza el HTML y devuelve el DTO ya sanitizado (`{slug,title,html,version,publishedAt}`); si no hay fila devuelve `null`; si la fila está envenenada y no pasa sanitización, loguea `content.page.render_error` y devuelve `null` (404 fail-closed; nunca HTML crudo). La query/armado se separa en `loadPublishedContentPage(db, slug)` sin Next para tests de PG; `createPublishedPageReader({db, cacheImpl})` permite inyectar un fake de caché y medir queries/tags/key/TTL en unit tests.
  - **Trade-off de sanitizar antes de cachear:** el resultado en caché es siempre salida del sanitizador; una fila envenenada por SQL directo no puede colarse por un hit de caché (el peor caso es una entrada vieja **segura** hasta TTL/invalidación). Ahorra CPU en warm (presupuesto p95 ≤500 ms, 0 queries warm). El costo es que un cambio de reglas del sanitizador no re-sanitiza entradas cacheadas hasta que expiren o se invaliden; se mitiga con TTL 300 s y con que el deploy cambia build/caché. La ruta y preview siempre pasan el DTO por el sanitizador en el camino de render (preview sin caché).
- **Lectura legal (`getPublishedLegalLinks()`):** `unstable_cache` con key `["content-legal-links"]`, tag `[CONTENT_PAGES_TAG]`, `revalidate: 300`. Query exacta de D16 (1 query): `SELECT slug, title FROM content_pages WHERE slug IN ('terminos','privacidad') AND status='published' ORDER BY slug`. Devuelve `PublishedLegalLink[]` (`{ slug, label, href }`) con labels fijos `"Términos"`/`"Privacidad"`, `href: "/<slug>"`. **Solo se cachea el resultado exitoso:** el try/catch del fallback va **fuera** de la función cacheada; si la BD falla, loguea `content.legal_links.error` con `correlationId` (nunca HTML/PII) y devuelve `[]` sin cachear el fallo (durante una caída se reintenta en cada request; trade-off: fallar visible y recuperarse al instante en lugar de congelar `[]` por 5 min). `createLegalLinksReader` inyecta query/logger/cacheImpl para tests de degradación.
- **Invalidación:** tras `result.ok` de toda mutación de página (create/save/publish/unpublish/restore), la Server Action llama `safeInvalidateContentPageCache({ slug, pageId })`:
  - `revalidateTag(CONTENT_PAGES_TAG, { expire: 0 })`
  - `revalidateTag(contentPageTag(slug), { expire: 0 })`
  - `revalidatePath(`/${slug}`)`, `revalidatePath("/admin/paginas")`, `revalidatePath(`/admin/paginas/${pageId}`)`
  - `{ expire: 0 }` (Next 16, igual que catálogo) prioriza consistencia inmediata del contenido público tras publicar/despublicar sobre el costo de un cache miss en la siguiente request; `revalidatePath` invalida el router/ISR del cliente. Si la invalidación lanza, se loguea `content.cache.invalidation_error` con correlationId/slug/action y **no** se reporta fallo del write (el COMMIT ya ocurrió); el TTL 300 s es el respaldo.
  - En save de borrador se invalida también (simple, idempotente, bajo volumen admin) aunque lo público no cambie; el costo es un refetch en la próxima lectura pública.
- **Multi-instancia (modo de fallo documentado):** el cache handler por defecto de Next es por instancia de proceso. `revalidateTag` purga en la instancia que atiende la mutación; en un despliegue con varias réplicas las otras pueden servir el valor anterior hasta TTL ≤300 s. En self-hosted actual (una instancia/Dokploy) no aplica; si se escala horizontalmente, Hardening/ops debe configurar un cache handler compartido o reducir el TTL. Es consistencia eventual acotada, aceptable para páginas legales/marketing, no para dinero.
- **Presupuestos:** público `/{slug}` cold = 1 query (join) ≤3; warm = 0 queries (cache hit); metadata y page comparten la misma entrada de cache. Legal links = ≤1 query por miss/instancia; 0 en hit. Listados admin = 2 queries (COUNT + página 20). Preview = 1 query (borrador o snapshot de la misma página). Sanitizador 128 KiB ≤100 ms p95 (benchmark en tests/script de medición).
- **Por qué `unstable_cache` y no `'use cache'`:** el repo no usa Cache Components (`cacheComponents` no está); `unstable_cache` es la API vigente para datos no-fetch en esta versión (docs Next 16) y permite tags/TTL por closure sin cambiar la configuración global. La desventaja es que su nombre es "unstable" y la key/tags por slug requieren crear el wrapper por llamada (patrón documentado en Next 16 con closure `[slug]`); se encapsula en `createPublishedPageReader` para tener un solo lugar que auditar y testear.

### 2.5 Comportamiento en celular y estilos (`.cms-content`)

- **Público:** `src/app/(shop)/[slug]/page.tsx` envuelve el contenido en un contenedor responsive centrado (`mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12`), sin header/footer propios (los provee el layout de `home-editable`). El `<article className="cms-content">` recibe el HTML sanitizado + `<h1>{title}</h1>` (único h1 de la página).
- **CSS en `src/app/globals.css`:** reglas bajo `.cms-content` con **tokens existentes, cero colores literales nuevos**:
  - Tipografía: `h2–h6` (escalas relativas con `rem`/`em`, `line-height` 1.25–1.35, `margin-block`), `p`, `li`, `blockquote`, `small`, `code`/`pre`, `hr`, `figure`/`figcaption`; `font-family` heredada de Sora.
  - Colores/estado: `color: var(--color-text)`, secundarios `var(--color-muted)`, enlaces `var(--color-action)` (hover `brightness`/underline), `code/pre` fondo `var(--color-surface)`, bordes `1px solid var(--color-surface)`, foco visible heredado (`outline: 2px solid var(--color-action)` global) y `scroll-margin-top` para anclas `#sec-*`.
  - Tablas: `width: 100%; border-collapse: collapse;`; en pantallas chicas `display: block; max-width: 100%; overflow-x: auto;` para scroll horizontal interno sin romper el ancho de la página; celdas con padding compacto y `border: 1px solid var(--color-surface)`.
  - Imágenes: `max-width: 100%; height: auto; border-radius` moderado (`var(--elevation-sm)` si aplica como sombra); nunca `width` fijo que desborde.
  - Desbordes: `overflow-wrap: anywhere` en `.cms-content` (URLs/código largos), `pre { max-width: 100%; overflow-x: auto; }`, `blockquote` con borde izquierdo `var(--color-action)` y padding; listas con padding izquierdo; `table`/`img` `max-width:100%`.
  - Botones insertados (`button[type=button]`): estilo visual con `var(--color-surface)`/`var(--color-action)` y `min-height: 44px` táctil; son inertes (sin JS).
- **PDP:** el panel Descripción usa el mismo `.cms-content` (contenedor con clase adicional de tamaño compacto si hace falta) para que el HTML de producto respete tokens y no desborde en móvil; el fallback `<p>` queda igual.
- **Admin / preview:** editor y drawer con `flex-col`/`flex-wrap`, toolbar del `HtmlEditor` envuelve en pantallas chicas, textarea `w-full min-h-[240px] font-mono` con contador de bytes visible, iframe de preview `w-full min-h-[70vh]` sin `allow-*`; el listado admin usa la tabla/patrones responsive existentes del panel y la vista de páginas se apila en móvil (acciones táctiles ≥44px). No hay header/footer en la preview (banda de texto "Vista previa — no publicada").
- **Rendimiento móvil:** cero JS de terceros en la página pública; imágenes `loading=lazy`/`decoding=async`; no se cargan fuentes nuevas (Sora ya está); no hay iframes embebidos.

### 2.6 Relación con la CSP futura de Hardening (solo documentación, sin implementar)

Hoy no hay CSP global (`next.config.ts` sin `headers()`, `proxy.ts` sin CSP salvo la que agrega esta feature a la preview). Esta feature **no** agrega CSP al público ni `unsafe-inline` global. Lo que Hardening necesitará cuando defina CSP con nonces:

- **HTML sanitizado con `style=""` inline:** si la política usa `style-src 'self'` sin `'unsafe-inline'`, los estilos inline de páginas/admin se bloquean. Recomendación para Hardening: CSP3 `style-src 'self'; style-src-attr 'unsafe-inline'` (permite atributos `style` ya filtrados por allowlist y sigue bloqueando `<style>`/hojas externas, que el sanitizador ya prohíbe). Alternativa si no se acepta `style-src-attr`: quitar estilos inline del editor y migrar a clases (cambio de producto; no ahora).
- **Sin scripts inline ni `on*`:** el sanitizador elimina `<script>`, `on*`, `javascript:`; `SanitizedHtml` no inyecta scripts; la CSP puede ser `script-src 'self' 'nonce-…' 'strict-dynamic'` sin `unsafe-inline`. La única isla cliente nueva es el editor admin (bundle propio de Next, cubierto por nonces de Hardening).
- **Imágenes:** `img-src` debe permitir `'self'` y las fuentes `https` que el admin use (imágenes Cloudinary `https://res.cloudinary.com` o URLs `https`). El sanitizador acepta cualquier `https` (decisión D9); si Hardening restringe `img-src` a `https://res.cloudinary.com`, las URLs `https` de otros hosts dejarán de cargar (coordinar allowlist o quitar esa opción del editor).
- **Preview:** la respuesta de preview suma `Content-Security-Policy: frame-ancestors 'self'` (esta feature). El admin que embebe el iframe necesitará `frame-src 'self'` en su CSP; el `sandbox=""` no requiere `unsafe-*`. El iframe sin `allow-scripts`/`allow-same-origin` no ejecuta JS ni formularios aunque la CSP falte; defensa en profundidad.
- **`object-src 'none'`, `base-uri 'self'`, `form-action 'self'`:** compatibles; el sanitizador no permite `object/embed/form/base`.
- **Navegación a enlaces externos:** CSP no restringe `a href` por defecto (salvo `navigate-to`, no universal); los enlaces externos son `https` con `rel="noopener noreferrer"` cuando abren pestaña.
- **Rutas dinámicas:** `/{slug}` y `/admin-preview/[id]` declaran `dynamic = "force-dynamic"`; un nonce por request de Hardening es compatible sin cambiar el sanitizador ni el sink; no hay `dangerouslySetInnerHTML` fuera de `SanitizedHtml`.
- **No implementar ahora:** sin `next.config.ts headers()`, sin CSP global en `proxy.ts`, sin `unsafe-inline` nuevo en el público. La deuda D-3 de Hardening sigue vigente.

### 2.7 Contratos exactos de consumo cruzado

#### A) `getPublishedLegalLinks()` — `src/features/content-pages/data/legal-links.ts`

```ts
export type LegalPageSlug = "terminos" | "privacidad";
export type PublishedLegalLink = {
  slug: LegalPageSlug;
  label: "Términos" | "Privacidad";
  href: `/${LegalPageSlug}`;
};

export async function getPublishedLegalLinks(): Promise<PublishedLegalLink[]>;
```

- **Query (1):** `SELECT slug, title FROM content_pages WHERE slug IN ('terminos','privacidad') AND status='published' ORDER BY slug`. `title` se selecciona por contrato de la spec pero el `label` es **fijo** `"Términos"`/`"Privacidad"` (no depende del título admin); el orden resultante es determinístico por slug (`privacidad`, `terminos`); el consumidor puede reordenar para presentación si lo desea.
- **Cache:** `unstable_cache`, key `["content-legal-links"]`, tags `["content-pages"]`, `revalidate: 300`. `getPublishedLegalLinks()` es server-only (importa `server-only`, `pg`/pool y `next/cache`); **no** se importa desde componentes cliente.
- **Ausencia:** página borrador/despublicada/inexistente = no aparece en el array; nunca devuelve `href: "#"`; si ninguna está publicada devuelve `[]` (el footer de `home-editable` omite el grupo Legal).
- **Degradación:** cualquier error de lectura se captura fuera de la función cacheada, se loguea `content.legal_links.error` con `{ event, correlationId, message }` (sin HTML/PII) y se devuelve `[]`. El error no se cachea.
- **Consumidores:** footer de `home-editable` (server component) y renderer de correo de `specs/plantillas-correo` (server, resuelve absolutas con `NEXT_PUBLIC_APP_URL` y omite las ausentes). Ambos consumen el mismo DTO; test de contrato verifica keys exactas `["slug","label","href"]`, labels fijos y `href` sin `#`.
- **Invalidación:** comparte tag `content-pages`; cualquier mutación exitosa de página lo invalida (aunque el alta/baja de legal dependa de `status`).

#### B) Firmador Cloudinary compartido — `src/lib/cloudinary/sign-upload.ts`

```ts
export type CloudinaryUploadConfig = {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  uploadFolder: string; // CLOUDINARY_UPLOAD_FOLDER || "playnexstore"
};

export type CloudinaryUploadParams = {
  /** Sufijo de carpeta validado por el servidor: "content" | "home" (nunca input del cliente). */
  folderSuffix: "content" | "home";
  /** Lista separada por coma: "jpg,jpeg,png,webp,avif" (content) | "jpg,jpeg,png,webp" (home). */
  allowedFormats: string;
  maxFileSize: number; // 5_242_880
  /** Opcional; si viene, se firma como parámetro `transformation` y viaja en la respuesta. */
  transformation?: string;
  /** Segundos epoch; inyectable en tests; por defecto Math.floor(Date.now()/1000). */
  timestamp?: number;
};

export type CloudinaryUploadSignature = {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string; // HMAC-SHA1 hex de los params ordenados
  folder: string; // `${uploadFolder}/${folderSuffix}`
  allowedFormats: string; // igual al parámetro firmado `allowed_formats`
  maxFileSize: number; // igual al parámetro firmado `max_file_size`
  transformation?: string;
};

export function readCloudinaryUploadConfig(env?: NodeJS.ProcessEnv): CloudinaryUploadConfig | null;
export function signCloudinaryUpload(
  params: CloudinaryUploadParams,
  env?: NodeJS.ProcessEnv,
): CloudinaryUploadSignature | null;
```

- **Reglas de firma:** si falta `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` o `CLOUDINARY_API_SECRET` (vacío/undefined) → `readCloudinaryUploadConfig` devuelve `null` y `signCloudinaryUpload` devuelve `null`; la action lanza `BusinessError(IMAGE_UPLOAD_NOT_CONFIGURED)` (503). `folder = `${CLOUDINARY_UPLOAD_FOLDER || "playnexstore"}/${folderSuffix}``; el sufijo es un literal del servidor (allowlist de la función, rechazar otro). La firma es SHA-1 HMAC con `apiSecret` sobre la cadena de parámetros **ordenados alfabéticamente** por clave: `allowed_formats=<…>&folder=<…>&max_file_size=<…>&timestamp=<…>` y `&transformation=<…>` si existe (sin `api_key`, `cloud_name`, `file` ni `signature`). Los valores firmados son los que el cliente debe reenviar a `https://api.cloudinary.com/v1_1/<cloudName>/image/upload` (`api_key`, `timestamp`, `signature`, `folder`, `allowed_formats`, `max_file_size`, `transformation` si está). El secreto, el string a firmar y el header de auth de Cloudinary nunca salen del servidor ni se loguean. Verificar en apply contra la doc/API vigente de Cloudinary (sobre todo `max_file_size` firmado; si no lo aceptara, migrar a upload preset firmado manteniendo el mismo contrato de salida y documentarlo).
- **Constantes:** `CLOUDINARY_IMAGE_MAX_BYTES = 5_242_880`; `CLOUDINARY_CONTENT_FORMATS = "jpg,jpeg,png,webp,avif"`; `CLOUDINARY_HOME_FORMATS = "jpg,jpeg,png,webp"` (home-editable excluye AVIF según su spec). Los formatos del editor de contenido incluyen AVIF; el límite real lo aplica Cloudinary y el cliente valida tipo/tamaño como UX.
- **Action de esta spec (`signContentImageUploadAction`):** Zod strict `{ pageId?: uuid }`; `runAdminMutation` (authz/rate limit 30/min/audit `content.image.sign`, `invalidate: null`); llama `signCloudinaryUpload({ folderSuffix: "content", allowedFormats: CLOUDINARY_CONTENT_FORMATS, maxFileSize: CLOUDINARY_IMAGE_MAX_BYTES })`. Devuelve exactamente `{ cloudName, apiKey, timestamp, signature, folder, allowedFormats, maxFileSize }` (sin `transformation`, sin `apiSecret`). El audit `after` solo lleva metadata no secreta: `{ folder, allowedFormats, maxFileSize, pageId: pageId ?? null }` (nunca signature/secreto). Sin env → 503 `IMAGE_UPLOAD_NOT_CONFIGURED`; no-admin → 403; 31ª firma/min → 429 con `retryAfterSec`.
- **Consumo de `home-editable` (`signHomeImageUpload`, enmienda 2026-12-14):** `signCloudinaryUpload` parametrizado es el **único** firmador. En la base `ecc4970d` verificado que `signHomeImageUpload` aún no existe; si llega a existir (rama `home-editable`), queda como adaptador delgado sobre `signCloudinaryUpload` con `folderSuffix: "home"`, `allowedFormats: CLOUDINARY_HOME_FORMATS`, `maxFileSize: CLOUDINARY_IMAGE_MAX_BYTES` y `transformation` de saneo si su spec lo exige, adaptando la salida a su DTO `{ cloudName, apiKey, timestamp, folder, allowedFormats, maxBytes, signature }` (mapea `maxFileSize` → `maxBytes`; si firmó `transformation`, debe exponerlo/reenviarlo al upload para que la firma coincida) **sin cambiar su comportamiento ni sus tests** (`home-editable` lo adaptará en su propio apply). No duplica HMAC ni lee el secreto. `home-editable` define su error 503 `HOME_UPLOAD_UNAVAILABLE` en su action, no en este módulo.
- **Conflicto inter-spec anotado:** `paginas-html` permite AVIF y devuelve `maxFileSize`; `home-editable` excluye AVIF y espera `maxBytes`. El firmador parametrizado resuelve ambos sin duplicar criptografía; el adaptador de `home-editable` mapea nombres y restringe formatos. Si el dev prefiere un único nombre canónico (`maxBytes` vs `maxFileSize`) y un único set de formatos, se enmienda una de las dos specs antes de implementar `home-editable` (no bloquea `paginas-html`).

#### C) `SanitizedHtml` — `src/features/content-pages/components/sanitized-html.tsx`

```tsx
type SanitizedHtmlProps = { html: string; className?: string };
export function SanitizedHtml({ html, className }: SanitizedHtmlProps): React.ReactElement;
```

Componente neutral (sin `server-only`, sin `sanitize-html`, sin lógica): renderiza un `div` (o `span`? **`div`** por defecto) con `dangerouslySetInnerHTML={{ __html: html }}` y `className` opcional. Contrato: el llamador **debe** pasar HTML ya sanitizado por el servidor; el componente no re-sanitiza. Usado por la página pública, preview y `ProductInfo` (cliente); `home-editable` lo importará para cualquier HTML que renderice. Test estático: `dangerouslySetInnerHTML` aparece solo en este archivo dentro de `src/`.

#### D) `getPublishedContentPage(slug)` — público (server-only)

```ts
export type PublishedContentPage = {
  slug: string;
  title: string;
  html: string; // sanitizado
  version: number;
  publishedAt: string; // ISO
};
export async function getPublishedContentPage(slug: string): Promise<PublishedContentPage | null>;
```

Slug se valida con `SLUG_RE` + `!isReservedSlug` antes de tocar la DB; si inválido/reservado devuelve `null` (no consulta). La ruta pública convierte `null` en `notFound()` (404 uniforme para inexistente/borrador/despublicada/reservada/inválida). `generateMetadata` usa la misma función (cache hit) para `title: `${title} | PlayNexStore``, `description: htmlToPlainText(html, 160)` si no queda vacío, `alternates.canonical: `/${slug}``, `robots: { index: true, follow: true }`; sin OG image (deuda). En `null`, metadata sin título de borrador (`robots: { index: false, follow: false }`).

### 2.8 Preview (`/admin-preview/[id]`)

- Ruta `src/app/(preview)/admin-preview/[id]/page.tsx`, fuera del layout admin; `export const dynamic = "force-dynamic"`.
- Auth: `const session = await getSession(); if (!session || session.role !== "admin") notFound();`. Si no hay sesión/rol no-admin, se registra evento de seguridad (`authn_missing`/`authz_denied`, action `content.preview.read`, IP saneada de `x-forwarded-for` con `sanitizeIp`) y se responde 404 uniforme; no se distingue 401/403. Validar `id` UUID y `?version=N` (entero positivo) con regex/Zod; inválidos → 404. `loadPreviewContent` consulta el borrador guardado (`content_pages.title/html`) o el snapshot `content_page_versions WHERE page_id=$1 AND version=$2` (si es de otra página o no existe → 404). Sin cache.
- Render: root layout aplica CSS del sitio; la página renderiza `<main className="mx-auto w-full max-w-3xl px-4 py-6"><p role="status">Vista previa — no publicada</p><article className="cms-content"><h1>{title}</h1><SanitizedHtml html={clean} /></article></main>`. Siempre re-sanitiza; si falla → log `content.preview.render_error` + `notFound()` fail-closed. Nunca muestra header/footer del sitio.
- Iframe en el editor: `<iframe sandbox="" title="Vista previa" referrerPolicy="no-referrer" src={...} />`; sin `allow-scripts`, `allow-forms`, `allow-popups`, `allow-same-origin`, `allow-top-navigation`; sin `srcDoc` (necesita CSS real). "Vista previa" en el editor guarda primero si hay cambios locales (con `expectedVersion`); un 409 no abre ni cambia el iframe; tras guardar ok refresca con la versión nueva (`?v=<version>` cache-buster o `key`). "Ver" en historial abre `?version=N` sin guardar el borrador y sin cambiar el estado del editor.
- Headers (proxy): `isPreviewPath` = pathname `/admin-preview` o empieza `/admin-preview/`. Para previews: `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`, `Content-Security-Policy: frame-ancestors 'self'`. Se agrega `"/admin-preview/:path*"` a `config.matcher` (el test literal se actualiza; `/admin` sigue como control negativo sin headers). No se agregan headers nuevos al público.

### 2.9 Admin: superficies, schemas y flujos

- **Listado `/admin/paginas`:** RSC `force-dynamic`; `getSession`/rol (redirect `/login` o `/`), llama `listContentPagesAction({ page })` con `adminDeps`; page size 20; columnas Título, Slug, Estado (`Borrador` si `status='draft'`, `Publicada` si `status='published' && version===publishedVersion`, `Cambios sin publicar` si publicada con versión distinta), Versión, Actualizada, Acciones (Editar/Ver). Empty state; errores `code` + `defaultTitleForCode` + `correlationId`. Botón "Nueva página" crea borrador (título + slug con botón "Generar desde el título": translitera a minúsculas sin acentos, reemplaza no `[a-z0-9]` por `-`, colapsa/recorta a 80; el servidor **no** normaliza ni adivina, valida tal cual).
- **Editor `/admin/paginas/[id]`:** RSC valida sesión/rol, lee `readContentPageAction` y `readContentPageHistoryAction`; si no existe `notFound()`; arma `AdminContentPageEditor` cliente. Estado local: título, slug (deshabilitado si `slugLocked`), html, `expectedVersion`, historia, preview. Contador de bytes UTF-8 del HTML (TextEncoder) con límite 131.072 visible. Botones: Guardar borrador; Vista previa; Publicar; Despublicar; Historial. Reglas de cliente:
  - Guardar envía `{id, title, slug (solo si cambió y no locked), html, expectedVersion}`; ok actualiza `version`/estado y datos; error 409 muestra banner "La página cambió en otra sesión" + botón "Recargar" (relee por action y resetea el form, no pisa); 422 muestra errors de campos + code; 5xx muestra correlationId visible.
  - Vista previa: si hay cambios locales guarda primero; si guardar falla (409/422/5xx) no abre/cambia el iframe; si ok (o sin cambios) abre preview con la versión guardada.
  - Publicar: si hay cambios locales guarda primero (mismo manejo de error) y publica con la versión resultante; si no hay cambios publica con `expectedVersion` actual. Un no-op devuelve el estado actual sin error; la UI muestra "Sin cambios para publicar". `restoredFromVersion` se envía solo si la sesión de edición restauró una versión y el borrador no cambió desde entonces (se limpia al guardar manualmente).
  - Despublicar: pide confirmación (modal) y llama con `expectedVersion`; si dirty, se exige guardar/descartar antes o guarda primero (mismo patrón) para no despublicar una versión distinta de la vista. `PAGE_NOT_PUBLISHED` se muestra inline.
  - Tras cualquier `ok`, el editor actualiza su estado con la respuesta; el cliente puede refrescar la página (`router.refresh`) pero no depende de ello para funcionar.
- **Historial:** `AdminContentPageHistory` recibe solo metadata (sin HTML); paginado 20/p con botones Anterior/Siguiente; "Ver" abre preview `?version=N`; "Restaurar" abre confirmación ("Restaurar la versión N copia su contenido al borrador; no se publica hasta que publiques"), llama `restoreContentPageVersionAction({ id, version, expectedVersion })`, en ok relee página e historia, setea `restoredFromVersion = version`, avisa que el borrador quedó restaurado y lo público no cambió; 409/404 inline; 5xx correlationId.
- **Authz matrix:** todas las actions nuevas pasan por `runAdminMutation`/`runAdminRead`; el test `tests/admin/authz-matrix.test.ts` suma las 9 actions (`listContentPagesAction`, `readContentPageAction`, `readContentPageHistoryAction`, `createContentPageAction`, `saveContentPageDraftAction`, `publishContentPageAction`, `unpublishContentPageAction`, `restoreContentPageVersionAction`, `signContentImageUploadAction`). `runAdminMutation` usa rate limit 30/min por actor; `sign` también (mismo bucket `admin:mutation:<userId>`); 429 lleva `retryAfterSec` y `Retry-After`.
- **Zod schemas (`content-pages-schemas.ts`):** todo `z.strictObject`; `id`/`pageId` UUID; `title` `z.string().trim().min(1).max(200)`; `slug` regex `SLUG_RE` + max 80 (sin transformación de case/acentos); `expectedVersion` y `version` enteros ≥1; `page` entero 1..500 default 1; `restoredFromVersion` entero ≥1 opcional. El HTML se valida por bytes en `precheck` con `Buffer.byteLength`: si el campo string supera el límite lanza `new BusinessError(CONTENT_HTML_TOO_LARGE)` antes de Zod/TX (así 131.073/20.481 devuelven el código exacto y no `VALIDATION_FAILED`); el sanitizador re-valida la salida dentro de la TX. `precheck` no hidrata ni parsea HTML (solo byte length del campo crudo).
- **Errores únicos:** `content-pages.ts` captura `23505` en INSERT/UPDATE de slug y lanza `BusinessError(PAGE_SLUG_TAKEN)` dentro del mutate; `runAdminMutation` no lo convierte en `CATALOG_CONFLICT` (el catch específico va antes de salir de mutate).
- **Read DTOs:** nunca exponen `created_by/updated_by` crudos ni HTML en list/history. `listContentPages` devuelve `{ items, total, page, pageSize: 20 }` con `id, slug, title, status, version, publishedVersion, statusLabel, updatedAt, createdAt`; `readContentPage` agrega `html, bytes, slugLocked, publishedAt`; `history` devuelve `{ items: [{ id, version, title, bytes, restoredFromVersion, createdAt }], total, page, pageSize: 20 }`.
- **BOLA/IDOR:** todas las páginas son del admin (no ownership por página); la única verificación de identidad ajena es preview snapshot: `page_id` + `version` deben pertenecer a la misma página; si no, 404 uniforme.
- **Auditoría:** `entity_type='content_page'`, `entity_id=page.id` en las 6 acciones de página; `content.image.sign` con `entity_type='content_image'`, `entity_id=pageId ?? null`; `before/after` acotados sin HTML (D18). TX + audit atómicos: si falla el insert de audit, rollback total (test forzando fallo de audit).

### 2.10 Descripción de producto (D12)

- **Escritura:** `productCreateSchema`/`productUpdateSchema` reemplazan `description` por `descriptionHtml: z.string().nullable().optional()` (strict rechaza `description` y extras, AC-PG-17). Precheck de bytes (20.480) → `CONTENT_HTML_TOO_LARGE`; dentro de `createProduct`/`updateProduct` se sanitiza con `sanitizeProductDescriptionHtml`; si el resultado ok se guarda `description_html = clean` (o `NULL` si quedó vacío/null) y `description = htmlToPlainText(clean, 5000)` (truncado duro a 5.000 caracteres). El cliente nunca envía `description`; no se acepta HTML en el campo plano. Los campos `requirements/instructions` no cambian.
- **`createProduct`:** acepta `descriptionHtml?`; si viene, sanitiza/deriva; inserta `description_html` y `description` (default null si no viene).
- **`updateProduct`:** `descriptionHtml` opcional; si `descriptionHtml !== undefined` sanitiza/deriva y actualiza ambas columnas; el payload validado no incluye `description`. Compatibilidad: el schema actual deja de aceptar `description` (cambio de contrato pedido por la spec; se actualiza el drawer). Vemper/import no usan este schema (escriben DB directo `description`) y no se tocan.
- **Legacy en el editor:** si `description_html IS NULL` y `description` tiene texto, el drawer prellena `HtmlEditor` con `<p>` + texto escapado (cada línea un párrafo o `\n` a `<br>`), muestra aviso "La descripción actual es texto plano; al guardar se convertirá a HTML sanitizado"; `ProductRowDTO` incluye `descriptionHtml` y `description` (para el aviso y el fallback). Al guardar manda `descriptionHtml` (la descripción derivada la calcula el servidor).
- **Lectura PDP:** `queryProductShell` selecciona `p.description_html` y lo agrega a `ProductShell.descriptionHtml`; `loadProductDetail` sanitiza con límite 20.480 (render-time defense); si falla loguea `product.description_html.render_error` y deja `descriptionHtml: null` (cae al plano); si queda vacío también null. `ProductInfo` (client) en la pestaña Descripción renderiza `<SanitizedHtml html={product.descriptionHtml} />` dentro del panel; si `null`, el `<p>{panelText}</p>` actual. El resto de pestañas sin cambios.
- **Otros consumidores:** listing/home/SEO siguen leyendo `description` plano (`excerpt()` intacto, keys del card intactas por test existente); Vemper no cambia. No hay versión ni historial para descripción de producto (deuda declarada en spec).

---

## 3. Migración — DDL y seed (detalle operativo)

```sql
-- migrate:up  (NNNN_content_pages.sql — número libre al mergear)
-- DESTRUCTIVO en down: dump previo de content_pages/content_page_versions/products y OK del dev.
CREATE TABLE content_pages ( ... );              -- ver §2.3
CREATE TABLE content_page_versions ( ... );      -- ver §2.3
CREATE TRIGGER trg_content_pages_updated_at BEFORE UPDATE ON content_pages
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_content_page_versions_append_only BEFORE UPDATE OR DELETE ON content_page_versions
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
ALTER TABLE content_pages
  ADD CONSTRAINT fk_content_pages_published_version
  FOREIGN KEY (published_version_id) REFERENCES content_page_versions(id) ON DELETE RESTRICT;
ALTER TABLE products ADD COLUMN description_html text NULL
  CHECK (octet_length(description_html) <= 20480);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE content_pages TO playnex_app_prod;
    GRANT SELECT, INSERT ON TABLE content_page_versions TO playnex_app_prod;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE content_pages TO playnex_app_qa;
    GRANT SELECT, INSERT ON TABLE content_page_versions TO playnex_app_qa;
  END IF;
END $$;

-- migrate:down
ALTER TABLE content_pages DROP CONSTRAINT IF EXISTS fk_content_pages_published_version;
DROP TABLE IF EXISTS content_page_versions;
DROP TABLE IF EXISTS content_pages;
ALTER TABLE products DROP COLUMN IF EXISTS description_html;
```

Seed y su `down` guardado: ver §2.3. `db/SCHEMA-NOTES.md`: anotar `content_pages`/`content_page_versions`/`products.description_html` y que `storefront_pages`/`page_versions` quedan reservadas a `home-editable`. En apply: regenerar ambos volcados (`.cursor/skills/database/schema/schema.sql` canónico + espejo `db/schema.sql`) y verificar identidad byte a byte, correr `test:migrations`, `test:pg`, `test:pg-grants`.

---

## 4. Códigos de error (D19)

| Código | HTTP | Título sugerido | Uso |
|---|---|---|---|
| `PAGE_CONFLICT` | 409 | La página cambió en otra sesión | `expectedVersion` no coincide / unique de versión |
| `PAGE_SLUG_TAKEN` | 409 | El slug ya está en uso | unique `(slug)` en create/save |
| `PAGE_SLUG_RESERVED` | 422 | El slug está reservado | slug en `RESERVED_SLUGS` |
| `PAGE_SLUG_IMMUTABLE` | 409 | El slug no se puede cambiar tras publicar | save con slug distinto en página publicada/con historial |
| `CONTENT_HTML_TOO_LARGE` | 422 | El HTML supera el tamaño máximo | bytes > 131.072 / 20.480 (input o salida sanitizada) |
| `PAGE_NOT_FOUND` | 404 | Página no encontrada | id o snapshot inexistente/ajeno |
| `PAGE_NOT_PUBLISHED` | 409 | La página no está publicada | unpublish sobre borrador |
| `IMAGE_UPLOAD_NOT_CONFIGURED` | 503 | La subida de imágenes no está configurada | falta env Cloudinary |
| `IMAGE_TYPE_NOT_ALLOWED` | 422 | Tipo de imagen no permitido | validación cliente/UX (Cloudinary aplica el límite real) |
| `IMAGE_TOO_LARGE` | 422 | La imagen supera el tamaño máximo | validación cliente/UX (Cloudinary aplica el límite real) |

Todos van en `src/lib/errors/codes.ts` (constante + `ERROR_HTTP_STATUS` + `DEFAULT_TITLES`); las actions devuelven la forma `ActionErrorShape` existente (`{ok:false,error:{code,correlationId,fields?,retryAfterSec?}}`). `IMAGE_*` no se emiten desde el servidor porque el servidor no recibe el archivo (Cloudinary rechaza por parámetros firmados); existen para copy/validación de UI y contrato D19.

---

## 5. Estrategia de tests y verificación (AC → nivel)

- **Runner:** `scripts/run-paginas-tests.mjs` (mismo molde que `run-storefront-tests.mjs`: `loadLocalPgEnvIfNeeded`, `describeSuiteDatabase("paginas")`, `--import ./scripts/stub-server-only.mjs --experimental-strip-types --test --test-concurrency=1 tests/paginas/**`). `package.json`: `"test:paginas": "node scripts/run-paginas-tests.mjs"`; `.cursor/sdd.receipt.json`: gate `"test:paginas": "node scripts/pg-test-preflight.mjs --require --run \"npm run test:paginas\""` (suite corta; presupuesto global 15 min). BD de test propia del worktree/sesión (`playnex_designpaginas_test` en diseño; en apply la que derive el harness/`PLAYNEX_TEST_DB`).
- **Unit / DB-level (tests/paginas):**
  - sanitizador: corpus XSS obligatorio (los 19 sentinels + variantes de mayúsculas/atributos sin comillas/entidades/anidados), idempotencia (`sanitize(sanitize(x))===sanitize(x)` propiedad sobre corpus + combinaciones), estilos (allowlist, rechazo `position/fixed/url/!important/style>1000`), URLs (https/mailto/tel/`/`/`#`; rechazo http/javascript/data/vbscript/blob/file/`//`/backslash/control), `h1→h2`, `img` alt/loading/decoding, `a _blank` rel, button type, id regex, comentarios/doctype, límites exactos 131.072/131.073 y 20.480/20.481 (entrada y salida), hash/bytes.
  - `htmlToPlainText`: `<b>Hola</b>` → `Hola`; entidades; whitespace; truncado 160/5000; nunca devuelve HTML.
  - `SanitizedHtml`: render con `renderToStaticMarkup` (react-dom/server si está disponible; si no, assert estático del archivo y prueba de props) — al menos: único `dangerouslySetInnerHTML` en `src/` (recorre `src/**`), la página/preview/PDP no lo usan directamente.
  - signer: config completa/incompleta, folder `playnexstore/content` y `playnexstore/home`, HMAC-SHA1 esperado con vector de prueba (calculado independientemente en el test), `timestamp` inyectado, params firmados coinciden con los devueltos, secreto nunca en salida/JSON/log, profiles de formatos, transformación opcional; action: admin 200, no-admin 403, sin sesión 401, sin env 503, rate limit 31 → 429 `retryAfterSec`, audit `content.image.sign` sin secreto/signature.
  - `content-tags`: constantes; `createPublishedPageReader` con db fake cuenta queries (cold 1, warm 0 con cache fake), key `["content-page", slug]`, tags `["content-pages","content-page:<slug>"]`, TTL 300; `createLegalLinksReader`: 0/1/2 publicadas, orden slug, DTO exacto, vacío `[]`, fallo simulado → `[]` + log `content.legal_links.error` con correlationId y sin HTML, fallo no cacheado; `safeInvalidateContentPageCache` llama `revalidateTag(tag,{expire:0})` y `revalidatePath` correctos (con `next/cache` mockeable/inyectado si se diseña función pura `invalidationPlan(slug,pageId)` + wrapper; si no, test estático/inyección).
  - schemas: strict object rechaza `status/version/publishedVersionId/createdBy/updatedBy/description` y extras; slug mayúscula/acento/inválido → `VALIDATION_FAILED` fields.slug; título 200/201; slug 80/81; precheck bytes exacto devuelve `CONTENT_HTML_TOO_LARGE`.
  - constantes/errores: `isReservedSlug` paramétrico por cada elemento + test recorre `src/app/**/page.tsx` (excluyendo `[slug]` y futuros dinámicos) y `public/` de primer nivel, falla si un primer nivel no está reservado; status/títulos de los 10 códigos.
  - UI/estáticos: `admin-sidebar` item + icono SVG sin emoji (AC-PG-23); preview iframe `sandbox=""` sin `allow-*`/`srcDoc`; preview page `getSession`/rol/`notFound`; ruta pública usa `notFound`/`SanitizedHtml`/`generateMetadata`/dynamic; `ProductInfo` usa `SanitizedHtml` si `descriptionHtml`; `admin-product-drawer` ya no tiene `<textarea>` de descripción y usa `HtmlEditor`; `cms-content` en `globals.css` usa `var(--color-...)` (grep de hex/rgba nuevos = 0); `next.config.ts` sin cambios de headers.
  - `proxy`/`headers.test`: matcher literal suma `/admin-preview/:path*`; preview headers (HTML y `?_rsc=`) exactos; control negativo `/admin`, `/admin-previewx`, `/login` sin headers; `isNoStorePath` intacto.
- **Integración PG real (TX + ROLLBACK por test, patrón `tests/admin`):**
  - schema: tablas/columnas/CHECKs (slug mayúscula/acentos/vacío/largo, título, html bytes, versión, status/pointer coherencia), UNIQUE slug, UNIQUE(page_id,version), FK circular RESTRICT, trigger append-only bloquea UPDATE/DELETE de versiones, grants (static + information_schema si roles existen), `products.description_html` nullable/CHECK; migraciones aplican/revierten en BD limpia (test con base efímera o harness, patrón `google-migration-0021`), seed draft/placeholder/sin versiones y down intacto/abortado.
  - comandos: create (v1, audit create, slug duplicado/reservado/inválido); save (sanitiza y persiste sin sentinels en DB; límites exactos; idempotencia; version+1; slug inmutable publicada y despublicada con historial; PAGE_CONFLICT); publish (snapshot versión actual; ruta pública sirve snapshot; no-op idempotente sin snapshot/audit nuevo; título/HTML vacío 422; publica re-sanitizando fila envenenada; restoredFromVersion); unpublish (PAGE_NOT_PUBLISHED; status draft/pointer NULL/version+1; snapshots se conservan); save sobre publicada no cambia snapshot (lo público sigue el anterior); restore (copia al borrador sin cambiar lo público; version+1; snapshot ajeno 404; restoredFromVersion registrado en publish posterior); concurrencia save y publish N=2/N=4 con `Promise.all` (1 ok, N-1 PAGE_CONFLICT, 1 audit, estado ganador); audit fallido hace rollback del write; rate limit 31º; mass assignment; authz 401/403 por action con deps fake/real; `read/history/list` sin HTML en history/list, paginación 20.
  - fail-closed render: fila insertada directo por SQL con `<script>/onerror/svg` en `content_pages.html`/`content_page_versions.html` → `loadPublishedContentPage`/`loadPreviewContent` devuelven HTML sin sentinels; `products.description_html` envenenado → `loadProductDetail` devuelve fallback/sanitizado sin sentinel.
  - legal links real: seeds en draft → `[]`; publicar terminos → solo Términos; ambas → ambas (orden slug, labels fijos, sin `#`); publicar/despublicar actualiza por query; fallo de BD simulado (query inyectada) → `[]` + log.
  - descripción producto: update con `descriptionHtml` `<b>Hola</b>` deja `description_html` sanitizado y `description="Hola"`; sin `descriptionHtml` PDP cae al plano; Vemper/listing keys intactas (`tests/catalogo/store-catalog.test.ts` sigue verde); `description` rechazado 422; límite 20.480/20.481; `ProductRowDTO` incluye `descriptionHtml`.
  - pruebas de render (sin RTL): `renderToStaticMarkup` de `SanitizedHtml` y de `ProductInfo` (si React server está disponible en tests) o asserts estáticos; documentar deuda E2E/RTL.
- **Verificación cruzada:** `tests/admin/authz-matrix.test.ts` actualizada con las 9 actions; `tests/acceso/google-migration-0021.test.ts` sin hardcodeo de última migración (verificado en base); `tests/catalogo/admin-catalog.test.ts` y `tests/admin/catalog-products-list.test.ts` verdes (ajustar solo si el shape del DTO admin suma `descriptionHtml`, sin relajar asserts); `test:storefront` actualizado con headers de preview; `npm run test:paginas`; `npm run test:migrations`; `npm run test:pg`; gates del recibo (`typecheck`, `lint`, `arch`, `build`, `unit`, suites PG, sdd-self-test).
- **Presupuestos/rendimiento:** test unitario/benchmark del sanitizador sobre 128 KiB (p95 ≤100 ms; medir 20+ iteraciones con warmup y documentar en verify; si el CI es ruidoso, medir y reportar el p95 real, no aflojar el assert sin declararlo); contadores de queries en fakes para público/legal/listas/preview; nota de medición manual p95 público ≤500 ms en verify (topología local).
- **CIBER/seguridad:** corpus + asserts estáticos de `dangerouslySetInnerHTML`, `<style>`, `<iframe>` en contenido; secrets: test `sign` sin `apiSecret` en JSON; preview no cacheable/noindex/frame-ancestors; logs sin HTML; mass assignment; IDOR snapshot; XSS second-pass con fila SQL directa; preview sandbox.
- **Deuda de tests declarada (spec):** sin Playwright/E2E browser (iframe real, 404 HTTP real); sin RTL para render de footer/PDP/editor; subida Cloudinary real fuera de CI (probar firmador + manual); enmiendas a `emails/**` corresponden a `specs/plantillas-correo` (no se editan acá).
- **Mutación del sanitizador (Enmienda 2, U-12m):** config dedicada `stryker.paginas.config.json` con `testRunner: "command"` (mismo molde que `tests/storefront/stryker.moneda.config.json`), `mutate: ["src/lib/html/sanitize*.ts"]`, `break: 100`, `coverageAnalysis: "off"`. Comando: `npm run mutation:paginas` (o `stryker run stryker.paginas.config.json`). Corre antes de G6; supervivientes se matan con tests nuevos, equivalentes con pragma justificado y score reportado en el cierre.

---

## 6. Deuda de paths, desvíos y objeciones (para el checkpoint)

### Deuda de paths / cambios fuera de `## Paths en scope` (resuelta por Enmienda 2026-12-14)

1. **`src/features/admin/data/admin-mutation.ts`**: **no se modifica**. El publish no-op se resuelve antes del wrapper con `runAdminRead` + Zod (ver §2.2 y `spec.md` → `## Enmienda 2026-12-14`), preservando authz/rol/rate limit y sin audit duplicado. Sin deuda de path.
2. **`.cursor/skills/database/schema/schema.sql`** (canónico de dbmate según `.dbmate.yml`): **en scope** por enmienda 2026-12-14. Se actualizan ambos (`schema.sql` canónico + espejo `db/schema.sql`) y `db/SCHEMA-NOTES.md`, con test de identidad byte a byte.
3. **`src/features/content-pages/**`** está en scope, por lo que `data/cache.ts` y `data/published-page.ts`/`legal-links.ts`/`public-preview.ts`/`components/sanitized-html.tsx` no generan deuda de path. **No** se crean `src/lib/cache/content-cache.ts` ni `src/lib/html/reserved-slugs.ts` para no salir de los paths.
4. **`specs/paginas-html/spec.md`** fue enmendado y resellado el 2026-12-14 (`## Enmienda 2026-12-14`): D3, no-op sin tocar `admin-mutation.ts`, ambos volcados canónicos y firmador único.

### Objeción al spec (resuelta)

- **❌ Qué estaba mal:** D3 decía "`version` … sube en cada save/publish/unpublish/restore", pero AC-PG-07 exige snapshot "con la `version` actual" y no-op con `version == published_version.version`; AC-PG-08/UI define "Cambios sin publicar" como `version != published_version.version`.
- **✅ Resuelto en Enmienda 2026-12-14:** publish **no** incrementa `version`; snapshot = versión actual; solo save/unpublish/restore incrementan. AC-PG-09 aclara concurrencia (perdedora `PAGE_CONFLICT`, nunca doble snapshot/audit).

### Conflicto inter-spec a coordinar (no bloquea `paginas-html`)

- `home-editable` espera formatos JPEG/PNG/WebP (sin AVIF), salida `maxBytes` y `transformation` firmada; `paginas-html` permite AVIF y devuelve `maxFileSize`. El firmador compartido se parametriza (`folderSuffix`, `allowedFormats`, `maxFileSize`, `transformation?`) y `signHomeImageUpload` adapta nombres/formatos; si se quiere un único DTO, enmendar una de las dos specs antes del apply de `home-editable`.

### Preguntas abiertas (resueltas por Enmienda 2026-12-14)

1. Publish no-op sin tocar `admin-mutation.ts`: resuelto con pre-chequeo `runAdminRead` antes del wrapper (AC-PG-07/18 enmendados).
2. Semántica de versión: resuelta — publish no incrementa; snapshot = versión actual; solo save/unpublish/restore incrementan.
3. Dump canónico: resuelto — se actualizan ambos `.cursor/skills/database/schema/schema.sql` y `db/schema.sql`, idénticos con test/guardia.

### Enmienda 2 (mutación del sanitizador antes de G6)

- El sanitizador (`src/lib/html/sanitize*.ts` y sus estilos inline) es código de seguridad: exige cobertura de mutación **antes de G6** (`stryker.paginas.config.json`, break 100, equivalentes con pragma justificado, supervivientes muertos con tests nuevos, score reportado). Se ejecuta como U-12m antes de U-12; no cambia el diseño de las capas ni los contratos.

---

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

> `constitution.mdc`, `sdd-pipeline.mdc`, `project.mdc` y las skills no están en `.cursor/sdd.readproof.json`; se citan sin código.

📚 Referencias cargadas: `.cursor/rules/constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-pipeline.mdc`, `project.mdc`, `codegraph.mdc`, `engram.mdc`, `explore-first.mdc`, `sdd-workflow.mdc`; skills `nextjs-reference`, `backend-reference`, `database`, `error-contract`, `frontend-reference`, `test-infra`; `specs/paginas-html/spec.md`, `explore.md`; `specs/home-editable/spec.md`, `specs/plantillas-correo/spec.md`.

## Aprobado por dev: PENDIENTE
