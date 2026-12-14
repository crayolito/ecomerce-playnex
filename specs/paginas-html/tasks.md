# Tasks — Páginas HTML administrables + editor compartido de descripción

> Feature: `paginas-html` · Fecha: 2026-12-14 · Worktree: `/root/proyectos/playnex-design-paginas` · Rama: `spec/paginas-html-design` · Base: `origin/main` @ `ecc4970d` (diseño original sobre `ef26dae`; apply sobre `ecc4970d`).
> Insumos: `specs/paginas-html/spec.md` (sello original `5073c3166a38`; resellado con `## Enmienda 2026-12-14` = `sha256:1538a5450648` y `## Enmienda 2` = sello vigente al aplicar) + `specs/paginas-html/explore.md` + `specs/paginas-html/design.md`.
> **Esta sesión no implementa**: solo define tareas; el apply corre en contexto fresco y sigue `design.md` + esta lista.
> Presupuesto de revisión: **<400 líneas por unidad/PR**; si al implementar una unidad supera 400, se parte en dos dentro del mismo grupo antes del commit (sin dejar el sistema a medias). **No** se usa `SDD_SIZE_EXCEPTION`.
> Numeración de migraciones: siguiente libre al mergear (hoy `0025_content_pages.sql` / `0026_seed_legal_pages.sql`; confirmar contra `origin/main` y renumerar si hace falta; los tests las buscan por patrón, no por número).
> No sella `tasks.md`; cierre en `## Aprobado por dev: PENDIENTE`.

---

## 0. Resumen de grupos / PRs encadenados

| Grupo / PR | Unidades | Tema | ACs principales | Líneas est. |
|---|---|---|---|---|
| G1 / PR1 | U-01..U-05 | Dependencias, constantes, errores, sanitizador, plain-text, sink, firmador | AC-03,04,05,06,15,16,22,24 | 1.410 |
| G2 / PR2 | U-06..U-08 | Migraciones (schema/seed), dump canónico/espejo, guard dinámico | AC-04,14,21 | 720 |
| G3 / PR3 | U-09..U-11 | DAL pública cacheada, helper legal, preview loader fail-closed | AC-06,11,13,19,25 | 820 |
| G4 / PR4 | U-12m + U-12..U-14 | Mutación del sanitizador (Enmienda 2) + schemas admin, repos/DTOs, comandos create/save/publish/unpublish/restore/concurrencia | AC-01,02,03,04,05,07,08,09,10,12,17,18 | 1.110 + U-12m |
| G5 / PR5 | U-15..U-18 | Actions + caché, listado/nav, HtmlEditor, editor/historial/preview + proxy headers | AC-01,07,09,10,16,17,19,20,23,24 | 1.440 |
| G6 / PR6 | U-19..U-21 | Ruta pública + metadata + 404 + `.cms-content` móvil, PDP, descripción producto admin | AC-05,06,11,15,17,18,22,25 | 1.060 |
| G7 / PR7 | U-22..U-24 | Suite integración/concurrencia, fail-closed/perf/estáticos, cierre y gates | AC-01..25 + cierre | 980 |

Cada grupo se encadena desde el anterior; ningún PR deja tests rojos. Las líneas son estimación de diff (código + tests); las unidades marcadas ~380–390 se parten si el diff real supera 400.

---

## 1. Trazabilidad AC → tareas

| AC | Unidades | Verificación principal |
|---|---|---|
| AC-PG-01 authz | U-12, U-15, U-16, U-18, U-22 | `authz-matrix` + tests de actions con deps fake/real + preview 404 |
| AC-PG-02 create | U-12, U-13, U-22 | test PG create/slug duplicado/reservado/inválido + audit create |
| AC-PG-03 save sanitiza | U-02, U-03, U-13, U-17, U-22 | corpus persistido sin sentinels en `content_pages`/`content_page_versions` |
| AC-PG-04 límites | U-02, U-03, U-06, U-12, U-13, U-22 | bordes 131.072/131.073, 20.480/20.481, título/slug; sin escritura |
| AC-PG-05 idempotencia | U-02, U-03, U-09, U-13, U-14, U-19, U-22 | `sanitize(sanitize(x))===sanitize(x)` + save doble mismo hash/HTML |
| AC-PG-06 render seguro | U-04, U-11, U-19, U-20, U-23 | fila SQL envenenada → render sin sentinels; único sink estático |
| AC-PG-07 publish/unpublish | U-14, U-15, U-22 | snapshot versión actual, 404/200 público, no-op sin snapshot/audit, vacío 422, unpublish |
| AC-PG-08 editar publicada | U-13, U-14, U-22 | save sube versión/no cambia snapshot; estado "Cambios sin publicar" |
| AC-PG-09 concurrencia | U-13, U-14, U-18, U-22 | `Promise.all` N=2/N=4 → 1 ok/N-1 `PAGE_CONFLICT`, 1 audit, estado ganador |
| AC-PG-10 historial/restore | U-14, U-18, U-22 | trigger bloquea UPDATE/DELETE; restore copia al borrador; `restored_from_version` |
| AC-PG-11 público 404 | U-09, U-11, U-13, U-14, U-19, U-23 | borrador/despublicada/inexistente/reservado/inválido → 404; 200 solo publicada |
| AC-PG-12 slug inmutable | U-13, U-22 | save con slug distinto en publicada/con historial → `PAGE_SLUG_IMMUTABLE` |
| AC-PG-13 legal links | U-10, U-23 | 0/1/2 publicadas, DTO exacto sin `#`, fallo → `[]` + log |
| AC-PG-14 seeds | U-07, U-10, U-23 | seeds draft/placeholder/sin versiones; helper `[]`; publicar; down guardado |
| AC-PG-15 descripción producto | U-04, U-17, U-20, U-21, U-23 | `<b>Hola</b>` → `description_html` + `description="Hola"`; PDP fallback; keys listing |
| AC-PG-16 imágenes | U-02, U-05, U-17, U-23 | firma params/secret nunca al cliente; sin env 503; http/data/javascript rechazados |
| AC-PG-17 mass assignment | U-12, U-13, U-15, U-21, U-22 | strict rechaza `status/version/publishedVersionId/createdBy/updatedBy/description` y extras |
| AC-PG-18 auditoría | U-12, U-13, U-14, U-15, U-21, U-22 | 1 audit/action, before/after solo metadata/hash/bytes, rollback si audit falla |
| AC-PG-19 preview | U-11, U-18, U-23 | admin 404 no-admin, `?version=N` misma página/ajeno 404, sandbox="" sin allow-*, headers |
| AC-PG-20 rate limit | U-05, U-15, U-22 | 31ª mutación/sign en 60 s → `RATE_LIMITED` 429 + `retryAfterSec` |
| AC-PG-21 migración | U-06, U-07, U-08, U-24 | apply/down en BD limpia, dump canónico/espejo, grants, guard dinámico |
| AC-PG-22 slugs reservados | U-01, U-19, U-23 | paramétrico por slug + recorrido de `src/app/**/page.tsx` y `public/` |
| AC-PG-23 nav | U-16 | `NAV_ITEMS` `/admin/paginas` + `AdminPagesIcon` SVG sin emoji |
| AC-PG-24 errores | U-01, U-15, U-16, U-18, U-24 | status/título de 10 códigos; forma `ActionErrorShape`; 409/422 inline; 5xx con correlationId |
| AC-PG-25 perf | U-03, U-09, U-10, U-16, U-19, U-23, U-24 | contadores queries (público ≤3 cold/0 warm, legal ≤1/0, listas 2, preview 1); sanitize 128 KiB ≤100 ms p95 |

---

## 2. Unidades de trabajo

### G1 — Fundaciones compartidas

#### U-01 — Dependencias, constantes, códigos y tags
- **Depende de:** —. **Est.:** ~180.
- **Archivos:** `package.json`, `package-lock.json` (agregar `sanitize-html` fijado + `@types/sanitize-html` dev; script `test:paginas` se agrega en U-22), `src/lib/html/constants.ts` (nuevo), `src/lib/errors/codes.ts`, `src/lib/cache/content-tags.ts` (nuevo), `tests/paginas/constants-codes.test.ts`.
- **Construye:** límites (`PAGE_HTML_MAX_BYTES=131072`, `PRODUCT_DESCRIPTION_HTML_MAX_BYTES=20480`, `PAGE_TITLE_MAX_LENGTH=200`, `PAGE_SLUG_MAX_LENGTH=80`, `MAX_STYLE_LENGTH=1000`), `SLUG_RE`, `RESERVED_SLUGS` (lista D14 + `home`), `isReservedSlug`, `LEGAL_PAGE_SLUGS`, `LEGAL_LINK_LABELS`, constantes Cloudinary (`CLOUDINARY_IMAGE_MAX_BYTES=5242880`, `CLOUDINARY_CONTENT_FORMATS="jpg,jpeg,png,webp,avif"`, `CLOUDINARY_HOME_FORMATS="jpg,jpeg,png,webp"`); `CONTENT_PAGES_TAG`, `contentPageTag`, `CONTENT_CACHE_TTL_SECONDS=300`; los 10 códigos D19 en constantes + `ERROR_HTTP_STATUS` + `DEFAULT_TITLES`.
- **Tests:** parámetro por cada slug reservado; código/status/título de los 10; `contentPageTag`; que `constants.ts` y `content-tags.ts` no importan `server-only`/`next/cache` (isomorfos).
- **Hecho:** `npx tsc --noEmit`; no cambia comportamiento existente.

#### U-02 — Sanitizador server-only: allowlist base, URLs, imágenes, anclas, botones
- **Depende de:** U-01. **Est.:** ~380.
- **Archivos:** `src/lib/html/sanitize.ts` (nuevo, `import "server-only"`), `tests/paginas/sanitize-core.test.ts`.
- **Construye:** `SanitizeResult`, `sanitizeContentHtml(raw, { maxBytes })`, `sanitizePageHtml`, `sanitizeProductDescriptionHtml`; verificar API de la versión instalada de `sanitize-html` (opciones `allowedTags`, `allowedAttributes`, `allowedSchemes`, `allowedSchemesByTag`, `allowProtocolRelative`, `nonTextTags`, `transformTags`, `exclusiveFilter`, `allowComments`) contra sus tipos antes de codear. Tags/atributos de D9; `nonTextTags` de design §2.1; `h1→h2`; `button type="button"` forzado; `a href` allowlist `https/mailto/tel/#//` (rechaza `http/javascript/data/vbscript/blob/file`, `//`, backslash, control); `a target=_blank` → `rel="noopener noreferrer"` (verificar orden transform vs allowedAttributes; si hace falta reinyectar rel); `img src` solo https `/`, `alt=""` default, `loading="lazy"`, `decoding="async"`, eliminar img inválida; `id` regex `^sec-[a-z0-9-]{1,64}$`; atributos de tabla/ol; sin comentarios/doctype; límite bytes en entrada y salida exacto 131.072/131.073 y 20.480/20.481 → `{ok:false, code:"CONTENT_HTML_TOO_LARGE"}`; `bytes` y `sha256` de salida.
- **Tests:** corpus core (script/onerror/svg/iframe/object/embed/style/form/math/noscript/template/data), URL allow/reject con mayúsculas/espacios/entidades, `_blank` rel, img a11y/invalid, h1, button, id, límites exactos, hash/bytes; excepciones no devuelven original.
- **Hecho:** `sanitize-content-core` verde; sin `any`/casts.

#### U-03 — Sanitizador: `style` allowlist, corpus XSS completo, idempotencia y perf
- **Depende de:** U-02. **Est.:** ~360.
- **Archivos:** `src/lib/html/sanitize.ts` (extensión), `tests/paginas/sanitize-styles.test.ts`, `tests/paginas/sanitize-corpus.test.ts`, `tests/paginas/sanitize-perf.test.ts`.
- **Construye:** parser/filtro de `style` de design §2.1: límite 1.000 crudo → descartar; allowlist de propiedades exactas; regex por propiedad; valores prohibidos (`position`, `z-index`, `float`, `transform`, `filter`, `clip-path`, `background-image`, `content`, `behavior`, `expression`, `-moz-binding`, `url(`, `@import`, `!important`, `javascript:`, `var(`, backslash, comillas); normalización determinística para idempotencia; `style` vacío se elimina. Implementar con `allowedStyles`/`transformTags` según API verificada; si `allowedStyles` no alcanza, filtro propio en `transformTags` como dice D7.
- **Tests:** cada propiedad permitida y cada valor prohibido; `style` >1000 descartado; `url(javascript:)`, `position:fixed;z-index:9999`, `!important`; corpus completo de 19 sentinels + formas de escape/anidado; propiedad de idempotencia sobre corpus y combinaciones (`sanitize(sanitize(x))===sanitize(x)`); benchmark 128 KiB p95 ≤100 ms (warmup + 20 iteraciones, reportar p95; si el entorno de CI es ruidoso, documentar medición real sin relajar el assert sin declararlo).
- **Hecho:** tests verdes; salida de estilos estable en segunda pasada.

#### U-04 — `plain-text` + `SanitizedHtml` + guard estático del sink
- **Depende de:** U-01, U-02. **Est.:** ~220.
- **Archivos:** `src/lib/html/plain-text.ts` (nuevo, server-only), `src/features/content-pages/components/sanitized-html.tsx` (nuevo neutral), `tests/paginas/plain-text.test.ts`, `tests/paginas/sanitized-html-sink.test.ts`.
- **Construye:** `htmlToPlainText(sanitizedHtml, maxChars)`: quita tags sobre HTML ya sanitizado (sin DOM; con `sanitize-html` `allowedTags: []` o extractor determinístico verificado en apply), decodifica entidades básicas/númericas, colapsa whitespace, trim, trunca a `maxChars` sin cortar pares surrogados; nunca devuelve HTML. `SanitizedHtml({ html, className })` con `<div className={className} dangerouslySetInnerHTML={{ __html: html }} />`; sin sanitizador ni `server-only`.
- **Tests:** `<b>Hola</b>` → `Hola`; entidades (`&amp;`, `&#39;`, `&nbsp;`); multilínea/whitespace; truncado 160/5000; recorrido `src/**` falla si `dangerouslySetInnerHTML` aparece en archivo distinto a `sanitized-html.tsx`; si `react-dom/server` está disponible, `renderToStaticMarkup` de `SanitizedHtml` escapa/emite el HTML recibido; si no, assert de props/archivo y se anota deuda.
- **Hecho:** test estático verde con 0 usos fuera del sink.

#### U-05 — Firmador Cloudinary compartido + action/audit de firma
- **Depende de:** U-01, U-12 (schema), U-15 (patrón action) — se puede construir el módulo y su test antes; la action se integra en U-15. **Est.:** ~300.
- **Archivos:** `src/lib/cloudinary/sign-upload.ts` (nuevo, `import "server-only"`), `src/features/admin/actions/content-image.ts` (nuevo, `"use server"`), `src/features/admin/data/content-pages-commands.ts` (función `signContentImageUpload`), `tests/paginas/sign-upload.test.ts`.
- **Construye:** contrato exacto de design §2.7.B: `readCloudinaryUploadConfig`, `signCloudinaryUpload({folderSuffix, allowedFormats, maxFileSize, transformation?, timestamp?}, env?)` → `{cloudName, apiKey, timestamp, signature, folder, allowedFormats, maxFileSize, transformation?} | null`; HMAC-SHA1 hex sobre params ordenados alfabéticamente (`allowed_formats`, `folder`, `max_file_size`, `timestamp`, `transformation?`); `folder = `${CLOUDINARY_UPLOAD_FOLDER || "playnexstore"}/${folderSuffix}``; `folderSuffix` allowlist `"content" | "home"`; nunca devuelve/loguea `apiSecret` ni string a firmar. `signCloudinaryUpload` parametrizado es el único firmador; si `signHomeImageUpload` existe queda como adaptador delgado sobre el nuevo sin cambiar comportamiento ni tests (en base `ecc4970d` no existe; `home-editable` lo adaptará en su apply). Action `signContentImageUploadAction(raw)` Zod strict `{pageId?: uuid}`, `runAdminMutation` action `content.image.sign`, entityType `content_image`, entityId `pageId ?? null`, rate limit 30/min compartido, sin invalidación; devuelve DTO de D13 sin `transformation` ni secreto; sin env → `BusinessError(IMAGE_UPLOAD_NOT_CONFIGURED)`; audit `after` solo metadata no secreta. Verificar en apply la firma de `max_file_size` contra Cloudinary (si no, preset firmado documentado).
- **Tests:** vector HMAC-SHA1 independiente con timestamp fijo; config faltante/vacía → null; folder content/home; formato content/home; transformación opcional incluida en firma y salida; JSON de respuesta no contiene secret ni string de firma; action con deps fake: 401/403/503/429/200, audit `content.image.sign` sin secret/signature; no-admin no llega a firmar.
- **Hecho:** firma determinística y verificable; cero lecturas de `CLOUDINARY_API_SECRET` fuera de este módulo.

### G2 — Persistencia y migraciones

#### U-06 — Migración de esquema + dump canónico/espejo + notas
- **Depende de:** U-01. **Est.:** ~380.
- **Archivos:** `db/migrations/NNNN_content_pages.sql` (número libre al mergear; en esta base `0025`), `.cursor/skills/database/schema/schema.sql` (regenerado), `db/schema.sql` (espejo regenerado), `db/SCHEMA-NOTES.md`, `tests/paginas/schema-content-pages.test.ts`.
- **Construye:** DDL de design §2.3/§3: `content_pages`, `content_page_versions`, triggers `set_updated_at()`/`forbid_mutation()`, FK circular `fk_content_pages_published_version` con `ON DELETE RESTRICT`, índice de historial, `products.description_html` nullable con CHECK 20.480, grants condicionales prod/qa (SELECT/INSERT/UPDATE páginas; SELECT/INSERT versiones); `down` documentado (dump + OK del dev) y sin tocar `storefront_pages`/`page_versions`.
- **Tests:** `schema-content-pages.test.ts` contra PG real (TX + ROLLBACK) o statics si no hay DSN: tablas/columnas/CHECKs (slug mayúscula/acento/largo/inválido, título, html bytes, versión, status/pointer coherencia), UNIQUE slug, UNIQUE(page_id,version), FK RESTRICT, trigger bloquea UPDATE/DELETE, grants estáticos + information_schema si roles existen, `description_html` nullable/CHECK; migrar en base limpia con `scripts/pg-test-bootstrap`/dbmate (aplicar/rollback/re-aplicar como `google-migration-0021`); **guardia de volcados:** `db/schema.sql` y `.cursor/skills/database/schema/schema.sql` idénticos byte a byte (enmienda 2026-12-14).
- **Hecho:** `test:migrations`, `test:pg`, `test:pg-grants` verdes; ambos volcados actualizados e idénticos, y `SCHEMA-NOTES.md` con reserva de `storefront_pages`/`page_versions`.

#### U-07 — Migración seed legal + down guardado
- **Depende de:** U-06. **Est.:** ~220.
- **Archivos:** `db/migrations/NNNN_seed_legal_pages.sql` (en esta base `0026`), `tests/paginas/seed-legal-pages.test.ts`.
- **Construye:** `INSERT ... ON CONFLICT (slug) DO NOTHING` de `terminos`/`privacidad` en draft con placeholder exacto de spec, defaults de versión 1/puntero NULL/actor NULL; `down` PL/pgSQL atómico que aborta `rollback_blocked: dump y OK del dev` si alguna existe con versiones/status no draft/puntero no nulo/título o html editado, y borra solo las intactas si ambas lo están o faltan.
- **Tests:** apply en base efímera: dos filas draft, sin versiones, HTML/título placeholder; helper (U-10) devuelve `[]`; `down` limpio borra; `down` con versión o contenido editado en una aborta sin borrar la otra; re-aplicar es idempotente.
- **Hecho:** seed no inventa contenido legal; rollback no destruye ediciones.

#### U-08 — Guard de migraciones dinámico
- **Depende de:** U-06, U-07. **Est.:** ~120.
- **Archivos:** `tests/paginas/migrations-dynamic.test.ts`, verificación de `tests/acceso/google-migration-0021.test.ts` (sin cambios si sigue dinámico).
- **Construye:** test que descubre las migraciones CMS por patrón (`*_content_pages.sql`, `*_seed_legal_pages.sql`) y la última migración con `readdirSync`, sin hardcodear `0021/0024/0025/0026`; verifica que el guard de 0021 revierte posteriores dinámicamente (base `ef26dae` ya lo hace: reportar en cierre si no hizo falta tocarlo). Si alguna suite deja `schema.sql` modificado, restaurar con `git show HEAD:<ruta> > <ruta>` (solo esos archivos) y reportarlo.
- **Tests:** nombres duplicados/huecos aceptados según D15; lista ordenada; `google-migration-0021.test.ts` sigue verde en `test:acceso`.
- **Hecho:** ningún test nuevo fija un número de migración.

### G3 — DAL pública, legal links y preview

#### U-09 — DAL de página publicada + lector cacheado + invalidación
- **Depende de:** U-01, U-02, U-06. **Est.:** ~320.
- **Archivos:** `src/features/content-pages/data/published-page.ts` (nuevo, server-only), `src/features/content-pages/data/cache.ts` (nuevo, server-only), `tests/paginas/published-page.test.ts`, `tests/paginas/cache-invalidation.test.ts`.
- **Construye:** `queryPublishedPageRow(db, slug)` (1 query: join `content_pages` × `content_page_versions` por `published_version_id`, `status='published'`); `loadPublishedContentPage(db, slug)` (valida `SLUG_RE`/`!isReservedSlug` sin tocar DB, sanitiza con `sanitizePageHtml`; si falla loguea `content.page.render_error` con slug/correlationId/sin HTML y devuelve `null`); `createPublishedPageReader({db, cacheImpl = unstable_cache, logger?})` que crea wrapper por slug con key `["content-page", slug]`, tags `[CONTENT_PAGES_TAG, contentPageTag(slug)]`, `revalidate: 300` y sanitiza antes de cachear; `getPublishedContentPage(slug)` server-only con pool real; `invalidateContentPageCache({slug,pageId})` con `revalidateTag(tag,{expire:0})` ×2 + `revalidatePath` /slug, /admin/paginas, /admin/paginas/:id; `safeInvalidateContentPageCache` loguea `content.cache.invalidation_error` y no lanza.
- **Tests:** fake db cuenta 1 query cold y 0 en hit con cache fake (captura key/tags/TTL); slug inválido/reservado → null sin query; sanitización de fila envenenada devuelve HTML limpio; fallo de sanitize → null + log; `invalidationPlan`/wrapper llama `revalidateTag(tag,{expire:0})` y `revalidatePath` esperados (inyección de funciones para test); error de invalidación se loguea y no propaga.
- **Hecho:** presupuesto cold ≤1 query (≤3 del público), warm 0; sin HTML en logs.

#### U-10 — Helper `getPublishedLegalLinks()` + contrato de consumo
- **Depende de:** U-01, U-06, U-07. **Est.:** ~280.
- **Archivos:** `src/features/content-pages/data/legal-links.ts` (nuevo, server-only), `tests/paginas/legal-links.test.ts`.
- **Construye:** contrato exacto de design §2.7.A: tipos `LegalPageSlug`, `PublishedLegalLink` (`slug`, `label` fijo `"Términos"|"Privacidad"`, `href` `/${slug}`); `queryPublishedLegalLinks(db)` con la query exacta `SELECT slug, title FROM content_pages WHERE slug IN ('terminos','privacidad') AND status='published' ORDER BY slug`; `loadPublishedLegalLinks({query, logger?})` con try/catch **fuera** de la cache (fallo → `[]` + log `content.legal_links.error` con correlationId, sin HTML/PII, no cachea el fallo); `createLegalLinksReader({db, cacheImpl, logger?})` con `unstable_cache` key `["content-legal-links"]`, tag `[CONTENT_PAGES_TAG]`, `revalidate: 300`; `getPublishedLegalLinks()` exportada.
- **Tests:** PG real: ambas draft → `[]`; solo terminos → `[{slug:"terminos",label:"Términos",href:"/terminos"}]`; ambas → orden slug (`privacidad`, `terminos`); keys exactas `["slug","label","href"]`, nunca `#`; query falla (fake) → `[]` + log con correlationId y sin HTML; fallo no queda cacheado (segunda llamada reintenta); con cache fake 1 miss/0 hit; `getPublishedLegalLinks` importa `server-only`; contract test de DTO para footer/correo (mismo objeto, labels fijos).
- **Hecho:** 2/1/0 publicadas cubiertos; AC-PG-13/14 sin depender de fixtures.

#### U-11 — Carga de preview fail-closed (borrador o snapshot de la misma página)
- **Depende de:** U-02, U-03, U-06. **Est.:** ~220.
- **Archivos:** `src/features/content-pages/data/public-preview.ts` (nuevo, server-only), `tests/paginas/preview-data.test.ts`.
- **Construye:** `PreviewContent { title, html, version: number | null, isSnapshot: boolean }`; `loadPreviewContent(db, { id, version? })`: valida UUID entero/positivo (si no, null); sin `version` lee `content_pages` por id; con `version` lee `content_page_versions WHERE page_id=$1 AND version=$2` (ajena/inexistente → null); 1 query; sanitiza con `sanitizePageHtml` en cada llamada (sin cache); fallo de sanitize → log `content.preview.render_error` + null. No expone sesión ni auth (la ruta la valida).
- **Tests:** PG real borrador/snapshot; snapshot de otra página → null; versión inexistente → null; fila SQL envenenada → HTML limpio o null fail-closed con log; DB fake cuenta 1 query; no usa `unstable_cache` (assert estático).
- **Hecho:** preview nunca devuelve HTML crudo.

### G4 — Admin data / comandos

#### U-12m — Mutación del sanitizador (Enmienda 2; antes de U-12 y de G6)
- **Depende de:** U-03. **Est.:** ~160.
- **Archivos:** `stryker.paginas.config.json` (nuevo), `package.json` (script `mutation:paginas`), `src/lib/html/sanitize.ts` (solo pragmas de mutantes equivalentes con justificación escrita), `tests/paginas/sanitize-mutation.test.ts` (nuevo, tests que matan supervivientes).
- **Construye:** config Stryker dedicada al sanitizador (`mutate: ["src/lib/html/sanitize*.ts"]`, `testRunner: "command"` con tests de sanitizer, `coverageAnalysis: "off"`, `thresholds.high/low/break = 100`, `reporters` con JSON a `reports/mutation/paginas.json`, `disableBail: true`). Corre `npm run mutation:paginas`; los supervivientes se matan con tests nuevos (no se relaja break); solo los equivalentes reales llevan `// Stryker disable next-line <mutador>: <porqué>` en el código.
- **Tests:** mutación 100 % (killed + equivalentes con pragma); tests nuevos verdes en la suite de sanitizer; salida real y puntaje reportados en el cierre.
- **Hecho:** score 100 con break 100; sin supervivientes; `npx tsc --noEmit`; commit(s) <400 líneas.

#### U-12 — Schemas Zod + precheck de bytes + repositorio/DTOs
- **Depende de:** U-01, U-04, U-06. **Est.:** ~350.
- **Archivos:** `src/features/admin/data/content-pages-schemas.ts` (nuevo), `src/features/admin/data/content-pages.ts` (nuevo), `tests/paginas/content-schemas.test.ts`.
- **Construye:** schemas `strictObject`: `listContentPagesSchema` (`page` 1..500 default 1), `idSchema`-like, `readContentPageHistorySchema` (`id,page`), `createContentPageSchema` (`title`, `slug`), `saveContentPageDraftSchema` (`id,title,slug?,html,expectedVersion`), `publishContentPageSchema` (`id,expectedVersion,restoredFromVersion?`), `unpublishContentPageSchema`, `restoreContentPageVersionSchema` (`id,version,expectedVersion`), `signContentImageUploadSchema` (`pageId?`). `title` trim 1..200; `slug` `SLUG_RE` max 80 sin normalizar; `assertHtmlBytesWithinLimit(raw, field, maxBytes)` para `precheck` (lanza `BusinessError(CONTENT_HTML_TOO_LARGE)` si el string crudo excede bytes). Repo `content-pages.ts`: tipos `ContentPageListItemDTO`/`ContentPageEditorDTO`/`ContentPageHistoryItemDTO` con `statusLabel` calculado, `bytes`, `publishedVersion`, `slugLocked`; `listContentPages(db,{page})` (COUNT + select sin html, 2 queries, 20/p), `readContentPage(db,{id})`, `readContentPageHistory(db,{id,page})` (COUNT + select sin html, 2 queries, 20/p), `lockPage(db,id, expectedVersion)` (`SELECT … FOR UPDATE`; no existe → `PAGE_NOT_FOUND`; versión distinta → `PAGE_CONFLICT`), `getSnapshot(db,pageId,version)`, `auditMeta(row, html)` (sha256/bytes; sin HTML), `isSlugLocked` (status published o existe snapshot).
- **Tests:** strict rechaza `status/version/publishedVersionId/createdBy/updatedBy/description` y extras; título 200/201; slug 80/81/mayúscula/acento/inválido; precheck exacto 131.072/131.073 y 20.480/20.481; DTOs labels/estado; list/history sin html y paginación 20 (PG real); `lockPage` errores; `auditMeta` sin html y hash estable.
- **Hecho:** schemas cubren todas las actions; ningún DTO de lista/history incluye `html`.

#### U-13 — Comandos create / save_draft
- **Depende de:** U-02, U-03, U-12. **Est.:** ~380.
- **Archivos:** `src/features/admin/data/content-pages-commands.ts` (nuevo), `tests/paginas/content-commands-save.test.ts`.
- **Construye:** `contentPageCommands(deps: AdminDeps)` con `createPage`, `saveDraft` (demás comandos en U-14) usando `runAdminMutation(deps, raw, spec)` con `precheck` de bytes, strict Zod, `entityType: "content_page"`, `invalidate: null` (la invalidación va en la action U-15). Create: inserta borrador `version=1`, `html=''`, `status='draft'`, `published_version_id=NULL`, actor; unique `23505` → `BusinessError(PAGE_SLUG_TAKEN)`; reservado → `PAGE_SLUG_RESERVED`; audit metadata vacío. Save: lock+compare; si cambia slug valida reservado/`PAGE_SLUG_IMMUTABLE` (publicada o con historial)/unique; sanitiza HTML dentro de TX con `sanitizePageHtml`, si falla `CONTENT_HTML_TOO_LARGE`; update `title, slug?, html, version+1, updated_by`; no toca status/pointer; outcome `before/after` con `auditMeta` (nunca HTML); data devuelve DTO de edición actualizado (sin html? puede devolver `ContentPageListItemDTO`/estado+versión; la UI conserva su html local).
- **Tests PG real (TX + ROLLBACK):** create ok/audit; slug duplicado exacto/reservado/mayúscula/acento/largo; save sanitiza sentinels (DB sin `<script/on*=/javascript:/iframe/svg/style/form/data:`); límites exactos sin escritura; idempotencia de HTML/hash; save sobre publicada sube versión sin tocar snapshot; slug inmutable en publicada y despublicada con historial; borrador renombra válido; `PAGE_CONFLICT`; `PAGE_SLUG_TAKEN`; mass assignment; audit sin HTML; rollback si audit falla; 401/403 con deps fake; rate limit 31; list/history DTOs.
- **Hecho:** create/save cumplen AC-PG-02..05, 12, 17, 18.

#### U-14 — Comandos publish / unpublish / restore + no-op + concurrencia
- **Depende de:** U-13 (enmienda 2026-12-14: sin path-debt; `admin-mutation.ts` NO se modifica). **Est.:** ~390.
- **Archivos:** `src/features/admin/data/content-pages-commands.ts` (extensión), `tests/paginas/content-commands-publish.test.ts`, `tests/paginas/content-commands-concurrency.test.ts`.
- **Construye:**
  - `publish`: **pre-chequeo antes del wrapper** con `runAdminRead` (misma authz/rol/rate limit 1:1) + Zod strict; si `status='published'` y snapshot vigente `.version === row.version` → **no-op idempotente** devuelve `{ ok: true, data: estadoActual }` sin TX ni `audit_log`. Si no es no-op, entra a `runAdminMutation`: lock+compare; si el lock detecta `status='published'` y `snapshot.version === row.version` (carrera: otro publish ganó) → `PAGE_CONFLICT` sin snapshot ni audit; valida título trim no vacío y HTML sanitizado trim no vacío → `AdminValidationError`/`BusinessError(VALIDATION_FAILED)` 422 fields; re-sanitiza HTML del borrador (defensa); valida `restoredFromVersion` (si viene, snapshot de misma página existe, si no `VALIDATION_FAILED` fields); INSERT snapshot con `version=row.version`; UPDATE `status='published', published_version_id, updated_by` sin cambiar `version`; unique `23505` → `PAGE_CONFLICT`; audit metadata con `publishedVersion=row.version`; data sin HTML.
  - `unpublish`: lock+compare; no publicada → `PAGE_NOT_PUBLISHED` sin escritura; UPDATE `status='draft', published_version_id=NULL, version+1, updated_by`; snapshots intactos; audit.
  - `restore`: lock+compare; snapshot mismo page/version; si no → `PAGE_NOT_FOUND`; re-sanitiza snapshot; UPDATE `title/html` del snapshot, `version+1`, `updated_by`; status/pointer intactos; data `restoredFromVersion`; audit `content.page.restore` sin HTML.
  - `admin-mutation.ts`: **intacto** (no se agrega `shouldAudit` ni se cambia su contrato).
- **Tests PG real:** publish snapshot versión actual y ruta pública (query directa) sirve snapshot; save draft posterior no cambia lo público; publish siguiente crea nuevo snapshot; no-op idempotente sin snapshot ni audit nuevo (devuelve estado) y conserva 401/403/rate limit; publicar vacío 422; publicar borrador con fila envenenada guarda snapshot sanitizado; unpublish 409 no publicada / ok conserva snapshots / re-publicar crea snapshot versión actual; restore copia al borrador sin cambiar lo público, no crea snapshot, version+1, snapshot ajeno 404, publish posterior con `restoredFromVersion`; slug inmutable; concurrencia N=2 y N=4 save + publish con `Promise.all` (1 ok, N-1 `PAGE_CONFLICT`, 1 audit, estado ganador, sin doble snapshot); audit forzado a fallar → rollback; mass assignment; rate limit.
- **Hecho:** AC-PG-07..10/18 con concurrencia real; no-op resuelto sin tocar `admin-mutation.ts`.

### G5 — Admin actions, UI, editor, preview y proxy

#### U-15 — Server Actions de contenido + invalidación + `authz-matrix`
- **Depende de:** U-05, U-09, U-13, U-14. **Est.:** ~320.
- **Archivos:** `src/features/admin/actions/content-pages.ts` (nuevo), `src/features/admin/actions/content-image.ts` (cerrado en U-05; ajustar si hace falta), `tests/admin/authz-matrix.test.ts`, `tests/paginas/content-actions.test.ts`.
- **Construye:** 8 actions exportadas `async` (`listContentPagesAction`, `readContentPageAction`, `readContentPageHistoryAction`, `createContentPageAction`, `saveContentPageDraftAction`, `publishContentPageAction`, `unpublishContentPageAction`, `restoreContentPageVersionAction`) + `signContentImageUploadAction`; cada una delega en `contentPageCommands(adminDeps())` / `signContentImageUpload(adminDeps(), raw)`; tras `result.ok` de mutaciones de página llama `safeInvalidateContentPageCache({ slug, pageId })` (slug/id desde `result.data`); no hace lógica de negocio ni authz propia. `authz-matrix`: agrega las 9 actions nuevas (sin quitar/relajar asserts).
- **Tests:** fake deps mockeando `revalidateTag`/`revalidatePath` (o test de `safeInvalidate...` en U-09) verifica que se invalida solo en ok y no en error; 401/403 en cada action; 409/422 propagan `fields`/`correlationId`; `authz-matrix` lista todas las actions exportadas y falla si falta una; import de `"use server"`.
- **Hecho:** matriz authz actualizada; ninguna action duplica `requireAdmin`.

#### U-16 — `/admin/paginas` listado + vista + nav/icono
- **Depende de:** U-15. **Est.:** ~350.
- **Archivos:** `src/app/(admin)/admin/paginas/page.tsx` (nuevo), `src/features/admin/components/admin-content-pages-view.tsx` (nuevo), `src/features/admin/components/admin-sidebar.tsx`, `src/features/admin/components/admin-nav-icons.tsx`, `tests/paginas/admin-pages-ui.test.ts`, `tests/admin/authz-matrix.test.ts` (si aplica).
- **Construye:** RSC `export const dynamic = "force-dynamic"`; `getSession`/rol redirect `/login` o `/`; `listContentPagesAction({page})`; render `AdminContentPagesView` con tabla responsive (Título, Slug, Estado Borrador/Publicada/Cambios sin publicar, Versión, Actualizada, Acciones Editar/Ver), empty state, paginación 20, errores con `code` + `defaultTitleForCode` + `correlationId`. Vista cliente: botón "Nueva página" (formulario título/slug + botón "Generar desde el título": translitera/recorta a 80 en cliente; el servidor no normaliza), llama `createContentPageAction` y navega a `/admin/paginas/[id]`; en ok refresca listado. `AdminSidebar`: item `Páginas` href `/admin/paginas`, `AdminPagesIcon` (SVG con `base(className)`, sin emoji).
- **Tests:** page usa getSession/rol/list action/error con correlationId; sidebar contiene nav item + icono; test estático del icono (mismo patrón que `email-templates-status.test.ts`); label de estado por combinación status/version/publicada; view usa actions y no importa server-only/data layer; foco visible/aria.
- **Hecho:** AC-PG-23; listado real con 20/p.

#### U-17 — `HtmlEditor` compartido (toolbar, bytes, imagen firmada/URL https)
- **Depende de:** U-05, U-12. **Est.:** ~380.
- **Archivos:** `src/features/admin/components/html-editor.tsx` (nuevo, client), `tests/paginas/html-editor-ui.test.ts`.
- **Construye:** `HtmlEditor` props `{ value, onChange, maxBytes?, id?, label?, disabled?, pageId? }`: `<textarea>` con label real, contador de bytes UTF-8 (`TextEncoder`) vs `maxBytes`, toolbar con botones `type="button"` (h2, p, b, i, ul, ol, a, blockquote, code/pre, table, hr, img URL https, insertar imagen) que insertan markup en la selección; "Insertar imagen": `<input type="file" accept="image/jpeg,image/png,image/webp,image/avif">`, valida tipo/tamaño cliente (`CLOUDINARY_IMAGE_MAX_BYTES`; errores `IMAGE_TYPE_NOT_ALLOWED`/`IMAGE_TOO_LARGE` como copy), llama `signContentImageUploadAction({pageId})`, sube `FormData` directo a `https://api.cloudinary.com/v1_1/<cloudName>/image/upload` con `api_key/timestamp/signature/folder/allowed_formats/max_file_size` (y `transformation` si vino), inserta `<img src="secure_url" alt="" loading="lazy" decoding="async">`; si la action devuelve 503 `IMAGE_UPLOAD_NOT_CONFIGURED`, muestra aviso y deja "Insertar URL https"; "Insertar URL https" valida `https://` y rechaza `http/data/javascript`; escape de atributos al insertar; deshabilitado durante upload. Sin librería WYSIWYG.
- **Tests:** estáticos (no `<script>`, usa action, no lee secreto, no importa server-only/data layer, textarea tiene label, toolbar btn type=button, file input accept, valida límites); helper puro de inserción (si se extrae) probado (raw string); `HtmlEditor` no sanitiza (el servidor sí) y no usa `dangerouslySetInnerHTML`; foco visible; contador de bytes.
- **Hecho:** editor reutilizable por página y drawer; sin secretos en cliente; `dangerouslySetInnerHTML` sigue solo en `SanitizedHtml`.

#### U-18 — Editor de página, historial, preview iframe, ruta preview y headers del proxy
- **Depende de:** U-11, U-15, U-16, U-17. **Est.:** ~390.
- **Archivos:** `src/app/(admin)/admin/paginas/[id]/page.tsx` (nuevo), `src/features/admin/components/admin-content-page-editor.tsx` (nuevo), `admin-content-page-history.tsx` (nuevo), `admin-content-page-preview.tsx` (nuevo), `src/app/(preview)/admin-preview/[id]/page.tsx` (nuevo), `src/proxy.ts`, `tests/storefront/headers.test.ts`, `tests/paginas/preview-page.test.ts`, `tests/paginas/admin-editor-ui.test.ts`.
- **Construye:**
  - Página admin `[id]`: `force-dynamic`, sesión/rol, `readContentPageAction` + `readContentPageHistoryAction`; si `PAGE_NOT_FOUND`/error de lectura → `notFound()`/alerta; monta editor cliente.
  - `AdminContentPageEditor`: título, slug (disabled si `slugLocked`), badge de estado, `HtmlEditor` con `maxBytes=PAGE_HTML_MAX_BYTES`, byte counter, botones Guardar borrador / Vista previa / Publicar / Despublicar / Historial. Dirty tracking; Guardar envía `expectedVersion`; 409 → banner "La página cambió en otra sesión" + botón Recargar (relee por action y resetea form, no pisa); 422 → errores inline `fields`+code; 5xx → correlationId visible. Vista previa: si dirty guarda primero; si falla (409/422) no abre/cambia iframe; ok → iframe con versión nueva. Publicar: si dirty guarda primero y publica con versión resultante; si no dirty publica con version actual; no-op muestra "Sin cambios para publicar"; conserva/limpia `restoredFromVersion` según restore/save. Despublicar con confirmación. Historial embebido o panel (componente `AdminContentPageHistory`): lista 20/p sin HTML, Ver → iframe `?version=N` sin guardar borrador, Restaurar con confirmación → action, ok relee página+historial y setea `restoredFromVersion`; errores inline.
  - `AdminContentPagePreview`: `<iframe sandbox="" title="Vista previa" referrerPolicy="no-referrer" src={previewUrl} className="h-[70vh] w-full ..." />`; sin `srcDoc`, sin `allow-*`.
  - Ruta preview `(preview)/admin-preview/[id]/page.tsx`: `force-dynamic`; `getSession()`; si no admin loguea evento (`authn_missing`/`authz_denied` con `sanitizeIp`) y `notFound()`; valida id/version; `loadPreviewContent`; si null `notFound()`; render banda "Vista previa — no publicada" + `<article className="cms-content"><h1>{title}</h1><SanitizedHtml html={clean} /></article>`; sin chrome propio; fallo DB/sanitize → log/404 fail-closed.
  - `proxy.ts`: `isPreviewPath`; en preview setea `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`, `Content-Security-Policy: frame-ancestors 'self'`; devuelve antes de la lógica no-store; matcher agrega `"/admin-preview/:path*"`.
  - `tests/storefront/headers.test.ts`: actualizar matcher literal + test de los 4 headers en preview (HTML y RSC) + control negativo `/admin` y `/admin-previewx` sin headers + `isNoStorePath` intacto.
- **Tests:** estáticos de iframe (`sandbox=""`, sin `allow-`, sin `srcDoc`), editor usa actions/expectedVersion/banner 409, preview route chequea `getSession`/rol/`notFound`/`dynamic`, proxy headers exactos, matcher literal actualizado, preview page render (`renderToStaticMarkup` si se puede o asserts).
- **Hecho:** AC-PG-01/10/19; headers de preview verificados por test real de `proxy`.

### G6 — Ruta pública, PDP y descripción de producto

#### U-19 — Ruta pública `/{slug}`, metadata, 404 y `.cms-content` móvil
- **Depende de:** U-09, U-14. **Est.:** ~380.
- **Archivos:** `src/app/(shop)/[slug]/page.tsx` (nuevo), `src/app/(shop)/[slug]/not-found.tsx` (nuevo), `src/app/globals.css`, `tests/paginas/public-page.test.ts`.
- **Construye:** `page.tsx`: `export const dynamic = "force-dynamic"`; `params` async; valida `SLUG_RE`/`!isReservedSlug` (inválido/reservado → `notFound()` sin query); `getPublishedContentPage(slug)` → null `notFound()`; `<main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12"><article className="cms-content"><h1>{title}</h1><SanitizedHtml html={html} /></article></main>`; sin `StoreHeader`/`StoreFooter` propios (chrome del layout de `home-editable`). `generateMetadata`: title `${title} | PlayNexStore`, description `htmlToPlainText(html,160)` si no vacío, `alternates.canonical: /${slug}`, `robots:{index:true,follow:true}`, sin OG image; null → `robots noindex` sin filtrar título de borrador. `not-found.tsx`: 404 branded con link a `/` usando tokens. `globals.css`: bloque `.cms-content` de design §2.5 (tipografía h2–h6, p, listas, tabla responsive con scroll interno, blockquote, code/pre, img max-width, figure, hr, a, button; `overflow-wrap:anywhere`; solo `var(--color-*)`/`var(--elevation-*)`, cero hex/rgba nuevos; foco visible).
- **Tests:** estáticos (dynamic, notFound, SanitizedHtml, no instancia StoreHeader/Footer, generateMetadata, no dangerouslySetInnerHTML); CSS: grep de hex/rgba en bloque `.cms-content` = 0, contiene `max-width:100%`, `overflow-wrap`, `table`/`img`, tokens; PG real/injection: `getPublishedContentPage` solo devuelve publicada, borrador/despublicada/inexistente → null; slug reservado no consulta; `htmlToPlainText` 160; render de `SanitizedHtml` sin sentinels (con U-23).
- **Hecho:** AC-PG-05/11/22 y móvil cubierto por CSS/estáticos.

#### U-20 — PDP: sanitización y render de `descriptionHtml`
- **Depende de:** U-02, U-03, U-04, U-06. **Est.:** ~300.
- **Archivos:** `src/features/product-detail/lib/product-queries.ts`, `src/features/product-detail/data.ts`, `src/features/product-detail/components/product-info.tsx`, `data/product-detail.types.ts`, `tests/paginas/product-description-render.test.ts`.
- **Construye:** `ProductShell.descriptionHtml: string | null`; `queryProductShell` SELECT `p.description_html` y mapea; `loadProductDetail` sanitiza `descriptionHtml` con `sanitizeProductDescriptionHtml` (límite 20.480), fallo → log `product.description_html.render_error` (sin HTML) + `null`, vacío → `null`; arma `Product.descriptionHtml`; `data/product-detail.types.ts` agrega `descriptionHtml?: string | null`; `ProductInfo`: en tab Descripción, si `product.descriptionHtml` → `<div className="cms-content cms-content-compact"><SanitizedHtml html={product.descriptionHtml} /></div>` (o contenedor con clase), si no `<p>{product.description}</p>` actual; otras pestañas sin cambios.
- **Tests:** PG real: producto con `description_html` envenenado → `loadProductDetail` devuelve HTML sin sentinels/fallback; sin `description_html` → null y `<p>`; `queryProductShell` selecciona columna; estáticos `ProductInfo` importa `SanitizedHtml`, no `dangerouslySetInnerHTML`; render (si `renderToStaticMarkup` disponible) verifica `<b>Hola</b>` presente.
- **Hecho:** AC-PG-06/15; PDP resiste fila envenenada.

#### U-21 — Descripción de producto en admin: schemas, ops, drawer y auditoría sin HTML
- **Depende de:** U-02, U-03, U-04, U-12, U-17. **Est.:** ~380.
- **Archivos:** `src/features/admin/data/catalog-schemas.ts`, `src/features/admin/data/catalog-admin-ops.ts`, `src/features/admin/components/admin-product-drawer.tsx`, `tests/paginas/product-description-admin.test.ts`, revisar `tests/catalogo/admin-catalog.test.ts` / `tests/admin/catalog-products-list.test.ts`.
- **Construye:** `productCreateSchema`/`productUpdateSchema`: reemplazan `description` por `descriptionHtml: z.string().nullable().optional()` (strict rechaza `description`); precheck bytes 20.480 → `CONTENT_HTML_TOO_LARGE` antes de Zod/TX (en `catalog-admin-commands.ts` precheck o wrapper; `assertHtmlBytesWithinLimit` reutilizado). `createProduct`/`updateProduct`: sanitizan `descriptionHtml` con `sanitizeProductDescriptionHtml`; guardan `description_html` (null si vacío/null) y `description = htmlToPlainText(clean, 5000)`; `PRODUCT_COLUMNS`/`ProductRowDTO` agregan `descriptionHtml`; auditoría de update con `descriptionHtml` guarda `before/after` acotados (`{slug,title,status,version:null,publishedVersion:null,htmlSha256,htmlBytes}`) sin HTML ni descripción completa; sin `descriptionHtml` el path legacy de update mantiene su forma actual si no hay cambio de descripción. Drawer: estado `descriptionHtml`; si row tiene `descriptionHtml` lo usa; si es null y hay `description` legacy, prellena editor con `<p>` + texto escapado (líneas a `<p>`/`<br>`) y muestra aviso de conversión; reemplaza textarea por `HtmlEditor`; payload envía `descriptionHtml` (nunca `description`); "Sin cambios" compara `descriptionHtml`.
- **Tests:** PG real: update/create con `<b>Hola</b>` → `description_html` sanitizado y `description="Hola"`; límite 20.480/20.481 → 422 sin escritura; body con `description` → `VALIDATION_FAILED`; sentinel XSS sanitizado; audit de update no contiene `<b>`/HTML y sí hash/bytes; listing/home/SEO siguen leyendo `description` y el card mantiene keys exactas (`store-catalog.test.ts` verde); `ProductRowDTO` incluye `descriptionHtml`; drawer usa `HtmlEditor`, no tiene `<textarea>` de descripción, aviso legacy presente, no importa server-only.
- **Hecho:** AC-PG-15/17/18; Vemper/import intactos.

### G7 — Suite, integración y cierre

#### U-22 — Suite `test:paginas` + integración de authz/auditoría/concurrencia/rate limit
- **Depende de:** U-13, U-14, U-15, U-18, U-21. **Est.:** ~390.
- **Archivos:** `scripts/run-paginas-tests.mjs` (nuevo, copia del molde storefront con `describeSuiteDatabase("paginas")`), `package.json` (`test:paginas`), `.cursor/sdd.receipt.json` (gate `test:paginas` con `pg-test-preflight --require`), `tests/paginas/content-authz-audit.test.ts`, `tests/paginas/content-commands-concurrency.test.ts` (si no se cerró en U-14), `tests/paginas/rate-limit.test.ts`.
- **Construye:** runner de `tests/paginas/**/*.test.{ts,mjs}` con `--import ./scripts/stub-server-only.mjs --experimental-strip-types --test --test-concurrency=1`; gate en recibo (suite corta, presupuesto global ≤15 min). Tests de integración restantes: 401/403 por action (fake y sesión real), `authz-matrix` actualizada, audit exactamente 1/action y rollback con fallo forzado, metadata sin HTML, concurrencia N=2/N=4 save/publish (si no está en U-14), rate limit 31º en mutación y sign (429 + `retryAfterSec` + `Retry-After`), mass assignment completo, IDOR snapshot, `RATE_LIMITED` copy.
- **Tests:** `npm run test:paginas` verde contra la DB de test del worktree; sin DSN el runner gatea y el preflight del recibo falla cerrado.
- **Hecho:** suite integrada al recibo; `sdd:receipt` puede correrla.
- **Adelanto 0b (commit `test(paginas): cablear test:paginas al recibo`):** `scripts/run-paginas-tests.mjs` (concurrencia 1), script `test:paginas` en `package.json`, gate `test:paginas` con `pg-test-preflight --require` en `.cursor/sdd.receipt.json` (18 gates) y autotest `.cursor/scripts/sdd/receipt-config.test.mjs`. Los tests de integración restantes de U-22 siguen en G7.

#### U-23 — Fail-closed de render, legal links, seeds, descripción y perf
- **Depende de:** U-09, U-10, U-11, U-19, U-20, U-21, U-22. **Est.:** ~390.
- **Archivos:** `tests/paginas/render-fail-closed.test.ts`, `tests/paginas/legal-links-pg.test.ts`, `tests/paginas/seed-legal-pages.test.ts` (extensión U-07), `tests/paginas/product-description-pg.test.ts`, `tests/paginas/perf-budget.test.ts`, `tests/paginas/static-guards.test.ts`.
- **Construye/valida:** fila SQL directa con sentinels en `content_pages.html`, `content_page_versions.html`, `products.description_html` → `loadPublishedContentPage`/`loadPreviewContent`/`loadProductDetail` sin sentinels (y `SanitizedHtml` recibe re-sanitizado); legal links PG con seeds (draft → `[]`, una → solo Términos, ambas → ambas, orden slug, sin `#`, fallo simulado → `[]`+log, no cachea fallo); perf: fake db contadores (público cold ≤3/0 warm, legal ≤1/0, listas admin ≤2, preview 1), benchmark sanitizador 128 KiB p95 ≤100 ms documentado; estáticos: único `dangerouslySetInnerHTML`, `<style>/<iframe>/<svg>/<form>` ausentes en salida, preview sin `allow-*`/`srcDoc`, `cms-content` tokens, `isReservedSlug` vs rutas/assets, `Nav` item, no `CLOUDINARY_API_SECRET` fuera de `sign-upload.ts`, schema strict, `next.config.ts` sin headers nuevos.
- **Tests:** todos los archivos verdes; ningún assert existente relajado; si `tests/catalogo/admin-catalog.test.ts` o `catalog-products-list.test.ts` necesitan ajuste por `descriptionHtml`, es solo agregar expectativa/seed, no borrar asserts y se declara en el cierre.
- **Hecho:** AC-PG-06/13/14/15/16/17/19/22/25 verificados por tests; mediciones documentadas.

#### U-24 — Cierre técnico, dump, gates y documentación de deuda
- **Depende de:** todas. **Est.:** ~200 (doc/correcciones).
- **Archivos:** `db/SCHEMA-NOTES.md` (si falta detalle), `docs/`/specs de deuda si aplica (sin editar specs selladas; no se tocan `emails/**`), `.cursor/sdd.receipt.json` (verificado), posible `tests/acceso/google-migration-0021.test.ts` (solo si el guard exigiera cambio; en base `ef26dae` ya es dinámico).
- **Construye:** correr en worktree limpio: `npm run test:paginas`, `npm run test:migrations`, `npm run test:pg`, `npm run test:pg-grants`, `npm run test:admin-suite` (authz-matrix, catalog tests), `npm run test:storefront` (headers), `npm run test:acceso` (guard 0021), `npm run test:unit`, `npm run lint`, `npx tsc --noEmit`, `npm run build` (con `NEXT_PUBLIC_APP_URL=https://playnexstore.com`), `node .cursor/scripts/sdd/arch-guard.mjs src`, `npm run sdd:verify` real (recibo); verificar `read-proof.mjs check`; higiene de tests: si una suite dejó `schema.sql` modificado, restaurar con `git show HEAD:<ruta> > <ruta>` solo los dos `schema.sql` y reportarlo; commits sin trailers de IA y verificar `git log -1 --format=%B` sin `Co-authored-by`.
- **Cierre:** documentar sellos antes/después (spec `5073c3166a38` resellado con `## Enmienda 2026-12-14`; design/tasks quedan PENDIENTE de aprobación del dev), desvíos (base `ecc4970d` con 0024), deuda declarada (CSP global, E2E/RTL, OG image, Cloudinary real, borrado/archivado, versionado de descripción) y tabla de commits/PRs.
- **Hecho:** todos los gates del recibo verdes y `npm run sdd:verify` emitido sobre el índice final; sin `--no-verify`, sin `restore/reset/clean/stash/rebase/merge`, sin tocar contenedores ni prod.

---

## 3. Presupuesto y riesgo

```
Riesgo de presupuesto 400 líneas: Medio
Unidades que lo superan: ninguna planificada (U-18/U-22/U-14/U-03/U-13/U-21 ~380–390)
¿Partir en PRs encadenados?: Sí (7 grupos / 24 unidades)
```

- Las unidades cerca del techo (U-03, U-13, U-14, U-18, U-22, U-23) se parten por archivo/test dentro del mismo grupo si el diff real supera 400 líneas; no se usa `SDD_SIZE_EXCEPTION`.
- Orden: no saltar G2/G3 para UI (los tipos/DTOs y la DAL se necesitan); U-05 puede desarrollarse en paralelo lógico pero commitea antes de U-17/U-18.
- Cada unidad termina con `npx tsc --noEmit` + su test focal; los gates completos se corren en U-22/U-24 y en `sdd:verify`.

## 4. Checkpoint — decisiones resueltas por Enmienda 2026-12-14

1. **`admin-mutation.ts`:** **no se modifica**; publish no-op se resuelve antes del wrapper con `runAdminRead` + Zod (AC-PG-07/18 enmendados).
2. **Semántica de versión (D3 enmendado):** publish **no** incrementa `version`; snapshot = versión actual; solo save/unpublish/restore incrementan; AC-PG-09 aclara concurrencia (`PAGE_CONFLICT`, sin doble snapshot/audit).
3. **Dump canónico:** se actualizan ambos `.cursor/skills/database/schema/schema.sql` (dbmate) y `db/schema.sql`, idénticos con test/guardia, más `db/SCHEMA-NOTES.md` (U-06).
4. **Migraciones:** número libre al mergear (hoy `0025_content_pages.sql` / `0026_seed_legal_pages.sql` sobre base `ecc4970d` con 0024); tests por patrón, sin número fijo.
5. **Firmador vs `home-editable`:** `signCloudinaryUpload` parametrizado es el único firmador; en `ecc4970d` no existe `signHomeImageUpload`; si existe queda como adaptador delgado sin cambiar comportamiento ni tests (`home-editable` lo adapta en su apply).
6. **Fuera de alcance confirmado:** header/footer/chrome y `emails/**` no se tocan; CSP global no se implementa (solo se documenta lo que Hardening necesitará).

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

> `constitution.mdc`, `sdd-pipeline.mdc`, `project.mdc` y las skills no están en `.cursor/sdd.readproof.json`; se citan sin código.

📚 Referencias cargadas: `.cursor/rules/constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-pipeline.mdc`, `project.mdc`, `codegraph.mdc`, `engram.mdc`, `explore-first.mdc`, `sdd-workflow.mdc`; skills `nextjs-reference`, `backend-reference`, `database`, `error-contract`, `frontend-reference`, `test-infra`; `specs/paginas-html/spec.md`, `explore.md`, `design.md`; `specs/home-editable/spec.md`, `specs/plantillas-correo/spec.md`.

## Aprobado por dev: PENDIENTE
