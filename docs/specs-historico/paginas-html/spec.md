# Spec — Páginas HTML administrables + editor compartido de descripción

| Campo | Valor |
|---|---|
| Feature | `paginas-html` — páginas HTML libres (solo admin) + editor reutilizado para la descripción de producto + versionado/auditoría + ruta pública |
| Worktree / rama | `/root/proyectos/playnex-spec-paginas` · `spec/paginas-html` |
| Base | `origin/main` @ `d81cb8e` (`docs(specs): registrar deuda AC-PERF-02 p1 en admin-core/STATUS.md`) |
| Fecha | 2026-12-13 |
| Autor | agente (sdd-spec). Sello corrido por el agente por **instrucción explícita del dev** en la autorización de esta sesión; no por iniciativa propia |
| Estado | **Aprobado por el dev (2026-12-13).** El sello `Aprobado por dev:` vive en la línea final (`sdd-gate.mjs approve`) |
| Riesgo | **ALTO** — contenido HTML servido públicamente + authz de escritura + superficie XSS + migración/seeds sobre BD con datos de producción |
| Tamaño | **GRANDE** — 25–40 archivos (Admin, BD, ruta pública, helper legal, PDP, imágenes, tests; footer y chrome son de `home-editable`) |
| Depende de | `specs/admin-core`, `specs/storefront`, `specs/catalogo`, `specs/_done/product-detail`, `specs/checkout-ui`, `specs/plantillas-correo` (ya en main), `specs/home-editable` (consumidora del sanitizer, `SanitizedHtml` y el firmador compartido) |
| Explore | `specs/paginas-html/explore.md` |
| BD de tests | `playnex_specpag_test` (Docker local, loopback :5433; migraciones reales, teardown garantizado; nunca QA/prod) |

```
⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)
- Footer/chrome (`(shop)/layout.tsx`, footer editable de `home-editable`, 11 páginas): NO los toca
  `paginas-html` (R2); esta feature solo exporta `getPublishedLegalLinks()` y su test unitario.
  El render del footer de `home-editable` (React sin RTL) es deuda de su spec.
- PDP `ProductInfo` (panel Descripción): tocado (HTML sanitizado); hoy SIN TEST.
  → Se cubre con test unitario de `SanitizedHtml`/fallback y assert estático; el render del PDP
    completo queda como deuda de E2E (el repo no tiene Playwright).
- Nav admin (`admin-sidebar.tsx`): tocado; hoy SIN TEST. → assert estático de la entrada.
- Preview `iframe sandbox=""`: no hay E2E/browser en el repo. → assert estático de atributos +
  checklist manual; la ejecución real de scripts en el iframe queda como deuda de infra.
- Subida Cloudinary: integración externa; no corre en CI. → test del firmador compartido (`src/lib/cloudinary/sign-upload.ts`; params/secret nunca al cliente) + checklist manual; el límite real lo aplica Cloudinary. `home-editable` consume este firmador (`signHomeImageUpload` delega; R1).
- Enlaces legales del correo real: `specs/plantillas-correo` ya está en main; esta feature entrega
  el helper `getPublishedLegalLinks()` y la enmienda en `specs/plantillas-correo` (sección de
  enmiendas). Enumerar las filas del correo real con `NEXT_PUBLIC_APP_URL` y omitir páginas no publicadas.
- `storefront_pages` / `page_versions`: **reservadas para `home-editable`; no tocar** (R3). `paginas-html` no las usa ni las modifica; se crean tablas nuevas (`content_pages`/`content_page_versions`). El slug `home` queda en `RESERVED_SLUGS`.
- `products.description` en listing/home/import Vemper: NO se toca; sigue siendo texto plano.
```

## Paths en scope

- `db/migrations/*_content_pages.sql`
- `db/migrations/*_seed_legal_pages.sql`
- `db/schema.sql`
- `.cursor/skills/database/schema/schema.sql`
- `db/SCHEMA-NOTES.md`
- `package.json`
- `package-lock.json`
- `stryker.paginas.config.json`
- `src/lib/html/sanitize.ts`
- `src/lib/html/plain-text.ts`
- `src/lib/html/constants.ts`
- `src/lib/cloudinary/sign-upload.ts`
- `src/lib/errors/codes.ts`
- `src/lib/cache/content-tags.ts`
- `src/features/content-pages/**`
- `src/features/admin/actions/content-pages.ts`
- `src/features/admin/actions/content-image.ts`
- `src/features/admin/data/content-pages.ts`
- `src/features/admin/data/content-pages-commands.ts`
- `src/features/admin/data/content-pages-schemas.ts`
- `src/features/admin/data/content-pages*.ts`
- `src/features/admin/components/admin-content-pages-view.tsx`
- `src/features/admin/components/admin-content-page-editor.tsx`
- `src/features/admin/components/admin-content-page-history.tsx`
- `src/features/admin/components/admin-content-page-preview.tsx`
- `src/features/admin/components/admin-content-*.tsx`
- `src/features/admin/components/html-editor.tsx`
- `src/features/admin/components/admin-sidebar.tsx`
- `src/features/admin/components/admin-nav-icons.tsx`
- `src/features/admin/data/catalog-schemas.ts`
- `src/features/admin/data/catalog-admin-ops.ts`
- `src/features/admin/data/catalog-admin-commands.ts`
- `src/features/admin/components/admin-product-drawer.tsx`
- `src/app/(admin)/admin/paginas/**`
- `src/app/(preview)/admin-preview/**`
- `src/app/(shop)/[slug]/page.tsx`
- `src/app/(shop)/[slug]/not-found.tsx`
- `src/app/globals.css`
- `src/features/product-detail/components/product-info.tsx`
- `src/features/product-detail/data.ts`
- `src/features/product-detail/lib/product-queries.ts`
- `data/product-detail.types.ts`
- `src/proxy.ts`
- `scripts/run-paginas-tests.mjs`
- `tests/paginas/**`
- `tests/admin/authz-matrix.test.ts`
- `tests/acceso/google-migration-0021.test.ts`
- `tests/catalogo/admin-catalog.test.ts`
- `tests/admin/catalog-products-list.test.ts`
- `tests/storefront/headers.test.ts`
- `.cursor/sdd.receipt.json`

## Problema

- **P1 — No hay CMS utilizable.** Existen `storefront_pages` y `page_versions` desde `0001` (`db/migrations/0001_baseline.sql:653-677`), **reservadas para `home-editable`** (`RG-…`; `paginas-html` no las toca ni reutiliza). Su forma (`content jsonb` de secciones, sin columna HTML, sin puntero de versión vigente) no calza con el pedido de páginas HTML.
- **P2 — Términos y Privacidad no existen.** `/terminos` y `/privacidad` no existen en `src/app`; el footer (propiedad de `home-editable`) y el correo apuntan a `#` (`data/shop-home.ts:676-681`, `emails/components/email-shell.tsx:22-31`). El checkout declara "páginas legales con contenido" fuera de alcance (`specs/checkout-ui/spec.md:63`).
- **P3 — La descripción de producto es texto plano.** Un solo string alimenta PDP (`product-info.tsx:71-73`, React lo escapa), extracto del listing (`catalog-queries.ts:77-83`, corta crudo), card de home (`product-card.tsx:50-51`) y drawer admin (`admin-product-drawer.tsx:261-269`). Vemper copia la descripción verbatim, sin límite ni sanitización (`import-provider-products.ts:127,168-173`).
- **P4 — No hay sanitizador ni CSP.** `package.json` no tiene `sanitize-html`/`DOMPurify`; `rg "dangerouslySetInnerHTML" src` → 0 (invariante sellado, `specs/admin-core/spec.md:367`); `next.config.ts` no tiene `headers()`; `src/proxy.ts` solo emite `Cache-Control`/`Referrer-Policy`. La auditoría lo marca antes del go-live (`docs/auditoria/INFORME-2.md:507-517`).
- **P5 — Versionado optimista reutilizable.** El patrón probado (lock `FOR UPDATE`, `expectedVersion`, 409, historial append-only, preview sandbox) ya está en `main` vía `specs/plantillas-correo`; esta feature lo reutiliza para páginas sin inventar uno nuevo.
- **P6 — No hay subida de imágenes.** Solo se arma URL de lectura desde `public_id` (`cover-url.ts:29-46`); no hay firma, `FormData`/`File` ni helper HMAC. `CLOUDINARY_API_SECRET` no se lee en `src/`. El firmador compartido nace acá y lo consume `home-editable`.
- **P7 — El footer/chrome es de `home-editable`.** El chrome global (y el footer editable) pertenece a `specs/home-editable`; `paginas-html` no envuelve ni toca las 11 páginas ni los layouts. Solo provee el helper de links legales publicados; el footer editable lo consume y las lecturas de BD se cachean por tag para no romper build/prerender.
- **P8 — Numeración de migraciones y guard.** `main` hoy llega a `0023` (incluye `specs/plantillas-correo`). Ninguna spec fija número: esta feature usa `NNNN_content_pages.sql` y `NNNN_seed_legal_pages.sql` con el **siguiente libre al mergear**; `tests/acceso/google-migration-0021.test.ts:70-71` deja de afirmar una última migración fija y calcula la última dinámicamente.

## Objetivos (MoSCoW)

### Must

1. **Admin-only:** solo rol `admin` crea/edita/publica/despublica/restaura páginas. Servidor: 401 sin sesión, 403 no-admin. Layout admin con redirect; preview con 404 uniforme para no-admin.
2. **Página HTML libre:** `slug`, `título`, `html`, estado `borrador|publicada`; permite secciones, tablas, botones, imágenes y **estilos inline**; el HTML se ve con la tipografía/tokens del sitio.
3. **Sanitización en servidor SIEMPRE, al guardar y al renderizar:** allowlist explícita; sin `script`, `on*`, `iframe/object/embed`, `javascript:`, `data:` peligroso, `<style>` (prohibido), `svg`, `form`; `<a>` con `rel` forzado; imágenes `https` o mismo origen.
4. **Límite de HTML:** 128 KiB (131.072 bytes UTF-8) por página; 20 KiB (20.480 bytes) para la descripción HTML de producto; bordes exactos rechazados con código, sin escritura parcial.
5. **Versionado con expectedVersion → 409:** cada save/publish/unpublish/restore lleva `expectedVersion`; si no coincide → `PAGE_CONFLICT` (409), sin escritura. Lock `SELECT … FOR UPDATE` + comparación dentro de la TX.
6. **Historial append-only con restaurar:** cada publicación crea un snapshot inmutable; la tabla de versiones rechaza `UPDATE`/`DELETE` (trigger + grants); "Restaurar" copia un snapshot al borrador y audita; el historial se pagina (20/página).
7. **Auditoría:** cada acción escribe `audit_log` en la misma TX (actor, IP, action, entity, metadata); **nunca** el HTML completo (sha256 + bytes).
8. **Ruta pública con 404:** `GET /{slug}` sirve solo la versión publicada; borrador/despublicada/inexistente/reservada → `notFound()` (404 uniforme). El borrador solo se ve en la preview admin.
9. **Vista previa antes de publicar:** `iframe sandbox=""` (sin scripts/forms/popups/same-origin) contra una ruta server admin-only que renderiza el **borrador guardado** con el CSS del sitio. El botón guarda el borrador y luego abre la preview; un 409 no abre la preview.
10. **Editor compartido con descripción de producto:** el mismo editor HTML (fuente + toolbar + inserción de imágenes) se usa en páginas y en el drawer de producto. La descripción se guarda sanitizada; se deriva el texto plano para el listing/home; el PDP renderiza el HTML sanitizado cuando existe.
11. **Imágenes:** subida firmada desde el servidor a Cloudinary (tipo y tamaño firmados), o URL `https` manual. Sin `data:`; el servidor nunca descarga la imagen (sin SSRF). Sin claves en el cliente; sin secretos en logs/auditoría. El **firmador Cloudinary compartido** (`src/lib/cloudinary/sign-upload.ts`) es propiedad de esta feature; `home-editable` lo consume y `signHomeImageUpload` delega en él (R1).
12. **Slugs únicos y reservados:** regex `^[a-z0-9]+(?:-[a-z0-9]+)*$`, 1..80; único (el CHECK fuerza minúsculas; índice único en `slug`); los slugs de rutas de primer nivel y assets del sitio están reservados (incluido `home`, que pertenece a `home-editable`, R3); la lista es única fuente y tiene test contra el inventario real de `src/app` + `public/`.
13. **Seeds de Términos y Privacidad en BORRADOR:** migración separada, idempotente; texto placeholder ("pendiente de aprobación legal"), nunca texto legal inventado. El footer de `home-editable` y el correo las ocultan si no están publicadas.
14. **Footer y correo condicionados:** el **footer es propiedad de `home-editable`** (grupos y links editables); `paginas-html` solo ofrece el helper `getPublishedLegalLinks()`. El footer de `home-editable` muestra Términos/Privacidad solo si están publicadas; no publicada = oculto. El correo sigue usando el mismo helper (resuelve absolutas con `NEXT_PUBLIC_APP_URL`) y omite el enlace ausente.
15. **Migración aditiva y segura:** nuevas tablas; no se tocan/destruyen `storefront_pages`/`page_versions` (reservadas para `home-editable`, R3); grants por rol; `db/schema.sql` regenerado; `test:migrations`, `test:pg`, `test:pg-grants` verdes.
16. **Tests de nivel 3 + segundo eje:** concurrencia real (N publishers en paralelo → 1 efecto), contrato (snapshot/helper legal/PDP), invariante de sanitización (idempotencia + corpus XSS), authz 401/403, mass assignment, upload firmado.
17. **Presupuesto de rendimiento:** público ≤ 3 queries en cold (p95 ≤ 500 ms); helper legal (consumido por el footer de `home-editable` y el correo) ≤ 1 query por cache miss/instancia; listas paginadas de a 20; sanitizador 128 KiB ≤ 100 ms p95.
18. **Enmiendas listadas y gate:** las specs selladas afectadas se enmiendan y re-sellan **antes de apply**; `sdd-gate approve` de esta spec deja el hash válido.

### Should

- Invalidación por tag (`content-pages`, `content-page:<slug>`) después del commit, solo en éxito; sin rebuild completo.
- `X-Robots-Tag: noindex` + `no-store` + `frame-ancestors 'self'` en la ruta de preview (proxy).
- Metadata de la página pública: `title` y `description` (texto plano de 160) + canonical; sin OG image (deuda).
- Empty state y loading del listado admin; contador de bytes en el editor.
- Test de que la lista de slugs reservados cubre el inventario actual de rutas.
- Aviso en el editor cuando una descripción legacy (texto plano) se convierte a HTML.

### Could (no ahora)

- Sitemap que incluya páginas publicadas.
- Borrado/archivado de páginas (v1: despublicar).
- Preview del HTML **sin guardar** (srcDoc) además de la preview del borrador guardado.
- Versionado de la descripción de producto (hoy solo `catalog.product.update` + audit).
- Redimensionado/transformación de imágenes en Cloudinary.

### Won't (fuera de alcance, con dueño)

- Rediseño visual del sitio o tokens nuevos → diseño.
- Upload de portada de producto (sigue `public_id` manual) → `specs/admin-core` / deuda.
- `storefront_pages`/`page_versions` → reservadas para `home-editable`; `paginas-html` no las usa, no las migra y no las toca (R3).
- CSP global con nonces para todo el sitio → spec de seguridad aparte (deuda declarada abajo).
- E2E/Playwright para el iframe y la ruta pública → infra de tests.
- Contenido legal real de Términos/Privacidad → stakeholders/legal.
- Multi-idioma, bloques visuales, WYSIWYG con editor de terceros, programación de publicación.
- Cambios en `emails/**` en el apply de `paginas-html` → enmienda aplicada a `specs/plantillas-correo` (ya en main); los links legales del correo usan el helper de esta feature.

## Decisiones vinculantes (para design/apply)

### D1 — Ruta pública en la raíz: `/{slug}`

Se sirve `src/app/(shop)/[slug]/page.tsx`; las rutas estáticas existentes ganan por precedencia de Next. La lista de reservados es obligatoria para que el admin no publique una página inalcanzable. Descartado `/pagina/[slug]` (haría innecesaria la lista de reservados y no es lo que pidieron los stakeholders: "términos", "privacidad" en la raíz).

### D2 — Tablas nuevas, legacy intacto

`content_pages` (borrador activo + puntero a la versión publicada) y `content_page_versions` (snapshots append-only). **No** se reutiliza `storefront_pages`/`page_versions`: están **reservadas para `home-editable`** (R3), su `content jsonb` no tiene HTML ni puntero vigente, y `paginas-html` no las toca ni migra. `db/SCHEMA-NOTES.md` las anota como reservadas para `home-editable`; no se limpian en esta feature.

### D3 — Modelo de dos capas: borrador activo vs snapshot publicado

`content_pages.title/html/version` es el **borrador activo**. `content_page_versions` guarda **snapshots publicados** inmutables. `content_pages.published_version_id` apunta al snapshot vigente. Editar una página publicada **no cambia** lo público hasta publicar. `version` es la revisión de trabajo: sube en `save`, `unpublish` y `restore`; **`publish` NO la incrementa** y el snapshot usa la versión actual del borrador (enmienda 2026-12-14; ver `## Enmienda 2026-12-14`). La UI muestra "Publicada" y "Cambios sin publicar" cuando `version != published_version.version`.

### D4 — `expectedVersion` en toda mutación

`create` no lleva (nace `version=1`). `save/publish/unpublish/restore` llevan `expectedVersion` entero. El servidor hace `SELECT … FOR UPDATE` por `id`, compara y, si no coincide, lanza `PAGE_CONFLICT` (409) sin escribir. El 409 devuelve `{ ok:false, error:{ code:"PAGE_CONFLICT", correlationId } }`; la UI muestra un banner "La página cambió en otra sesión", recarga y no pisa. **No** se acepta `version`, `status`, `published_version_id`, `created_by` ni `updated_by` desde el cliente (`strictObject`).

### D5 — Restaurar = copiar al borrador, no publicar directo

"Restaurar vN" copia `title/html` del snapshot al borrador activo, sube `version`, audita `content.page.restore` y deja la página como estaba (borrador o publicada con cambios sin publicar). Publicar es un paso separado; la preview se ve antes. El `restore` no crea snapshot; el publish posterior puede llevar `restoredFromVersion` (metadata) si la UI lo conserva.

### D6 — Historial append-only de publicaciones

Cada publish inserta un snapshot (`page_id`, `version`, `title`, `html`, `created_by`, `created_at`, `restored_from_version`). `UNIQUE (page_id, version)`, trigger `forbid_mutation()`, grants sin `UPDATE/DELETE`. Los saves de borrador **no** crean snapshots (evita bloat); el historial es de lo publicado, restaurable. La lista se pagina 20/página y no trae el HTML completo (solo `bytes` + metadata); "Ver" usa la preview con `?version=N`.

### D7 — Sanitizador: `sanitize-html` server-only

Dependencia nueva `sanitize-html` (versión fijada en el PR; `@types/sanitize-html` en dev). Es server-only (`import "server-only"`), nunca entra al bundle cliente. Se elige por allowlist explícita y por no requerir DOM (`isomorphic-dompurify`/jsdom queda descartado por peso y por superficie de parsing). **En apply se verifica la API de la versión instalada** (opciones `allowedTags`, `allowedAttributes`, `allowedSchemes`, `allowedStyles`/`transformTags`, `nonTextTags`) contra sus tipos; no se asume de memoria. Si la versión no soporta allowlist de estilos, se filtra `style` en un `transformTags` propio. **Propiedad (R1):** `paginas-html` es dueña del sanitizer y de `SanitizedHtml`; `home-editable` los consume, no crea sanitizer ni componente propio.

### D8 — `<style>` prohibido; estilos inline con allowlist

`<style>` y `<link rel=stylesheet>` prohibidos (un bloque global puede romper el sitio o exfiltrar por selectores/`url()`; scopear CSS con prefijos no es seguro sin un parser). Se permiten `style=""` con allowlist de propiedades y valores: color/background-color, tipografía (font-size/weight/style, line-height, letter-spacing, text-align/decoration/transform), spacing (margin/padding), bordes y radio, width/max-width/height/max-height, display block/inline/inline-block/none, vertical-align, list-style-type, opacity, box-shadow. **Prohibido** en valores: `position`, `top/right/bottom/left`, `z-index`, `float`, `transform`, `filter`, `clip-path`, `background-image`, `content`, `behavior`, `expression`, `-moz-binding`, `url(`, `@import`, `!important`, `javascript:`. Límite 1.000 caracteres por `style`. Esto da libertad visual sin romper el layout global.

### D9 — Allowlist de tags y atributos

**Tags:** `a, abbr, b, blockquote, br, caption, code, col, colgroup, dd, div, dl, dt, em, figcaption, figure, h2, h3, h4, h5, h6, hr, i, img, li, ol, p, pre, s, section, small, span, strong, sub, sup, table, tbody, td, tfoot, th, thead, tr, u, ul, button`.

- `h1` se **degrada a h2** (el `h1` es el título de la página; evita múltiples `h1`).
- `main/header/footer/nav/aside` prohibidos (el chrome del sitio ya aporta landmarks).
- `button` solo con `type="button"`; sin `on*`, `form`, `formaction`, `name`, `value` — no ejecuta nada (para CTA usar `<a>`).
- **Tags prohibidos (se descartan, con su contenido cuando aplica):** `script, style, iframe, object, embed, applet, form, input, textarea, select, option, link, meta, base, html, head, body, svg, math, template, noscript, video, audio, source, track, canvas, portal`.
- **Atributos:** `href`, `title`, `target` (solo `_blank`, fuerza `rel="noopener noreferrer"`), `src`, `alt`, `width`, `height`, `colspan`, `rowspan`, `scope`, `start`, `type` (solo en `button`), `style`, `id` (solo `^sec-[a-z0-9-]{1,64}$`; si no, se descarta). `class`, `data-*`, `aria-*`, `on*`, `srcdoc`, `form*` se descartan.
- **Esquemas de URL:** `https`, `mailto`, `tel`, relativos `#…` y `/…`. **Prohibido** `http`, `javascript`, `data`, `vbscript`, `blob`, `file`, protocol-relative `//`. En `img src` solo `https` y relativo `/`; sin `data:`.
- `img` sin `alt` → `alt=""` (decorativa); se agrega `loading="lazy"` y `decoding="async"`.
- Sin comentarios HTML; sin `<!doctype>` dentro del fragmento.

### D10 — Sanitizar al guardar y al renderizar; un solo sink

Se sanitiza en el guardado (canónico en DB) y **de nuevo** en el render (defensa contra una fila envenenada por SQL directo). El único punto que usa `dangerouslySetInnerHTML` es `src/features/content-pages/components/sanitized-html.tsx` (componente neutral, sin sanitizador): recibe HTML **ya sanitizado** por el servidor. Un test estático falla si aparece `dangerouslySetInnerHTML` en cualquier otro archivo de `src/`. La página pública, la preview y el PDP pasan por ese componente; el PDP sanitiza en el DAL server (`loadProductDetail`), no en el cliente. `home-editable` consume `SanitizedHtml` (no crea otro sink ni sanitizer; R1).

### D11 — Vista previa: borrador guardado + ruta server + `sandbox=""`

La preview es `src/app/(preview)/admin-preview/[id]/page.tsx` (fuera del layout admin, sin sidebar): `getSession()` + rol admin o `notFound()` (404 uniforme); lee el borrador (o `?version=N` para un snapshot) de la DB; sanitiza al render; aplica `cms-content` y el CSS del sitio (root layout). El editor la embebe en `<iframe sandbox="" title="Vista previa" referrerPolicy="no-referrer">` — sin `allow-scripts`, `allow-forms`, `allow-popups`, `allow-same-origin`, `allow-top-navigation`. El botón "Vista previa" guarda el borrador primero (con `expectedVersion`); si hay 409, no abre. La ruta declara `dynamic = "force-dynamic"`; el proxy agrega `no-store`, `X-Robots-Tag: noindex` y `CSP frame-ancestors 'self'`. No se usa `srcDoc` (no tendría el CSS real del sitio).

### D12 — Descripción de producto: `description_html` nuevo; `description` sigue plano

Se agrega `products.description_html text NULL` (CHECK ≤ 20.480 bytes). `products.description` se mantiene como **texto plano derivado** (strip tags, entidades, colapso, ≤ 5.000) y sigue alimentando listing/home/SEO/`excerpt()` sin cambios. El editor compartido escribe `description_html`; el servidor sanitiza, deriva `description` y audita hash/bytes (no el HTML). El PDP renderiza `description_html` sanitizado si existe; si no, el `<p>{description}</p>` actual. Vemper sigue escribiendo solo `description` (texto plano, React lo escapa); no se toca la importación. Esto evita romper 5 lectores y el contrato del card (test de keys exactas en `store-catalog.test.ts:299`).

### D13 — Imágenes: subida firmada a Cloudinary o URL https

`signContentImageUploadAction` (admin, `runAdminMutation` → authz + rate limit + audit `content.image.sign`) devuelve `{ cloudName, apiKey, timestamp, signature, folder, allowedFormats, maxFileSize }`. El cliente sube directo a `https://api.cloudinary.com/v1_1/<cloud>/image/upload` con `api_key/timestamp/signature/folder/allowed_formats/max_file_size`; el **límite viaja firmado** y Cloudinary lo aplica (tipo `jpg,jpeg,png,webp,avif`; 5 MiB). El secreto nunca sale del servidor. Si falta `CLOUDINARY_CLOUD_NAME/API_KEY/API_SECRET` → `IMAGE_UPLOAD_NOT_CONFIGURED` (503) y el editor cae al modo "URL https". El servidor **no** descarga la URL (sin SSRF); el sanitizador solo acepta `https`/relativo. La portada de producto (public_id manual) no cambia. El **firmador Cloudinary compartido** vive en `src/lib/cloudinary/sign-upload.ts` y es propiedad de esta feature; `signCloudinaryUpload` parametrizado es el único firmador y `home-editable` lo consume sin duplicar HMAC/secreto (R1). Si `signHomeImageUpload` existe, queda como adaptador delgado sobre el nuevo sin cambiar su comportamiento ni sus tests (enmienda 2026-12-14).

### D14 — Slugs: normalización, reservados y bloqueo tras publicar

El slug debe venir ya normalizado (minúsculas, `[a-z0-9-]`, sin acentos); la UI ofrece "generar desde el título" (translitera y recorta a 80) pero el servidor **no** adivina. Lista reservada en una constante server (`RESERVED_SLUGS`) que cubre: `admin, api, _next, brand, michis, placeholders, carrito, catalogo, categoria, categorias, checkout, cuenta, login, register, recuperar-contrasena, verificar-correo, pedido, productos, soporte, home, favicon.ico, robots.txt, sitemap.xml, manifest.webmanifest, icon, apple-icon, opengraph-image, twitter-image`. `home` se agrega porque el slug del home editable es de `home-editable` (R3). El slug es **inmutable una vez publicada** la página (`PAGE_SLUG_IMMUTABLE`, 409) para no romper URLs; no hay tabla de redirects en v1. Único en DB (`UNIQUE (slug)`; el CHECK fuerza minúsculas) + validación server; mayúsculas o acentos → `VALIDATION_FAILED` (no se normalizan en el servidor).

### D15 — Numeración de migraciones: `NNNN_<nombre>`, siguiente libre al mergear

Ninguna spec fija número de migración (R5). `main` hoy llega a `0023` (incluye `specs/plantillas-correo`); esta feature usa `NNNN_content_pages.sql` (schema) y `NNNN_seed_legal_pages.sql` (seed), con el **siguiente libre al mergear** en ese orden. Si el orden de merge cambia, se renumeran antes de aplicar; los tests **calculan** el número de la última migración en vez de asumir uno fijo. El guard `tests/acceso/google-migration-0021.test.ts` deja de hardcodear `0021`/`0024` y valida que la última migración aplicada sea la que corresponde dinámicamente. Un hueco en la secuencia es aceptable (ya existe el 0012).

### D16 — Helper de links legales publicados; el footer es de `home-editable`

`paginas-html` **no** crea el wrapper `SiteFooter`, no toca `StoreFooter` ni las 11 páginas shop ni `(shop)/layout.tsx` ni `(auth)/layout.tsx` (R2). Provee `getPublishedLegalLinks()` (DAL server-only): `SELECT slug, title FROM content_pages WHERE slug IN ('terminos','privacidad') AND status='published' ORDER BY slug`, cacheado con `unstable_cache` (tag `content-pages`, TTL 300 s) y devuelve `{ slug, label, href }` (`href: /<slug>`, labels fijos "Términos"/"Privacidad") para las páginas publicadas (no publicada = ausente). El **footer de `home-editable`** es dueño de los grupos y links editables y consume el helper para mostrar Términos/Privacidad solo si están publicadas; si ninguna está publicada, omite el grupo Legal y no usa `#`. **Degradación explícita del helper:** si la lectura falla (BD caída), se loguea `content.legal_links.error` (con correlationId) y devuelve `[]`; el consumidor no se cae y el fallo queda visible en logs — no es un catch mudo. Test con fallo simulado. `data/shop-home.ts` no se edita acá (es de `home-editable` / previews).

### D17 — Correo: helper compartido + enmienda aplicada a `plantillas-correo`

`getPublishedLegalLinks()` (DAL server-only) devuelve `{ slug, label, href }` para Términos/Privacidad publicadas. El renderer real de `specs/plantillas-correo` (ya en `main`) lo consume, resuelve absolutas con `NEXT_PUBLIC_APP_URL` y omite el link ausente (enmienda en la sección `## Enmiendas (reconciliación 2026-12-14)` de `specs/plantillas-correo`). El apply de `paginas-html` no edita `emails/**` en main; los links de correo usan el helper como única fuente.

### D18 — Auditoría sin HTML

`runAdminMutation` ya inserta `before/after` en la misma TX (`admin-mutation.ts:160-181`). Para páginas y descripción de producto, `before/after` llevan `{ slug, title, status, version, publishedVersion, htmlSha256, htmlBytes }` (nunca el HTML). El snapshot completo vive solo en `content_page_versions` (historial) y en `products.description_html` (dato de negocio), no duplicado en `audit_log`. Acciones: `content.page.create`, `content.page.save_draft`, `content.page.publish`, `content.page.unpublish`, `content.page.restore`, `content.image.sign`.

### D19 — Errores y contrato

Códigos nuevos en `src/lib/errors/codes.ts` con status y título: `PAGE_CONFLICT` (409), `PAGE_SLUG_TAKEN` (409), `PAGE_SLUG_RESERVED` (422), `PAGE_SLUG_IMMUTABLE` (409), `CONTENT_HTML_TOO_LARGE` (422), `PAGE_NOT_FOUND` (404), `PAGE_NOT_PUBLISHED` (409), `IMAGE_UPLOAD_NOT_CONFIGURED` (503), `IMAGE_TYPE_NOT_ALLOWED` (422), `IMAGE_TOO_LARGE` (422). Forma de Server Action: `{ ok:false, error:{ code, correlationId, fields? } }` (la del repo, `action-error.ts`). Validación de campos con `fields`. La UI usa `defaultTitleForCode` + copy por `code`; 409/422 inline, 5xx con correlationId visible.

### D20 — Delete y archivado

No hay borrado duro de páginas en v1. "Despublicar" oculta (404) y conserva el snapshot. El borrado/archivado con dump queda como deuda/futuro.

## Modelo de datos y migraciones

### `content_pages` (borrador activo)

| Columna | Tipo | Regla |
|---|---|---|
| `id` | `uuid` PK | `DEFAULT uuidv7()` |
| `slug` | `text NOT NULL` | `CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND char_length(slug) BETWEEN 1 AND 80)`; `UNIQUE (slug)` (el CHECK fuerza minúsculas) |
| `title` | `text NOT NULL` | `char_length(btrim(title)) BETWEEN 1 AND 200` |
| `html` | `text NOT NULL DEFAULT ''` | `octet_length(html) <= 131072`; sanitizado por la app |
| `status` | `text NOT NULL DEFAULT 'draft'` | `CHECK (status IN ('draft','published'))` |
| `version` | `integer NOT NULL DEFAULT 1` | `CHECK (version >= 1)`; revisión de trabajo |
| `published_version_id` | `uuid NULL` | FK a `content_page_versions(id)` `ON DELETE RESTRICT`; `NULL` = nunca publicada/despublicada |
| `created_by` | `uuid NULL` | FK `users(id)` `ON DELETE SET NULL` |
| `updated_by` | `uuid NULL` | FK `users(id)` `ON DELETE SET NULL` |
| `created_at`, `updated_at` | `timestamptz NOT NULL DEFAULT now()` | `updated_at` por trigger `set_updated_at()` |
| CHECK | `status <> 'published' OR published_version_id IS NOT NULL` | coherencia |

- Índice único `uq_content_pages_slug` sobre `lower(slug)` (o `slug` con CHECK que garantiza minúsculas); índice `ix_content_pages_status` en `status`.

### `content_page_versions` (snapshots append-only)

| Columna | Tipo | Regla |
|---|---|---|
| `id` | `uuid` PK | `DEFAULT uuidv7()` |
| `page_id` | `uuid NOT NULL` | FK `content_pages(id)` `ON DELETE RESTRICT` |
| `version` | `integer NOT NULL` | `CHECK (version >= 1)`; `UNIQUE (page_id, version)` |
| `title` | `text NOT NULL` | mismo CHECK que `content_pages.title` |
| `html` | `text NOT NULL` | `octet_length(html) <= 131072`; sanitizado |
| `restored_from_version` | `integer NULL` | `CHECK (restored_from_version IS NULL OR restored_from_version >= 1)` |
| `created_by` | `uuid NULL` | FK `users(id)` `ON DELETE SET NULL` |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |

- Trigger `trg_content_page_versions_append_only BEFORE UPDATE OR DELETE … EXECUTE FUNCTION forbid_mutation()`.
- Grants: `content_pages` SELECT/INSERT/UPDATE; `content_page_versions` SELECT/INSERT (append-only). DO block por rol `playnex_app_prod`/`playnex_app_qa` (mismo molde que las migraciones de historial existentes en main, p. ej. `*_email_templates.sql`).
- FK circular `content_pages.published_version_id → content_page_versions`: crear `content_pages` sin esa FK, crear versiones, luego `ALTER TABLE … ADD CONSTRAINT … ON DELETE RESTRICT` (o `DEFERRABLE` si el apply lo necesita; el publish inserta la versión antes de actualizar el puntero).

### `products.description_html` (aditivo)

- `ALTER TABLE products ADD COLUMN description_html text NULL CHECK (octet_length(description_html) <= 20480);`
- Sin backfill: las filas existentes quedan `NULL` y el PDP cae al `description` plano. Sin `NOT NULL`, sin default. Sin tocar `description`.

### Migración `NNNN_seed_legal_pages.sql`

- `INSERT INTO content_pages (slug, title, html, status) VALUES ('terminos', 'Términos y condiciones', '<p>Contenido pendiente de aprobación legal.</p>', 'draft'), ('privacidad', 'Política de privacidad', '<p>Contenido pendiente de aprobación legal.</p>', 'draft') ON CONFLICT (slug) DO NOTHING;`
- `version=1`, `published_version_id=NULL`, `created_by/updated_by=NULL` (sistema), sin snapshot.
- `down`: borra las dos filas **solo** si no tienen versiones y el HTML/título siguen siendo el placeholder; si alguien las editó/publicó, `RAISE EXCEPTION 'rollback_blocked: dump y OK del dev'` (no se pierde contenido).
- El `down` de `NNNN_content_pages.sql` dropea las tablas nuevas; es destructivo: documentar dump + OK (constitución → datos destructivos). No toca `storefront_pages`/`page_versions` (reservadas para `home-editable`).

### Migración y deploy

- Aditiva; sin backfill; sin cambios al boot. Migraciones como paso de deploy separado (`scripts/dbmate.mjs:3-13`), nunca acopladas al arranque.
- `db/schema.sql` se regenera (espejo) y `db/SCHEMA-NOTES.md` anota: `storefront_pages`/`page_versions` reservadas para `home-editable` + nuevas tablas CMS.
- `test:migrations`, `test:pg`, `test:pg-grants` verdes. `tests/acceso/google-migration-0021.test.ts:70-71` actualizado para **calcular dinámicamente** la última migración (no fija `0021` ni `0024`; R5).
- Numeración: `NNNN_content_pages.sql` y `NNNN_seed_legal_pages.sql` toman el siguiente libre al mergear (main hoy llega a `0023`). Si el orden de merge con otras ramas cambia, renumerar de forma coordinada antes de aplicar; los tests calculan el número.

## Contrato del sanitizador

### Límites (medibles)

| Límite | Valor | Código si se excede |
|---|---|---|
| HTML de página (bytes UTF-8) | **131.072** (128 KiB) | `CONTENT_HTML_TOO_LARGE` (422) |
| HTML de descripción de producto | **20.480** (20 KiB) | `CONTENT_HTML_TOO_LARGE` (422) |
| Título | 200 caracteres | `VALIDATION_FAILED` + `fields.title` |
| Slug | 80 caracteres | `VALIDATION_FAILED` + `fields.slug` |
| `style` por elemento | 1.000 caracteres | se recorta/descarta el atributo |
| Imagen subida | 5 MiB; `jpg/jpeg/png/webp/avif` | `IMAGE_TOO_LARGE` / `IMAGE_TYPE_NOT_ALLOWED` (422) |

- El límite se valida sobre el **input** y sobre la **salida sanitizada** (si la salida supera el límite, se rechaza; nunca se guarda parcial).
- El límite de 128 KiB incluye markup, no las imágenes (las imágenes son URLs). El borde exacto: 131.072 bytes pasa, 131.073 falla.

### Invariantes

1. **Idempotencia:** `sanitize(sanitize(x)) === sanitize(x)` para todo `x` (test de propiedad sobre corpus + combinaciones).
2. **Sin construcciones ejecutables:** la salida no contiene `<script`, `<style`, `<iframe`, `<object`, `<embed`, `<svg`, `<form`, atributos `on\w+=`, `javascript:`, `vbscript:`, `data:` (salvo texto inerte), `srcdoc`, `expression(`, `@import`, `behavior:`, `-moz-binding`.
3. **Esquemas:** todo `href/src` resuelto es `https`, `mailto`, `tel`, `#…` o `/…`; `img` solo `https`/`/`.
4. **Estilos:** toda propiedad de `style` está en la allowlist; todo valor pasa el regex de su propiedad; sin `url(`, `position`, `z-index`, `!important`.
5. **A11y:** `img` tiene `alt` (aunque sea vacío); `h1` no existe en el fragmento (se degrada a `h2`); un solo `h1` por página (el título).

### Sentinels obligatorios (guardado y render)

Corpus mínimo (tabla de tests, no exhaustiva): `<script>alert(1)</script>`, `<img src=x onerror=alert(1)>`, `<svg><script>alert(1)</script></svg>`, `<svg onload=alert(1)>`, `<a href="javascript:alert(1)">x</a>`, `<div style="background:url(javascript:alert(1))">x</div>`, `<div style="position:fixed;z-index:9999">x</div>`, `<iframe src="https://evil"></iframe>`, `<object data="x">`, `<embed src="x">`, `<style>body{display:none}</style>`, `<form action="//evil"><input></form>`, `<math><mtext><script>alert(1)</script></mtext></math>`, `<noscript><p title="</noscript><img src=x onerror=alert(1)>">`, `<a href="data:text/html;base64,...">x</a>`, `<!-- --><script>`, `<template><script>alert(1)</script></template>`, `<h1>t</h1>` (→ h2), `<img src="data:image/svg+xml,...">`.

- Test de guardado: el valor persistido en `content_pages.html`/`content_page_versions.html` y `products.description_html` no contiene los sentinels (ni sus formas escapadas peligrosas).
- Test de render: se inserta una fila **directo por SQL** con el sentinel (simulando bypass del save), se renderiza la página/preview y la salida no contiene el sentinel; el `dangerouslySetInnerHTML` recibe el HTML re-sanitizado.
- Test de idempotencia: segunda pasada no cambia el string.

## Admin: superficies, acciones y concurrencia

### Superficies

- `src/app/(admin)/admin/paginas/page.tsx` (RSC, `force-dynamic`): listado paginado (20), columnas Título, Slug, Estado (Borrador / Publicada / Cambios sin publicar), Versión, Actualizada, Acciones (Editar / Ver). Botón "Nueva página". Empty state. Errores con `code` + `defaultTitleForCode` + `correlationId`.
- `src/app/(admin)/admin/paginas/[id]/page.tsx` (RSC, `force-dynamic`): carga la página + historial inicial y monta `AdminContentPageEditor` (cliente).
- Editor: título, slug (deshabilitado si publicada), badge de estado, contador de bytes, botones Guardar borrador / Vista previa / Publicar / Despublicar / Historial. Guardar y publicar usan `expectedVersion`; 409 → banner de conflicto + Recargar. Vista previa: guarda (si hay cambios) y abre el iframe `sandbox=""`.
- Historial: lista de snapshots (20/página) con Ver (preview `?version=N`) y Restaurar (confirmación; copia al borrador; luego el editor recarga).
- Nav: entrada "Páginas" (`/admin/paginas`) en `admin-sidebar.tsx` + icono propio en `admin-nav-icons.tsx` (set SVG del repo, sin emoji).
- Drawer de producto: el campo Descripción pasa del `<textarea>` a `HtmlEditor` (mismo componente), con aviso si la descripción legacy era texto plano.

### Server Actions (`src/features/admin/actions/content-pages.ts`, `"use server"`)

| Action | Input (Zod `strictObject`) | Efecto | Errores |
|---|---|---|---|
| `listContentPagesAction` | `{ page }` | `runAdminRead`; count + page 20 | 401/403 |
| `readContentPageAction` | `{ id }` | `runAdminRead`; borrador + versión publicada + metadata | 404/401/403 |
| `readContentPageHistoryAction` | `{ id, page }` | `runAdminRead`; snapshots 20/página, sin HTML | 404/401/403 |
| `createContentPageAction` | `{ title, slug }` | inserta borrador `version=1`; audit create | 422/409/401/403 |
| `saveContentPageDraftAction` | `{ id, title, slug?, html, expectedVersion }` | sanitiza; lock + compare; update + version+1; audit save_draft | 409/422/404/401/403 |
| `publishContentPageAction` | `{ id, expectedVersion, restoredFromVersion? }` | lock + compare; exige título/HTML no vacíos; inserta snapshot; actualiza puntero/status/version; audit publish | 409/422/404/401/403 |
| `unpublishContentPageAction` | `{ id, expectedVersion }` | lock + compare; status=draft, puntero=NULL, version+1; audit unpublish; si no está publicada → `PAGE_NOT_PUBLISHED` (409), sin escritura | 409/404/401/403 |
| `restoreContentPageVersionAction` | `{ id, version, expectedVersion }` | lock + compare; copia snapshot al borrador, version+1; audit restore | 409/404/401/403 |
| `signContentImageUploadAction` | `{ pageId?: uuid }` | `runAdminMutation`; firma; audit sign | 503/429/401/403 |

- **Mismo patrón:** `runAdminMutation` (authz → rate limit 30/min → Zod → TX {mutación + audit} → invalidación) y `runAdminRead` (authz). No se duplica authz.
- **TX:** lock `SELECT … FOR UPDATE` por `id`; `insert snapshot` + `update page` + `audit` en la misma TX; rollback total ante error. Sin I/O externo dentro de la TX.
- **Invalidación (solo tras `ok:true`):** `revalidateTag("content-pages")` y `revalidateTag("content-page:<slug>")`; `revalidatePath("/<slug>")` y listado/editor admin. El helper `getPublishedLegalLinks()` comparte el tag `content-pages`; el footer de `home-editable` y el correo lo consumen de la misma fuente cacheada. Los tags viven en `src/lib/cache/content-tags.ts`; la lectura pública usa `unstable_cache` con esos tags (TTL 300 s de respaldo).
- **No status directo:** el cliente no manda `status`; publicar/despublicar son acciones explícitas.
- **Auditoría:** `runAdminMutation` inserta `audit_log` con `entity_type='content_page'`, `entity_id=page id`, `action` de la tabla, `before/after` con metadata + `htmlSha256`/`htmlBytes` (D18).

### Concurrencia (segundo eje)

- Dos saves/publish concurrentes con el mismo `expectedVersion`: el lock serializa; el segundo ve `version` nueva → `PAGE_CONFLICT` (409) y **no escribe** ni audita. Test sobre BD real con N=2 (mínimo) y N=4, `Promise.all`, exactamente 1 éxito y N-1 conflictos; el estado final es el del ganador.
- Dos publicaciones concurrentes: `UNIQUE (page_id, version)` + lock impiden dos snapshots con la misma versión; 1 publica, 1 conflicto.
- El save de un borrador no cambia lo publicado: test publish → save draft → la ruta pública sigue sirviendo el snapshot anterior hasta el próximo publish.

## Vista previa (detalle medible)

- Ruta: `/admin-preview/[id]` (grupo `(preview)`, sin admin layout), `dynamic = "force-dynamic"`.
- Auth: `getSession()` + `role === 'admin'`; si no, `notFound()` (404, no 401/403 en la ruta pública de preview; las actions sí devuelven 401/403).
- Contenido: borrador guardado (`content_pages.title/html`) o `?version=N` (snapshot de la misma página; si no existe/ajena → 404). HTML sanitizado en el render. `cms-content` + CSS del sitio. Sin header/footer del sitio (decisión: preview enfocada), con una banda "Vista previa — no publicada" (texto).
- Iframe: `sandbox=""`, `title`, `referrerPolicy="no-referrer"`, `src` same-origin. Sin `allow-*`. Test estático de los atributos.
- Headers (proxy): `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`, `Content-Security-Policy: frame-ancestors 'self'` para `/admin-preview/**`; actualizar `tests/storefront/headers.test.ts` (matcher literal).
- No se renderiza HTML sin sanitizar ni siquiera en preview (mismo `SanitizedHtml`).

## Ruta pública, footer y correo

### `GET /{slug}`

- `src/app/(shop)/[slug]/page.tsx`: `dynamic = "force-dynamic"`; valida slug; `getPublishedContentPage(slug)` → si `null`, `notFound()`. Renderiza `<h1>{title}</h1>` + `<SanitizedHtml html={clean} />` dentro de `<article className="cms-content">`; el chrome (header/footer editable) lo provee el layout de `home-editable` (`src/app/(shop)/layout.tsx`), esta página no instancia `StoreHeader` ni footer propio (R2).
- Solo se sirve la **versión publicada** (join `content_pages` × `content_page_versions` por `published_version_id` con `status='published'`). Un borrador con cambios no se filtra.
- `not-found.tsx` en `(shop)`: 404 branded con link a `/`.
- `generateMetadata`: `title`, `description` (texto plano 160), `alternates.canonical: /<slug>`, `robots: index,follow`. Sin OG image (deuda).
- Slug reservado/ausente/despublicado → 404 uniforme (no revela si existe como borrador).
- Sin `dangerouslySetInnerHTML` fuera de `SanitizedHtml`; re-sanitiza en el render.
- `cms-content` en `globals.css`: estilos de h2–h6, p, ul/ol, table, blockquote, code/pre, img, a, hr, figure con **tokens existentes** (cero literales nuevos); foco visible; `overflow-wrap`; imágenes `max-width:100%`.

### Helper de links legales (`getPublishedLegalLinks`)

- `getPublishedLegalLinks()` es propiedad de `paginas-html` (DAL server-only): `SELECT slug, title FROM content_pages WHERE slug IN ('terminos','privacidad') AND status='published' ORDER BY slug`, cacheado (`unstable_cache`, tags `content-pages`, TTL 300 s), devuelve `{ slug, label, href }` (labels fijos "Términos"/"Privacidad", href `/<slug>`) solo de publicadas. No publicada = ausente. Nunca devuelve `#`.
- El **footer es de `home-editable`** (R2): grupos y links editables; consume este helper para los links legales (los muestra solo si la página está publicada; si no hay ninguna, omite el grupo Legal). `paginas-html` **no** crea wrapper `SiteFooter`, no toca `StoreFooter` ni las 11 páginas shop ni los layouts `(shop)/layout.tsx`/`(auth)/layout.tsx`; no les agrega `force-dynamic` ni hace wiring de páginas.
- Build/prerender del consumidor: lo resuelve el diseño de `home-editable` (lectura cacheada por tag / suspensión), no esta spec.
- Test de esta spec: publicar `terminos` y `privacidad` borrador → helper devuelve solo Términos; ambas borrador → `[]` (el footer de `home-editable` no muestra grupo Legal ni `#`); ambas publicadas → devuelve ambas; fallo de BD simulado → `[]` + log `content.legal_links.error`.

### Correo (helper + enmienda)

- `getPublishedLegalLinks()` es la única fuente; el renderer de `specs/plantillas-correo` (ya en main) resuelve absolutas con `NEXT_PUBLIC_APP_URL` y **omite** el enlace si la página no está publicada. Enmienda en `specs/plantillas-correo` (sección de enmiendas de reconciliación).

## Descripción de producto (editor compartido)

- Nuevo `products.description_html` (D12). El admin (drawer) usa `HtmlEditor`; el submit manda `descriptionHtml` (no `description`). El servidor:
  1. sanitiza con el mismo `sanitizeContentHtml` (límite 20 KiB),
  2. deriva `description` (texto plano, ≤ 5.000) con `htmlToPlainText`,
  3. inserta/actualiza `description_html` + `description` en la misma TX,
  4. audita `before/after` con `descriptionHtmlSha256`/`bytes`, no el HTML.
- `productCreateSchema`/`productUpdateSchema`: reemplazan `description` por `descriptionHtml: z.string().max(20480).nullable()`; `strictObject` sigue rechazando campos extra. `ProductRowDTO` agrega `descriptionHtml`; el listing no lo recibe (card DTO intacto).
- PDP: `queryProductShell` selecciona `description_html`; `loadProductDetail` sanitiza (render) y arma `descriptionHtml`; `ProductInfo` (cliente) renderiza `<SanitizedHtml html={descriptionHtml}>` si existe; si no, el `<p>{description}</p>` actual. `data/product-detail.types.ts` agrega `descriptionHtml?: string | null`.
- Listado/home/SEO: siguen leyendo `description` (plano). `excerpt()` no cambia. Vemper no cambia (sigue escribiendo `description`; `description_html` queda `NULL` y el PDP cae al plano).
- Migración: la columna es nullable; no backfill. Un producto importado con descripción > 5.000 sigue mostrando el texto plano (el admin puede editarlo con el editor y guardar HTML).
- Si el HTML legacy (texto plano) se abre en el editor, se prellena `<p>` con el texto escapado y se avisa; al guardar se reemplaza por HTML sanitizado.

## Imágenes

- `HtmlEditor` incluye "Insertar imagen": file picker (accept de 4 tipos), validación cliente de tipo/tamaño (UX), `signContentImageUploadAction` (servidor: authz + rate limit + audit), upload directo a Cloudinary con los params firmados, inserción de `<img src="secure_url" alt="" loading="lazy" decoding="async">` en el cursor. Alt editable en el HTML. La firma se delega en el firmador compartido `src/lib/cloudinary/sign-upload.ts` (propiedad de `paginas-html`; `home-editable` lo consume y `signHomeImageUpload` delega en él; R1).
- "Insertar URL https": valida `https://`; inserta `<img>`; el sanitizador vuelve a validar. `http`, `data:`, `javascript:` rechazados.
- El servidor **nunca** recibe el archivo ni descarga la URL (sin SSRF). El secreto (`CLOUDINARY_API_SECRET`) solo se usa en la firma server-side; no va al cliente, logs ni audit.
- Env: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_UPLOAD_FOLDER` (default `playnexstore`). Si falta alguna → `IMAGE_UPLOAD_NOT_CONFIGURED` (503) y el editor usa URL https.
- Límites firmados: `allowed_formats=jpg,jpeg,png,webp,avif`, `max_file_size=5_242_880`, `folder=<UPLOAD_FOLDER>/content`. **Verificar en apply** que Cloudinary acepte `max_file_size` como parámetro firmado; si no, usar un upload preset firmado con la restricción (mismo contrato). La firma cubre todos los params (si el cliente los cambia, Cloudinary rechaza).
- La portada de producto (`public_id` manual) queda fuera de alcance.

## Seguridad

- **Authz/BFLA:** todas las actions pasan por `runAdminMutation`/`runAdminRead` (401 sin sesión, 403 no-admin; logs `authn_missing`/`authz_denied`). El layout admin redirige; la preview 404. Sin chequeo solo-cliente.
- **IDOR/BOLA:** no aplica ownership por página (todas son del admin); el test es no-admin → 403 y usuario sin sesión → 401. La preview/versión ajena a la página → 404.
- **Mass assignment:** `strictObject` rechaza `status`, `version`, `publishedVersionId`, `createdBy`, `updatedBy`, `description` (producto) y cualquier campo extra (422). El servidor decide status/version/slug inmutable.
- **XSS:** sanitización doble (save + render), un solo sink (`SanitizedHtml`), allowlist D9/D8, sentinels D-sección, test estático de `dangerouslySetInnerHTML`. `<style>`/`svg`/`iframe` prohibidos.
- **CSRF:** Server Actions same-origin; no hay Route Handlers POST nuevos; la preview es GET admin-only. No se agrega CSRF token (mismo criterio del repo).
- **Uploads:** tipo/tamaño firmados; Cloudinary almacena; nunca se ejecuta lo subido; el servidor no descarga. Sin secretos en cliente/logs.
- **Rate limit:** el compartido 30/min por actor (`runAdminMutation`) cubre save/publish/unpublish/restore/sign; 429 con `Retry-After` (deuda multi-instancia ya declarada en `specs/admin-core/spec.md:362`).
- **Headers/CSP:** deuda global D-3 (sin CSP con nonces) declarada abajo; esta feature no agrega `unsafe-inline` a nada. La preview suma headers acotados (D11). El público no recibe CSP nueva.
- **Logging:** sin HTML en logs; `consoleSecuritySink` ya cubre authn/authz/rate limit. Audit sin HTML (D18).
- **`SECURITY DEFINER`/grants:** versiones append-only con trigger + grants SELECT/INSERT; `content_pages` sin DELETE en v1.

## Testing (escala de 3 niveles + segundo eje)

### Clasificación

| Flujo | Nivel | Justificación |
|---|---|---|
| Sanitizador + guardado/render de HTML público | **3** | Seguridad XSS + contenido público + escritura admin |
| Publish/unpublish/restore + versionado | **3** | Authz + concurrencia + invariante de estado público |
| CRUD de borrador (create/save/read/list) | **2** | Lógica de validación/versionado, sin dinero |
| Descripción de producto (editor + derivación + PDP) | **2** (3 en el borde XSS) | Contrato de lectura compartido + XSS |
| Helper legal + visibilidad condicional (consumido por footer de `home-editable` y correo) | **2** | Dato de servidor + contrato; render del footer es de `home-editable` |
| Preview sandbox | **2** | Authz + aislamiento (parte no testeable sin browser = deuda) |
| Seeds/migración | **1–2** | Estructura + idempotencia + rollback |

### Unit (sin BD)

- Sanitizador: allowlist por tag/atributo/esquema; `<style>`/`svg`/`iframe`/`form` fuera; `href`/`src` schemes; `style` allowlist (dangerous values); `h1`→`h2`; `alt`; `rel` forzado; idempotencia; corpus XSS completo; bordes 131.072/131.073 y 20.480/20.481.
- `htmlToPlainText`: tags/entidades/colapso/truncado; HTML vacío.
- `isReservedSlug` + `normalizeSlug`: lista completa; test que recorre `src/app/**/page.tsx` y `public/` y falla si una ruta de primer nivel no está reservada.
- `getPublishedLegalLinks`: 2/1/0 publicadas; DTO `{slug,label,href}` sin `#`; fallo de BD simulado → `[]` + log; no depende del fixture.
- `derive product description`: `descriptionHtml` → `description`; fallback.
- `signContentImageUpload`: params firmados, secret no incluido, env faltante.
- Códigos: status map/títulos de los nuevos `PAGE_*`/`IMAGE_*`.

### Integración (BD real `playnex_specpag_test`)

- create → save → publish → `getPublishedContentPage` devuelve el snapshot; unpublish → `null`; save posterior a publish no cambia el snapshot.
- 409 concurrencia: N=2 y N=4 `Promise.all` con mismo `expectedVersion` → 1 éxito, N-1 `PAGE_CONFLICT`, estado final del ganador, un solo audit de la mutación ganadora.
- Slug duplicado exacto → `PAGE_SLUG_TAKEN` (409); reservado → `PAGE_SLUG_RESERVED` (422); inmutable tras publicar → `PAGE_SLUG_IMMUTABLE` (409); mayúsculas/acentos → `VALIDATION_FAILED` (el servidor no normaliza).
- Restore: publicar v1 → editar → publicar v2 → restaurar v1 → el borrador queda v1, no cambia lo público hasta publicar; `restored_from_version` en el snapshot posterior; audit.
- Historial: `UPDATE`/`DELETE` en `content_page_versions` falla (trigger); grants sin UPDATE/DELETE (si los roles existen, inspección de privilegios; si no, assert estático de la migración).
- Auditoría: cada action deja `audit_log` con action/entity/actor/ip; `after` no contiene HTML (solo hash/bytes).
- Authz: cada action con deps fake / sesión nula → `UNAUTHENTICATED`; rol no-admin → `FORBIDDEN`; preview no-admin → 404.
- Mass assignment: body con `status`/`version`/`publishedVersionId`/`description` → `VALIDATION_FAILED`.
- Seeds: tras `NNNN_seed_legal_pages.sql`, `terminos`/`privacidad` en draft, sin versiones, helper devuelve `[]` (el footer de `home-editable` no muestra grupo Legal); publicar una → helper la devuelve (el footer la muestra); ambas → ambas.
- Producto: guardar `descriptionHtml` con sentinel → DB sanitizada, `description` derivado; `queryProductShell` devuelve `descriptionHtml` sanitizado; fallback plano cuando es `NULL`; listing card keys intactas.
- Ruta pública: `getPublishedContentPage` null para draft/despublicada/slug reservado/inexistente; render con fila envenenada por SQL no emite el sentinel.
- Upload: sign con env completo devuelve firma; sin env → 503; no-admin → 403.

### Segundo eje (señales presentes)

| Señal | Clase de test | Criterio |
|---|---|---|
| **Concurrencia** (misma fila `content_pages`, `expectedVersion`, `UNIQUE(page_id,version)`) | Concurrencia sobre BD real (N en paralelo → 1 efecto) | AC-PG-09 |
| **Cruza un contrato** (snapshot público ↔ footer ↔ correo; `description_html` ↔ PDP/listing) | Contract test contra el mismo DTO/helper | AC-PG-15 |
| **Depende del tiempo** | **No aplica** (sin TTL/expiry de negocio; el TTL de caché no es regla) | declarado |
| **Muta invariante de seguridad** (sanitización) | Invariante: idempotencia + corpus XSS + "sin construcciones ejecutables" | AC-PG-05/06 |

### Seguridad (obligatorios)

- 401/403 por action (BFLA); no-admin no puede leer borradores ni el historial.
- Mass assignment rechazado (422).
- XSS sentinel en save y en render (fila inyectada por SQL).
- Upload: secret nunca en respuesta/log/audit; `allowed_formats`/`max_file_size` firmados; sin env → 503.
- Rate limit: 31ª mutación/min → 429.

### Mutation testing

- Enmienda 2 (2026-12-14): el sanitizador (`src/lib/html/sanitize*.ts` y sus módulos de estilos) es código de seguridad y exige cobertura de mutación **antes de la ruta pública (G6)**. Config dedicada `stryker.paginas.config.json` acotada a `src/lib/html/sanitize*.ts` con **break 100**; los mutantes equivalentes llevan pragma con justificación escrita; se corre la mutación, se matan los supervivientes con tests nuevos y se reporta el puntaje (U-12m). `plain-text`/`reserved-slugs` quedan fuera de esta config dedicada.

### Gate / comandos

- `test:paginas` (nuevo `scripts/run-paginas-tests.mjs`) con unit + integración; DB `playnex_specpag_test`; `pg-test-preflight` para el recibo; agregar al `.cursor/sdd.receipt.json` (presupuesto 15 min; la suite debe ser corta).
- `test:admin-suite` corre `tests/admin/**` (incluye `authz-matrix` actualizado).
- `test:storefront` corre `tests/storefront/headers.test.ts` actualizado.
- `test:acceso` corre el guard de migración actualizado.
- `test:migrations`, `test:pg`, `test:pg-grants` verdes.

## Presupuesto de rendimiento

| ID | Presupuesto | Cómo se mide |
|---|---|---|
| **PERF-PG-01** | Público `/{slug}`: ≤ 3 queries SQL en cold (1 página + join; el chrome/footer de `home-editable` tiene su presupuesto en su spec), 0 en warm (cache por tag); p95 ≤ 500 ms (topología) | contador de queries en la DAL + medición manual documentada |
| **PERF-PG-02** | `getPublishedLegalLinks`: ≤ 1 query por cache miss por instancia; TTL 300 s; invalidación en publish/unpublish; 0 en hit | contador/inspección del `unstable_cache` |
| **PERF-PG-03** | Admin: listas de 20 (páginas, historial); ≤ 2 queries por lista (count + page); sin `SELECT *` de HTML en listas | test de queries + revisión SQL |
| **PERF-PG-04** | Sanitizador: 128 KiB ≤ 100 ms p95 en el host de deploy; sin O(n²) | test/bench de una pasada |
| **PERF-PG-05** | Publish TX: ≤ 5 queries (lock, insert snapshot, update page, audit, select) y sin I/O externo; ≤ 100 ms p95 sin red | test de queries + revisión |
| **PERF-PG-06** | HTML público ≤ 128 KiB; imágenes `loading=lazy`; sin fetch server-side de imágenes; sin JS cliente nuevo en la página pública (server-rendered) | test de bytes + revisión del bundle |
| **PERF-PG-07** | Preview: 1 ruta server, 1 query (borrador/versión), sin scripts ni assets externos salvo imágenes Cloudinary | revisión + manual |

## Disposición de flujos conectados

| Flujo (de `explore.md`) | Disposición | Evidencia / plan |
|---|---|---|
| `runAdminMutation` / `runAdminRead` | **EN SCOPE** (reuso, sin cambio de firma) | Nuevas actions pasan por el orquestador; tests nivel 3 existentes + nuevos |
| `tests/admin/authz-matrix.test.ts` | **EN SCOPE** (actualizar la matriz) | Agregar las actions nuevas; el assert exige simetría |
| `audit_log` / `insertAudit` | **EN SCOPE** (nuevas actions; metadata sin HTML) | `runAdminMutation` ya inserta en TX; test de hash/bytes |
| `products.description` / CRUD admin | **EN SCOPE** (nuevo `descriptionHtml`; `description` derivado) | `catalog-schemas.ts`, `catalog-admin-ops.ts`, drawer; tests de admin |
| PDP `ProductInfo` | **EN SCOPE** (render HTML sanitizado con fallback) | `product-info.tsx`, `data.ts`, `product-queries.ts`; test unitario/estático (deuda de render completo) |
| Listing `excerpt()` + card home | **FUERA DE SCOPE / no afectado** | Siguen leyendo `description` plano; card DTO exacto intacto (`store-catalog.test.ts:299`) |
| Import Vemper | **FUERA DE SCOPE / no afectado** | Sigue escribiendo `description`; `description_html` NULL; sin cambios en `import-provider-products.ts` |
| Footer editable + chrome (`(shop)/layout.tsx`, 11 páginas, `StoreFooter`) | **FUERA DE SCOPE / no afectado** | El footer y el chrome son de `home-editable` (R2); esta spec solo provee `getPublishedLegalLinks()` y su test |
| `(auth)/layout.tsx` | **FUERA DE SCOPE / no afectado** | No se toca; sin wrapper `SiteFooter` en esta feature |
| `data/shop-home.ts` fixture | **FUERA DE SCOPE / no afectado** | Es de `home-editable`; esta spec no lo edita ni lo consume |
| `emails/components/email-shell.tsx` (preview) | **FUERA DE SCOPE / no afectado acá** | Enmienda aplicada a `specs/plantillas-correo` (ya en main); links legales vía helper |
| `transactional-email.ts` / renderer de `plantillas-correo` | **FUERA DE SCOPE / dependencia** | Enmienda en `specs/plantillas-correo` (main); helper compartido `getPublishedLegalLinks()` |
| `storefront_pages` / `page_versions` | **FUERA DE SCOPE / no afectado** | Reservadas para `home-editable` (R3); `paginas-html` no las toca ni crea consumidor |
| Guard de migración (`google-migration-0021.test.ts`) | **EN SCOPE** (calcular última migración dinámicamente) | Declarado en D15 y R5 |
| `src/proxy.ts` (matcher asserted) | **EN SCOPE** (preview no-store/noindex/frame-ancestors) | Actualizar `tests/storefront/headers.test.ts`; enmienda a `specs/storefront` |
| `next.config.ts` | **FUERA DE SCOPE / no afectado** | Sin headers/images nuevas; CSP = deuda |
| `admin-sidebar.tsx` + iconos | **EN SCOPE** (entrada Páginas) | Sin test → assert estático |
| `cover-url.ts` (portada) | **FUERA DE SCOPE / no afectado** | La subida nueva es para imágenes de contenido, no portada |
| `/admin/configuracion` (SMTP/estado) | **FUERA DE SCOPE / no afectado** | El estado Cloudinary se informa en el editor (503), no en config |

## Enmiendas a specs sellados (obligatorias antes de apply)

> Patrón vigente: `specs/<feature>/ENMIENDA-NN-*.md` con "Estado: propuesta, requiere aprobación del dev y re-sellado (`sha256`)". El agente **no** sella; el dev aprueba.

| Spec / archivo | Sección / línea | Qué cambia |
|---|---|---|
| `specs/_done/product-detail/spec.md` | `:35`, `:68`, `:91`, `:139` | El panel Descripción puede renderizar HTML sanitizado (`descriptionHtml`) vía `SanitizedHtml` (excepción al invariante sin `dangerouslySetInnerHTML`); el footer/chrome de la página es el de `home-editable` (R2), no `SiteFooter` |
| `specs/checkout-ui/spec.md` | `:27`, `:63` | Los links legales dejan de ser `#` y salen de páginas publicadas vía el footer de `home-editable`/helper; "Páginas legales con contenido" sale de Won't |
| `specs/catalogo/spec.md` | `:78` (L5), `:126` | El footer/chrome y el home pasan a `home-editable` (R2/R3); el CMS planificado se implementa con `paginas-html` (`content_pages`) |
| `specs/admin/spec.md` | matriz de superficies/authz y nav | Nueva superficie admin `/admin/paginas` (pantalla Páginas + nav) |
| `specs/admin-core/spec.md` | `:367` (XSS), `:176`/`:246` (campos), `:26` (pantallas/nav) | Excepción acotada al sink `SanitizedHtml`; `descriptionHtml` en el drawer; pantalla Páginas + nav |
| `specs/admin-soporte/spec.md` | invariante "sin `dangerouslySetInnerHTML`" | Se acota la excepción al único sink `SanitizedHtml`; el resto del repo sigue sin HTML crudo |
| `specs/storefront/spec.md` | `:86-105`, `:220` | Ruta pública nueva `/{slug}`; coherencia de rutas y matcher de `proxy.ts` para `/admin-preview` |
| `specs/plantillas-correo/spec.md` (ya en `main`) | AC-EM-08 y shell del correo | Links legales desde `getPublishedLegalLinks()`; se omiten si no están publicadas; correo usa el helper |
| `specs/paginas-html` + `tests/acceso/google-migration-0021.test.ts` | guard de migración `:70-71` | La última migración se calcula dinámicamente; no se fija `0024_seed_legal_pages.sql` (R5) |
| `specs/entrega-chat/spec.md`, `specs/_done/product-detail/verify.md`, `specs/_done/category-listing/verify.md` | invariante "sin `dangerouslySetInnerHTML`" | Pendiente fuera de la lista de reconciliación 2026-12-14; la excepción acotada al sink `SanitizedHtml` se aplica a los specs listados |

- Las enmiendas de sellos aplicadas en la reconciliación 2026-12-14 están en la sección `## Enmiendas (reconciliación 2026-12-14)` de cada spec; las que no están en esa lista quedan pendientes para su propio ciclo. El apply de esta feature no arranca si falta aprobar/re-sellar alguna de las listadas.

## Enmienda 2026-12-14

Enmienda única de apply resellada sobre el sello `5073c3166a38` (paths y ACs ajustados arriba en línea):

- **D3 — versión:** `publish` **no** incrementa `version`; solo `save`, `unpublish` y `restore` la incrementan. El snapshot que crea `publish` usa la `version` actual del borrador; `version == published_version.version` significa "sin cambios sin publicar" y habilita el no-op idempotente (AC-PG-07/08).
- **Publish no-op sin auditoría duplicada (AC-PG-07/18):** `src/features/admin/data/admin-mutation.ts` **no se modifica**. El caso de uso resuelve el no-op secuencial **antes** de entrar al wrapper compartido mediante un pre-chequeo con `runAdminRead` (misma verificación de permisos/rol y rate limit 1:1 que `runAdminMutation`) + validación Zod; si ya está publicada con `version == snapshot.version`, devuelve el estado actual sin TX ni `audit_log`. Dentro de la TX, si el lock detecta que otra publicación concurrente ganó `version == snapshot.version` cuando el pre-chequeo no era no-op, lanza `PAGE_CONFLICT` (AC-PG-09). No se duplica auditoría ni orquestador.
- **U-06 — volcados canónicos:** se actualizan **ambos** `db/schema.sql` y `.cursor/skills/database/schema/schema.sql` (idénticos) más `db/SCHEMA-NOTES.md`; un test/guardia en `tests/paginas/` verifica que los dos volcados son byte a byte idénticos.
- **Firmador Cloudinary (D13):** `signCloudinaryUpload` parametrizado es el único firmador; si `signHomeImageUpload` existe, queda como adaptador delgado sobre el nuevo sin cambiar comportamiento ni tests. En la base `ecc4970d` verificado que `signHomeImageUpload` aún no existe; `home-editable` lo adaptará en su propio apply.
- **Paths en scope:** los globs de migración son `db/migrations/*_content_pages.sql` y `db/migrations/*_seed_legal_pages.sql`; se agrega `.cursor/skills/database/schema/schema.sql` y se limpia `.cursor/sdd.receipt.json` (ya presente en el gate).

## Enmienda 2 — 2026-12-14 (mutación del sanitizador antes de G6)

Enmienda de apply que complementa la Enmienda 2026-12-14 sin cambiar D1–D20 ni los ACs de producto (los endurece en el borde de seguridad):

- **Sanitizador = código de seguridad con cobertura de mutación obligatoria.** `src/lib/html/sanitize*.ts` (incluidos sus módulos de estilos inline) exige mutación con Stryker **antes de implementar la ruta pública (G6)**. No se avanza a G6 con mutantes vivos en lógica de seguridad.
- **U-12m (nueva unidad, ejecutada antes de U-12):** configuración Stryker dedicada `stryker.paginas.config.json` acotada al sanitizador (`src/lib/html/sanitize*.ts`) con **break 100** (`thresholds.break = 100`). Los mutantes equivalentes llevan `// Stryker disable ...` con justificación escrita en el código (nunca un disable a nivel archivo por comodidad); el resto de los supervivientes se matan con tests nuevos en `tests/paginas/sanitize-mutation.test.ts`. La mutación se ejecuta, se reporta el puntaje real y la evidencia queda en el cierre de apply. El gate `test:paginas` la integra en G7 si se mantiene acotada y rápida.
- **Paths en scope:** se agrega `stryker.paginas.config.json` (literal, sin comodines) y se reutiliza `tests/paginas/**` ya listado; no se tocan reglas ni config de otros módulos.
- **Criterio de aceptación de la enmienda:** `stryker.paginas.config.json` existe y corre con break 100 sobre `src/lib/html/sanitize*.ts`; mutación en 100 % (equivalentes con pragma justificado y sin supervivientes); tests nuevos verdes; `spec.md` re-sellado con `sdd-gate` y `read-proof` en verde. Afecta AC-PG-03/05/06 (superficie XSS) y AC-PG-25 (presupuesto del sanitizador).

## Datos destructivos, deploy y rollback

- **No hay borrado de datos de negocio** en la feature. `NNNN_content_pages.sql`/`NNNN_seed_legal_pages.sql` son aditivas. No se dropea `storefront_pages`/`page_versions` (reservadas para `home-editable`, R3).
- `down` de `NNNN_content_pages.sql` dropea las tablas nuevas (destructivo): documentar dump + OK del dev; no correr en prod sin respaldo. `down` de `NNNN_seed_legal_pages.sql` borra solo si no hay versiones y el contenido es el placeholder; si no, aborta con mensaje.
- Migraciones como paso de deploy separado; si fallan, el servicio anterior sigue sirviendo. No se acoplan al boot (`scripts/dbmate.mjs:3-13`).
- Producción: antes de go-live, confirmar que existe dump diario (retención 7–14 días) según la constitución; si no existe, es bloqueante de go-live (no de esta spec).
- Grants: la migración otorga SELECT/INSERT/UPDATE a `content_pages` y SELECT/INSERT a `content_page_versions` si los roles existen; el test DB puede no tener los roles → se valida el `DO $$` estáticamente y, si están, por `information_schema`.

## Decisiones abiertas resueltas / alternativas descartadas

| Tema | Recomendación (esta spec) | Alternativa descartada y por qué |
|---|---|---|
| Ruta pública | `/{slug}` (D1) | `/pagina/[slug]`: no necesita reservados, pero los stakeholders pidieron `terminos`/`privacidad` en la raíz |
| Tablas | Nuevas `content_*` (D2) | Reusar `storefront_pages`/`page_versions`: reservadas para `home-editable` (R3), `content jsonb` sin HTML/puntero; migrar datos en prod es destructivo |
| `<style>` | Prohibido; inline allowlist (D8) | Scopear `<style>`: requiere parser/prefixing; un selector global rompe el sitio o filtra |
| Descripción de producto | `description_html` + `description` plano (D12) | Convertir `description` a HTML: rompe listing/home/SEO y el card DTO (5 lectores) |
| Sanitizador | `sanitize-html` server-only (D7); dueño `paginas-html` | `isomorphic-dompurify`/jsdom: peso y parsing; escribir uno propio: inaceptable; duplicar sanitizer en `home-editable`: descartado (R1) |
| Preview | Ruta server + borrador guardado + `sandbox=""` (D11) | `srcDoc` con el formulario: sin CSS real del sitio; pasar HTML por query: expone borradores y límites de URL |
| Footer legal | Helper `getPublishedLegalLinks()` + consumo por el footer de `home-editable` (D16) | Wrapper `SiteFooter` propio (duplica el footer de `home-editable`); cliente fetch a un API: nuevo contrato público + hydration gap; leer DB en `store-footer.tsx`: diff prohibido por sellos |
| Correo | Helper + enmienda a `plantillas-correo` (D17) | Editar `emails/**` desde esta feature: acopla dos features y duplica la lectura |
| Migraciones | `NNNN_<nombre>`, siguiente libre al mergear (D15) | Fijar `0023`/`0024`: colisión con el orden real de merge y con la spec de plantillas ya en main |
| Restaurar | Copia al borrador (D5) | Publicar directo: revierte sin preview; el pedido exige preview antes de publicar |
| Slug publicado | Inmutable (D14) | Cambiar slug publicado: rompe URLs sin tabla de redirects (fuera de alcance) |
| Delete | Despublicar; sin hard delete (D20) | Borrado con cascade: datos destructivos y auditoría histórica |
| CSP | Deuda declarada (abajo) | CSP global con `unsafe-inline`: anula la protección; con nonces: proyecto aparte |

### 🛑 El pedido tal cual deja deuda (declarada, no silenciosa)

- **Falta / se saltea:** CSP global con nonces (audit D-3). **Costo:** si el sanitizador falla, no hay segunda barrera; el sitio queda con XSS almacenado posible. **Para cerrarlo:** spec de CSP (nonce por request, `strict-dynamic`, report-only → enforce) + tests. **Recomendación:** aceptar como deuda explícita con dueño (seguridad) y mitigar con sanitización doble + sink único + corpus XSS; la preview lleva `frame-ancestors 'self'`.
- **Falta / se saltea:** E2E/browser (no hay Playwright). **Costo:** "iframe no ejecuta script" y "404 HTTP real" solo se verifican por función/assert estático/manual. **Para cerrarlo:** infra E2E mínima. **Recomendación:** deuda de infra; asserts estáticos + checklist manual en verify.
- **Falta / se saltea:** subida Cloudinary fuera de CI (servicio externo) y env de prod no verificado. **Costo:** el upload puede dar 503 en prod si falta env; no se prueba el límite real en CI. **Para cerrarlo:** verificar `CLOUDINARY_*` en Dokploy y checklist manual. **Recomendación:** fallback URL https siempre disponible; preflight de env antes de go-live.
- **Falta / se saltea:** tests de render de footer/PDP/nav (no hay RTL). **Costo:** un cambio de wiring puede romper el render sin test. **Para cerrarlo:** RTL o E2E. **Recomendación:** tests puros + asserts estáticos ahora; el render del footer es deuda de `home-editable` y el del PDP de esta spec.
- **Falta / se saltea:** enmiendas/re-sellado de specs selladas. **Costo:** apply violaría sellos. **Para cerrarlo:** las 9 specs listadas se enmendaron/re-sellaron en la reconciliación 2026-12-14; las restantes fuera de la lista quedan pendientes de su propio ciclo.
- **Falta / se saltea:** `storefront_pages`/`page_versions` reservadas para `home-editable`, sin consumidor en `paginas-html`. **Costo:** dos modelos de páginas conviven a propósito. **Para cerrarlo:** lo define `home-editable`; `paginas-html` no las toca ni migra (R3). Se anota en `SCHEMA-NOTES.md`.

## Fuera de alcance y deuda declarada

- CSP global (arriba), E2E, RTL, sitemap, OG image, borrado/archivado, versionado de descripción de producto, transformación de imágenes, upload de portada, multi-idioma. `storefront_pages`/`page_versions` quedan reservadas para `home-editable` (no las toca esta spec).

## Criterios de aceptación (medibles)

> Verificación: unit/integración en `test:paginas` (BD `playnex_specpag_test`), asserts estáticos, y los gates del recibo. Cada AC nombra el borde.

- **AC-PG-01 (authz):** sin sesión, cada action nueva devuelve `UNAUTHENTICATED` (401); con rol no-admin, `FORBIDDEN` (403); el layout admin redirige; la preview `/admin-preview/[id]` responde 404 a no-admin. Test con deps fake y con sesión real.
- **AC-PG-02 (create):** admin crea borrador con título/slug válidos → `version=1`, `status=draft`, `published_version_id=NULL`, audit `content.page.create`; slug duplicado exacto → `PAGE_SLUG_TAKEN` (409); reservado → `PAGE_SLUG_RESERVED` (422); slug inválido/largo >80/mayúsculas/acentos → `VALIDATION_FAILED` con `fields.slug` (el servidor no normaliza).
- **AC-PG-03 (save sanitiza):** guardar cualquiera de los sentinels de la sección del sanitizador deja en DB una salida sin `<script`, `on*=`, `javascript:`, `<iframe`, `<object`, `<embed`, `<svg`, `<style`, `<form`, `data:` peligroso; `<style>` desaparece; los `style=""` peligrosos (`position:fixed`, `url(javascript:)`, `!important`) se descartan; `h1` → `h2`; `img` sin `alt` → `alt=""`; `a target=_blank` → `rel="noopener noreferrer"`.
- **AC-PG-04 (límites):** HTML de página de exactamente 131.072 bytes se guarda; 131.073 → `CONTENT_HTML_TOO_LARGE` (422) y **no** hay escritura (la fila/versión queda igual); descripción de producto: 20.480 pasa, 20.481 → 422; título 200/201; slug 80/81.
- **AC-PG-05 (save idempotente):** `sanitize(sanitize(x)) === sanitize(x)` para el corpus; guardar dos veces el mismo HTML produce el mismo `html` canónico; el hash de auditoría es estable.
- **AC-PG-06 (render seguro):** una fila insertada por SQL con `<script>alert(1)</script>`/`onerror`/`svg` se sirve en `/{slug}` y en la preview **sin** el sentinel; el único `dangerouslySetInnerHTML` de `src/` es `SanitizedHtml` (test estático); el PDP hace lo mismo con `description_html` envenenado.
- **AC-PG-07 (publicar/despublicar):** publicar un borrador con título/HTML no vacíos crea un snapshot con la `version` actual (publish **no** incrementa `version`), actualiza `published_version_id`, `status=published` y la ruta pública lo sirve; publicar sin cambios (`version == published_version.version`) es **no-op idempotente** (devuelve el estado actual, sin snapshot ni audit nuevo; no es 409); despublicar una página que no está publicada → `PAGE_NOT_PUBLISHED` (409) sin escritura; publicar con título vacío o HTML vacío → `VALIDATION_FAILED` (422). El no-op se resuelve en el caso de uso antes de `runAdminMutation` vía `runAdminRead` (mantiene verificación de permisos/rate limit 1:1), sin modificar `admin-mutation.ts` (enmienda 2026-12-14).
- **AC-PG-08 (editar publicado):** guardar un borrador de una página publicada sube `version`, **no** cambia el snapshot ni lo público; el listado muestra "Cambios sin publicar"; el siguiente publish crea el snapshot nuevo.
- **AC-PG-09 (concurrencia → 409):** dos `Promise.all` de save/unpublish/restore (y de publish que parte de un cambio pendiente) con el mismo `expectedVersion` → exactamente 1 éxito y 1 `PAGE_CONFLICT`; el estado final es el del ganador; no hay doble snapshot ni doble audit; repetir con N=4. En publish, la repetición **secuencial** sin cambios es no-op (AC-PG-07); dos publish concurrentes desde un cambio pendiente producen 1 snapshot/1 audit y la perdedora `PAGE_CONFLICT` (nunca doble snapshot/audit).
- **AC-PG-10 (historial append-only):** `UPDATE`/`DELETE` sobre `content_page_versions` falla por trigger; el historial lista 20/página; restaurar vN copia al borrador, sube `version`, audita `content.page.restore`, no cambia lo público; publicar después de restaurar registra `restored_from_version`.
- **AC-PG-11 (público 404):** `/{slug}` devuelve 404 para borrador, despublicada, inexistente, slug reservado y slug inválido; devuelve 200 solo para publicada; el HTML 200 no contiene HTML de borrador más nuevo; `not-found.tsx` existe.
- **AC-PG-12 (slug inmutable):** cambiar el slug de una página publicada vía save → `PAGE_SLUG_IMMUTABLE` (409) sin escritura; en borrador se permite (validando regex/reservados/único).
- **AC-PG-13 (links legales):** con `terminos` publicada y `privacidad` borrador, `getPublishedLegalLinks()` devuelve solo Términos y el footer de `home-editable` (consumidor) muestra solo Términos; con ambas borradores el helper devuelve `[]` y no hay grupo Legal ni links `#`; los links legales salen de páginas publicadas vía el footer de `home-editable`; no publicada = oculto; el helper devuelve el mismo DTO que consume el correo (contract test). `paginas-html` no crea `SiteFooter` ni toca las 11 páginas/layouts.
- **AC-PG-14 (seeds):** tras migrar `NNNN_seed_legal_pages.sql`, `terminos` y `privacidad` existen en draft, sin versiones, con el placeholder; el helper devuelve `[]` (el footer de `home-editable` no las muestra); publicar una la muestra vía helper; con ambas publicadas devuelve ambas; el `down` de `NNNN_seed_legal_pages.sql` borra solo seeds intactos y aborta si hay versiones/contenido editado.
- **AC-PG-15 (contrato descripción):** guardar `descriptionHtml` con `<b>Hola</b>` deja `description_html` sanitizado y `description="Hola"`; el PDP con `descriptionHtml` renderiza el HTML sanitizado; sin `descriptionHtml` cae al `<p>{description}</p>`; el card del listing mantiene exactamente las mismas keys (sin `descriptionHtml`); Vemper sigue escribiendo solo `description`.
- **AC-PG-16 (imágenes):** el sign devuelve `allowed_formats`/`max_file_size` firmados y **no** el secret; sin env → `IMAGE_UPLOAD_NOT_CONFIGURED` (503); no-admin → 403; el HTML con `img src="data:..."`/`http://...`/`javascript:` se rechaza/descarta; `https` se conserva; el servidor no descarga la URL.
- **AC-PG-17 (mass assignment):** body con `status`, `version`, `publishedVersionId`, `createdBy`, `updatedBy`, `description` (producto) o campo desconocido → `VALIDATION_FAILED` (422); el cliente no puede fijar `status` ni versión.
- **AC-PG-18 (auditoría):** cada mutación efectiva deja exactamente un `audit_log` con `action`, `entity_type='content_page'`, `entity_id`, actor, IP; `before/after` no contiene el HTML (solo `htmlSha256`/`htmlBytes` o metadata); la TX hace rollback si el audit falla (test con audit forzado a fallar). El publish no-op (AC-PG-07) no inserta `audit_log`; la verificación de permisos ocurre antes del no-op mediante `runAdminRead` y `admin-mutation.ts` no se modifica (enmienda 2026-12-14).
- **AC-PG-19 (preview):** la ruta de preview requiere admin (404 no-admin); `sandbox=""` y sin `allow-*` en el iframe (assert estático); el borrador guardado se ve con `cms-content`; `?version=N` sirve un snapshot de la misma página y 404 si es ajeno/inexistente; headers `no-store`/`noindex`/`frame-ancestors 'self'` (assert del proxy + test).
- **AC-PG-20 (rate limit):** la mutación 31 en 60 s del mismo actor → `RATE_LIMITED` (429) con `retryAfterSec`; el sign también.
- **AC-PG-21 (migración):** las migraciones `*_content_pages.sql`/`*_seed_legal_pages.sql` (siguiente libre al mergear) aplican y revierten en BD limpia; `db/schema.sql` regenerado y **idéntico** a `.cursor/skills/database/schema/schema.sql` (test/guardia); `db/SCHEMA-NOTES.md` actualizado; `test:migrations`/`test:pg`/`test:pg-grants` verdes; `tests/acceso/google-migration-0021.test.ts` **calcula** la última migración dinámicamente (no asume número fijo); grants append-only correctos.
- **AC-PG-22 (slugs reservados):** `isReservedSlug` rechaza cada slug de la lista (test paramétrico); un test recorre `src/app/**/page.tsx` y `public/` y falla si una ruta de primer nivel no está reservada; un slug reservado no se sirve ni se puede crear.
- **AC-PG-23 (nav):** `/admin/paginas` existe en `NAV_ITEMS` con icono del set y estado activo; assert estático.
- **AC-PG-24 (errores):** los códigos nuevos tienen status/título; las actions devuelven `{ok:false,error:{code,correlationId,fields?}}`; 409/422 inline; 5xx con correlationId visible en el admin.
- **AC-PG-25 (perf):** PERF-PG-01..07 medidos/documentados; el contador de queries del público ≤3 cold/0 warm y el de listas ≤2; el sanitizador 128 KiB ≤100 ms p95.

## Referencias cargadas

- `.cursor/rules/constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `sdd-pipeline.mdc`, `explore-first.mdc`, `engram.mdc`, `codegraph.mdc`, `project.mdc` (siempre activas / leídas completas las dos que exige `sdd.readproof.json`).
- `.cursor/skills/nextjs-reference/SKILL.md` + `references/rol-por-archivo.md` (frontera server/client, DAL, server-only); se citan `references/cache-render.md` y `references/deploy-runtime.md` como lectura de apply.
- `.cursor/skills/database/SKILL.md` (migraciones aditivas, expand-contract, grants, `test:pg`); `.cursor/skills/database/runtime/topology.md` (p95 ≤ 500 ms; volúmenes vacíos → no se inventan).
- `.cursor/skills/error-contract/SKILL.md` (code estable, RFC 9457 / Server Action shape, 409/422/401/403/429/503).
- `.cursor/skills/frontend-reference/SKILL.md` + `references/security.md` (XSS, CSP, uploads, mass assignment) + `references/design-language.md` (conformidad elevada, tokens, sin literales).
- `.cursor/skills/backend-reference/SKILL.md` + `references/security.md` (authz, TOCTOU, uploads, rate limit, logging).
- `.cursor/skills/test-infra/SKILL.md` (solo Docker local, BD efímera, nunca QA/prod).
- `.cursor/skills/anti-slop`, `mutation-testing`, `code-comments` (indexados; no requeridos para esta fase).

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Aprobado por dev: 2026-12-14 sha256:93c554c62235
