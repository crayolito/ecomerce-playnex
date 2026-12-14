# Diseño — home-editable (chrome y home editables desde DB)

> Feature: `specs/home-editable/` · Fase: `design` · Estado: **borrador para checkpoint (NO sellado)**.
> Spec sellado de referencia: `specs/home-editable/spec.md` (sello `d894a54ed677`).
> Base: `origin/main` @ `ef26dae55610b4b6f269a2bc92ef8e1863a9d65c` · worktree `../playnex-design-home` · rama `spec/home-editable-design`.
> Alcance de este documento: **solo diseño**; no incluye código de aplicación ni ejecuta `apply`.
> Consume de `specs/paginas-html/spec.md` (sellado en `origin/main`): firmador Cloudinary compartido (`src/lib/cloudinary/sign-upload.ts`), `getPublishedLegalLinks()` y la tabla `content_pages` (lectura para destinos `page`). No se duplica ninguno de esos activos.

## 0. Hechos verificados en el repo (no supuestos)

| Hecho | Evidencia en `ef26dae` | Consecuencia de diseño |
|---|---|---|
| `storefront_pages` (`slug` PK única, `title`) y `page_versions` existen sin uso en `src/` | `db/schema.sql:775` y `:1253`; `rg` sin consumidores | Se reutilizan; la migración solo agrega 3 columnas aditivas a `page_versions`. |
| `page_versions` ya tiene `status` (`draft/published/archived`), `schema_version`, `content jsonb`, `created_by`, `published_at` y los índices parciales `uq_page_one_draft` / `uq_page_one_published` | `db/schema.sql:775-788`, `:2501-2514` | Un solo draft y un solo published por página son invariante de DB; violación de índice único es backstop de `HOME_CONFLICT`. |
| `main` ya tiene migraciones hasta `0024_entrega_chat_inbox_index.sql`; `0023` es `plantillas-correo` | `ls db/migrations` | `NNNN_home_editable.sql` toma el siguiente libre al mergear (p. ej. `0025`) y los tests **calculan** la última. No hay que asumir `0024`. |
| `proxy.ts` ya incluye `"/"` en `NO_STORE_PREFIXES` y matcher | `src/proxy.ts:13-31`, `:44-60` | El HTML de `/` (y `?_rsc=`) ya sale `Cache-Control: no-store` + `Referrer-Policy: no-referrer`; **no** hace falta cambiar `proxy.ts`, sí test HTTP que lo afirme. |
| `data/shop-home.ts` y `data/support.ts` ya **no** tienen `TU_NUMERO`, `WHATSAPP_PHONE_NUMBER`, `buildWhatsAppHref` ni `WHATSAPP_PREFILL_MESSAGE` | `cat data/support.ts`; `rg TU_NUMERO` = 0 en `src`, `data`, `emails` | La deuda de soporte de `admin-soporte` ya está cerrada en main; esta feature solo agrega el consumo de `store_settings.support_whatsapp` en el footer y su verificación `rg`. |
| `emails/components/email-shell.tsx` ya no importa `shopHomeMocks`; `emails/lib/email-links.ts` ya no tiene `localhost` ni placeholders | `emails/components/email-shell.tsx`, `emails/lib/email-links.ts` | No hay que reescribir el shell; el enlace legal del correo queda a cargo de `plantillas-correo`/`paginas-html` (ver objeción O1). |
| `shopHomeMocks` se usa en las 11 páginas de `(shop)` (22 callers contando bodies) | `rg shopHomeMocks 'src/app/(shop)'` → 12 archivos (11 páginas + `soporte` que además usa `supportMocks`) | El chrome sale de las 11 páginas y pasa al layout; `soporte` conserva `supportMocks` para su copy, no para el chrome. |
| `getSupportContact(db)` ya existe en `src/features/entrega/data/settings.ts`; `buildSupportChannels` en `src/features/support/lib/support-channels.ts` | lectura de ambos archivos | Se reutilizan (vía un helper compartido en `src/lib/support/**` si hace falta para el footer/correo, sin duplicar el SQL). |
| `getPublishedLegalLinks()` y `src/lib/cloudinary/sign-upload.ts` **no existen todavía en `main`** (son propiedad de `paginas-html`, aún no aplicado) | `test -e` / `rg` en el worktree | El apply de `home-editable` depende del merge de `paginas-html`; rutas/exports exactos = pregunta abierta Q1. |
| `src/features/product-detail/lib/price-resolver.ts` resuelve **una** variante con ~2–4 queries (`loadSlot`, `loadLatestUsdToBobRate`, `deriveAmount`, `evaluateMarginRisk`) | lectura de `price-resolver.ts`, `price-fx.ts`, `price-margin-guard.ts` | Para la home se necesita una resolución **en lote** que conserve exactamente la misma math/guards, con ≤3 queries para todos los ítems (presupuesto duro de la spec). |
| `src/features/admin/data/admin-mutation.ts` fija `VALIDATION_FAILED` y `CATALOG_CONFLICT` para todo fallo | `admin-mutation.ts:160-185` | Se extiende de forma **aditiva** con códigos configurables (`HOME_INVALID`/`HOME_CONFLICT`) y un hook `afterCommit`; los callers existentes no cambian. |
| `ProductCard` hoy monta `<PriceSlot>` por tarjeta | `src/features/shop-home/components/product-card.tsx:52` | La home **no** monta `PriceSlot` por tarjeta (N+1): recibe un precio batch ya resuelto; `PriceSlot` sigue siendo el del catálogo/PDP. |
| `StoreHeader`/`StoreFooter` son client components con props tipadas `HeaderCategory`/`FooterLinkGroup` | `store-header.tsx:35-48`, `store-footer.tsx:7-11` | Se conservan los componentes, adaptando el tipo de props a las entidades resueltas por el layout (sin importar mocks). |
| `src/app/(admin)/admin/layout.tsx` redirige a `/login` o `/` (no devuelve 403) | `admin/layout.tsx` | Para que `/admin/home/preview` devuelva **403** a customer/reseller (AC-HE-15) se implementa como Route Handler que autentica antes de reescribir a una página interna de preview; ver D8 y objeción O2. |
| `next` es 16.4.6, `zod` 4.6.7, `pg` 8.23; sin Prisma | `package.json` | Persistencia con SQL parametrizado + `pool`; sin dependencias nuevas. |

## 1. Arquitectura general

```
BD (storefront_pages/page_versions + audit_log; catálogo/precios/monedas; store_settings; content_pages)
   │
   ├─ Lectura pública (server-only)
   │    getPublishedHome()        ── JSON validado, cache tag `home:published` (sin importes)
   │    resolveHomeView()         ── destinos resueltos en lote + categorías + promos + precios batch + settings/legal
   │    getShopChrome()           ── (shop)/layout.tsx: published + support + sesión/moneda/saldo real
   │    getPublishedLegalLinks()  ── helper de paginas-html (solo consumo)
   │
   ├─ Render
   │    (shop)/layout.tsx         ── SkipLink + StoreHeader + <main> + StoreFooter (único dueño del chrome)
   │    (shop)/page.tsx           ── HomeView (sin chrome): secciones ordenadas por content.sections
   │    (shop)/** (otras 10)      ── sin chrome, sin mocks de chrome
   │
   ├─ Admin (solo admin; runAdminMutation)
   │    data/home.ts              ── getHomeEditorData / saveHomeDraft / publishHome / restoreHomeVersion
   │    data/home-image.ts        ── signHomeImageUpload delega en sign-upload.ts de paginas-html
   │    data/home-products.ts     ── searchHomeProducts (admin-core, lectura aditiva)
   │    actions/home.ts           ── Server Actions
   │    /admin/home               ── editor
   │    /admin/home/preview       ── Route Handler: auth 401/403 → rewrite a preview interno (noindex/no-store)
   │
   └─ Seed / migración
        db/migrations/NNNN_home_editable.sql
        scripts/seed-home-editable.mts (npm run seed:home-editable)
```

Principios: una sola lectura de contenido por request (cacheada por tag), una sola fuente de verdad del chrome (layout), un solo contrato de contenido (`data/home-editable.types.ts` + Zod en `src/features/shop-home/content/schema.ts`), y fallback explícito en cada borde externo (DB de contenido, helper legal, support settings, productos/precios, Cloudinary).

## 2. Decisiones y trade-offs

### D1 — Modelo de datos y migración (`NNNN_home_editable.sql`)

**Decisión (alineada a spec §Modelo de datos):**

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

- **Sin datos** en la migración: no inserta `storefront_pages` ni versiones; el bootstrap del día 1 lo hace el seed idempotente (`scripts/seed-home-editable.mts`). Sin `DROP`/`TRUNCATE`.
- `page_versions` sigue siendo la única tabla de contenido/versionado: `content jsonb` (JSONB canónico validado), `schema_version=1`, `created_by`, `existing` índices parciales `uq_page_one_draft` / `uq_page_one_published` y `UNIQUE(page_id, version)`.
- `revision` vive en **cada versión** (no en `storefront_pages`): el lock optimista de guardar borrador es `UPDATE page_versions SET content=$1, revision=revision+1 WHERE id=$<draftId> AND status='draft' AND revision=$<expected> RETURNING ...`. Publicar/restaurar hacen `SELECT ... FOR UPDATE` sobre la fila de página/draft y verifican `revision` bajo lock; los índices parciales son el backstop (violación `23505` → `HOME_CONFLICT`).
- Semántica de `change_kind`: `seed` = versión día 1; `save` = guardado de borrador; `publish` = versión promovida/publicada; `restore` = borrador copiado de una versión histórica.
- `storefront_pages.slug='home'` se crea en el seed (`INSERT ... ON CONFLICT (slug) DO NOTHING`, `title='Home'`), no en la migración. `storefront_pages.updated_at` se actualiza en mutaciones (ya existe trigger global de `updated_at` en el baseline).
- `db/schema.sql` y `.cursor/skills/database/schema/schema.sql` se regeneran/actualizan con las columnas+checks nuevos; `db/SCHEMA-NOTES.md` documenta el bloque.
- Grants: no se crean roles ni grants nuevos (`page_versions` ya es accesible para app en baseline; verificar en `test:pg-grants`). `insert`/`update` en `page_versions`; no hay `DELETE` de versiones en la app (historia append-only por convención; no se agrega trigger de bloqueo destructivo en esta feature porque la spec no lo pide, pero ningún código emite `DELETE`).
- Rollback documentado en el encabezado de la migración: `ALTER TABLE page_versions DROP COLUMN ...` es **destructivo** (pierde `revision`/`change_kind`/`restored_from_version`) ⇒ exige dump previo y OK del dev; recomendación de runbook: dejar columnas (código viejo no las usa).

**Trade-offs**

| Opción | A favor | Contra | Veredicto |
|---|---|---|---|
| **A. Reutilizar `page_versions` + 3 columnas aditivas** | Un solo historial; índices parciales ya garantizan draft/published únicos; migración mínima; rollback inocuo si no se dropea | `content` jsonb mixto (home JSON + futuras páginas HTML); validación por `page_key` | **Elegida** por spec D1/R3. |
| B. Tablas nuevas `home_pages`/`home_versions` | Aislamiento | Duplica versionado/auditoría y deja `storefront_pages` sin dueño; contradice R3 | Descartada. |
| C. JSON en `store_settings` | Simple | Sin historial, sin draft/publish, sin 409 optimista | Descartada. |
| D. `revision` en `storefront_pages` | Un solo contador global | El lock por versión ya lo da la fila draft; `storefront_pages` no tiene lock optimista en el contrato de actions; tocar más tablas | Descartada; la spec fija `page_versions.revision`. |

**Modos de fallo.** Si la migración no se aplicó, `seed-home-editable` y las actions fallan con error de columna inexistente (visible en logs/tests; no catch mudo). Si dos writers crean draft/publicado a la vez, el índice parcial devuelve `23505`, mapeado a `HOME_CONFLICT`, sin auditar.

### D2 — Contrato de contenido, validación Zod estricta y canonicalización

**Decisión.** El contrato TS público vive en `data/home-editable.types.ts` (tipos `HomeContent`, `HeroSlide`, `PromoItem`, `Feature`, `MenuLink`, `HeaderPromo`, `Destination`, `ImageSource`, `CategoryIconId` ya existente en `data/shop-home.types.ts` o reutilizado). El schema Zod vive en `src/features/shop-home/content/schema.ts` (compartido server/client, sin `any`), y un módulo puro `src/features/shop-home/content/validate.ts` expone:

- `homeContentSchema` estricto (`.strict()` en todos los objetos), `schemaVersion: z.literal(1)`, `sections` exactamente 4 tipos únicos (`hero`, `promotions`, `why_us`, `payments`), en cualquier orden; `chrome.header`/`chrome.footer` fijos.
- Límites exactos de la spec §D12: slides 0..8, `durationMs` 2000..15000, categorías nav 0..8, menú extra 0..6, promo items 0..8, features 1..6 si `why_us.visible` (si `why_us.visible=false` se aceptan 0..6), grupos footer 0..6, links 0..8, redes 0..6; textos título 80 / subtítulo 160 / label 60 / descripción 240 / ribbon 40 / copyright 160 / alt 160 / URL 500; JSON UTF-8 ≤ 256 KB (medido sobre el JSON canónico con `TextEncoder`); `id` con regex `^[A-Za-z0-9_-]{8,64}$`; UUID de producto/categoría válido.
- **Anti-precio (AC-HE-04):** `precheckForbiddenKeys(raw)` recorre el objeto crudo a cualquier profundidad y rechaza claves equivalentes a precio/moneda (`price`, `amount`, `precio`, `currency`, `moneda`, `importe`, `monto`, `currencyLabel`, `cash`, `cost`, `discount`, `descuento`, `offerPrice`, en cualquier capitalización/separador, con allowlist explícita de las claves conocidas) → `HOME_INVALID` 422 con `fields` y path exacto. El JSON canónico nunca incluye importes.
- **`schemaVersion` forward (AC-HE-06):** si `schemaVersion` es número > 1 → error claro `Unsupported schemaVersion: se esperaba 1, recibido N` (no se reinterpreta a ciegas; no se guarda). Si falta o no es 1 → 422.
- **Destinos (save, D5/AC-HE-03/34):** validación de **forma** en Zod (`none` sin campos; `product.productId` UUID; `category.categoryId` UUID; `page.page` string de mapa fijo o slug válido `^[a-z0-9]+(?:-[a-z0-9]+)*$`; `url.url` `https:` absoluta con host válido, sin userinfo, sin `#`, sin `//` protocol-relative, sin `javascript:`/`data:`, ≤500 chars) y validación de **existencia** en una capa de aplicación dentro de la misma TX de guardado:
  - `product`: fila en `products` con `id=$1 AND deleted_at IS NULL` (cualquier `status`, incluso oculto → se acepta con **advertencia** `productsHidden` en respuesta/editor; soft-deleted o inexistente → 422);
  - `category`: `categories` `id=$1 AND deleted_at IS NULL` (oculta se acepta con advertencia; borrada/inexistente → 422);
  - `page`: clave del mapa fijo `home|catalogo|soporte|carrito|login|cuenta` **o** slug de `content_pages` con `status='published'` (dueña `paginas-html`, R1/R4) → si no está publicada/inexistente → 422; ningún path arbitrario se acepta.
  - `url`: solo forma (sin fetch; sin SSRF).
- **`none`** es válido y no es roto; `url` externa se renderiza con `rel="noopener noreferrer"`.
- **Canonicalización:** `canonicalizeHomeContent(content)` (JSON estable: orden de arrays preservado, orden de claves definido por el schema/orden de inserción controlado, strings ya `trim()`-validados o rechazados si label vacío). Se serializa con `JSON.stringify(canonical)` y se guarda; `contentHash = sha256(canonicalJson)` (hex, `node:crypto`, server-only) para auditoría y detección de cambios. El Zod transforma/valida y devuelve el objeto tipado; no rellena defaults silenciosos en guardado (salvo campos opcionales del contrato como `logo:null`, `promo:null`, `url:null`, que son explícitos en el schema).
- **Error de forma:** `validateHomeContent` devuelve `{ ok:false, errors: [{ path, message }] }` con paths como `sections.0.slides.2.image.url` (AC-HE-01/27). Los mensajes son de dominio, sin SQL ni internals.
- **Fechas/IDs generados en cliente:** los `id` de slides/items/links los genera el editor con `crypto.randomUUID()` (formato UUID válido dentro del regex) o se conservan del draft; el servidor los valida por regex, no los confía para autorización.

**Modos de fallo / lectura de filas envenenadas.** `getPublishedHome()` parsea el `content` con `safeParse`. Si una fila publicada no valida (corrupción/manual SQL/forward incompatible), se loguea `home.content.invalid` con `correlationId` y hash del contenido (nunca el contenido completo si tuviera datos), y se devuelve `null` → el layout/home usa `DEFAULT_HOME_CONTENT` (chrome mínimo) sin 500. El editor admin marca el draft inválido y no permite publicar.

**Trade-offs**

| Opción | A favor | Contra | Veredicto |
|---|---|---|---|
| **A. Zod `.strict()` + precheck de claves prohibidas + canónico** | Frontera única server/client; errores con path; rechazo total de campos de precio; diff/hash estable | Cambios de contrato requieren subir `schemaVersion` y normalizar | **Elegida** por spec. |
| B. Validación manual por campo | Cero dependencia | Fácil de olvidar una clave extra; duplica mensajes | Descartada. |
| C. Guardar el JSON tal cual llega (sin canónico) | Simple | `contentHash` inestable por orden de claves; auditoría/diff ruidosos | Descartada. |

### D3 — Lectura pública, caché, degradación y `no-store`

**Decisión.**

1. **`getPublishedHome()`** en `src/features/shop-home/data/home-published.ts` (server-only):
   - Una query: `SELECT v.id, v.version, v.content, v.created_at, v.revision FROM page_versions v JOIN storefront_pages p ON p.id=v.page_id WHERE p.slug='home' AND v.status='published' LIMIT 1`.
   - Envuelto en `unstable_cache` con `tags: ["home:published"]` y `revalidate: 300` (TTL de respaldo). El tag se define en `src/lib/cache/home-tags.ts` (`HOME_PUBLISHED_TAG = "home:published"`); se invalida con `revalidateTag(HOME_PUBLISHED_TAG, { expire: 0 })` (mismo patrón que `src/lib/cache/catalog-cache.ts:11`) **después del commit** de `publishHome`/`restoreHomeVersion` que cambie lo publicado (restore crea draft y no invalida la pública) y en el seed cuando crea la v1 publicada. Si la invalidación falla, se loguea `home.cache.invalidate_failed` y el write sigue reportándose `ok` (el dato ya está publicado; TTL 300 s acota la ventana).
   - **Fallback:** el callback de `unstable_cache` solo hace la query y lanza en error de DB; el wrapper `try/catch` **fuera** del callback loguea `home.published.error` (`correlationId`) y devuelve `null` sin cachear el fallo (la próxima request reintenta). Si el contenido publicado no valida Zod, loguea `home.content.invalid` y devuelve `null`. `getPublishedHome` se deduplica por request con `React.cache` (layout y page la comparten).
   - No se cachea el draft ni la preview; no se guardan importes/label de moneda en el contenido cacheado.
2. **Chrome en el layout** (`src/app/(shop)/layout.tsx`):
   - `const chrome = await getShopChrome()`: usa `getPublishedHome()` (o `DEFAULT_HOME_CONTENT`), `getSupportContact(pool)` + `buildSupportChannels` para `supportWhatsapp` (`null` si `store_settings.support_whatsapp` es `NULL`), `getPublishedLegalLinks()` (helper de `paginas-html`) para los links legales del footer, `getSession()`, `readStoreCurrencyState()` y saldo real de wallet.
   - **Saldo real:** guest → `walletBalanceCentavos = null` (el header lo oculta); usuario logueado → `SELECT ROUND(COALESCE(w.balance, 0) * 100)::bigint AS centavos FROM wallets w WHERE w.user_id=$1` (1 query, solo si hay sesión; si no hay fila, 0 real; nunca `accountMocks`). El tipo de prop del header cambia a `number | null`.
   - **Moneda:** `currencyLabel = currencyState.effective ?? currencyState.adminDefault` (la efectiva para el label, como pide D5/D10; el selector conserva `sellableCurrencies`). `readStoreCurrencyState` ya consulta `store_settings`/`payment_methods` y cookie.
   - **Presupuesto de chrome:** cache hit del contenido → 0 query de contenido; settings/support/legal (helper cacheado `content-pages` en hit) + sesión/wallet + moneda; el test con contador verifica ≤2 en cache hit y ≤3 en cache miss (sin contar queries propias de la página).
   - **Render:** `<SkipLink/> <StoreHeader .../> <main id="contenido" className="flex w-full flex-1 flex-col">{children}</main> <StoreFooter .../>` dentro del contenedor `flex min-h-full flex-1 flex-col bg-bg text-text`. Las páginas hijas ya no envuelven con chrome.
   - `layout.tsx` es async y usa lecturas request-time (`cookies()`/`connection()` vía `getSession`/`readStoreCurrencyState`); el build debe compilar las rutas `(shop)` como dinámicas (verificación en tareas).
3. **Home body** (`src/app/(shop)/page.tsx`): `Suspense` + `HomeBody` que llama `getHomeView()` (server-only, `React.cache`-wrapped) y renderiza `<HomeView view={view}/>` sin header/footer. `getHomeView()` reutiliza la publicada (dedup por `React.cache`), valida en batch destinos, resuelve categorías/productos de promo/precios batch y pasa todo resuelto.
4. **No-store / moneda (D6/AC-HE-16/32):** `src/proxy.ts` ya marca `/` (y `?_rsc=`) con `Cache-Control: no-store`; se mantiene sin cambios y se agrega test HTTP que comprueba `no-store` en `/` y `?_rsc=` y la ausencia de `'use cache'` en exports de precio/moneda (`rg`/assert estático). El JSON cacheado no contiene importes ni label; cada request re-resuelve moneda/precios por rol.
5. **Fallbacks (AC-HE-31):** sin versión publicada → `DEFAULT_HOME_CONTENT` (chrome mínimo sin IDs), 200; DB de contenido caída → `DEFAULT_HOME_CONTENT` + log `home.published.error`, 200; error de `getSupportContact`/`getPublishedLegalLinks` → no tumba el layout (helper legal ya devuelve `[]` con log; support se envuelve con try/catch que loguea `home.support.error` y devuelve `whatsapp:null`); fallo de productos/precios de promo → sección oculta con estado seguro (ver D5).

**Trade-offs**

| Opción | A favor | Contra | Veredicto |
|---|---|---|---|
| **A. `unstable_cache` tag `home:published` + TTL 300 s + fallback default** | 0 queries de contenido en hit; invalidación O(1); HTML sigue `no-store` por proxy; contenido sin precios es apto para caché compartida | Hasta 300 s de stale si se pierde un revalidate; un fallo de DB sirve el default (no la última versión cacheada si no estaba en caché) | **Elegida**. |
| B. Leer DB en cada request | Siempre fresco | Suma 1 query por page view en las 11 páginas; contenido público idéntico | Descartada. |
| C. Cachear HTML/render completo del home | Más rápido | Viola D6: HTML lleva label/precios/saldo; no-store obligatorio | Descartada / prohibida. |
| D. ISR/rebuild | Simple | Tira el sitio entero por un texto de footer; chrome es dinámico (sesión/moneda) | Descartada. |

### D4 — Versionado, publicación, restauración, concurrencia y auditoría

**Decisión.** Todas las mutaciones viven en `src/features/admin/data/home.ts` (DAL server-only) y se exponen como Server Actions en `src/features/admin/actions/home.ts` (`"use server"`), pasando por `runAdminMutation` con `action` de dominio y auditoría en la **misma TX**. Extensión aditiva de `runAdminMutation`:
- `MutationSpec.errorCodes?: { validation?: ErrorCode; conflict?: ErrorCode; unavailable?: ErrorCode }` (default actuales `VALIDATION_FAILED`/`CATALOG_CONFLICT`/`CATALOG_UNAVAILABLE`) y `AdminValidationError` con `code` configurable;
- `MutationSpec.afterCommit?: () => void`, ejecutado tras `COMMIT` dentro de `try/catch` (log si falla), para invalidar `home:published`;
- `MutationSpec.rateLimit` ya existe para el override de firma (10/min).

Flujos transaccionales (todas hacen `SELECT ... FROM storefront_pages WHERE slug='home'` / `SELECT ... FROM page_versions ... FOR UPDATE` para serializar escritores de la misma página antes de validar existencia de destinos y mutar):

| Acción | Entrada | Comportamiento TX | Resultado / errores |
|---|---|---|---|
| `getHomeEditorData()` | — | Lecturas admin (draft `status='draft'`, published `status='published'`, versiones `archived/draft/published` ordenadas `version DESC`, categorías activas+ocultas no borradas con estado, `getSupportContact` para mostrar WhatsApp en solo lectura, `productos seleccionados` con precio actual solo lectura). | `{ draft:{id,version,revision,content,updatedAt}, published:{version,publishedAt}|null, versions:[...], categories:[...], supportWhatsapp, ... }`; 401/403. |
| `saveHomeDraft({ content, revision })` | Zod estricto completo + `precheckForbiddenKeys`; validación de existencia/estado de destinos dentro de TX; canónico + `contentHash`; lock draft; si `revision` no coincide → `HOME_CONFLICT`; `UPDATE page_versions SET content=$1::jsonb, revision=revision+1, change_kind='save' WHERE id=$draft AND status='draft' AND revision=$expected RETURNING version, revision, updated_at`. `updated_at` no existe en `page_versions` → se usa `created_at`? **No**: `page_versions` no tiene `updated_at`; el editor expone `savedAt = now()` de la TX / `revision`, y `storefront_pages.updated_at` se actualiza con `UPDATE storefront_pages SET updated_at=now() WHERE id=$pageId`. | `{ revision, savedAt }`; 422 `HOME_INVALID` + `fields`; 409 `HOME_CONFLICT`; 401/403/429. No toca published; no invalida tag público. |
| `publishHome({ revision })` | Lock draft y página; verificar `draft.revision === expected` (si no → `HOME_CONFLICT`); revalidar `draft.content` con Zod + destinos (defensa contra fila envenenada) → `HOME_INVALID`; **guardia anti doble-publicación:** si el draft es idéntico (mismo `contentHash`) a la publicada vigente y no hay cambios → `HOME_CONFLICT` (no-op; ver trade-off AC-HE-20); en la misma TX: (1) `UPDATE page_versions SET status='archived' WHERE page_id=$pageId AND status='published'`; (2) `UPDATE page_versions SET status='published', published_at=now(), change_kind='publish' WHERE id=$draftId`; (3) `INSERT INTO page_versions (page_id, version, status, schema_version, content, created_by, change_kind, revision) SELECT page_id, MAX(version)+1, 'draft', schema_version, content, $actor, 'save', 1 FROM page_versions WHERE page_id=$pageId RETURNING id, version` (nuevo draft copia del recién publicado, `revision=1`); (4) `UPDATE storefront_pages SET updated_at=now()`; audit `home.publish` con before/after `{version, revision, contentHash, sections}`. | `{ publishedVersion, newDraftVersion }`; 409/422/401/403/429. `afterCommit`: `revalidateTag("home:published", { expire: 0 })` + `revalidatePath("/")` (si falla, log). |
| `restoreHomeVersion({ version, revision })` | Lock página; verificar `draft.revision === expected` (si no → `HOME_CONFLICT`); buscar versión elegida por `version` de `home` (si no existe → 404 `HOME_VERSION_NOT_FOUND`); validar su `content` con Zod → `HOME_INVALID` si no pasa; **no** cambia la publicada: archiva el draft actual (`UPDATE ... SET status='archived' WHERE id=$draftId`), inserta nuevo draft copiando `content` de la versión elegida con `version=MAX+1`, `status='draft'`, `revision=1`, `change_kind='restore'`, `restored_from_version=$version`, `created_by=$actor`, `schema_version` de la origen; `UPDATE storefront_pages SET updated_at=now()`; audit `home.restore` con before (draft actual resumido) / after (`{restoredFrom, newDraftVersion, revision:1, contentHash, sections}`). | `{ draftVersion, restoredFrom }`; 404/409/422/401/403/429. No invalida `home:published` (la pública no cambió). La fila histórica no se muta. |
| `signHomeImageUpload()` | `runAdminMutation` con rate limit `{ key: s => "admin:home_image_sign:"+s.userId, limit:10, windowMs:60_000 }`, schema vacío; delega en firmador compartido; audit `home.image_sign` con `{folder, allowedFormats, maxBytes}` (nunca firma/secreto). | `{ cloudName, apiKey, timestamp, folder, allowedFormats, maxBytes, signature }`; 503 `HOME_UPLOAD_UNAVAILABLE`; 401/403/429. |
| `searchHomeProducts(query)` | No muta: `requireAdmin` manual (getSession + role, logs de seguridad) + rate limit admin (reutiliza `checkRateLimit` con límite admin) + Zod `q` 2..60, `limit ≤ 20`; SQL parametrizado con `ILIKE` escapado, `deleted_at IS NULL`, incluye ocultos, no borrados; no cambia `listProducts`/`listCategories`. | lista `{id,title,slug,status,category,isFeatured,image}`; 401/403/429. |
| Seed (`scripts/seed-home-editable.mts`) | No es action admin; script DB con guardas DSN como los demás scripts; TX única: si ya existe alguna versión para `home` → no-op; si no: `INSERT storefront_pages('home','Home') ON CONFLICT DO NOTHING`, asegura las 8 categorías del mock por slug si faltan (sin pisar nombre/posición), lee destacados `is_featured` ≤8 reales (si no hay productos, items vacío), arma `HomeContent` desde `shopHomeMocks` (links `#`→`none`, `/catalogo`→`page: catalogo`, promo→categoría `gift-cards` si existe), inserta v1 `published` (`change_kind='seed'`, `published_at=now()`, `revision=1`) y v2 `draft` copia (`change_kind='save'`, `revision=1`); no toca `store_settings`; no siembra links legales; invalida `home:published`? Script fuera de request no puede `revalidateTag` (Next cache en proceso servidor); se documenta que en deploy el primer publish/seed debe correr con el server o reiniciar/TTL 300 s; alternativa runbook: seed antes de levantar app. | Idempotente; snapshot paridad día 1. |

**Concurrencia y edge cases.**
- `revision` es la del draft (guardado incrementa; publicar/restaurar exigen que coincida con el draft actual). Tras publicar, el nuevo draft nace `revision=1` (spec D7). Para que dos `publishHome({revision:1})` concurrentes sobre el draft inicial no publiquen dos veces (AC-HE-20), se combina el lock de fila con la guardia de no-op: el segundo, tras el lock, ve el nuevo draft con el mismo `contentHash` que la publicada vigente y devuelve `HOME_CONFLICT` (no audita). En el flujo normal (borrador editado → `save` deja `revision=2`), el segundo publish con `revision=1` ya falla por mismatch.
- Violación de `uq_page_one_draft`/`uq_page_one_published`/`unique(page_id,version)` → `23505` mapeado a `HOME_CONFLICT` (backstop); la TX hace `ROLLBACK` y no queda audit.
- `publishHome` con draft inválido → `HOME_INVALID` 422 con `fields`, sin escribir ni auditar. `restoreHomeVersion` con versión inexistente → 404 `HOME_VERSION_NOT_FOUND`. `saveHomeDraft` con `revision` vieja → 409 sin auditar.
- La auditoría usa `runAdminMutation` (`INSERT audit_log` en la misma TX): `action` = `home.draft_save` / `home.publish` / `home.restore` / `home.image_sign`; `entity_type='storefront_page'`, `entity_id=page.id`; `before/after` con `{ version, revision, contentHash, sections: string[] }` (nunca JSON completo ni PII); IP sanitizada por `sanitizeIp`; `audit_log` append-only ya tiene trigger.
- **Sin borrado de versiones** (historial íntegro). `restore` archiva el draft actual en vez de borrarlo.

**Trade-offs.** Lock por página+draft con `FOR UPDATE` serializa publicar/restaurar/save de `home` (bajo volumen admin, no impacta público); el costo es que un save largo (validación de destinos) retiene lock brevemente. Se descarta `optimistic` sin lock (carrera entre archivar/promover/crear draft) y se descarta guardar drafts fuera de `page_versions`. La guardia de no-op en publish evita doble versión idéntica y cumple concurrencia; costo: el editor deshabilita “Publicar” cuando no hay cambios respecto de la publicada (UX clara, sin error inesperado).

### D5 — Destinos, datos de la home, promociones y precios en lote

**Decisión (resolución en render, `src/features/shop-home/data/home-view.ts`):**

- **Mapa fijo `page`:** `home → /`, `catalogo → /catalogo`, `soporte → /soporte`, `carrito → /carrito`, `login → /login`, `cuenta → /cuenta`. `page` que no es clave fija se resuelve contra `content_pages` (`SELECT slug FROM content_pages WHERE slug = ANY($1) AND status='published'`): `/<slug>` si existe publicada; si no, el ítem se oculta (destino roto). La consulta se cachea por tag `content-pages` (mismo tag del helper legal de `paginas-html`; si su helper no expone resolución genérica, se usa un lector propio sobre `content_pages` con `unstable_cache` + tag `content-pages` — acoplamiento de solo lectura a la tabla, documentado y a alinear en Q1). Nunca se construye un path desde input sin pasar por allowlist/slug validado.
- **`product`:** se resuelve en batch `WHERE p.id = ANY($ids)` con la regla de visibilidad de Catálogo (`p.deleted_at IS NULL AND p.status='active' AND (p.category_id IS NULL OR (c.deleted_at IS NULL AND c.status='active')) AND EXISTS variante habilitada no borrada`). Visible → `/productos/<slug>`; no visible/borrado → se oculta el ítem (slide/ítem de promo/link/promo). El producto **agotado** (sin variante disponible en `v_variant_availability`) **sí** se muestra: `isAvailable=false` ⇒ texto “Agotado”, precio real y link al PDP (AC-HE-09); no se oculta y no hay compra directa.
- **`category`:** batch `WHERE c.id = ANY($ids) AND c.deleted_at IS NULL AND c.status='active'` → `/categoria/<slug>`; si no, se oculta.
- **`url`:** ya validada https en guardado; en render se valida de nuevo la forma (defensa contra fila envenenada: https, sin userinfo, sin `javascript:`/`data:`); inválida → se oculta; externa con `rel="noopener noreferrer"`.
- **`none`:** sin ancla; en footer se muestra como texto plano (`<span>`), en hero la imagen no es clickeable, en promos el ítem queda sin link, en menú extra no se renderiza como `<a>` (se omite si no hay destino navegable; documentado en UI).
- **Resolución por tipo en lote:** 1 query products + 1 query categories + 1 query `content_pages` (solo si hay destinos page) por request, deduplicando IDs; se resuelve una vez en `getHomeView` y también en `getShopChrome` (compartido vía `React.cache` sobre el set de destinos? Se resuelve en cada consumidor con dedupe por request; el presupuesto de chrome lo mide; si el mismo ID se pide en layout y page se usa la misma función cacheada por request `React.cache` para no duplicar queries).
- **Categorías del header (AC-HE-10):** `chrome.header.categories.items` trae `{ categoryId, icon, description }`; se lee `categories` en batch (`id, slug, name, status, deleted_at`), se oculta la categoría borrada/oculta, se conserva el orden del content, el nav muestra hasta 4 + “Ver todas” con href `/catalogo` (nunca `#`); `visible:false` o 0 ítems resueltos ⇒ bloque completo oculto. Desktop y menú móvil comparten la misma lista resuelta; icono y descripción salen del content; label de DB.
- **Categoría actual del producto promo:** se lee de `products/categories` en la misma query de productos (no del content; si cambia se actualiza, si desaparece se muestra sin categoría o se aplica regla de visibilidad de Catálogo).
- **Promociones (AC-HE-07/09):** `promotions.items` (0..8) con `ribbon` ≤40; se cargan productos en batch (1 query, `id = ANY($ids)`, regla de visibilidad + categoría + cover + `variant_ids` + `is_available`), se **omite** el ítem no visible, se conserva el orden del content, y el ribbon se muestra como cinta superior (sin tapar badge del producto si existiera; sin campos precio en content). Si no queda ninguno → sección no se monta.
- **Precios batch (≤3 queries totales para todas las variantes):** se agrega `resolveUnitPricesBatch({ variantIds, session, currency, db })` en `src/features/product-detail/lib/price-resolver.ts` (mismo archivo/propiedad, sin crear lógica de dinero nueva):
  - Query 1: `SELECT v.id, v.<slot_mode> AS mode, v.<slot_amount>::text AS amount, v.<slot_margin>::text AS margin_pct, v.cost_amount::text, v.cost_currency, (derivación SQL con `round_up_to_step`/`round(...,2)` y `(SELECT price_rounding_step FROM store_settings)`) AS derived_amount, ... FROM product_variants v JOIN products p ... WHERE v.id = ANY($1) AND v.deleted_at IS NULL AND v.is_enabled AND p.deleted_at IS NULL AND p.status='active'` — columnas del slot elegidas por allowlist según `audienceFor(session)` y `currency` validada (`PRICE_CURRENCY_INVALID` si no BOB/USD), igual que `SLOT_COLUMNS`; `derived_amount` se calcula en SQL solo si el slot es derived y hay costo (misma aritmética que `deriveAmount`).
  - Query 2: tasa FX más reciente (`loadLatestUsdToBobRate`) cuando alguna variante la necesita (cost currency ≠ slot currency) — una sola lectura para todo el lote.
  - Query 3 (solo si hay slots manuales con costo): `min_margin_pct` de `store_settings` y cálculo del mínimo por fila manual en SQL (mismo cálculo que `evaluateMarginRisk`: `amount < cost*(1+min_margin/100)`), devolviendo `at_risk` por variante. Sin costo no aplica.
  - Se reutilizan las funciones puras exportadas `convertCostToCurrency`, `assertNotBelowCost` (por variante, lanza `PRICE_BELOW_COST`) y el chequeo de margen (`PRICE_MARGIN_AT_RISK` si `at_risk`); mismo `ResolvedUnitPrice` (`priceMode`, `fxRateUsed`, `amount`, `currency`, `roleAudience`) para el mismo `resolveUnitPricesBatch` y contrato con `resolveUnitPrice` (una variante = subconjunto de 1; contract test de paridad).
  - Política de fallo: por variante, `VARIANT_NOT_FOUND`/`VARIANT_PRICE_INCOMPLETE`/`PRICE_MODE_INVALID`/`PRICE_MARGIN_AT_RISK`/`FX_RATE_MISSING`/`PRICE_BELOW_COST` se representan como resultado fallido para esa variante; el producto muestra el mismo estado de precio de catálogo (`CatalogErrorState`/copy de precio no disponible) o se oculta según la política de Catálogo vigente; nunca se inventa un monto. El "desde" se toma con `pickLowestPrice` (misma función del catálogo, a verificar/reutilizar de `price-resolver`/`PriceSlot`; si no está exportada, se agrega pura y se testea) sobre las variantes resueltas; producto con todas no disponibles ⇒ “Agotado” + precio real.
  - **Tarjeta:** `ProductCard` recibe props opcionales `ribbon?: string | null` y `displayPrice?: { amount, currency, isFrom } | { errorCode }` (sin romper catálogo: si no se pasa `displayPrice`, sigue montando `PriceSlot` como hoy). En la home se pasa `displayPrice` batch ya formateado con el formateador de moneda existente (`formatMoney`/`formatBs` del repo; reutilizar el mismo que usa `PriceSlot` para Bs/$ sin duplicar). No se monta `PriceSlot` en la home (AC-HE-04/16 budget). La tarjeta conserva CTA “Ver detalle”/“Ver producto” (no compra directa).
- **Bootstrap fallback (D9/D11):** si `getPublishedHome()` es `null` (sin seed), `getHomeView` usa `DEFAULT_HOME_CONTENT` + si no hay contenido publicado puede usar el fallback de destacados existente **solo bootstrap** (`loadFeaturedProducts`, sin productos mock si la DB no tiene); el layout usa `DEFAULT_HOME_CONTENT`. El seed es el responsable del día 1.
- **`{year}` (AC-HE-12):** `copyrightText` admite token literal `{year}`; el render reemplaza **todas** las ocurrencias por `String(new Date().getFullYear())` (año del request, no de build; como el HTML es no-store, correcto); test con `{year}` y año.

**Trade-offs**

| Opción | A favor | Contra | Veredicto |
|---|---|---|---|
| **A. Resolución batch server-side + `ProductCard` con precio precomputado** | Cumple presupuesto (0/4/8 promos = mismo nº de queries); misma math del resolver; HTML no-store por moneda | Duplica superficie de presentación de precio (card home vs PriceSlot catálogo); hay que mantener paridad con contract test | **Elegida** por spec D5. |
| B. `PriceSlot` por tarjeta | Reutilización total | 1 request/intervalo por tarjeta (hasta 8) → N+1, rompe presupuesto y p95 | Descartada explícitamente por spec. |
| C. Resolver cada variante con `resolveUnitPrice` en loop | Cero código nuevo | ~3 queries × variantes (hasta 8×3×3), rompe ≤3 de precios | Descartada. |
| D. Guardar precio/stock en content | — | Viola AC-HE-04 y datos volátiles | Prohibida. |

### D6 — Imágenes: Cloudinary firmado, URL https y assets

**Decisión.**
- **Tipo `ImageSource`** del contrato (`data/home-editable.types.ts`) con las tres variantes de spec:
  - `{ kind:"asset"; path }` con allowlist exacta: `/brand/logo.jpeg` y `/placeholders/*.svg` (validado contra `ASSET_ALLOWLIST` y patrón `/placeholders/[a-z0-9-]+\.svg`; cualquier otra ruta → 422 `HOME_IMAGE_INVALID`).
  - `{ kind:"cloudinary"; publicId; version:number|null; format:"jpg"|"png"|"webp"; width:number; height:number }`; `publicId` regex segura (segmentos `[A-Za-z0-9_-]+` separados por `/`, sin `..`, sin `?`/`#`, largo acotado), `width/height > 0` enteros razonables; la URL **no** se persiste: se construye con `resolveCover`/`buildCoverUrl` existente (`src/features/category-listing/lib/cover-url.ts`) usando `CLOUDINARY_CLOUD_NAME` (mismo patrón del catálogo) y `version`/formato; si `CLOUDINARY_CLOUD_NAME` inválido/ausente → fallback visual controlado (logo/placeholder) sin romper.
  - `{ kind:"external"; url; width; height }`; URL `https` ≤500, host válido (no vacío, sin userinfo, sin `javascript:`/`data:`, sin espacios), `width/height > 0`. El servidor **nunca** hace fetch de la URL (sin SSRF); el navegador obtiene `width`/`height` al cargar la imagen y si no carga el editor bloquea el guardado (AC-HE-05).
- **`signHomeImageUpload()`** (Server Action admin, D4): delega en el firmador compartido de `paginas-html` (`src/lib/cloudinary/sign-upload.ts`; helper exacto a confirmar en Q1). `home-editable` **no** implementa HMAC, no lee `CLOUDINARY_API_SECRET` fuera de lo que el firmador compartido haga server-side, no devuelve el secreto. La firma incluye `folder` (p. ej. `home/`), `timestamp`, `allowed_formats: "jpg,png,webp"`, `max_file_size: 5MB` y `transformation` de saneo según firma compartida; formatos aceptados **solo JPEG/PNG/WebP ≤5 MB** (se rechazan GIF/SVG/AVIF/HEIC en cliente y en validación; SVG solo assets locales de confianza). Si faltan `CLOUDINARY_CLOUD_NAME/API_KEY/API_SECRET` → `HOME_UPLOAD_UNAVAILABLE` 503; el editor deshabilita el dropzone con explicación y mantiene el modo “pegar URL https”.
- **Cliente del editor:** drag-and-drop o click; valida MIME/tamaño (UX, no frontera), pide firma, hace `POST` directo a `https://api.cloudinary.com/v1_1/<cloud_name>/image/upload` con campos firmados (`api_key`, `timestamp`, `signature`, `folder`, `allowed_formats`, `max_file_size`, `transformation`), muestra progreso; al recibir respuesta valida que `secure_url` empiece con `https://res.cloudinary.com/<cloud_name>/` y extrae `{ publicId: public_id, version, format, width, height }`; si algo no coincide → `HOME_IMAGE_INVALID` local (no guarda). Luego el editor pide `alt` (obligatorio, ≤160) y guarda el objeto en el content (aún sin publicar hasta “Guardar borrador”).
- **Render:** `<Image>` de `next/image` con `unoptimized` para Cloudinary/externo (patrón catálogo `product-card.tsx:30`), `width`/`height` persistidos, `sizes` adecuado, `priority` solo el primer slide del hero, resto lazy. Logo: `logo === null → /brand/logo.jpeg`; `onError` en cliente/`HeaderLogo` cae al fallback local `/brand/logo.jpeg` (sin ícono roto). Alt obligatorio en logo/slides; iconos de features/sociales usan el set existente con `aria-label`/texto.
- **Env:** `.env.example` documenta `CLOUDINARY_CLOUD_NAME/API_KEY/API_SECRET` (probablemente ya comentados; verificar/actualizar sin valores). `NEXT_PUBLIC_*` no lleva secretos.

**Trade-offs.** Guardar `{publicId, version, format, width, height}` en vez de URL permite cambios de host/transformaciones sin migrar contenido y evita URLs mutables; costo: el render necesita `CLOUDINARY_CLOUD_NAME` y `resolveCover`. Para URLs externas arbitrarias no se agregan `remotePatterns` (fuera de scope, patrón catálogo `unoptimized`), trade-off: sin optimización automática de Next; se documenta en deuda. No se valida la imagen del lado servidor (sin descarga) por SSRF: la protección es allowlist de tipos/tamaño en la firma + validación de URL/formato/client load; se documenta.

### D7 — Chrome, mobile, accesibilidad y puntos de extensión para `tema-sitio`

**Decisión.**

- **Layout:** `src/app/(shop)/layout.tsx` server component obtiene `chrome = await getShopChrome()` y renderiza `SkipLink` + `StoreHeader` + `<main id="contenido">` + `StoreFooter`. `StoreHeader`/`StoreFooter` siguen siendo client components conservados; sus props se redefinen a datos ya resueltos por el layout (sin importar `shopHomeMocks`):
  - `StoreHeader`: `categories` (`{ id, label, href, icon, description }[]`, hasta 4 visibles + “Ver todas” en el dropdown con link `/catalogo`), `menu` (links extra resueltos), `promo` (`{ id, message, ctaLabel, href, icon, active } | null`; inactivo/null no renderiza), `logo` (src/alt/width/height resueltos + fallback), `logoAlt`, `currencyLabel`, `sellableCurrencies`, `walletBalanceCentavos: number | null` (null se oculta; real se muestra formateado con el formateador existente), `cartCount` (badge sigue client-side desde `cart-store`, default 0 en SSR; no se agrega contador server-side).
  - `StoreFooter`: `logo`, `description`, `groups` (`{ title, links: { label, href|null }[] }[]` con links legales agregados desde `getPublishedLegalLinks()` — grupo `Legal` solo si hay al menos un link; no se duplica si el content ya trae grupo Legal: se combinan/omiten duplicados por href/label; no publicada = oculto; nunca `#`), `socials` (`{ network, label, url|null }[]`; `url:null` ⇒ icono sin `<a>` con `aria-label`), `copyright` (con `{year}` ya reemplazado o recibe `year`), `supportWhatsapp` (`href` `https://wa.me/<digitos>` o `null`; `null` oculta el ítem sin placeholder), `WordMark` se mantiene. Un grupo sin links renderizables se oculta; si no hay grupos quedan logo/descripción/copyright.
  - **Links legales (R2):** `getShopChrome` llama `getPublishedLegalLinks()` de `paginas-html` y agrega los links devueltos (`{ slug, label, href }`) al grupo `Legal` del footer (los labels fijos “Términos”/“Privacidad” y href `/<slug>` vienen del helper; no se reescriben). Si el content tiene grupo Legal con links `none` del seed, esos labels quedan como texto (no ancla) y los publicados aparecen como links reales; si ambos labels colisionan, prevalece el link publicado. Si no hay ninguno publicado, no hay grupo Legal agregado y ningún link queda con `href="#"`.
- **Mobile (AC-HE-10/30):** el header conserva el botón hamburguesa; el drawer móvil (`CategoryNav`/menú actual) muestra las mismas categorías resueltas (hasta 4 + “Ver todas”) y el menú extra; cierre por `Escape`, click fuera, focus trap y retorno de foco al botón; `aria-expanded`/`aria-controls`; scroll interno (`overflow-y-auto`, `max-h`) para listas largas; no hay interacción hover-only sin foco/teclado. Footer: en `<640px` una columna apilada, títulos con listas siempre visibles (no acordeones cerrados por defecto), targets táctiles ≥44px (`min-h-11`), `min-w-0 break-words` para textos largos, sin overflow horizontal en 375/768/1280.
- **Accesibilidad (AC-HE-30):** WCAG AA 2.1: contraste ≥4.5:1 texto normal / ≥3:1 grande y UI con tokens actuales (verificar pares usados en header/footer/editor; si un par falla, ajustar solo el token/clase necesaria respetando lenguaje visual); `SkipLink` al inicio enfocable; landmarks (`header`, `nav`, `main`, `footer`); foco visible (`focus-visible:outline-2 ring`), orden de tabulación natural; `aria-label` en iconos/botones sin texto, iconos decorativos `aria-hidden`; carrusel existente conserva `aria-roledescription`, controles con labels, `aria-live` existente, pausa en hover/focus, respeta `prefers-reduced-motion` (sin autoplay o intervalo largo), flechas/dots ocultos con 0/1 slide; animaciones <300ms; sin CLS (width/height en imágenes, aspect ratios reservados); reordenar en editor con botones subir/bajar accesibles y `aria-live` para confirmaciones; errores con `role="alert"`/`aria-describedby`; dropzone accesible por teclado con input file etiquetado.
- **Carrusel (AC-HE-13):** `HeroCarousel` mantiene su implementación y suma `durationMs` por slide (cada slide puede tener su tempo; el temporizador usa el `durationMs` del slide activo, `autoplay` global; si `autoplay=false` o reduced-motion, no hay autoplay), `priority` en la primera imagen y lazy en el resto, pausa en hover/focus ya existente, controles solo con >1 slide, slides `active:false` excluidos antes de pasar al carrusel, sin CLS (dimensiones de imagen persistidas).
- **Extensión `tema-sitio` (sin acoplarse):**
  - El chrome y la home consumen **solo tokens semánticos/variables CSS existentes** (`bg-bg`, `bg-surface`, `text-text`, `text-muted`, `bg-action`, `border-surface`, `--color-*`, `--font-*`); no se agregan hex/fuentes hardcodeadas en componentes nuevos; cualquier color de campaña proviene de imagen del admin o de tokens existentes, no de un campo de estilo en `HomeContent` (schema estricto sin colores/tipografías).
  - Ganchos estables `data-chrome="header"`, `data-chrome="footer"`, `data-section="hero|promotions|why_us|payments"` para que `tema-sitio` aplique overrides CSS sin tocar data-fetching ni el schema.
  - Dependencia unidireccional: `tema-sitio` (futuro) conoce tokens/ganchos; `home-editable` no importa nada de él. El editor de home no edita estilos.
  - `WordMark` y `CategoryIcon` existentes se reutilizan sin cambios de contrato.

**Trade-offs.** Conservar `StoreHeader`/`StoreFooter` client evita reescribir búsqueda, selector de moneda, drawer y auth visuals; costo: el chrome depende de props bien resueltas y de hidratación para `cartCount`/moneda preferida (ya existente). Mover el chrome al layout elimina 10 instancias duplicadas y unifica datos; riesgo: cambios de layout afectan 11 rutas → tests HTTP/render de muestra + `rg` de imports.

### D8 — Admin: editor, preview (401/403/200), header roto y acciones

**Decisión.**

- **Rutas:** `/admin/home` (página bajo `(admin)`, `dynamic = "force-dynamic"`, authz en layout + defensa en página con `getSession`: sin sesión `redirect("/login")`, no admin `redirect("/")`), `/admin/home/preview` (ver abajo), `/admin/configuracion` (dueño de `support_whatsapp`; el editor solo muestra el número actual en lectura con link allí; no duplica editor).
- **Preview `/admin/home/preview` (AC-HE-15):** se implementa como **Route Handler** `src/app/(admin)/admin/home/preview/route.ts` (los layouts de `(admin)` no envuelven route handlers, por lo que el handler decide el status exacto):
  1. `getSession()` + rol admin: sin sesión → `401` (JSON/texto claro + `WWW-Authenticate` no necesario; no redirige para cumplir 401); no admin → `403`; loguea eventos de seguridad (`authn_missing`/`authz_denied`, mismo sink que `requireAdmin`).
  2. Valida `?version=N`: si viene, entero `>=1`; si es inválido → 404/422; si es válido, se pasa a la página interna de preview.
  3. `NextResponse.rewrite(new URL("/admin-preview/home" + query, req.url))` con headers `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`. La página interna `src/app/(preview)/admin-preview/home/page.tsx` es `dynamic = "force-dynamic"`, `robots: { index:false, follow:false }`, revalida sesión admin (defensa en profundidad; si no admin → `notFound()`/redirect), lee la versión pedida del draft/histórico **sin usar `getPublishedHome()` cacheada** (consulta directa por `page_id`/`version`, `no-store`), arma `HomeView` + chrome en modo preview con banner visible “Vista previa — no publicado” y marca de destinos rotos/no publicados; el chrome de preview usa las mismas piezas pero los links no navegan a la pública (se renderizan como preview o con href deshabilitado) y no expone mutaciones. Si no hay draft, usa la publicada; si no hay ninguna, `DEFAULT_HOME_CONTENT`. La pública **jamás** lee draft, query `?preview` ni cookie de preview.
- **Editor (`/admin/home`):** `AdminHomeView` cliente con `getHomeEditorData()` inicial; muestra “Publicado vN” + “Borrador (revisión R)” + “Cambios sin guardar”; secciones reordenables (botones subir/bajar con label, `aria-live`), hero slides (agregar/quitar/reordenar, activo, `durationMs`, imagen/alt, destino), promociones (buscador server-side `searchHomeProducts` con debounce, estado activo/oculto marcado “se ocultará en el home”, categoría actual, ribbon ≤40, **precio real en solo lectura** con leyenda “precio de catálogo, no editable” — nunca input de precio/moneda), why_us (visible/título/subtítulo/features 1..6), payments (visible/label; ítems read-only derivados del catálogo actual), header (logo, logoAlt, menú extra ≤6, promo, categorías ≤8 con icon/description), footer (descripción, grupos/links con editor de destinos, redes con url nullable, copyright con ayuda `{year}`). Botones **Guardar borrador**, **Vista previa** (abre `/admin/home/preview` en pestaña), **Publicar** (deshabilitado si hay cambios sin guardar/errores/no hay cambios respecto de lo publicado), **Historial**; historial con versión/estado/autor/fecha/`change_kind`/`restored_from_version`, “Ver” → preview `?version=N`, “Restaurar” con confirmación → `restoreHomeVersion` (crea draft, no publica), sin “Borrar”. 409: banner “El borrador cambió en otra sesión” con “Recargar versión” y conservar copia local solo para comparar (sin sobrescribir).
- **Acciones** (`src/features/admin/actions/home.ts`, `"use server"`), contrato de la spec:
  - `getHomeEditorData()` → datos; 401/403.
  - `searchHomeProducts(query)` → lista; 401/403/429.
  - `saveHomeDraft(input)` → `{ ok:true, data:{ revision, savedAt } }` | error `HOME_INVALID` (422 + `fields`), `HOME_CONFLICT` (409), 401/403/429.
  - `publishHome(input)` → `{ ok:true, data:{ publishedVersion, newDraftVersion } }` | 409/422/401/403/429.
  - `restoreHomeVersion(input)` → `{ ok:true, data:{ draftVersion, restoredFrom } }` | 404/409/422/401/403/429.
  - `signHomeImageUpload()` → `{ ok:true, data:{ cloudName, apiKey, timestamp, folder, allowedFormats, maxBytes, signature } }` | 503 `HOME_UPLOAD_UNAVAILABLE`, 401/403/429.
  Los errores siguen `ActionErrorShape`/RFC 9457 del repo (`toActionError`, `correlationId`, `fields`); los códigos nuevos se agregan a `src/lib/errors/codes.ts` (`HOME_*`, `ERROR_HTTP_STATUS`: 422/409/404/503, `DEFAULT_TITLES`), sin renombrar existentes.
- **Guardar header roto — defensa en capas:**
  1. **Validación Zod estricta** en cliente (UX: errores inline con `aria-describedby` + resumen `role="alert"`, bloquea “Guardar”/“Publicar”) y **revalidación completa en servidor** (`HOME_INVALID` con `fields`); nada de patch parcial.
  2. **Vista previa** del home completo con el draft (y por versión), con banner y estado de destinos rotos; publicar exige draft guardado y sin errores.
  3. **Resolución segura en render:** destinos rotos/despublicados se ocultan (no 404/href roto); grupos/secciones vacías no se montan; `none` sin ancla; logos con fallback local; filas envenenadas no validan → `DEFAULT_HOME_CONTENT`.
  4. **Revalidación en publish:** aunque el draft haya quedado corrupto entre save y publish, `publishHome` valida antes de promover y rechaza con 422 sin tocar la publicada.
  5. **Valor por defecto seguro:** `DEFAULT_HOME_CONTENT` (chrome mínimo sin IDs: hero/footer/why_us/payments estáticos, promociones/categorías vacías, promo null) y botón “Restaurar contenido por defecto” que carga el default en el draft (requiere guardar/publicar; no borra historial).
  6. **Recuperación:** historial permite restaurar una versión publicada anterior (crea draft → publicar) sin mutar historia; rollback de contenido documentado en runbook.
- **Seguridad (AC-HE-23/24/29):** todas las acciones hacen `runAdminMutation` (sesión → rol admin → rate limit 30/min; firma 10/min con bucket propio) → Zod → TX mutación+audit; `getHomeEditorData`/`searchHomeProducts`/preview reutilizan `requireAdmin`/`getSession` y registran logs de seguridad. IDOR/BOLA: las acciones solo operan sobre `storefront_pages.slug='home'` (no reciben `pageId` libre); `version` se valida perteneciente a `home`. XSS: React escapa todo texto; sin `dangerouslySetInnerHTML` nuevo; destinos `url` validados https y `rel="noopener noreferrer"`; no fetch de URLs de usuario. CSRF/origen: Server Actions + verificación del patrón existente; no hay mutaciones por GET. Audit sin JSON completo ni PII; IP sanitizada. Sin secretos en respuestas/DOM/logs; `api_secret` nunca devuelto.

**Trade-offs.** Preview como Route Handler + rewrite: permite 401/403 exactos sin tocar `(admin)/admin/layout.tsx` (fuera del Paths en scope) y mantiene la URL `/admin/home/preview` con página interna reutilizable; costo: una capa de rewrites y doble check de sesión (defensa en profundidad, costo 1 query de sesión). Alternativa (page directa bajo `(admin)`) devolvería redirect 307 para customer (incumple AC-HE-15) — ver objeción O2 si el dev prefiere ampliar scope del layout. La validación estricta + preview + revalidación en publish pueden parecer redundantes, pero cada capa cubre un modo de fallo distinto (form vs estado de DB vs carrera).

### D9 — Migración de las 11 páginas `(shop)` y limpieza de mocks de chrome

**Decisión.**
- `src/app/(shop)/layout.tsx` pasa a ser async y renderiza chrome real (D3/D7).
- Las 11 páginas de `(shop)` (`page.tsx` home, `catalogo`, `categoria/[slug]`, `productos/[slug]`, `carrito`, `checkout`, `checkout/pago`, `checkout/pago/[token]/qr`, `pedido/[token]`, `pedido/recuperar`, `soporte`) eliminan `<StoreHeader>`, `<StoreFooter>` y su contenedor wrapper de chrome; dejan el contenido dentro de `<main>` provisto por el layout (sus `Suspense` y `main` propios se ajustan para no duplicar landmarks; conservan su contenido).
- Dejan de importar `shopHomeMocks` para chrome. En `soporte/page.tsx` se elimina el uso de `shopHomeMocks` (chrome) y se conserva `supportMocks` para copy/trustFeatures propios; `getSupportContact` + `buildSupportChannels` siguen alimentando los canales de soporte de esa página (ya existentes).
- `shopHomeMocks` **no se borra**: queda como fixture del smoke de catálogo y fuente del seed. `data/shop-home.ts` no se usa en runtime del home/layout (assert de test/grep).
- **Checkout legal:** el footer del checkout ahora es el del layout (links legales correctos vía helper). Dentro de `CheckoutViewClient`/`CheckoutPaymentClient`, las páginas `checkout/page.tsx` y `checkout/pago/page.tsx` hoy derivan `termsHref`/`privacyHref` de `shopHomeMocks.footerGroups` con fallback `"#"` (verificado en `checkout/page.tsx:41-42`, `checkout/pago/page.tsx:43-45`). Deben pasar a leer `getPublishedLegalLinks()` (helper de `paginas-html`) y pasar los hrefs publicados; **Objeción O1:** esos componentes cliente reciben `termsHref: string`/`privacyHref: string` y están fuera del Paths en scope (`src/features/checkout/components/**`), por lo que no se puede ocultar el link si la página no está publicada sin tocar su contrato (nullable). `tasks.md` marca esta tarea bloqueada hasta decisión; no se usa `#`.
- **Emails:** `emails/**` no requiere cambios de código en este apply (ya sin mocks/TU_NUMERO; el enlace legal del correo corresponde a `plantillas-correo`/`paginas-html`; ver Objeción O3). Se corre `test:email` como regresión y `rg TU_NUMERO|buildWhatsAppHref` (incluye `emails/`).
- **Soporte/WhatsApp:** helper en `src/lib/support/contact.ts` (o reutilización directa de `getSupportContact` + `buildSupportChannels`) expone para el layout `supportWhatsappHref` a partir de `store_settings.support_whatsapp` (E.164 existente, columna ya creada por baseline con CHECK); `NULL` → `null` (footer oculta WhatsApp). No se agrega default ni se toca el editor de configuración.
- **Proxy:** sin cambios (`"/"` ya en `NO_STORE_PREFIXES`); se mide/verifica con test HTTP/RSC y `?_rsc=`.

**Trade-offs.** Tocar 11 páginas es ruido mecánico pero elimina 22 callers y datos mock; hacerlo en una tarea dedicada con `rg` de verificación evita derivas. Riesgo de doble `<main>`/layout roto se cubre con tests de render y revisión manual de 3 páginas muestra.

### D10 — Presupuesto de consultas y observabilidad

- **Presupuesto (spec §Presupuesto):** home anónimo ≤14 SQL; logueado ≤16; chrome en otras páginas `(shop)` ≤3 cache miss / ≤2 cache hit (+ queries propias de la página); promociones 0/4/8 productos mismo número (≤2 productos + ≤3 precios); p95 local objetivo ≤500 ms (se registra en verify, no gate si entorno ruidoso).
- **Contador de queries en tests:** wrapper del `Pool` (patrón existente de tests de catálogo; verificar helper y reutilizar) registrando `query()` por request/render; render RSC o función de datos; falla si supera presupuestos; `EXPLAIN` de las queries nuevas en verify; sin `SELECT *`.
- **Cache hit de `home:published`:** 0 queries de contenido; `getPublishedLegalLinks` cacheado por `content-pages` (≤1 query por miss/instancia, propiedad de `paginas-html`); `getPublishedHome` no cachea fallback.
- **Logs:** eventos estructurados con `correlationId` (patrón existente de logging): `home.published.error`, `home.content.invalid`, `home.cache.invalidate_failed`, `home.support.error`, `home.destination.broken` (solo `kind`, sin datos de usuario), `authn_missing`/`authz_denied`/`rate_limited` (sink de seguridad existente), `home.promotions.error` (si falla la carga de productos/precios; sección oculta). Auditoría de acciones admin en `audit_log` por `runAdminMutation`.

### D11 — Estrategia de tests (fuente única: constitución → Testing)

- **Unit (nivel 1):** schema Zod estricto: contrato válido round-trip (`seed`), `schemaVersion != 1`/forward, tipo de sección desconocido/duplicado, clave extra en cualquier nivel, IDs inválidos, límites exactos 0/máximos y excesos (§D12) con path, JSON >256KB, claves de precio prohibidas en cualquier profundidad, `HOME_INVALID`; validación de destinos (formas, URLs `#`/`//`/`javascript:`/`data:`/`http:`/userinfo, allowlist page fija y `content_pages` publicadas, asset allowlist, public_id seguro, alt vacío); canonicalización/`contentHash`; `{year}`; resolución de secciones vacías/rotas/`none`; `pickLowestPrice`/paridad batch vs single de precios (manual/derived, BOB/USD, client/reseller, FX missing/margin at risk); config de firma (delegación, sin secreto).
- **Integración PG (nivel 2, BD `playnex_designhome_test` en `playnex-pg-test`):** `test:migrations`/`test:pg`/grants; seed idempotente (2ª corrida no-op; snapshot paridad mock; 8 categorías; destacados reales; no toca settings; no inventa productos); save/publish/restore con `audit_log` en TX; concurrencia real: dos saves misma revision → 1 OK + 409, dos publishes → 1 efecto, save vs publish → 1, sin drafts/publicados duplicados, perdedor no audita; restore crea draft `change_kind='restore'`, `restored_from_version`, `revision=1`, publicada intacta, fila histórica inmutable, 404 versión inexistente, 409 revisión vieja; authz 401/403 en actions/preview/search/firma sin escritura ni audit; 409/422 no auditan; `audit_log` UPDATE/DELETE fallan (grants/trigger); presupuesto de queries con contador; fallbacks (sin published, DB caída → default+log, productos/precios caídos → sección oculta, support null → sin WhatsApp, helper legal `[]` → sin grupo Legal); preview draft vs pública (centinela; pública no lo contiene; `?version`; noindex/no-store; 401/403/200).
- **Contract/E2E/UI local:** RTL/HTTP del layout y home (secciones ordenadas/visibles, 200 con todas ocultas + h1 sr-only, header categorías 4+ver todas/ocultas, promo activa/inactiva, logo fallback, footer `none`/social null/WhatsApp/legales/{year}, carrusel durationMs/autoplay/reduced-motion/pausa/0-1 slides/priority, agotado muestra Agotado+precio+PDP, chrome único en 11 páginas sin doble header/footer ni hydration errors); componentes admin (errores inline, reorder teclado, dropzone deshabilitado sin Cloudinary/modo URL, conflict UI, preview/history/restore, no inputs precio/moneda, WhatsApp solo lectura con link a `/admin/configuracion`). E2E con browser local (Playwright si el repo lo tiene; si no, comandos/HTTP tests del repo) para editor→preview→publish→público y móvil 375/768/1280 sin overflow + a11y (labels/roles/foco/contraste AA).
- **Seguridad:** XSS/URLs; sin `dangerouslySetInnerHTML` nuevo; sin fetch server-side; secreto ausente en respuestas/DOM/logs; IDOR (`pageId` no aceptado; versión de otra página falla); CSRF/origen; rate limit (30/min y 10/min con 429 + Retry-After); `rg TU_NUMERO|buildWhatsAppHref` = 0 en `src`, `data`, `emails`; logs sin PII/secretos.
- **No-regresión:** `npm run test:home-editable` (nuevo, vía `scripts/run-home-editable-tests.mjs`), `test:admin-suite`, `test:catalogo`, `test:storefront`, `test:integration`, `test:unit`, `typecheck`, `lint`, `build`, `sdd:verify`. Smoke de catálogo (`shopHomeMocks.products` 24–30) sigue verde; correos compilan sin `buildWhatsAppHref`/`TU_NUMERO`.
- **Mutación:** no obligatoria (spec); si el gate del repo corre, acotar a `schema`/destinos y reportar; el invariante de precio se cubre con negativos.
- **Tests en scope:** `tests/home-editable/**`, `tests/admin/**`, `scripts/run-home-editable-tests.mjs`; usar la BD `playnex_designhome_test` (la del worktree; los tests deben aceptar `DATABASE_URL_TEST`/DSN de test sin tocar prod; en apply/verify adaptar el nombre de BD de test de spec `playnex_spechome_test` al DSN del entorno, documentado como desvío operativo). En CI no hay Cloudinary: firma con env de prueba + checklist manual del upload (R1).

## 3. Archivos previstos (orientativo)

- `db/migrations/NNNN_home_editable.sql`, `db/schema.sql`, `.cursor/skills/database/schema/schema.sql`, `db/SCHEMA-NOTES.md`
- `scripts/seed-home-editable.mts`, `scripts/run-home-editable-tests.mjs`, `package.json` (scripts `seed:home-editable`, `test:home-editable`)
- `data/home-editable.types.ts`, `data/home-editable.ts` (`DEFAULT_HOME_CONTENT`, límites, allowlist assets, mapa fijo page, `PAYMENT_METHOD_ITEMS` read-only derivada de `shopHomeMocks.paymentMethods`/constante), `data/shop-home.ts` (solo se mantiene como fixture/seed; no runtime)
- `src/lib/errors/codes.ts` (5 códigos nuevos + status/títulos), `src/lib/cache/home-tags.ts`, `src/lib/support/contact.ts`
- `src/features/shop-home/content/schema.ts`, `content/validate.ts`, `content/canonical.ts` (o en un módulo `content/**`)
- `src/features/shop-home/data/home-published.ts`, `data/home-view.ts`, `data/chrome.ts`, `data/destinations.ts`, `data/promo-products.ts`
- `src/features/product-detail/lib/price-resolver.ts` (additivo: `resolveUnitPricesBatch` + export puro reutilizable; sin tocar `resolveUnitPrice`)
- `src/features/shop-home/components/store-header.tsx`, `store-footer.tsx`, `home-view.tsx`, `hero-carousel.tsx`, `products-section.tsx`, `product-card.tsx` (props opcionales ribbon/precio batch), `why-us-section.tsx`, `payment-methods.tsx`, `category-nav.tsx`, `header-utility-bar.tsx`, `promo-banner.tsx`, `skip-link.tsx`
- `src/features/admin/data/home.ts`, `data/home-products.ts`, `data/home-image.ts`, `data/home-schemas.ts` (o `home/**`); `src/features/admin/data/admin-mutation.ts` (additivo); `src/features/admin/actions/home.ts`; `src/features/admin/components/admin-home-view.tsx` y subcomponentes `admin-home-*.tsx`; nav/sidebar entry `/admin/home` (patrón actual de `admin-shell`/sidebar)
- `src/app/(admin)/admin/home/page.tsx`, `src/app/(admin)/admin/home/preview/route.ts`; `src/app/(preview)/admin-preview/home/page.tsx`; `src/app/(shop)/layout.tsx`, `src/app/(shop)/page.tsx` y las 10 páginas restantes de `(shop)`
- `emails/**` solo si se aprueba O3; `src/features/checkout/components/**` solo si se aprueba O1; `src/app/globals.css` solo si falta un ajuste de token para AA

## 4. Trade-off consolidado

| Dimensión | Decisión | Costo / riesgo aceptado | Mitigación |
|---|---|---|---|
| **Acoplamiento a `paginas-html`** | Consumo de firmador, `getPublishedLegalLinks()` y lectura de `content_pages` para destinos `page` | Depende del apply/merge de `paginas-html`; ruta/export exactos del firmador y helper y eventual lector de página publicada sin confirmar (Q1) | Adaptador único (`data/legal.ts`/`data/image-upload.ts`/`data/destinations.ts`) para cambiar import en un punto; contrato ya sellado en `specs/paginas-html/spec.md`; sin copiar HMAC ni lógica legal |
| **Acoplamiento a `tema-sitio`** | Solo tokens CSS existentes + `data-*` hooks; schema sin estilos | Un tema futuro podría requerir nuevos slots visuales | Inversión unidireccional; documentado en D7 |
| **Modos de fallo** | Default `DEFAULT_HOME_CONTENT` si DB/contenido falla; destinos rotos ocultos; promo caída oculta sección; support null oculta WhatsApp; legal `[]` sin grupo; upload 503 → URL https | Fallback sirve chrome mínimo (no “última buena”); requiere logs/alertas | Logs `correlationId`; TTL 300 s; tests de fallo (AC-HE-31) |
| **Reversibilidad** | Migración aditiva; sin DROP/TRUNCATE; restore crea draft sin mutar historia; sin DELETE de versiones; rollback de columnas documentado con dump+OK | Columnas quedan si se revierte código (inocuas) | Runbook; backups de plataforma |
| **Mantenimiento a 2 años** | Documento JSON versionado con Zod y canónico; `page_versions` como historial; `shopHomeMocks` congelado como fixture/seed; tipos públicos en `data/home-editable.types.ts` | `page_versions.content` mixto (home JSON + futuras páginas HTML); cambios de schema requieren `schemaVersion` y transformación | `schemaVersion` explícito + rechazo forward; canonicalización; tests de contrato |
| **Carga multiplicada** | Chrome en layout único; `home:published` cacheado en hit (0 queries); batched destinations/products/prices; Chrome budget ≤2/3 | Promos resuelven precios por request (no-store, correcto por D6); seed/administración serializa por fila | Contador de queries en tests; techo de ítems; `EXPLAIN` en verify; TTL |

## 5. Objeciones al spec sellado (3 partes) — no se edita el spec

### O1 — Links legales dentro de checkout: componentes cliente fuera del Paths en scope

- ❌ **Qué está mal:** la spec exige que los links legales del sitio salgan de `getPublishedLegalLinks()` y que “no publicada = oculto, nunca `#`”, pero `src/features/checkout/components/**` no está en `Paths en scope`; `CheckoutViewClient` y `CheckoutPaymentClient` hoy reciben `termsHref`/`privacyHref` como `string` obligatorio, y las páginas `checkout/page.tsx:41-42` y `checkout/pago/page.tsx:43-45` caen a `"#"` cuando el grupo Legal no está en el mock. Aunque la página pase `null`, el componente fuera de scope no tiene contrato nullable para omitir el link.
- 💡 **Por qué:** sin ampliar el scope, la única forma de compilar sin tocar componentes cliente es pasar un string (posiblemente `#` o una ruta 404), lo que viola el “nunca `#`/oculto si no publicada” en checkout aunque el footer/header cumplan.
- ✅ **Mejor alternativa:** ampliar `Paths en scope` con `src/features/checkout/components/checkout-view-client.tsx` y `checkout-payment-client.tsx` (cambio aditivo: `termsHref?: string | null`, `privacyHref?: string | null`; si null, renderizar el texto sin anchor o omitir el ítem) y pasar los hrefs publicados desde `getPublishedLegalLinks()` en las páginas checkout. Mientras el dev no decida, `tasks.md` marca T-LEGAL-CHECKOUT como bloqueada y no la ejecuta el apply; la alternativa de respaldo es dejar los links de checkout como deuda explícita (sin usar `#` nuevo).

### O2 — Preview `/admin/home/preview`: 403 para customer/reseller vs layout admin que redirige

- ❌ **Qué está mal:** AC-HE-15 pide customer/reseller → 403 en `/admin/home/preview`, pero la ruta bajo `src/app/(admin)/admin/**` hereda `src/app/(admin)/admin/layout.tsx`, que hoy hace `redirect("/")` para no-admin (307), y ese layout no está en `Paths en scope`. Una `page.tsx` bajo `(admin)` nunca puede devolver 403 a un customer sin tocar el layout o el mecanismo de auth.
- 💡 **Por qué:** el layout corre antes que la página; el status HTTP queda en 307 y el test de AC-HE-15 (403) falla, o habría que tocar un archivo fuera de scope (`admin/layout.tsx`).
- ✅ **Mejor alternativa:** implementar `/admin/home/preview` como **Route Handler** en `src/app/(admin)/admin/home/preview/route.ts` (los route handlers no se envuelven por el layout; el handler valida `getSession`/rol y devuelve 401/403 exactos, luego `NextResponse.rewrite` a una página interna de preview bajo `src/app/(preview)/**` que además revalida admin). Es parte del Paths en scope (`src/app/(admin)/admin/home/**`, `src/app/(preview)/**`) y no requiere tocar `admin/layout.tsx`. Alternativa si el dev prefiere página tradicional: ampliar scope con `src/app/(admin)/admin/layout.tsx` o aceptar redirect 307 para no-admin. Recomendación: route handler + rewrite (diseño D8).

### O3 — Enlaces legales del correo (`emails/**`) vs propiedad de `plantillas-correo`/`paginas-html`

- ❌ **Qué está mal:** el contexto dice que `home-editable` consume `getPublishedLegalLinks()` y los paths incluyen `emails/components/email-shell.tsx` y `emails/lib/email-links.ts`, pero `specs/plantillas-correo/spec.md` ya está en `main` y `paginas-html` D16 declara que el renderer real de `plantillas-correo` consume el helper y que `paginas-html` no edita `emails/**` en su apply; hoy `EmailShell` no renderiza links legales y no existe `getPublishedLegalLinks()` en main. Hacer que `EmailShell` (componente sync usado por `email dev` y previews sin DB) importe un DAL server-only con `unstable_cache` rompería la preview/`email dev` o forzaría un contrato nuevo de props no especificado.
- 💡 **Por qué:** `emails/**` pertenece al renderer de `plantillas-correo` (ya en main); `paginas-html` provee el helper; sólo el renderer productivo (donde hay request/DB) puede consumirlo y resolverlo a URLs absolutas con `NEXT_PUBLIC_APP_URL`. `home-editable` ya cumple su parte (`rg TU_NUMERO|buildWhatsAppHref` = 0 en `emails/` y el footer público con links reales).
- ✅ **Mejor alternativa:** dejar `emails/**` como **solo verificación/regresión** en `home-editable` (sin cambios de código); el enlace legal del correo se cierra en la integración `plantillas-correo` + `paginas-html` (renderer productivo llama `getPublishedLegalLinks()` y pasa URLs absolutas; previews omiten links legales como ya documenta `email-shell.tsx`). Si el dev quiere que `home-editable` agregue el prop opcional `legalLinks` a `EmailShell` y lo cablee en el renderer, primero enmendar el contrato en `specs/plantillas-correo` y ampliar el scope a `src/features/checkout/lib/email/**` (fuera del Paths actual).

## 6. Preguntas abiertas (máximo 3)

1. **Q1 — Contrato de import de `paginas-html`:** `specs/paginas-html/spec.md` fija `src/lib/cloudinary/sign-upload.ts` para el firmador (nombre del export a fijar en su design) y `getPublishedLegalLinks()` sin ruta de módulo exacta (su scope es `src/features/content-pages/**`). ¿Cuál es la ruta/export exactos para consumir el firmador y el helper legal, y `paginas-html` se mergea antes que `home-editable`? Además, para validar destino `page` contra `content_pages` publicadas y resolver preview/destinos, ¿`paginas-html` expone un lector reutilizable o `home-editable` consulta `content_pages` (solo lectura) directamente? Sin esto el apply no puede compilar ni cerrar AC-HE-34/35.
2. **Q2 — O2 (preview 403):** ¿Se aprueba el Route Handler `/admin/home/preview` con rewrite a preview interno bajo `(preview)` (mantiene scope y logra 401/403/200 exactos), o prefiere ampliar scope con `src/app/(admin)/admin/layout.tsx` / aceptar 307 para customer? (recomendación: Route Handler + rewrite).
3. **Q3 — O3 (correo):** ¿`emails/**` queda como solo verificación (el enlace legal del correo lo cierra `plantillas-correo` + `paginas-html`), o se enmienda `specs/plantillas-correo` y se agrega el prop `legalLinks` a `EmailShell`/renderer dentro de esta feature? (recomendación: solo verificación; no tocar `emails/**`).

## 7. Deuda técnica explícita (alineada al spec)

- Ítems de “Métodos de pago” no editables (solo visible/orden/label); los ítems siguen el catálogo/constante read-only.
- Sin grilla de categorías en el cuerpo (la “sección de categorías” es el nav del header).
- Seed no crea los 30 productos mock: si la DB no tiene productos/destacados, la sección de promociones se oculta y el día 1 no es idéntico al mock; el seed usa `is_featured` una vez.
- Precios históricos en preview de versiones viejas: la preview muestra precios actuales (no snapshot de precios).
- Preview no compartible sin sesión admin.
- URLs externas de imagen se renderizan con `next/image unoptimized` sin optimización/remotePatterns (patrón catálogo); sin fetch server-side (sin SSRF).
- `checkout` legal y `emails/**` según resultado de O1/O3.
- `cartCount` sigue hidratado en cliente desde `cart-store`; no se agrega contador server-side en el layout.

## 8. Checkpoint

Diseño **no sellado**, pendiente de aprobación del dev. Las tareas están en `specs/home-editable/tasks.md`, agrupadas en bloques de <400 líneas con trazabilidad AC-HE-01..35. No se inicia `apply` hasta OK explícito.

## Decisiones 2026-12-14

> Decisiones tomadas por el DEV al iniciar `apply` (pedido textual). No contradicen ningún AC: se registran acá sin re-sellar `spec.md`.

- **O1/O3 — Enlaces legales ausentes nunca detienen ventas ni correos.** Si faltan enlaces legales publicados (`getPublishedLegalLinks()` devuelve `[]` o solo uno), **nunca** se bloquea ni se redirige el checkout, ni se bloquea el envío de correos transaccionales. El enlace simplemente se omite (sin `href="#"`), el sistema registra un aviso estructurado (`home.legal_links.missing`) y el admin ve una advertencia en `/admin/home`. Una edición de contenido no puede detener las ventas. Se aplica en footer/checkout (hrefs nullable en `CheckoutViewClient`/`CheckoutPaymentClient`) y en el panel admin; `emails/**` no se modifica en este apply (solo verificación de regresión).
- **O2 — Preview.** Se mantiene el Route Handler `/admin/home/preview` + rewrite a `(preview)/admin-preview/home` para devolver 401/403/200 exactos sin tocar `admin/layout.tsx`.
- **Q1 — Rutas de import reales de `main`.** Se consumen los activos ya presentes en `main`: `getPublishedLegalLinks()` desde `src/features/content-pages/data/legal-links.ts`, `signCloudinaryUpload` desde `src/lib/cloudinary/sign-upload.ts` (firmador compartido; sin HMAC propio), sanitizador server-only en `src/lib/html/sanitize.ts` (solo si se requiere HTML; el home no persiste HTML crudo) y tag `CONTENT_PAGES_TAG` desde `src/lib/cache/content-tags.ts`. Para destinos `page` contra `content_pages` publicadas, lectura SQL parametrizada de solo lectura con tag `content-pages` (mismo contrato de cache), sin crear un helper nuevo en `src/features/content-pages/**` ni tocar archivos de `paginas-html`.

## Lectura (prueba)

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
Lectura: .cursor/rules/sdd-pipeline.mdc 1a6e1e24
