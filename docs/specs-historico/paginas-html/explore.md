# Explore — `paginas-html`

| Campo | Valor |
|---|---|
| Feature | `paginas-html` — páginas HTML libres (admin) + editor reutilizado para descripción de producto + versionado/auditoría + ruta pública |
| Worktree / rama | `/root/proyectos/playnex-spec-paginas` · `spec/paginas-html` |
| Base | `origin/main` @ `d81cb8e` (`docs(specs): registrar deuda AC-PERF-02 p1 en admin-core/STATUS.md`) |
| Tipo de fase | Solo lectura: no se tocó `src/**`, `db/**`, `emails/**`, `tests/**` ni configs |
| Runtime declarado | Next.js **16.4.6** (Active LTS según `nextjs-reference/references/versiones-seguridad.md`), App Router, **self-hosted**: `output: "standalone"` (`next.config.ts:5`) + `Dockerfile` multi-stage (`node server.js`), deploy con Dokploy/Traefik. Migraciones como paso de deploy aparte, nunca en boot (`scripts/dbmate.mjs:3-13`) |

> Esta fase NO propone diseño. Solo reporta lo que hay, con evidencia `archivo:línea`, y el hueco entre lo pedido y lo existente.
>
> **Actualización por reconciliación (2026-12-14, R1–R3/R5).** El relevamiento de abajo describe `origin/main` al momento original; las decisiones firmes de reconciliación lo corrigen así:
> - `specs/plantillas-correo` y su implementación **ya están en `main`** (main hoy llega a `0023`); el patrón `expectedVersion` + historial append-only + preview ya no vive "fuera de main". El correo real / `src/lib/email/render.ts` consume el helper `getPublishedLegalLinks()`.
> - **R1:** `paginas-html` es dueña de `content_pages`/`content_page_versions`, del sanitizer, de `SanitizedHtml`, del firmador Cloudinary compartido (`src/lib/cloudinary/sign-upload.ts`) y del helper `getPublishedLegalLinks()`. `home-editable` consume sanitizer/`SanitizedHtml`/firmador (su `signHomeImageUpload` delega); no duplica sanitizer ni firmador.
> - **R2:** el **footer es de `home-editable`** (grupos y links editables); `paginas-html` **no** crea `SiteFooter`, no toca `StoreFooter`, las 11 páginas shop ni `(auth)/layout.tsx`; solo ofrece el helper. Los AC de footer pasan a "links legales desde páginas publicadas vía el footer de `home-editable`; no publicada = oculto". Correo sigue usando el helper.
> - **R3:** `storefront_pages`/`page_versions` quedan **reservadas para `home-editable`; no tocar** (dejan de ser "legacy muerto"). El slug `home` entra en `RESERVED_SLUGS`.
> - **R5:** ninguna spec fija número de migración: se usa `NNNN_content_pages.sql`/`NNNN_seed_legal_pages.sql`, siguiente libre al mergear (main hoy `0023`); los tests calculan la última migración dinámicamente.

---

## Memoria previa consultada

Consultada por el orquestador sobre el proyecto Engram `playnexstore`:

- `mem_context` → `plantillas-correo` tenía implementación en la rama `feat/plantillas-correo` al momento del relevamiento; **a la fecha de reconciliación ya está en `main`** con patrón **versionado (`version` + `expectedVersion`) + historial append-only + auditoría en la misma TX** y migración de email templates aplicada (main llega a `0023`). El patrón es reutilizable dentro de `main`; la numeración de la feature se rige por R5 (`NNNN_<nombre>`, siguiente libre al mergear).
- `mem_search` por "páginas legales / términos / privacidad / footer HTML" → sin resultados.
- `mem_search` por "expectedVersion 409" → sin resultados.
- Ninguna memoria contradice al repo. El repo manda.

Verificación adicional hecha en esta fase (estructura del worktree y de la rama): `specs/paginas-html/` estaba **vacía**; `specs/plantillas-correo/` **hoy existe en `main`** (se actualizó en la reconciliación 2026-12-14).

---

## Blast radius (codegraph)

**Estado del índice:** el worktree `/root/proyectos/playnex-spec-paginas` tiene un directorio `.codegraph/` **vacío** (no hay índice propio). Las consultas se corrieron contra `/root/proyectos/ecommerce`, cuyo índice reporta base **`27f54ca`** (`merge(ops): ops/postgres-prod`). Esa base está **28 commits detrás** de `d81cb8e` (entre ellos `7d034f6 merge(admin): feat/admin-core`). Consecuencia medida: `src/features/admin/data/catalog-admin-commands.ts` tiene **122 líneas en el índice y 138 en el worktree**, y `src/features/admin/components/admin-product-drawer.tsx` difiere en **+350 líneas**.

→ **Uso que se le dio al grafo:** solo listas de consumidores/impacto (estructura estable). **Todo número de línea citado en este documento se verificó leyendo el archivo del worktree**, no el índice. Lo que el grafo no cubre (SQL, configs, specs, emails) se midió con `rg` y lectura directa.

Salidas usadas (resumidas a consumidores + archivos):

```
codegraph impact runAdminMutation   → 129 símbolos afectados
  callers directos en src/features/admin/application/* (fraud-settings, approve-refund,
  reject-refund, import-stock, config, set-customer-*), src/features/vemper/application/
  force-provider-sync.ts, y 14 archivos de tests (tests/admin/*, tests/catalogo/*,
  tests/pagos/*, tests/vemper/*).

codegraph callers insertAudit       → 20+ llamadores: chat/application/{close-request,
  request-refund, close-on-resolve}.ts, entrega/application/{deliver-manual,
  retry-failed-item, release-failed-item-stock, alert-stale-manual}.ts,
  cuenta/application/{google-auth, google-auth-flows}.ts, …

codegraph impact StoreFooter        → 34 símbolos; rutas consumidoras:
  /, /soporte, /catalogo, /categoria/:slug, /carrito, /checkout, /checkout/pago,
  /checkout/pago/:token/qr, /pedido/:token, /pedido/recuperar, /productos/:slug
  (+ `src/app/(auth)/layout.tsx`).

codegraph callers shopHomeMocks     → 12 archivos: emails/components/email-shell.tsx,
  y las 11 pages del storefront (todas leen `footerGroups`/`footerDescription`).

codegraph impact ProductInfo        → 5 símbolos: product-detail-client.tsx:40
  → src/app/(shop)/productos/[slug]/page.tsx:49 (ProductDetailBody).

codegraph impact loadProductDetail  → src/app/(shop)/productos/[slug]/page.tsx:12,49.

codegraph impact EmailShell         → 5 símbolos: emails/pedido-entrega-manual-pendiente.tsx:32,
  emails/credenciales-entrega-automatica.tsx:13. **Ningún consumidor en `src/`.**

codegraph impact adminDeps          → 136 símbolos (todas las Server Actions admin y
  los comandos de catálogo/clientes/proveedores).

codegraph callers invalidateCatalog → catalog-cache.ts (invalidateCatalogFx/Prices)
  + src/features/admin/data/admin-runtime.ts:3.
```

**Rutas de primer nivel (inventario del filesystem, no del grafo):** ver §9.

---

## 1. Admin — layout, guard, Server Actions, auditoría

### 1.1 Guard y decisión 401/403

- Layout: `src/app/(admin)/admin/layout.tsx:16-19` — `getSession()`; sin sesión → `redirect("/login")`; `session.role !== "admin"` → `redirect("/")`. No hay guard de cliente; el comentario del test lo exige (`tests/admin/authz-matrix.test.ts:66-72`: "el guard de cliente no protege el layout").
- Página admin concreta: `src/app/(admin)/admin/productos/page.tsx:1-9,72-73` declara `export const dynamic = "force-dynamic"` y defensa en profundidad (authz del layout + action).
- **401 vs 403 lo decide el orquestador de mutaciones**, no el layout: `src/features/admin/data/admin-mutation.ts:73-84` (`requireAdmin`): sin sesión → `UNAUTHENTICATED` (401) y log de seguridad `authn_missing`; rol ≠ admin → `FORBIDDEN` (403) y log `authz_denied`. Mapeo numérico en `src/lib/errors/codes.ts:113-209` (`UNAUTHENTICATED:401`, `FORBIDDEN:403`).
- Orden fijo documentado y ejecutado: `admin-mutation.ts:20-23` y `:148-190` — sesión → rol → rate limit → validación Zod → **TX { mutación + audit }** → invalidación de caché.
- Rate limit: 30/min por actor en memoria (`admin-mutation.ts:26-27,86-103`); la deuda multi-instancia ya está declarada en `specs/admin-core/spec.md:362`.

### 1.2 Server Actions existentes

- 17 archivos en `src/features/admin/actions/` (`category-actions.ts`, `product-actions.ts`, `variant-actions.ts`, `customer-actions.ts`, `fx-actions.ts`, `settings-actions.ts`, `orders.ts`, `refund-*.ts`, `import-stock.ts`, `void-stock-unit.ts`, …).
- Patrón: action fina → comando de caso de uso con `AdminDeps` reales (`src/features/admin/data/admin-runtime.ts:9-17`: `getSession`, `getIp` desde `x-forwarded-for`, `getPool()`, `invalidateCatalog`).
- Comandos: `src/features/admin/data/catalog-admin-commands.ts:35-119` — cada uno declara `action` (`catalog.product.create`, `catalog.variant.update`, …), `entityType`, `invalidate`. **No existe ninguna variante con versión/`expectedVersion` en `main`.**
- **Test que enumera las actions y exige simetría exacta:** `tests/admin/authz-matrix.test.ts:20-29` (set explícito de 48 actions) y `:68-76` (assert doble: action exportada sin entrada y entrada sin action = fallan). Agregar una action nueva **obliga** a tocar ese test; el test está en `test:admin-suite`.

### 1.3 `runAdminMutation` / `BusinessError` / catálogo de errores

- `runAdminMutation<S,T>` (`admin-mutation.ts:144-205`): recibe `raw: unknown`, Zod `strictObject`, `precheck`, `mutate(client, input, actor)`. El `INSERT INTO audit_log` se hace inline en la misma TX (`:165-177`) con `('user', userId, action, entityType, entityId, before::jsonb, after::jsonb, ip)`.
- `runAdminRead` (`:207-220`): misma authz, sin rate limit y **sin audit** (no se audita lectura).
- `failure()` (`:130-143`): `RateLimitedError` → 429 con `retryAfterSec`; `AdminValidationError` → `VALIDATION_FAILED` + `fields`; `BusinessError` → su `code`; violación única PG `23505` → `CATALOG_CONFLICT`; resto → `CATALOG_UNAVAILABLE` con `correlationId`.
- Errores de negocio: `src/lib/errors/problem.ts` (`BusinessError`), códigos en `src/lib/errors/codes.ts`, mapeo HTTP y títulos por cliente vía `defaultTitleForCode` (`codes.ts:322`).
- **`runAdminAction` (authz + efecto fuera de TX + audit en TX corta) NO existe en `main`**: se agrega en la rama `feat/plantillas-correo`. En `main` solo hay `runAdminMutation` y `runAdminRead`.

### 1.4 `audit_log` — columnas y cómo se escribe

- DDL: `db/schema.sql:314-325` / `db/migrations/0001_baseline.sql:686-700` — `id bigint identity`, `actor_type text CHECK ('user','system','webhook')`, `actor_user_id uuid FK users`, `action text`, `entity_type text`, `entity_id text`, `before jsonb`, `after jsonb`, `ip inet`, `created_at`. Índices `ix_audit_entity(entity_type, entity_id, created_at DESC)` (`db/schema.sql:1829`) y `ix_audit_time` (`:1836`).
- **Append-only por trigger**: `trg_audit_log_append_only BEFORE DELETE OR UPDATE … EXECUTE FUNCTION forbid_mutation()` (`db/schema.sql:2442-2445`; función en `:37-42`).
- Fuente única del INSERT para flujos no-admin: `src/lib/audit/insert-audit.ts:21-36` (`insertAudit(db, {actorType, actorUserId, action, entityType, entityId, before, after, ip})`). El admin **no** usa ese helper: hace su propio INSERT inline (`admin-mutation.ts:165-177`).
- Convención de nombres: `catalog.<entidad>.<verbo>` (`catalog-admin-commands.ts:37-118`), `admin.user.*` (`specs/admin-core/spec.md:368`), `catalog.fx.publish`, `email_templates.test_send` (rama plantillas).
- `entity_id` es `text` (no uuid): acepta claves no-uuid.
- **Interpretación para esta feature:** "historial append-only" ya tiene el molde en `audit_log`, pero **no** sirve como "versiones restaurables con contenido completo" — para eso `main` ya tiene las tablas `page_versions` (§2.1), que hoy **no tienen consumidor**.

### 1.5 Drafts/locks: estado actual de concurrencia

- `SELECT … FOR UPDATE` se usa en catálogo: `catalog-admin-ops.ts:78-84` (`lockCategory`), y hay lock por fila en moderación de clientes (`specs/admin-core/spec.md:363`).
- **No hay ningún `expectedVersion`, ningún `version` optimista, y ningún código `409` de versión para CRUDs** en `main`: `rg -n "expectedVersion\|expected_version" --glob '!node_modules'` → **0 resultados** en `main`.
- El único 409 de "estado desactualizado" en catálogo es `CATALOG_CONFLICT` por **slug duplicado / violación única** (`admin-mutation.ts:125-127,137`), no por versión.

---

## 2. Base de datos

### 2.1 Lo que YA existe en `main` (sin consumidor)

`db/migrations/0001_baseline.sql:653-677`:

```sql
CREATE TABLE storefront_pages (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  slug text NOT NULL UNIQUE,             -- 'home'
  title text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO storefront_pages (slug, title) VALUES ('home', 'Inicio');

CREATE TABLE page_versions (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  page_id uuid NOT NULL REFERENCES storefront_pages(id),
  version integer NOT NULL CHECK (version > 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  schema_version integer NOT NULL DEFAULT 1,
  content jsonb NOT NULL,               -- {"sections":[{"type":"hero","settings":{...}}]}
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  UNIQUE (page_id, version),
  CONSTRAINT ck_page_published CHECK (status <> 'published' OR published_at IS NOT NULL)
);
CREATE UNIQUE INDEX uq_page_one_draft     ON page_versions (page_id) WHERE status = 'draft';
CREATE UNIQUE INDEX uq_page_one_published ON page_versions (page_id) WHERE status = 'published';
```

- Snapshot vigente: `db/schema.sql:1184-1195` (`storefront_pages`) y `:708-724` (`page_versions`); constraints `:1554-1566,1738-1750`, índices únicos parciales `:2316-2326`, FK `:2778-2790`, trigger `trg_storefront_pages_updated_at` (`:2575-2578`).
- **Gap estructural frente al pedido:** el contenido es `jsonb` con forma de secciones (`schema_version`, `{"sections":[…]}`), **no hay columna `html`**, **no hay puntero "versión vigente" en `storefront_pages`**, y "un único borrador + un único publicado por página" (índices parciales) es un modelo distinto a "historial append-only restaurable": el histórico sólo es "append-only" si al publicar se archiva lo anterior.
- **`storefront_pages.slug` ya tiene UNIQUE** (`db/schema.sql:1750`) — colisión de slug a nivel DB ya resuelta; los **reservados** no existen en ningún lado (§9).
- **Sin consumidor en `src/`**: `rg "storefront_pages|page_versions" src/` → 0 archivos. Confirmado por la auditoría: `docs/auditoria/INFORME-2.md:269-272` ("Tablas sin lectura/escritura en `src`: `page_versions`, `storefront_pages` … No hay CMS que las consuma") y por `db/SCHEMA-NOTES.md:55` (hallazgo H2: "heredadas del baseline sin consumidor de negocio"). **R3 (reconciliación 2026-12-14):** `storefront_pages`/`page_versions` quedan reservadas para `home-editable`; `paginas-html` no las toca, no las reutiliza ni las migra.
- Drift menor documental: `db/SCHEMA-NOTES.md:55` cita `storefront_pages` en `db/schema.sql:1040` y `page_versions` en `:634`, pero el snapshot actual los tiene en `:1184` y `:711`. Es desactualización de la nota, no del esquema.

### 2.2 Convenciones de migración (medidas en `main`)

- Última migración de `main`: **`0021_google_login.sql`**. Lista completa `0001…0011, 0013…0021` (**0012 no existe**). Convención: `db/migrations/NNNN_nombre.sql` con `-- migrate:up` / `-- migrate:down`.
- `uuidv7()` como default de PK uuid; `timestamptz NOT NULL DEFAULT now()`; estados como `text` + `CHECK (… IN (…))` (**cero `CREATE TYPE`**, `db/SCHEMA-NOTES.md:44`); `updated_at` automático por trigger.
- `forbid_mutation()` para append-only (`db/schema.sql:37-42`) y `set_updated_at()` (`0001_baseline.sql:39`).
- **Grants dentro de la misma migración** con guard de rol (`0021_google_login.sql:24-31`): `DO $$ … IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN GRANT …`. Baseline deja además una política recomendada de REVOKE desde el rol app (`0001_baseline.sql:766-773`).
- **`down` documentado y peligroso cuando borra datos**: `0022` de la rama plantillas advierte "dump de las 3 tablas ANTES de correr `down`" (`0022_email_templates.sql:86-90`). Aplica la regla de datos destructivos de la constitución.
- `storefront_pages` / `page_versions` **no tienen GRANT explícito en ninguna migración** (`rg -n "GRANT" db/migrations/0001_baseline.sql` → solo comentarios en `:766-773`). **No verificado** si en prod el rol `playnex_app_prod` tiene privilegios sobre estas tablas: `scripts/pg-grants.test.mjs` solo testea CONNECT por rol/base y la allowlist DELETE (`:19-24,31-60`), no privilegios por tabla. → bloqueo a verificar antes de asumir permisos.

### 2.3 Cómo se aplican migraciones y tests

- `.dbmate.yml` → `migrations_dir: db/migrations`, `schema_file: .cursor/skills/database/schema/schema.sql` (`scripts/dbmate.mjs:32-35`). O sea, el `dbmate dump` canónico escribe el **espejo del skill**; `db/schema.sql` es la copia versionada regenerada a mano (`db/SCHEMA-NOTES.md:3-16`).
- `scripts/dbmate.mjs:1-14` exige `DBMATE_CONFIRM_DATABASE=<bd>` en no-test y `DBMATE_ALLOW_DOWN` para `down`. Prohibido acoplar migrate al boot.
- Tests con BD real: `scripts/pg-test-harness.mjs` (`resolveTestDatabaseUrl`, `ensureSchemaOnce`, `withTestTransaction`, `describeSuiteDatabase`, `assertLocalTestDbUrl`), suite `test:pg` (`pg-test-harness` + `pg-grants`), `verify-migrations.mjs`.
- **Guard que rompe al agregar una migración:**
  `tests/acceso/google-migration-0021.test.ts:70-71` → `assert.equal(files.at(-1), "0021_google_login.sql", "0021 debe ser la migración libre más nueva")`. Cualquier migración posterior **hace fallar `test:acceso`** hasta actualizar el guard. Es un assert existente: cambiarlo exige declararlo en `spec.md` (constitución → Testing). **R5 (reconciliación 2026-12-14):** el guard se actualiza para **calcular** dinámicamente la última migración (no fija `0024` ni otro número); la feature usa `NNNN_content_pages.sql`/`NNNN_seed_legal_pages.sql`, siguiente libre al mergear (main hoy `0023`).

### 2.4 Seeds

- **No hay carpeta de seeds ni script de seed.** Los datos iniciales van dentro de migraciones: `0001_baseline.sql:121` (`INSERT INTO store_settings DEFAULT VALUES`), `:396-…` (`payment_methods`), `:660` (`INSERT INTO storefront_pages (slug, title) VALUES ('home','Inicio')`), `0006_antifraude.sql:52` (`fraud_settings … ON CONFLICT DO NOTHING`).
- Para "Términos y Privacidad en BORRADOR" el molde existente es INSERT en la migración (idempotente con `ON CONFLICT`, y `down` con dump previo). **No existe** un mecanismo de seed separado por entorno.

### 2.5 Topología / presupuestos

- Existe `.cursor/skills/database/runtime/topology.md` (leído completo).
- Presupuestos por defecto: "Job recurrente ≤ 20 queries/corrida; ≤ 30 s con 500 ítems; un proceso a la vez" y "Endpoint público: p95 ≤ 500 ms".
- **La sección "Observabilidad / Jobs / Tablas grandes" está vacía** ("el DEV completa al medir"). Volúmenes de datos (filas de `page_versions`, cantidad de páginas, cantidad de productos) **son desconocidos**: no se inventan (§5, propiedad "Qué volumen").
- Host único compartido (Dokploy + app + `pg-prod` PG18, 1536 MB límite); una lectura DB por request en el footer añade costo al host compartido: el presupuesto p95 ≤ 500 ms es el techo declarado. **R2:** el footer y su lectura DB son de `home-editable`; `paginas-html` solo provee `getPublishedLegalLinks()` cacheado por tag.

---

## 3. Ruta pública / storefront

- Estructura del grupo: `src/app/(shop)/` con `layout.tsx` (sólo un `div` con `bg-bg text-text`, sin auth) + `page.tsx` (Home).
- **404:** `notFound()` es el patrón. Usos: `src/app/(shop)/productos/[slug]/page.tsx:61` (código de negocio → 404), `pedido/[token]/page.tsx:75`, `checkout/pago/[token]/qr/page.tsx:63`, `categoria/[slug]` (vía `CatalogListing`), `(admin)/admin/proveedores/[provider]/page.tsx:44`. Sólo existen dos `not-found.tsx` (admin proveedores y `pedido/[token]`); a nivel shop **no hay** `not-found.tsx` propio.
- **Metadata/SEO:** `rg "generateMetadata" src/app` → **0** resultados. Sólo metadata estática raíz: `src/app/layout.tsx:12-15` (`title: "PlayNexStore"`). No hay metadata por página ni por producto hoy.
- **Caché:** no hay `'use cache'` en el repo; sí tags de invalidación `catalog:price` / `catalog:fx` (`src/lib/cache/catalog-tags.ts:7-8,11-13`) e `invalidateCatalog` (`src/lib/cache/catalog-cache.ts:9-16`).
- `dynamic = "force-dynamic"` en `/soporte` con un comentario que **explica exactamente el riesgo del build**: `src/app/(shop)/soporte/page.tsx:13-17` — "El contacto de soporte se lee de `store_settings` en cada request: sin esto el build prerenderiza la página y exige BD (B-5 / D-2)". **Cualquier lectura DB desde el footer arrastra este mismo problema a 11 páginas.**
- `cacheComponents` **no** está activo: se quitó en `7ebbe42` ("fix(build): quitar cacheComponents para build de Turbopack"); `next.config.ts` no lo menciona. La auditoría que lo cita (`docs/auditoria/INFORME-2.md:712-748`, G-1) describe el estado **previo** a ese fix. Guard determinista: `.cursor/scripts/sdd/build-config-guard.test.mjs`.

### 3.1 `src/proxy.ts`

`src/proxy.ts:13-28` (`NO_STORE_PREFIXES` + `isNoStorePath`) y `:30-35` (`proxy`) emiten `Cache-Control: no-store` + `Referrer-Policy: no-referrer`; matcher **exacto y asserted** en `:37-45`: `/pedido/:path*`, `/checkout/pago/:path*`, `/api/orders/:path*`, `/verificar-correo/:path*`, `/recuperar-contrasena/:path*`.
`tests/storefront/headers.test.ts:28-35` compara el arreglo **literal** del matcher (`assert.deepEqual`): tocarlo rompe ese test. La auditoría además marca que `/cuenta/**` y `/soporte` quedan fuera del matcher (`docs/auditoria/INFORME.md:104`).
`src/proxy.ts` es un path-señal del gate (`specs/storefront/spec.md:104-105`: "Storefront es dueño del archivo").

### 3.2 Cómo se sirven hoy los assets

- `public/` estático: `brand/`, `michis/`, `placeholders/`. `next/image` se usa **siempre con `unoptimized`** para imágenes remotas o de marca (`src/features/product-detail/components/product-hero.tsx:28,55`, `shop-home/product-card.tsx:30`, `admin-product-drawer.tsx:326`, …). `next.config.ts` **no tiene `images.remotePatterns` ni `domains`** (`next.config.ts:1-13`), y hoy no hace falta porque todo va `unoptimized`.

---

## 4. Footer, enlaces legales y correo

> **R2/R3 (reconciliación 2026-12-14):** el footer es de `home-editable` (grupos y links editables). `paginas-html` **no** crea `SiteFooter`, no toca `StoreFooter`/las 11 páginas/layouts; solo exporta `getPublishedLegalLinks()`. El correo (ya en main con `plantillas-correo`) consume ese helper. `storefront_pages`/`page_versions` quedan reservadas para `home-editable`; no se tocan.

### 4.1 Footer del sitio

- Componente: `src/features/shop-home/components/store-footer.tsx:12-96`. Props `{description, groups, copyright}`; los links se pintan con `<a href={link.href}>` (`:73-81`).
- Datos: `data/shop-home.ts:659-681` — grupos "Tienda", "Cuenta" y "Legal"; **"Términos" y "Privacidad" tienen `href: "#"`** (`:676-681`). `FooterLink`/`FooterLinkGroup` en `data/shop-home.types.ts:113-121`.
- **11 páginas + 1 layout** consumen `StoreFooter` y le pasan el fixture `shopHomeMocks` (todas repiten el mismo destructuring):
  `src/app/(shop)/page.tsx`, `catalogo/page.tsx`, `categoria/[slug]/page.tsx`, `productos/[slug]/page.tsx`, `carrito/page.tsx`, `checkout/page.tsx`, `checkout/pago/page.tsx`, `checkout/pago/[token]/qr/page.tsx`, `pedido/[token]/page.tsx`, `pedido/recuperar/page.tsx`, `soporte/page.tsx`, y `src/app/(auth)/layout.tsx`.
- No existen rutas `/terminos` ni `/privacidad`: `rg "terminos|privacidad" src/app` → 0.
- **Cuatro specs selladas prohíben diff explícito en `store-footer.tsx`** (§11) — en la reconciliación 2026-12-14, R2 resuelve el choque sacando el footer de `paginas-html`: lo posee `home-editable` (footer editable) y `paginas-html` solo aporta el helper de links legales publicados.

### 4.2 Correo

- En `main`, los emails **son texto plano** y no llevan links legales: `src/features/checkout/lib/email/transactional-email.ts:131-160` (`renderText`), `subjectFor` en `:114-129`. El puerto es `TransactionalEmailPort` (`:60-66`) con 5 plantillas (`cuenta.*`, `pagos.refund_state`).
- `emails/**` son **previews de React Email**, no el envío: `codegraph impact EmailShell` → sólo `emails/pedido-entrega-manual-pendiente.tsx:32` y `emails/credenciales-entrega-automatica.tsx:13`; **ningún archivo de `src/` importa `emails/`** (`rg "emails/|EmailShell" src` → 0).
- Aun así, `emails/components/email-shell.tsx:12,22-31` **lee el fixture del footer** (`shopHomeMocks.footerGroups`, grupo "Legal") y resuelve con `resolvePublicHref` (`emails/lib/email-links.ts:33-44`). O sea: el "enlace legal del correo" depende hoy del mismo `href: "#"` del fixture y de `NEXT_PUBLIC_APP_URL` (con fallback `http://localhost:3000`, `email-links.ts:6-18`).
- La feature `plantillas-correo` **ya está en `main`** (reconciliación 2026-12-14): el envío real pasa a `src/lib/email/render.ts` con shell propio. La enmienda en `specs/plantillas-correo` hace que los links legales salgan de `getPublishedLegalLinks()` (helper de `paginas-html`), se omitan si la página no está publicada y se resuelvan absolutos con `NEXT_PUBLIC_APP_URL`. **R1/R2:** el helper es propiedad de `paginas-html`; footer y correo lo consumen.

---

## 5. Producto — `description` hoy

- Columna: `products.description text` **nullable, sin límite ni CHECK** (`db/migrations/0001_baseline.sql:161`; `db/schema.sql:857-…`).
- Escritura admin: `src/features/admin/data/catalog-schemas.ts:20` (`longText = z.string().trim().max(5000)`), `:70` (`description: longText.nullable()`), `:82,95` (create/update opcional). Persistencia por allowlist: `catalog-admin-ops.ts:161,175-183,211,221`.
- UI admin: `src/features/admin/components/admin-product-drawer.tsx:261-269` — `<textarea maxLength={5000} rows={3}>`. **Es texto plano; no hay editor enriquecido en ningún lado.**
- Lectura/render:
  - PDP: `src/features/product-detail/lib/product-queries.ts:94,125` (`description: row.description ?? ""`) → `src/features/product-detail/data.ts:97` → `src/features/product-detail/components/product-info.tsx:71-73` `<p>{panelText}</p>`. **Texto escapado por React.**
  - Listing: `src/features/category-listing/lib/catalog-queries.ts:51,70,91` con `excerpt()` en `:77-83` — **corta el string crudo** (`slice(0, N)` + `…`). Si `description` empieza a contener HTML, el extracto corta etiquetas a la mitad y las muestra como texto.
  - Home: `src/features/shop-home/components/product-card.tsx:50-51` — `<p className="… truncate">{product.description}</p>` (texto escapado, truncado por CSS).
  - Admin list: `catalog-admin-ops.ts:342,368` devuelve `description` cruda al drawer (DTD con allowlist de columnas).
- Sincronización de proveedor:
  - Vemper copia `product.description` **verbatim, sin sanitizar y sin límite de longitud**: `src/features/vemper/application/import-provider-products.ts:127,168-173` (`readRawString` devuelve el string tal cual) → `provider-import.ts:113,124-131` (`INSERT INTO products (… description …)`); ídem auto-import `src/features/vemper/application/auto-import.ts:66,109-114`.
  - **El sync nunca actualiza `description`** de un producto existente: no hay `UPDATE products SET description`. Los únicos `UPDATE products` son `status`/`is_new` (`src/features/vemper/application/admin-provider-products.ts:75,101`). Consecuencia: un producto importado puede quedar con descripción > 5000 que el admin **no puede** re-guardar sin recortarla (el Zod la rechaza).
- **Riesgo de reutilizar el mismo campo para HTML:** el mismo string alimenta PDP (render), tarjetas de listado (`excerpt`, texto), tarjetas de home (texto), y el drawer admin (textarea). No hay segundo campo, ni marcador de "formato", ni sanitización en ningún punto.
- Tests que tocan el campo: `tests/catalogo/store-catalog.test.ts:210,224-230,299` (fixture y **assert de shape de DTO**, no de contenido/sanitización), `tests/catalogo/admin-catalog.test.ts:348+` (CRUD admin). **No hay test de render del PDP** (`ProductInfo` no tiene test).

---

## 6. Imágenes / Cloudinary

- Env declaradas y **sin uso de upload**: `.env.example:55-58` (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_UPLOAD_FOLDER`).
- Uso real hoy: sólo **construcción de URL de lectura** con `CLOUDINARY_CLOUD_NAME`: `src/features/category-listing/lib/cover-url.ts:29-46` (`buildCoverUrl`) y consumidores `product-detail/data.ts:61-63`, `category-listing/data.ts:27-29`, `catalog-admin-ops.ts:373`, `admin-product-drawer.tsx:98-100,342`.
- **No existe subida firmada, ni Route Handler de upload, ni helper de firma.** El admin sólo guarda el `public_id` a mano: `admin-product-drawer.tsx:317-343` ("Se guarda el public_id de Cloudinary; no se suben archivos…"), y el schema lo declara explícito: `catalog-schemas.ts:103` ("Cover por `public_id` de Cloudinary ya subido; **sin widget de upload**"). `CLOUDINARY_API_SECRET` no se lee en ningún archivo de `src/`.
- No hay `FormData`/`File` en actions ni en `/api/**`: `rg "FormData|File|file" src/features/admin/actions` → 0. El único "upload" del repo es import de stock por texto/JSON (`src/features/admin/actions/import-stock.ts:1-12`).
- Dependencias: `package.json` **no tiene sanitizer** (ni `sanitize-html`, ni `isomorphic-dompurify`, ni `DOMPurify`, ni `jsdom`/`linkedom`) **ni `sharp`**. Sólo `zod 4.6.7`, `pg`, `server-only`, `@tanstack/react-table`, `@fingerprintjs/fingerprintjs`, `@node-rs/argon2`, `@react-email/components`. Crypto disponible sin dependencias: `node:crypto` (`createHmac` ya usado en `src/lib/auth/google/state.ts:1`).
- `next.config.ts` sin `images.remotePatterns`/`domains`, sin `headers()`, sin CSP (ver §7).

---

## 7. Seguridad — XSS, CSP, sanitización

- **`dangerouslySetInnerHTML` no se usa en NINGÚN archivo de `src/`**: `rg -n "dangerouslySetInnerHTML" src` → 0. Tampoco hay `iframe` ni `srcDoc` en `src/`.
- **Ese "cero" es un invariante sellado**, no una casualidad: `specs/admin-core/spec.md:367` ("**XSS:** `note`/nombres/slugs se renderizan como texto; React escapa. **Sin `dangerouslySetInnerHTML`**"), y lo repiten `specs/admin-real/spec.md:538,647`, `specs/admin-soporte/spec.md:285,349`, `specs/entrega-chat/spec.md:259`, `specs/_done/product-detail/verify.md:145`, `specs/_done/category-listing/verify.md:160`.
- **Sin CSP ni cabeceras de seguridad**: `next.config.ts:1-13` no tiene `headers()`; `src/proxy.ts:30-35` sólo setea `Cache-Control`/`Referrer-Policy`. Evidencia de auditoría vigente: `docs/auditoria/INFORME.md:100-101` (B-03) y `docs/auditoria/INFORME-2.md:507-517` (D-3: "Sin CSP ni cabeceras de seguridad", severidad "ANTES DEL GO-LIVE", plantea `frame-ancestors`/`X-Frame-Options`). Nota: `next.config.*` es path-señal del gate (`.cursor/sdd.paths.json`).
- **Precedente de preview sandboxeada (fuera de `main`)**: la rama `feat/plantillas-correo` ya usa `<iframe sandbox="" srcDoc={preview.html}>` en `src/features/admin/components/admin-email-templates-view.tsx:519-527`, con comentario "la preview usa el MISMO renderer isomorfo en un iframe `sandbox=""`" (`:100-104`). Es el único precedente de iframe en el proyecto.
- Validación de input y allowlists: `strictObject` en todo el admin; `parseInputSchema` para `input_schema` de variantes (`catalog-admin-ops.ts:12`). No hay ningún parser/sanitizador de HTML.
- Logging de seguridad: `src/lib/log/security-event.ts:5-23` — eventos `authn_missing | authz_denied | rate_limited | webhook_signature_invalid`, sin bodies (sólo `action`, `userId`, `ip`, `at`).

---

## 8. Tests — suites y nivel actual

### 8.1 Infra

- Runner: `node --test` con `--experimental-strip-types` y `--import ./scripts/stub-server-only.mjs` (p. ej. `scripts/run-admin-tests.mjs:41-55`). Sin Vitest, sin Playwright/E2E (`rg "vitest|playwright" package.json` → 0).
- BD efímera local: `scripts/pg-test-harness.mjs` + preflight `pg-test-preflight.mjs --require`; suites con BD se auto-gatean si falta `playnex_test` (:5433, `cluster_name=playnex-local-test`).
- Conteo de archivos: `tests/admin` 23, `tests/catalogo` 7, `tests/storefront` 20.
- Suite relevante: `test:admin-suite` (`scripts/run-admin-tests.mjs`), `test:catalogo` (`run-catalogo-tests.mjs`), `test:storefront` (`run-storefront-tests.mjs`), `test:pg` (harness+grants), `test:unit` (incluye `test:admin` smoke `admin.smoke.mjs`), `test:acceso` (contiene el guard de migración `0021`).
- Route handlers se testean **invocando el export `POST`/`GET` real** con un `Request` (patrón `tests/checkout/email-tick-route.test.ts:1-40`): no hay servidor HTTP levantado.
- Stryker: 13 configs. `stryker.admin.config.json` muta **sólo** `src/features/admin/application/get-dashboard-metrics.ts`; `stryker.catalogo.config.json` muta `price-resolver/fx/floor/decimal`. **Ninguna config cubre footer, emails, sanitización ni una ruta pública.**

### 8.2 Nivel por flujo (escala de la constitución)

| Flujo | Evidencia | Nivel hoy | Nivel requerido |
|---|---|---|---|
| Mutaciones admin catálogo (`runAdminMutation`, audit, 401/403, rate limit, conflict) | `tests/catalogo/admin-catalog.test.ts:209-736`, `tests/admin/authz-matrix.test.ts:20-76` | **3** (authz, rate limit, audit before/after, 409 por unique; sin test de carrera de versión porque no existe versión) | 3 (camino con privilegios: auth + escritura) + segundo eje concurrencia |
| Lecturas admin paginadas | `tests/admin/catalog-products-list.test.ts` | 2 | 2 |
| CRUD producto (incl. `description`) | `tests/catalogo/admin-catalog.test.ts:326,348`, `tests/admin/catalog-products-list.test.ts:81` | 2 | 2 |
| Render PDP (`ProductInfo`) | sin test | **0** | 2 (si pasa a HTML: 3, camino sensible XSS) |
| Extracto de `description` en listing/home | `tests/catalogo/store-catalog.test.ts:299` (assert de shape, no de contenido) | 1–2 | 2 (+ borde de HTML si el campo cambia de formato) |
| Footer + links legales | sin test (`rg "StoreFooter" tests` → 0) | **0** | 2 (UI con dato de servidor y visibilidad condicional) |
| Fixture `data/shop-home.ts` (links `#`) | sin test | **0** | 1 |
| Emails previews (`emails/**`) | sin test en `main` | **0** | 1 (o 2 si el enlace depende de publicación) |
| Correo transaccional (`transactional-email.ts`) | `tests/checkout/refund-state-email.test.ts`, `refund-state-email-flow.test.ts`, `email-tick-route.test.ts` | 2 | 2 (3 si suma enlaces con estado) |
| Import Vemper (`description` verbatim) | `tests/vemper/provider-import.test.ts`, `provider-import-mutation.test.ts`, `auto-import.test.ts` | 2 | 2 |
| `storefront_pages` / `page_versions` (esquema) | sin test alguno | **0** | 3 (versión + append-only + concurrencia) |
| Guard de numeración de migraciones | `tests/acceso/google-migration-0021.test.ts:70-71` | 1 (estructura) | 1 |
| Matcher de `src/proxy.ts` | `tests/storefront/headers.test.ts:28-35` | 3 (assert exacto) | 3 |
| Config de build (`cacheComponents`) | `.cursor/scripts/sdd/build-config-guard.test.mjs` | 2 | 2 |
| Sidebar admin / nav | sin test (`rg "NAV_ITEMS\|admin-sidebar" tests` → 0) | **0** | 1 |
| `buildCoverUrl` | sólo indirecto en `tests/catalogo/store-catalog.test.ts` | 1 | 2 si se agrega subida |

### 8.3 Deuda visible (huecos)

1. **Sin tests de footer, emails-preview ni navegación admin** (§8.2). Cualquier cambio de contrato ahí es invisible para la suite.
2. **Sin tests para `storefront_pages`/`page_versions`** — 0 cobertura de las dos tablas que la feature va a usar.
3. **Sin test de render HTML ni de sanitización** (no existe el código; tampoco el test).
4. **Sin E2E ni HTTP real**: una ruta pública sólo se puede testear por función (como `store-catalog`) o invocando el handler; la verificación de "404 si no publicada" y de "iframe sandbox no ejecuta script" **no tiene herramienta en el repo** (sería verificación manual o infra nueva).
5. **Mutation testing no cubre** las áreas nuevas (footer, sanitización, ruta pública, versión de páginas): ningún `stryker.*.config.json` las muta.

### 8.4 Segundo eje (flujos críticos existentes)

| Señal | Flujo | Estado |
|---|---|---|
| **Concurrencia** | Versión de páginas (nuevo) | No existe en `main`. El molde probado está en la rama: `expectedVersion` con `SELECT … FOR UPDATE` y **test real de dos publishes en paralelo** (`/root/proyectos/playnex-plantillas-correo/tests/admin/email-templates-data.test.ts:1-9` + `specs/plantillas-correo/verify.md:42`). Reutilizable, pero **no en `main`**. |
| **Concurrencia** | `uq_page_one_draft` / `uq_page_one_published` vigentes | La unicidad parcial ya impide dos drafts/publicados: la carrera del "publicar" tiene guard de DB, **sin test**. |
| **Cruza un contrato** | `products.description` (PDP/listing/home/admin/import Vemper) | 5 consumidores, **0 tests de contenido**. Cambiar el formato del campo es cambio de contrato de lectura sin red. |
| **Cruza un contrato** | Footer → `emails/components/email-shell.tsx` (y renderer real en la rama) | Fixture compartido; sin test. |
| **Depende del tiempo** | `page_versions.published_at` + `ck_page_published` | No aplica hoy; si el "publicar" programa fecha (no pedido), sería señal nueva. |
| **Muta invariante** | Precio/stock/pedidos | La feature **no** toca dinero ni stock. Sí toca el invariante de seguridad "sin HTML crudo" (`specs/admin-core/spec.md:367`), que hoy está verde por ausencia de la capacidad. |

---

## Propiedades del cambio

| Propiedad | Pregunta | Respuesta con evidencia |
|---|---|---|
| **Reversible** | ¿Se vuelve atrás con un revert, o deja estado migrado/datos cambiados? | **No reversible en limpio.** Se apoya en tablas que ya existen en prod (baseline `0001`, con la fila `home` ya insertada: `0001_baseline.sql:660`) y agrega seed de 2 páginas + contenido versionado. Un `down` que borre páginas/versiones es operación destructiva (dump + OK previos, constitución). Los archivos de `main` que se tocan (footer, PDP, admin, emails) sí revierten con revert. → **riesgo mínimo MEDIO** por esta propiedad. |
| **Quién consume** | ¿Alguien externo al repo depende de la respuesta o del evento? | **No hay consumidor externo** (partner/mayorista/app). Pero **cruza dos contratos internos sellados**: (a) `products.description` es consumido por 5 lectores (§5); (b) el footer es consumido por `emails/components/email-shell.tsx` y por el renderer de la rama `plantillas-correo`, que **no está en `main`**. → la señal "Cruza un contrato" **aplica** (interna, entre features) y obliga contrato explícito + test de paridad en spec. |
| **Cuándo corre** | ¿Se ejecuta sin que un humano lo pida (cron/cola/poll/listener/retry)? | **No.** Mutaciones por Server Action y render público por request. No hay job, cron ni cola involucrados. |
| **Qué volumen** | ¿Cuántas filas/ítems hoy y en 12 meses? (número) | **Desconocido y no inventable.** `runtime/topology.md` deja vacía la sección de tablas grandes/volúmenes. Lo único medible: `storefront_pages` tiene **1 fila** (`home`, `0001_baseline.sql:660`) y `page_versions` **0 filas** (sin consumidor). `page_versions` **crece con cada guardado** (append-only), así que el historial y el listado admin necesitan paginación explícita (constitución → Escalabilidad). Se declara el volumen como supuesto pendiente del DEV. |
| **Dinero / auth / datos sensibles** | ¿Toca saldo, precio, permisos, sesión, datos personales? | **Sí, auth + superficie de XSS en un sitio con pagos.** Escrituras admin-only (rol `admin` en el layout, `requireAdmin` en cada action) y render de HTML provisto por el admin/servidor en el storefront y (posiblemente) en correo: si el sanitizador falla, el XSS corre **sin CSP** (`next.config.ts` sin `headers()`, `docs/auditoria/INFORME.md:100`). → **riesgo ALTO**. |
| **Infra** | ¿Toca migraciones, esquema, arranque, deploy, exporters, timers? | **Sí.** Migración nueva sobre tablas existentes + seeds + grants + regeneración de `db/schema.sql` (espejo del skill) + guard de "última migración" (`google-migration-0021.test.ts:71`) + posible `next.config.ts` (headers/`images`) que es path-señal del gate. No toca boot ni `Dockerfile`. → **riesgo mínimo MEDIO**. |

---

## Flujos conectados

> "Lo toca" = el cambio altera algo que ese flujo consume (shape de respuesta, firma, evento, misma fila/clave), no que estén cerca.

| Flujo conectado | ¿El cambio lo TOCA? | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| `runAdminMutation` / `runAdminRead` (`src/features/admin/data/admin-mutation.ts:144,207`) — orquestador de TODAS las mutaciones admin | **sí** — la feature reutiliza su contrato (authz → rate limit → Zod → TX+audit) y probablemente lo extiende; un cambio de firma afecta 129 símbolos | sí (`tests/catalogo/admin-catalog.test.ts`, `tests/admin/*`) | 3 / 3 |
| `tests/admin/authz-matrix.test.ts:20-29,68-76` — matriz action→401/403 | **sí** — exige entrada por cada action exportada; toda action nueva rompe el assert | sí (es el test) | 3 / 3 |
| `audit_log` + `insertAudit` (`src/lib/audit/insert-audit.ts:21`) | **sí** — la feature escribe auditoría de publicar/restaurar; `audit_log` es append-only (`db/schema.sql:2445`) | sí, indirecto (`tests/catalogo/admin-catalog.test.ts:277-310` verifica before/after) | 2–3 / 3 |
| `products.description` — CRUD admin (`catalog-admin-ops.ts:161-221`, drawer `:261-269`) | **sí** — el editor reutilizado cambia lo que se guarda en ese campo | sí (`tests/catalogo/admin-catalog.test.ts:326-386`, `tests/admin/catalog-products-list.test.ts:81`) | 2 / 2 |
| PDP `ProductInfo` (`product-info.tsx:71-73`) — render de `description` | **sí** — si `description` deja de ser texto, este `<p>` es el punto de cambio | **no** | **0** / 2–3 |
| Listing `excerpt()` (`catalog-queries.ts:77-83,91`) + card home (`product-card.tsx:50-51`) | **sí** — consumen el mismo string como texto y lo cortan crudo | sí, pero sólo shape (`store-catalog.test.ts:299`) | 1–2 / 2 |
| Import Vemper (`import-provider-products.ts:127,168-173` → `provider-import.ts:124-131`) | **sí** — es el origen de `description` sin sanitizar y sin límite; el contrato de lectura del campo lo alcanza | sí (`tests/vemper/provider-import.test.ts`, `auto-import.test.ts`) | 2 / 2 |
| `StoreFooter` (`store-footer.tsx:12-96`) + 11 pages + `(auth)/layout.tsx` | **no en `<paginas-html>` (R2)** — footer/chrome y su visibilidad son de `home-editable`; `paginas-html` solo provee `getPublishedLegalLinks()` | no | 0 / 2 (consumo en `home-editable`) |
| `data/shop-home.ts:659-681` (fixture de links `#`) | **no** — lo posee `home-editable` / previews; `paginas-html` no lo edita | no | 0 / 1 |
| `emails/components/email-shell.tsx:12,22-31` (preview) + `emails/lib/email-links.ts:33-44` | **sí, vía helper** — consume `getPublishedLegalLinks()` (R1/R2) | sí en `main` | 0 / 1–2 |
| `src/features/checkout/lib/email/transactional-email.ts:60-66,131-160` (correo real) | **no** — el correo real ya corre por `src/lib/email/render.ts` (plantillas-correo en main) | sí (`tests/checkout/refund-state-email*.test.ts`) | 2 / 2–3 |
| Renderer de correo de `plantillas-correo` (`src/lib/email/render.ts`, ya en main) | **sí** — consume `getPublishedLegalLinks()` y omite no publicadas | sí en `main` | 3 / 3 |
| `storefront_pages` / `page_versions` (esquema, `0001_baseline.sql:653-677`) | **no** — reservadas para `home-editable` (R3); `paginas-html` no las toca | no | 0 / 3 (de `home-editable`) |
| Migración nueva (numeración + guard) | **sí** — `tests/acceso/google-migration-0021.test.ts:70-71` se actualiza para calcular dinámicamente la última migración (R5; sin fijar número) | sí | 1 / 1 |
| `src/proxy.ts` (matcher asserted) | **no**, salvo que se agregue la ruta pública al `no-store` o se toquen headers | sí (`tests/storefront/headers.test.ts:28-35`) | 3 / 3 |
| `next.config.ts` (headers/CSP/`images`) | **sí, probable** — CSP/`frame-ancestors` y/o `images.remotePatterns` si hay imágenes remotas | sí, sólo el guard de `cacheComponents` (`.cursor/scripts/sdd/build-config-guard.test.mjs`) | 2 / 2–3 |
| `src/features/admin/components/admin-sidebar.tsx:30-84` (nav) | **sí** — pantalla nueva de admin | **no** | **0** / 1 |
| `Cloudinary` cover read path (`cover-url.ts:29-46`; `next.config.ts` sin `images`) | **sí, si** se agrega subida firmada / URLs https | indirecto (`store-catalog.test.ts`) | 1 / 2 |
| Config de admin (`/admin/configuracion`, `admin-config-view.tsx`) | **posible** — si el estado "Cloudinary configurado" se muestra ahí, como hizo plantillas con SMTP | parcial (`tests/admin/settings.test.ts`) | 2 / 2 |

**Candidatos #1 a romperse en silencio (tocados y sin test):** `StoreFooter` + sus 11 páginas, el fixture `data/shop-home.ts`, el render del PDP, `storefront_pages`/`page_versions`, el nav admin y los previews de correo.

---

## Riesgo y tamaño

### Nivel: **ALTO**

Justificación en una línea: es una capacidad nueva de **contenido HTML arbitrario servido públicamente** con escrituras privilegiadas y **sin CSP ni sanitizador existentes**, apoyada en un esquema heredado de forma incompatible (jsonb vs html, sin puntero de versión vigente), con blast radius sobre 11 páginas del storefront + el campo `description` de producto + correo, y con migración/seeds sobre tablas que ya existen en producción.

Desglose (tamaño ≠ riesgo):

- **Riesgo ALTO** por: auth/rol admin en la frontera de escritura; XSS almacenado en el storefront (sitio con pagos y sesión) sin CSP (`docs/auditoria/INFORME.md:100`); contrato de `description` compartido por 5 lectores; invariantes sellados sobre `dangerouslySetInnerHTML` (se acota la excepción al sink `SanitizedHtml`) y sobre footer/chrome (resuelto por R1/R2: footer es de `home-editable`; `paginas-html` solo provee el helper). `plantillas-correo` ya está en `main` y la numeración de migración no se fija (R5).
- **Riesgo mínimo MEDIO** por infra: migración nueva + seeds + grants no verificados en prod para las 2 tablas + guard de "última migración".
- **Tamaño: GRANDE.** Estimación de superficie (a confirmar en design/tasks): 2 migraciones (+ snapshot `db/schema.sql`), 1 módulo de feature nuevo (dominio sanitizador + data/repos + application + actions + componentes editor/preview/historial), 1 ruta pública + su DAL, 1 pieza de subida firmada compartida (`src/lib/cloudinary/sign-upload.ts`), cambios en `admin-sidebar` + nav icon, cambio en `ProductInfo` y en el flujo de guardado de `description`, enmiendas a `plantillas-correo` (ya en main), tests nuevos (versión/concurrencia/404/sanitización), 2 guards de test existentes a actualizar (`authz-matrix`, `google-migration-0021` con cálculo dinámico) y enmiendas a las 9 specs selladas de la reconciliación. No toca footer/11 páginas/layouts (R2). Orden de magnitud: **25–40 archivos**.
- No es "refactor de legacy" en sentido estricto, pero **sí es una intervención sobre legacy**: las dos tablas del baseline y el footer compartido son legacy con sellos que dicen "no tocar". El `propose` debe considerar **plan escalonado con rollback por paso** (constitución → Planificación + `backend-reference/references/refactor-legacy.md`), nunca big-bang.

---

## 9. Inventario de rutas de primer nivel → slugs reservados

Medido del filesystem (`find src/app -name page.tsx`), no de memoria:

| Segmento | Origen | Tipo |
|---|---|---|
| `/` | `src/app/(shop)/page.tsx` | Home |
| `/admin` (+ `clientes`, `configuracion`, `conversaciones`, `entregas-manuales`, `inventario`, `pedidos`, `pedidos/reembolsos`, `productos`, `proveedores`, `proveedores/[provider]`, `proveedores/fallos`, `soporte`, `tickets`) | `src/app/(admin)/admin/**` | Admin |
| `/api` (+ `account`, `auth`, `chat`, `cron`, `internal`, `orders`, `webhooks`) | `src/app/api/**` | Route Handlers |
| `/carrito` | `(shop)/carrito/page.tsx` | Público |
| `/catalogo` | `(shop)/catalogo/page.tsx` | Público |
| `/categoria/[slug]` | `(shop)/categoria/[slug]/page.tsx` | Público |
| `/categorias/[slug]` | `(shop)/categorias/[slug]/page.tsx` | Redirect legacy → `/categoria` |
| `/checkout`, `/checkout/pago`, `/checkout/pago/[token]/qr` | `(shop)/checkout/**` | Público/sensible |
| `/cuenta` (+ `ajustes`, `billetera`, `giftcards`, `ordenes`, `soporte-garantias`) | `(cuenta)/cuenta/**` | Privado |
| `/login` | `(auth)/login/page.tsx` | Auth |
| `/pedido/[token]`, `/pedido/recuperar` | `(shop)/pedido/**` | Público/sensible |
| `/productos/[slug]` | `(shop)/productos/[slug]/page.tsx` | Público |
| `/recuperar-contrasena` | `(auth)/recuperar-contrasena/page.tsx` | Auth |
| `/register` | `(auth)/register/page.tsx` | Auth |
| `/soporte` | `(shop)/soporte/page.tsx` | Público |
| `/verificar-correo` | `(auth)/verificar-correo/page.tsx` | Auth |

Además ocupan ruta de primer nivel los assets de `public/`: `/brand`, `/michis`, `/placeholders` (y `/favicon.ico`/`/_next` del framework).

**Estado de "reservados":** no existe ninguna constante, lista ni validación de slugs reservados en el repo (`rg "reserved|reservad" src` → 0). El único patrón de slug es `SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/` con 1..120 (`catalog-schemas.ts:11-15`). `storefront_pages.slug` tiene UNIQUE (nivel DB) pero **ninguna** protección contra nombres de ruta existentes.

**Observación de ruteo:** en Next, una ruta estática gana sobre una dinámica del mismo nivel. Un segmento dinámico nuevo en la raíz del grupo `(shop)` convive con los estáticos, pero cualquier slug que coincida con `/admin`, `/api`, `/cuenta`, `/login`, etc. **nunca se servirá** aunque esté "publicado" en la DB: la lista de reservados tiene que cubrir el inventario de arriba **y** los assets de `public/`, o el admin podrá publicar una página inalcanzable.

---

## 10. Evidencia de versionado/auditoría reutilizable (y si está en `main`)

| Pieza | ¿En `main`? | Evidencia |
|---|---|---|
| `expectedVersion` + `SELECT … FOR UPDATE` + `assertExpectedVersion` + código 409 | **NO** | `rg "expectedVersion"` en `main` → 0. La rama: `src/features/admin/data/email-templates.ts:49-62` (`lockVersion`, `assertExpectedVersion`), `:92-137` (`publishTemplateRow`: current+1, upsert por `key`, snapshot en la misma TX), `:139-182` (`resetTemplateRow`), `:55-57` (`FOR UPDATE`) |
| Historial append-only con `UNIQUE (key, version)` + `change_kind` + `restored_from_version` + trigger `forbid_mutation()` | **NO** (main no tiene esas tablas) | rama `db/migrations/0022_email_templates.sql:29-52` (tablas + `uq_email_template_versions` + `trg_email_template_versions_append_only` + grants SIN `UPDATE/DELETE`), `:69-82` (grants por rol app) |
| Código de error de conflicto de versión → 409 | **NO** | rama `src/lib/errors/codes.ts` (`TEMPLATE_CONFLICT`) + `ERROR_HTTP_STATUS[TEMPLATE_CONFLICT] = 409`; en `main` el único 409 de conflicto es `CATALOG_CONFLICT` (`codes.ts:18,130`) |
| Server Actions de publicar/resetear/restaurar/leer versión + `revalidatePath` sólo en éxito | **NO** | rama `src/features/admin/actions/email-templates.ts:1-80` |
| `runAdminAction` (authz+rate limit, efecto fuera de TX, audit en TX corta) | **NO** | rama (`admin-mutation.ts` extendido según `specs/plantillas-correo/archive.md` §1.6); en `main` sólo `runAdminMutation`/`runAdminRead` |
| Audit en la misma TX con `before`/`after` | **SÍ** | `admin-mutation.ts:160-181` + `insert-audit.ts:21-36` + `trg_audit_log_append_only` (`db/schema.sql:2445`) |
| Preview en `iframe sandbox=""` con `srcDoc` | **NO** | rama `admin-email-templates-view.tsx:519-527` |
| Test de concurrencia de `expectedVersion` (dos publishes en paralelo) | **NO** | rama `tests/admin/email-templates-data.test.ts:1-9` + `specs/plantillas-correo/verify.md:42` |
| Test que valida versiones/grants del esquema | **NO** | rama `tests/admin/email-templates-schema.test.ts` (según `archive.md` §1.2) |

**Riesgos de integración medidos de la rama:**

1. **Base desactualizada:** `git merge-base HEAD d81cb8e` = `27f54ca`. La rama está **28 commits detrás** de la base de esta feature y **37 adelante** del merge-base. Modifica archivos solapados: `src/lib/errors/codes.ts` (agrega códigos y **elimina** `USER_NOT_FOUND`/`USER_ACTION_NOT_ALLOWED`/`RESELLER_STATE_INVALID`, que hoy están en `main` → conflicto semántico, no sólo textual), `admin-mutation.ts`, `admin-sidebar.tsx`, `next.config.ts`, `emails/**`, `package.json`. → copiar el patrón sin re-derivar arrastra regresiones de `main`.
2. **Numeración de migración ocupada:** `0022_email_templates.sql` ya existe en la rama. Cualquier `0022_paginas_html.sql` chocaría al mergear; y el guard `google-migration-0021.test.ts:71` exige que `main` actualice su "última migración" en ambos casos.
3. **Esquema distinto:** `page_versions.content jsonb` (secciones) ≠ `email_template_versions.body_html text`. El patrón de versión es reutilizable; **el modelo de contenido no**. En `page_versions` además hay estados (`draft/published/archived`) con unicidad parcial y `published_at`, que el patrón de plantillas no tiene.

---

## 11. Specs selladas que esta feature obliga a enmendar

| Spec (archivo) | Sección / línea | Qué dice hoy | Por qué la obliga |
|---|---|---|---|
| `specs/_done/product-detail/spec.md` | `:35`, `:68`, `:91`, `:139` (Sello `:190`, `sha256:a58e686cd3c7`) | "**Prohibido** modificar `store-header.tsx` y `store-footer.tsx`"; `StoreFooter` "**FUERA DE SCOPE / no afectado**"; "**diff prohibido** en `store-footer.tsx`"; AC 9: paneles Descripción/Cómo funciona/Términos | El footer cambia (links legales + visibilidad) y el panel "Descripción" pasa de texto a HTML renderizado |
| `specs/_done/category-listing/spec.md` | `:33`, `:66`, `:120` | "Prohibido modificar … `store-footer.tsx`"; chrome "reusado sin diff" | Ídem: footer |
| `specs/_done/cart-view/spec.md` | `:62` | "**prohibido** modificar `store-header.tsx` ni `store-footer.tsx`" | Ídem: footer |
| `specs/checkout-ui/spec.md` | `:27` (Sello `:158`, `sha256:aaece54378e9`) | Legal Términos/Privacidad con "`href` del footer `#`"; `:63` "Páginas legales con contenido" está en **Won't** | La feature **hace** lo que esta spec declara fuera de alcance y cambia el `href` |
| `specs/_done/catalog-energy-pass/spec.md` | `:74` | Footer link "Catálogo" desde `shopHomeMocks.footerGroups` | Cambia la fuente del fixture de footer |
| `specs/catalogo/spec.md` | `:78` (L5) (Sello `:274`, `sha256:2eb9e1360ed3`) | "L5 Home: solo destacados… **Hero/footer siguen fixture**"; `:126` la planeación del CMS ya citada en `SCHEMA-NOTES` | Enmienda en reconciliación: footer/chrome y home pasan a `home-editable`; el CMS planificado se implementa con `paginas-html` (`content_pages`) |
| `specs/admin-core/spec.md` | `:367` (Sello `:555`, `sha256:8c945a41d84d`) | "**XSS:** … **Sin `dangerouslySetInnerHTML`**"; `:176`/`:246` campos exactos del producto (incl. `description`); `:26` mapa de pantallas admin y sidebar | Introduce HTML renderizado (excepción al invariante) y un campo/editor nuevo; agrega pantalla + nav |
| `specs/admin-real/spec.md` | `:246`, `:385` | Drawer producto: "Campos exactos al schema… `description`/`requirements`/`instructions` (≤5000, opcionales)"; portada "No hay upload ni 'quitar portada'" | El editor de descripción y la subida de imágenes cambian ese contrato de UI |
| `specs/_done/shop-home/spec.md` | `:28` | `data/shop-home.ts` es "fixtures … links de footer" | Mismo archivo cambia de naturaleza (links reales) |
| `specs/_done/product-detail/spec.md:40` + `specs/entrega-chat/spec.md:259` | — | Render "nunca `dangerouslySetInnerHTML`" (nota, mensajes) | Precedente normativo que la excepción debe acotar explícitamente |
| `specs/plantillas-correo/spec.md` (**ya en `main`**) | AC-EM-08 (`:325`), historial/preview; `emails/components/email-shell.tsx` + `src/lib/email/render.ts` | Enlaces legales resueltos desde el fixture / shell de marca | Enmienda aplicada en la reconciliación 2026-12-14: los links legales salen de `getPublishedLegalLinks()` y se omiten si no están publicadas |
| `specs/storefront/spec.md` | `:86-105` (enmiendas vinculantes; AC-SF-31 `:220`) | Coherencia de rutas y matcher de `proxy.ts` propiedad de Storefront | Ruta pública nueva: hay que declararla dentro de la coherencia de rutas (y decidir si entra al matcher) |

**Patrón de enmienda vigente:** `specs/<feature>/ENMIENDA-NN-*.md` (precedentes: `specs/admin/ENMIENDA-01-u4-refund.md`, `specs/checkout-ui/ENMIENDA-01-sello.md`, `specs/storefront/ENMIENDA-01-paths-y-t26.md`, `specs/entrega-chat/ENMIENDA-proveedores-v2.md`, `specs/vemper/ENMIENDA-*.md`), con "Estado: propuesta, requiere aprobación del dev y re-sellado (`sha256`)". El agente **no** sella.

**Reconciliación 2026-12-14 (R2/R8):** el footer/chrome dejó de ser cambio de `paginas-html` (lo posee `home-editable`); por eso las filas de `product-detail`/`checkout-ui`/`catalogo` ya no piden cambio de footer hecho por esta feature, sino consumo del footer de `home-editable`/helper. Las enmiendas se aplicaron en una sola sección `## Enmiendas (reconciliación 2026-12-14)` a las 9 specs selladas: `catalogo`, `admin`, `admin-core`, `admin-soporte`, `storefront`, `_done/product-detail`, `checkout-ui`, `moneda-region` y `plantillas-correo`; el re-sellado fue autorizado por escrito por el dev en esa reconciliación. Las specs fuera de esa lista quedan pendientes de su propio ciclo.

---

## 12. Supuestos, huecos y bloqueos

**Bloqueos (no se puede asumir nada):**

1. **Modelo de datos incompatible:** `page_versions.content` es `jsonb` de *secciones* y **no hay columna HTML** ni puntero de "versión vigente" en `storefront_pages`. **R3:** estas tablas quedan reservadas para `home-editable`; `paginas-html` decide tablas nuevas `content_pages`/`content_page_versions` (no las reutiliza ni toca).
2. **Grants de `storefront_pages`/`page_versions` en producción: NO VERIFICADOS.** Ninguna migración les otorga privilegios (`0001_baseline.sql:766-773` son comentarios) y `pg-grants.test.mjs` no cubre privilegios por tabla. Sin confirmación del DEV, no se puede afirmar que `playnex_app_prod` pueda leer/escribir esas tablas en prod. **R3:** irrelevante para `paginas-html`, que no toca esas tablas; los grants de las tablas nuevas sí se definen y testean en su migración.
3. **Volúmenes desconocidos** (`runtime/topology.md` con "Tablas grandes" vacío). Presupuesto de la spec (N páginas, V versiones, queries por render) necesita números del DEV o un supuesto explícito aceptado.
4. **Numeración de migraciones (R5):** `plantillas-correo` ya está en `main` (main hoy llega a `0023`). Ninguna spec fija número: esta feature usa `NNNN_content_pages.sql`/`NNNN_seed_legal_pages.sql` con el siguiente libre al mergear; si el orden cambia se renumera antes de aplicar y los tests calculan la última migración dinámicamente.
5. **`plantillas-correo` ya en `main`:** su patrón (versionado, append-only, preview) queda en `main` y se reutiliza; no hay dependencia de rama no mergeada.

**Supuestos declarados (pendientes de confirmación):**

- Los "enlaces de correo" viven en `emails/**` (previews) + `src/lib/email/render.ts` (ya en `main` con `plantillas-correo`). La enmienda a `specs/plantillas-correo` fija que los links legales salen de `getPublishedLegalLinks()` y se omiten si la página no está publicada.
- La ruta pública es de primer nivel (`/{slug}`) — inferido de "slugs únicos y reservados" + inventario de rutas; **no** está definido en el pedido (`/{slug}` vs `/pagina/[slug]`). Con `/pagina/[slug]` el inventario de reservados sería innecesario; con `/{slug}` es obligatorio.
- `CLOUDINARY_API_SECRET` está disponible en el entorno de deploy (declarado en `.env.example:57`; **no verificado** en el env real de Dokploy, y `docs/ops/env-produccion.md` es la fuente que habría que mirar con el DEV).

**Huecos de infraestructura de verificación (no hay herramienta en el repo):**

- No hay E2E/HTTP real (`rg vitest|playwright package.json` → 0): "404 si no publicada", "el iframe no ejecuta script" y "la imagen subida no excede el tamaño" no se pueden verificar por navegador; habría que resolverlos por test de función/handler o declararlos verificación manual.
- No hay test ni mutation para footer, emails-preview, nav admin, `storefront_pages`/`page_versions` (§8.3).

**Cosas que están bien y conviene no romper (para `spec`/`apply`):**

- `runAdminMutation` ya resuelve authz→rate limit→Zod→TX+audit de forma consistente y probada (nivel 3). El patrón de 409 por unique (`CATALOG_CONFLICT`) y el de `FOR UPDATE` (`lockCategory`) ya existen.
- `audit_log` es append-only por trigger, con índices por entidad y por tiempo.
- `storefront_pages.slug` ya es UNIQUE; `notFound()` es el idioma del repo para 404.
- `src/lib/log/security-event.ts` ya emite `authz_denied`/`rate_limited` sin datos sensibles.

---

## 📚 Referencias cargadas

- `.cursor/rules/constitution.mdc` (siempre activo)
- `.cursor/rules/constitution-codigo.mdc` (prueba de lectura, completo)
- `.cursor/rules/herramientas-detalle.mdc` (prueba de lectura, completo)
- `.cursor/rules/sdd-workflow.mdc`, `.cursor/rules/explore-first.mdc`, `.cursor/rules/codegraph.mdc`, `.cursor/rules/engram.mdc`, `.cursor/rules/project.mdc` (siempre activos)
- `AGENTS.md` (Next 16: "read the relevant guide in `node_modules/next/dist/docs/` antes de codear")
- `.cursor/skills/nextjs-reference/SKILL.md` → `references/versiones-seguridad.md` (Next 16.4.6 = Active LTS), `references/rol-por-archivo.md` (frontera server/client y DAL), `references/deploy-runtime.md` (self-hosted standalone)
- `.cursor/skills/database/SKILL.md` → `runtime/topology.md` (entornos, presupuestos, volúmenes vacíos) y `schema/schema.sql` (espejo canónico)
- `.cursor/skills/frontend-reference/SKILL.md` (indexado; aplica por tocar UI de admin y storefront — seguridad frontend/XSS y a11y siempre activas)
- `.cursor/skills/backend-reference/SKILL.md` (indexado; API/errores y `references/refactor-legacy.md` por tratarse de intervención sobre legacy)
- `.cursor/skills/error-contract/SKILL.md` (indexado; RFC 9457 y mapeo 409 por conflicto de versión)
- `.cursor/skills/code-comments/SKILL.md`, `anti-slop`, `mutation-testing`, `test-infra` (indexados, no requeridos aún)
- Datos del repo (no skills): `db/schema.sql`, `db/SCHEMA-NOTES.md`, `.cursor/skills/database/runtime/topology.md`, `.cursor/sdd.paths.json`, `.cursor/sdd.readproof.json`, `docs/auditoria/INFORME.md`, `docs/auditoria/INFORME-2.md`, `docs/runbook-u8-roles-grants.md`

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
