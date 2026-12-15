# Explore — Tema del sitio editable por el admin

> Fase: `sdd-explore` (solo lectura del código; única escritura: este archivo).
> Worktree: `/root/proyectos/playnex-spec-tema` · Rama `spec/tema-sitio` · Base `origin/main` = `d81cb8e`.
> Fecha: 2026-12-13.
> Reconciliación 2026-12-14: R5 (sin número fijo de migración; `main` hoy llega a `0023`) y R7 (texto exige contraste 4.5, 3.0 solo UI no-texto; cálculo de `action`, bloqueo sin decidir; `?preview=` sin volver dinámico el layout raíz). Ver secciones marcadas R5/R7.
> Alcance del pedido: solo el rol `admin` cambia **colores** y **tipografía** de la WEB desde el Admin (no los correos); lista cerrada de tokens de `src/app/globals.css`; hex validado; contraste WCAG AA bloqueante al guardar; fuentes de una lista cerrada empaquetada con `next/font`; vista previa antes de publicar; versionado/restaurar/default/auditoría siguiendo el patrón de `specs/plantillas-correo`; aplicación por variables CSS emitidas desde el servidor, sin flash y sin texto libre inyectado; solo admin.
> Este documento reporta **hallazgos, evidencia, riesgo, flujos y huecos**. No propone diseño ni criterios de aceptación.

## Memoria previa consultada

Consultas (`mem_search`, proyecto `playnexstore`): `"tema"`, `"tema del sitio"`, `"tokens"`, `"tokens globals.css tipografía admin configuración"`.
- `"tema"`, `"tema del sitio"` y la consulta combinada → **sin resultados**.
- `"tokens"` → 10 resultados; se leyó el contenido completo (`mem_get_observation`) de los relevantes:
  - **#1733 (architecture) — Diseño plantillas-correo** → define el patrón que este feature debe reutilizar: tabla activa + historial append-only con trigger `forbid_mutation()`, grants restringidos, concurrencia optimista por `version`, `TEMPLATE_CONFLICT` 409, y `runAdminMutation` audita **después** del mutate y abre TX (por eso plantillas necesitó `runAdminAction` para el envío SMTP, que hace I/O externo). Implica: si la publicación de tema es solo BD (sin I/O externo), el orquestador existente alcanza; si el preview necesitara I/O, no.
  - **#249 (session_summary) — foundation-scaffold** → los tokens y `Sora` se fijaron como decisión aprobada del día 0 (`src/app/globals.css`, `src/app/layout.tsx`) y `themeColor` se resolvió con `export const viewport` porque `Metadata.themeColor` está deprecado. Implica: cambiar tokens/fuente toca una decisión de identidad ya aprobada, no un default accidental.
  - **#253 (architecture) — Explore shop-home** → conformidad de tokens y "tokens HEX_CLEAN" como criterio de verify. Implica: el criterio de "cero literales" ya se aplicó manualmente; **no existe gate determinista** que lo haga cumplir (verificado abajo).
  - **#266 (decision) — Verify product-detail PASS** → `tokens HEX_CLEAN` se verificó como assert estructural de verify, **no** como test de suite. Implica: hoy no hay test que falle si aparece un hex nuevo.
- Nada de la memoria contradice al repo. No hay memoria previa sobre esta feature.

## Evidencia re-verificada en el worktree

Todo lo que sigue fue confirmado leyendo los archivos de `/root/proyectos/playnex-spec-tema` (el worktree manda sobre el resumen del orquestador). Las diferencias y precisiones se marcan con `⚠️ precisión`.

### 1. Tokens actuales (fuente única de color/tipografía)

`src/app/globals.css` es el **único** archivo CSS del repo (`find src -name "*.css"` → 1 resultado).

```text
src/app/globals.css:4-12   --color-brand:#000295 · bg:#0B0F19 · surface:#151c2b · text:#FFFFFF
                           muted:#94aeb8 · action:#2563EB · success:#34d399 · warning:#fbbf24 · danger:#f87171
src/app/globals.css:14-16  --elevation-sm/md/lg (sombras; NO son colores)
src/app/globals.css:19-33  @theme inline → mapea --color-* a las vars de :root; --font-sans: var(--font-sora);
                           --shadow-elevate-sm/md/lg
src/app/globals.css:35-40  body { background/bg; color/text; font-family: var(--font-sans), system-ui, sans-serif }
src/app/globals.css:42-45  ::selection { background: var(--color-brand); color: var(--color-text) }
src/app/globals.css:47-50  :focus-visible { outline: 2px solid var(--color-action) }
```

Verificado en el CSS **compilado** del worktree principal (`/root/proyectos/ecommerce/.next/static/chunks/23njrvbd-w8xh.css`), que es la evidencia más fuerte de cómo se consumen los tokens hoy:
- `:root{--color-brand:#000295;--color-bg:#0b0f19;…--elevation-lg:…}` → las vars viven en `:root`.
- `.text-action{color:var(--color-action)}` → las utilidades **referencian la variable**, no el literal. Consecuencia verificada: redefinir `--color-*` en `:root` cambia todo el sitio sin rebuild.
- `.bg-danger\/10{background-color:color-mix(in oklab, var(--color-danger) 10%, transparent)}` → las utilidades con alpha usan `color-mix(in oklab, …)`.
- `.font-sans{font-family:var(--font-sora)}` y `--font-sans:var(--font-sora)` → ⚠️ **precisión importante**: por el `@theme inline`, la utilidad `font-sans` quedó compilada contra `var(--font-sora)` directamente; redefinir `--font-sans` en runtime **no** cambia la tipografía. La palanca real de tipografía es `--font-sora`.

### 2. `src/app/layout.tsx` (root layout, fuente y themeColor)

| Evidencia | Línea |
|---|---|
| `import { Sora } from "next/font/google"` | `src/app/layout.tsx:2` |
| `Sora({ variable: "--font-sora", subsets: ["latin"], weight: ["400","600","700"] })` | `3-10`, `variable` en `:7`, `weight` en `:9` |
| `export const viewport: Viewport = { themeColor: "#0B0F19" }` (hardcodeado) | `17-19` |
| `<html lang="es" className={`${sora.variable} h-full antialiased`}>` | `23` |
| `<body className="min-h-full flex flex-col font-sans">` | `24` |

No hay lector de tema, ni provider, ni `<style>` server-side: `rg "<style" src/` → 0 resultados; `rg -ni "themeProvider|next-themes|data-theme|prefers-color-scheme"` → 0 resultados. La app es **solo UI oscura** (no hay variante light).

### 3. Censo de literales hex en `src/**`

`rg -o '#[0-9a-fA-F]{3,8}' src/` → **11 coincidencias, 10 reales**:
- 9 tokens en `src/app/globals.css:4-12`.
- `src/app/layout.tsx:18` → `#0B0F19` (themeColor).
- ⚠️ `src/app/api/cron/pagos-tick/route.ts:28` es **falso positivo**: es el texto de un comentario (`memoria #326`), no un color.

Cero `rgb(`/`hsl(`, cero `text-white`/`bg-white`/`bg-black`, cero valores arbitrarios `bg-[#…]`. Todo el resto del sitio consume utilidades (`bg-bg`, `bg-surface`, `text-text`, `text-muted`, `text-action`, `bg-action`, `border-*`, `bg-warning/15`, `bg-danger/10`, …). Conteo de archivos consumidores por token:

| Utilidad | Archivos | Utilidad | Archivos |
|---|---|---|---|
| `bg-bg` | 85 | `text-action` | 53 |
| `bg-surface` | 123 | `bg-action` | 45 |
| `text-text` | 144 | `border-action` | 20 |
| `text-muted` | 132 | `text-danger` | 26 |
| `text-success` | 15 | `text-warning` | 17 |
| `bg-warning` | 7 | `bg-danger` | 4 |
| `text-brand` | 0 | `bg-brand` | 0 |

Total de archivos `.ts`/`.tsx` en `src/`: **618**. Es decir: el blast radius de un token mal puesto es prácticamente todo el producto.

### 4. Correos — paleta propia (y hoy sin HTML en producción)

- `emails/lib/email-brand.ts:4-13`: paleta clara propia (`pageBg #F4F7FB`, `cardBg #FFFFFF`, `text #0B0F19`, `muted #3D4A5C`, `action #2563EB`, `actionText #FFFFFF`, `border #E2E8F0`) y `fontFamily` de sistema. Consumida por `emails/components/email-shell.tsx`, `order-summary.tsx` y las dos plantillas de pedido.
- ⚠️ **Precisión sobre el orquestador**: el correo **productivo** hoy es **texto plano**. `src/features/checkout/lib/email/transactional-email.ts:99-105` envía solo `{ from, to, subject, text }` (`sendMail` sin `html`), y `renderText` (`:131-151`) arma texto. El HTML con paleta vive solo en previews de React Email (`email:dev` en `package.json`). Es decir: el riesgo de "el tema se filtra al correo" hoy es bajo, pero `specs/plantillas-correo` (en vuelo, no mergeada) introduce `body_html` con paleta propia — coordinación necesaria cuando se mergee.

### 5. Patrón admin (Server Action + authz + rate limit + TX + audit)

`src/features/admin/data/admin-mutation.ts`:
- Orden fijo documentado: sesión → rol admin → rate limit → validación → TX {mutación + `audit_log`} → invalidar caché (`:20-24`).
- `ADMIN_MUTATION_LIMIT = 30` por 60 s, key `admin:mutation:${userId}` (`:26-27`, `:88-101`).
- `requireAdmin` → 401 `UNAUTHENTICATED` / 403 `FORBIDDEN` + `securitySink` con `authn_missing` / `authz_denied` (`:73-86`).
- `runAdminMutation` (`:144-205`): `BEGIN` → `spec.mutate` → `INSERT INTO audit_log (… before, after, ip)` (`:165-177`) → `COMMIT`; rollback en error; invalidación **después** del commit (`:197-203`).
- `runAdminRead` (`:207-219`): misma authz, sin rate limit ni audit.
- Errores: `AdminValidationError` → `VALIDATION_FAILED`; `RateLimitedError` → `RATE_LIMITED`; violación `23505` → `CATALOG_CONFLICT`; cualquier otra → `CATALOG_UNAVAILABLE` (503) (`:129-142`). ⚠️ El fallback genérico es un código **de catálogo** aplicado a cualquier feature que use este orquestador.
- Confirmado: **`runAdminAction` no existe en `main`** (`rg -n "runAdminAction" src/` → 0 resultados). Existe `src/features/entrega/actions/run-admin-action.ts` (específico de Entrega, con `rateLimitKey` y `work` propio). `runAdminAction` es una pieza de `specs/plantillas-correo`, no mergeada.
- Confirmado: **`TEMPLATE_CONFLICT` no existe en `main`**; lo agrega plantillas-correo (`codes.ts:113` en su worktree, 409).

Archivos del patrón:
- `src/features/admin/application/config.ts` — Server Action de ejemplo: `settingsPrecheck` (`:52-59`) ⇒ campo inválido = `SETTINGS_INVALID` (422), campo extra = `VALIDATION_FAILED`; `updateLowStockThreshold` (`:68-88`) y `updateSupportContact` (`:92-133`) con `action:"settings.update"` y `entityType:"store_settings"`; audit acotado al campo y **sin PII** (`:110-121`).
- `src/features/admin/data/settings.ts` — patrón de concurrencia del proyecto: `SELECT … FROM store_settings WHERE id = true FOR UPDATE` + `UPDATE … RETURNING` (`:85-98`, `:111-132`).
- `src/features/admin/actions/update-settings.ts` — archivo `"use server"` con wrappers finos (`:1-14`).
- `src/features/admin/data/admin-runtime.ts:9-15` — `adminDeps()`: `getSession`, `getIp` desde `x-forwarded-for`, `pool`, `invalidate: invalidateCatalog`.
- `src/lib/audit/insert-audit.ts:20-35` — único INSERT de `audit_log`; tabla con trigger append-only `trg_audit_log_append_only` (`.cursor/skills/database/schema/schema.sql:2442-2445`) y `forbid_mutation()` (`:40`).
- `src/lib/errors/codes.ts` — `SETTINGS_INVALID` (`:44`), `ERROR_HTTP_STATUS` (`:112`), `CATALOG_CONFLICT:409` (`:130`), `CATALOG_UNAVAILABLE:503` (`:129`), `defaultTitleForCode` (`:321`).
- `src/app/(admin)/admin/layout.tsx:13-31` — guard de página: `getSession` → `redirect("/login")` / `redirect("/")`, y `AdminShell` con `full_name`/`email` reales.
- `src/features/admin/components/admin-sidebar.tsx` — `NAV_ITEMS` (`:30-86`), item **Configuración** → `/admin/configuracion` (`:81-85`), `aria-current` (`:120`), clases desde tokens.
- `src/app/(admin)/admin/configuracion/page.tsx` — `export const dynamic = "force-dynamic"` (`:16`), defensa en profundidad con `getSession` (`:31-33`), sin mocks.
- `src/features/admin/lib/admin-ui.ts:1-31` — clases compartidas; `ADMIN_LINK_CLASS` usa `text-action`.

### 6. Patrón versionado / restore / reset / auditoría (plantillas-correo)

- Spec (`/root/proyectos/playnex-plantillas-correo/specs/plantillas-correo/spec.md`): `D4` modelo activo + historial append-only (`:94`), `D10` Admin con `runAdminMutation`/`requireAdmin`, rate limit, `audit_log` y **concurrencia optimista por `version`** (`:100`); tabla `email_templates` con `version` (`:108-121`) y `email_template_versions` append-only con `version`, `change_kind` (`publish`/`reset`), `restored_from_version` (`:123-138`); AC-EM-08/09/10 (`:325-329`): reset desactiva y versiona sin borrar historial, `expectedVersion` viejo ⇒ 409 sin escribir, grants sin UPDATE/DELETE + trigger.
- Implementación (`/root/proyectos/playnex-plantillas-correo`):
  - `db/migrations/0023_email_templates.sql` (ya en `main`) — `email_templates` (PK `key`, `version`, `is_active`, CHECKs de forma/longitud) + `email_template_versions` (UNIQUE `(template_key, version)`, `change_kind`, `restored_from_version`) + trigger `trg_email_template_versions_append_only` con `forbid_mutation()` + `DO $$ … GRANT … $$` para `playnex_app_prod`/`playnex_app_qa` (historial **sin** UPDATE/DELETE).
  - `src/features/admin/data/email-templates.ts:49-62` — `lockVersion` = `SELECT version FROM email_templates WHERE key = $1 FOR UPDATE` + `assertExpectedVersion` ⇒ `TEMPLATE_CONFLICT`; insert de snapshot (`:63+`).
  - Preview: `spec.md:198` y `admin-email-templates-view.tsx:523-525` → `<iframe sandbox="" title="Vista previa" srcDoc=…>`, mismo renderer isomorfo, sin `allow-scripts`.
- ⚠️ Precisión R5 (reconciliación 2026-12-14): en `origin/main` la última migración es **`0023_email_templates.sql`** (con `0022_default_currency.sql` antes); `specs/plantillas-correo` ya está en `main`. Esta feature **no fija número**: usa `NNNN_site_theme.sql`, **siguiente libre al mergear**; los tests calculan la última migración y no asumen `0024` ni otro número.

### 7. `next.config.ts`, headers y CSP

- `next.config.ts:3-13`: `output: "standalone"`, regla Turbopack para `*.css`. No hay `headers()`, `redirects()` ni nada más.
- **No hay CSP ni headers de seguridad en el repo**: `rg "Content-Security-Policy|X-Frame-Options|Strict-Transport" src/ next.config.ts` → 0 resultados.
- `src/proxy.ts:31-52` solo agrega `Cache-Control: no-store` + `Referrer-Policy: no-referrer` en `/pedido`, `/checkout/pago`, `/api/orders`, `/verificar-correo`, `/recuperar-contrasena`. No toca estilos.
- Runtime declarado: **self-hosted** (`output: "standalone"` + `Dockerfile` multi-stage `CMD ["node","server.js"]` + Dokploy) — no Vercel. Pool `pg` con `max:5` (`src/lib/db/pool.ts:9,25-35`).
- `next` = **16.4.6** (`package.json`) → 16.x Active LTS según `.cursor/skills/nextjs-reference/references/versiones-seguridad.md:6-9`. Sin señal de STOP por versión.

### 8. APIs de Next relevantes (verificadas en `node_modules` del worktree principal)

- `generateViewport`: doc `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/generate-viewport.md:17-19` → "`viewport` y `generateViewport` **solo en Server Components**" y "**no podés exportar ambos** desde el mismo segmento". El ejemplo async con `cookies()` (`:196-213`) envuelve el documento en `<Suspense>` y anota que la ruta pasa a ser dinámica.
- `next/font`: doc `…/03-api-reference/02-components/font.md:11-13` → descarga y **self-hosting en build time**: "No requests are sent to Google by the browser". `:1059-1061` → la fuente se precarga solo en las rutas donde se usa.
- Fuentes disponibles empaquetadas en el build: `node_modules/next/dist/compiled/@next/font/dist/google/font-data.json` (1942 entradas) incluye `Sora`, `Inter`, `Manrope`, `DM Sans`, `Space Grotesk`, `Roboto`, `Source Sans 3`, `IBM Plex Sans`. Las funciones exportadas usan guion bajo: `DM_Sans` (`…/google/index.d.ts:3995`), `Inter` (`:7089`), `Manrope` (`:9225`), `Sora` (`:17063`), `Space_Grotesk` (`:17125`).

### 9. Base de datos, migraciones y grants

- Última migración en `origin/main`: `db/migrations/0023_email_templates.sql` (`0022_default_currency.sql` la precede). R5: esta feature usa `NNNN_site_theme.sql`, siguiente libre al mergear; los tests calculan el número.
- `.dbmate.yml:14-15` → `migrations_dir: db/migrations`, `schema_file: .cursor/skills/database/schema/schema.sql`. `notes.md` exige **regenerar `schema.sql` con `dbmate dump` en LOCAL** tras migrar.
- Migrar es **paso de deploy aparte**, no al boot (`.dbmate.yml:1-5`, `Dockerfile` sin migrate).
- Patrón de grants de tablas nuevas: bloque `DO $$ … IF EXISTS (pg_roles) … GRANT …` al final del `migrate:up` (`0021_google_login.sql:24-30`, `0008_vemper.sql:152-169`, `0019_proveedores_admin.sql:142-145`).
- `audit_log` (`.cursor/skills/database/schema/schema.sql:314-327`): `action text`, `entity_type text`, `entity_id text`, `before/after jsonb`, `ip inet`, trigger append-only (`:2442-2445`).
- `store_settings` (`:1157-1179`): singleton `id boolean DEFAULT true` con `CHECK (id)` y FK `updated_by → users`; único lugar donde hoy vive configuración editable del sitio.
- No existe ninguna tabla/columna de tema: `rg -ni "theme|font_family|color_" schema.sql` → 0 resultados.
- **Prior art en el DDL, sin uso**: `storefront_pages` (`:1187-1193`) + `page_versions` (`:711-723`) con `status ∈ {draft, published, archived}`, `content jsonb`, `schema_version`, `published_at`, `CHECK` de published, `UNIQUE (page_id, version)` y **índices parciales únicos** `uq_page_one_draft` / `uq_page_one_published` (`:2316-2326`). **Ningún archivo de `src/` los referencia** (`rg "page_versions|storefront_pages" src/` → 0). Es el único mecanismo de "borrador → publicado" que ya existe en el esquema, proveniente del baseline (Virtumall) y nunca cableado.

### 10. Tests, harness y mutación

- Suites: `tests/{acceso,admin,antifraud,catalogo,chat,checkout,cuenta,entrega,ops,pagos,storefront,support,vemper}`. `tests/admin/**` tiene 23 archivos, con `runAdminMutation`/`runAdminRead` **reales** contra PG (`tests/admin/settings.test.ts:1-6,44-78` usa `playnex_admin_wire_test`, savepoints por TX).
- `tests/admin/authz-matrix.test.ts` es un **contrato estructural**: `AUTHZ_MATRIX` (`:18-46`) debe contener **toda** action exportada de `src/features/admin/actions/**` (`:48-56`) y no entradas huérfanas (`:57-68`). Además asserta `app/(admin)/admin/layout.tsx` con `getSession` y sin mocks (`:70-74`), y el logout real en `admin-shell.tsx` (`:76-88`). ⇒ **agregar una Server Action admin sin fila en la matriz pone la suite en rojo.**
- Harness PG (`scripts/pg-test-harness.mjs`): `PLAYNEX_TEST_DB = "playnex_test"` (`:24`), regex admitida `^playnex_(?:[a-z0-9]+_)*test$` (`:31`), nombre derivado del worktree = `playnex_${sanitizeWorktreeSlug(basename)}_test` (`:193-206`), y `sanitizeWorktreeSlug` (`:136-144`) quita el prefijo `playnex_` y reemplaza no-alfanuméricos por `_`. ⇒ en este worktree el derivado sería **`playnex_spec_tema_test`**, no `playnex_spectema_test`; para apuntar a `playnex_spectema_test` hay que fijar `PLAYNEX_TEST_DB=playnex_spectema_test` (el harness lo valida contra la regex `:199-201`).
- Mutación: `stryker.admin.config.json` muta **solo** `src/features/admin/application/get-dashboard-metrics.ts` (umbral 90). No hay config que cubra un módulo de tema.
- Tests que hoy tocan `layout.tsx` o `globals.css`: **solo** `tests/admin/authz-matrix.test.ts` (assert de regex sobre el layout admin). Ningún test renderiza el root layout ni audita el CSS. No hay Playwright/E2E en `package.json`.
- Gate SDD (`.cursor/sdd.paths.json`): exige spec por `src/features/admin/**`, `db/migrations/**`, `next.config.*`, `Dockerfile*`, scripts de PG, `proxy.ts`, `instrumentation.ts`; **no** lista `src/app/layout.tsx` ni `src/app/globals.css` ni `**/app/**/admin/**` (las señales de `app/` cubren solo auth/checkout/api). El gate de `explore.md` exige las secciones `## Propiedades del cambio`, `## Memoria previa consultada`, `## Blast radius (codegraph)` (`.cursor/scripts/sdd/sdd-gate.mjs:128-129`).
- Lint: `eslint.config.mjs` solo trae `next/core-web-vitals` + `next/typescript`. **No hay** stylelint/design-lint: no existe gate que falle ante un literal de color nuevo.

## Hallazgo crítico — el tema por defecto NO cumple AA en los pares que usan `action` como texto (R7, actualizado 2026-12-14)

Medición propia con la fórmula WCAG 2.x (luminancia relativa sRGB). **R7:** todo **texto** exige **4.5:1**; el **3.0:1** queda solo para UI no-texto real (bordes, íconos). Los 14 pares de texto (incluidos `action/bg` y `action/surface`, usados como links/acción textual) tienen umbral 4.5:

| Par (texto/fondo) | Ratio default `action #2563EB` | Ratio candidato `action #2782f1` | Umbral texto | Estado default | Dónde se usa hoy |
|---|---|---|---|---|---|
| `text` / `bg` | 19.15 | 19.15 | 4.5 | ✅ | cuerpo |
| `text` / `surface` | 17.03 | 17.03 | 4.5 | ✅ | texto en cards |
| `muted` / `bg` | 8.21 | 8.21 | 4.5 | ✅ | secundario |
| `muted` / `surface` | 7.30 | 7.30 | 4.5 | ✅ | secundario en cards |
| `text` / `action` | 5.17 | **3.78** | 4.5 | ✅ default / ❌ candidato | botón primario (`bg-action text-text`) |
| `text` / `brand` (= `::selection`) | 14.56 | 14.56 | 4.5 | ✅ | `::selection` |
| `action` / `bg` | **3.71** | 5.06 | 4.5 | ❌ default | links, sidebar activo, `ADMIN_LINK_CLASS` |
| `action` / `surface` | **3.30** | 4.50 | 4.5 | ❌ default | links dentro de cards/tablas |
| `success` / `bg` · `success` / `surface` | 9.96 · 8.86 | 9.96 · 8.86 | 4.5 | ✅ | badges |
| `warning` / `bg` · `warning` / `surface` | 11.47 · 10.20 | 11.47 · 10.20 | 4.5 | ✅ | badges |
| `danger` / `bg` · `danger` / `surface` | 6.92 · 6.16 | 6.92 · 6.16 | 4.5 | ✅ | errores |
| **badge `bg-action/15` sobre `surface` → `text-action`** | **2.86** (3.75 con candidato; sRGB; oklab ≈ 2.88 / 3.80) | 3.75 | 4.5 | ❌ | `admin-product-table.tsx:8`, `admin-customers-table.tsx:23`, `admin-fx-card.tsx:21`, `admin-product-variants.tsx:233` |
| (variante) badge `bg-action/15` sobre `bg` → `text-action` | 3.27 (4.32 con candidato; oklab ≈ 3.31 / 4.41) | 4.32 | 4.5 | ❌ | variante del anterior |
| `brand` como texto sobre `bg` | 1.32 | 1.32 | 4.5 | ❌ (n/a hoy) | no hay `text-brand`; solo relevante si el guard midiera todo token como texto |

**R7 — cálculo del `action` más cercano (sin aplicar/decidir):** partiendo de `#2563EB` (`action/bg` 3.71; `action/surface` 3.30), el hex más cercano que cumple **4.5 exacto** sobre `bg #0B0F19` y `surface #151c2b` es **`#2782f1`**: `action/bg` 5.06 y `action/surface` 4.50 (distancia RGB 31.64). `#2582f1` queda a distancia 31.58 pero su ratio crudo contra `surface` es 4.4951 (solo pasa si se redondea a 2 decimales: 4.50). El candidato **rompe `text/action` (5.17 → 3.78)** y el **badge compuesto no cierra** (3.75 sobre superficie, 4.32 sobre bg; ambos <4.5). Además, con un solo token `action` y `text=#FFFFFF` es matemáticamente imposible satisfacer a la vez `text/action ≥4.5` (L_action ≤ 0.1833) y `action/surface ≥4.5` sobre `#151c2b` (L_action ≥ 0.2274).

**Decisión (R7): PARAR y reportar opciones sin decidir.** No se cambia el default `#2563EB` ni se altera el badge en esta reconciliación. Opciones para `Q-TEMA-CONTRAST-01` en `specs/tema-sitio/spec.md` §16: (A) cambiar default `action` a `#2782f1` y además cambiar el uso del texto del botón/badge (p. ej. texto oscuro `bg` sobre `action` = 5.06 y fondo de badge distinto); (B) separar roles con un token derivado (`actionText #2782f1` para links sobre bg/surface, dejando `#2563EB` en botones `text/action` 5.17; amplía los 9 tokens y ~53 consumidores `text-action`); (C) oscurecer `bg`/`surface` a casi negro para habilitar un `action` en la ventana ≤0.1833; (D) aceptar deuda explícita y mantener 3.0 solo como UI no-texto si el dev revierte R7 para `action/bg|surface` (no compatible con texto 4.5).

**R7 — lectura de `?preview=` (sin volver dinámico el layout raíz):** el preview del editor de tema es el panel client-side scopeado en `/admin/tema`; `src/app/layout.tsx` no lee `searchParams`/`cookies`/`headers` para el tema. Si design pide preview de rutas reales, debe ser una ruta/route group de preview propia con su layout `force-dynamic` (pregunta nombrada **`Q-TEMA-PREVIEW-01`** en la spec), nunca un `?preview=` leído desde el layout raíz.

Notas de precisión:
1. **Medido sobre sRGB alpha-blend**. Tailwind v4 emite `color-mix(in oklab, …)` para `/15` y `/10` (verificado en el CSS compilado), así que el composite exacto puede diferir en centésimas (oklab ≈ 3.80 para el badge de `action` sobre `surface` con candidato); en todos los casos queda por debajo de 4.5.
2. **Excepción WCAG legítima**: 1.4.3 exime logotipos. `src/components/word-mark.tsx:21` (`<span className="text-action">Store</span>`) está dentro del wordmark: es el único uso de `text-action` defendible como exento. `ADMIN_LINK_CLASS`, los links de checkout y el sidebar activo **no** lo son.
3. `:focus-visible` usa `action` como outline: con 4.5 en texto, `action/bg|surface` ya supera 3.0 de non-text contrast; el 3.0 solo aplica a bordes/íconos reales. Un `action` muy oscuro rompería el foco sin romper ningún par de texto.
4. `hover:brightness-125` (usado en botones/links del admin y checkout) altera el color en hover de forma no estática: no es medible con la fórmula; ningún par de hover queda cubierto por un check estático.
5. `::selection` combina `brand` (fondo) con `text` (color): `text/brand` = 14.56 ✅ con los valores actuales, y es un par real del guard.

## Blast radius (codegraph)` (`.cursor/scripts/sdd/sdd-gate.mjs:128-129`).
- Lint: `eslint.config.mjs` solo trae `next/core-web-vitals` + `next/typescript`. **No hay** stylelint/design-lint: no existe gate que falle ante un literal de color nuevo.

## Hallazgo crítico — el tema por defecto NO cumple AA en los pares que usan `action` como texto

Medición propia con la fórmula WCAG 2.x (luminancia relativa sRGB). Reproduce exactamente los valores del orquestador y agrega pares y matices:

| Par (texto/fondo) | Ratio | Umbral AA | Estado | Dónde se usa hoy |
|---|---|---|---|---|
| `text` / `bg` | **19.15** | 4.5 | ✅ | cuerpo |
| `text` / `surface` | **17.03** | 4.5 | ✅ | texto en cards |
| `text` / `action` | **5.17** | 4.5 | ✅ | botón primario (`bg-action text-text`) |
| `text` / `brand` | **14.56** | 4.5 | ✅ | `::selection` |
| `muted` / `bg` | **8.21** | 4.5 | ✅ | secundario |
| `muted` / `surface` | **7.30** | 4.5 | ✅ | secundario en cards |
| `success` / `bg` | **9.96** | 4.5 | ✅ | badges |
| `warning` / `bg` | **11.47** | 4.5 | ✅ | badges |
| `danger` / `bg` | **6.92** | 4.5 | ✅ | errores |
| **`action` / `bg`** | **3.71** | 4.5 | ❌ | links, sidebar activo (`bg-bg text-action`), `ADMIN_LINK_CLASS` |
| **`action` / `surface`** | **3.30** | 4.5 | ❌ | links dentro de cards/tablas |
| **badge `bg-action/15` sobre `surface` → `text-action`** | **2.86** | 4.5 (y < 3:1) | ❌ | `admin-product-table.tsx:8`, `admin-customers-table.tsx:23`, `admin-fx-card.tsx:21`, `admin-product-variants.tsx:233` |
| (variante) badge `bg-action/15` sobre `bg` → `text-action` | 3.26 | 4.5 | ❌ | variante del anterior |
| badge `bg-warning/15` sobre `surface` → `text-warning` | 7.43 | 4.5 | ✅ | — |
| badge `bg-danger/10` sobre `surface` → `text-danger` | 5.35 | 4.5 | ✅ | — |
| badge `bg-success/10` sobre `surface` → `text-success` | 7.37 | 4.5 | ✅ | — |
| `brand` como texto sobre `bg` | 1.32 | 4.5 | ❌ (n/a hoy) | no hay `text-brand`; solo sería relevante si el guard midiera "cada token como texto" |

Notas de precisión:
1. **Medido sobre sRGB alpha-blend**. Tailwind v4 emite `color-mix(in oklab, …)` para `/15` y `/10` (verificado en el CSS compilado), así que el composite exacto puede diferir en centésimas; en todos los casos el par de `action` queda por debajo de 3:1, muy lejos de 4.5.
2. **Excepción WCAG legítima**: 1.4.3 exime logotipos. `src/components/word-mark.tsx:21` (`<span className="text-action">Store</span>`) está dentro del wordmark: es el único uso de `text-action` defendible como exento. `ADMIN_LINK_CLASS`, los links de checkout y el sidebar activo **no** lo son.
3. `:focus-visible` usa `action` como outline: 3.71 sobre `bg` y 3.30 sobre `surface` cumplen el 3:1 de **non-text contrast** (1.4.11). Un token `action` muy oscuro rompería el foco sin romper ningún par de texto → par no cubierto por "texto/fondo".
4. `hover:brightness-125` (usado en botones/links del admin y checkout) altera el color en hover de forma no estática: no es medible con la fórmula; ningún par de hover queda cubierto por un check estático.
5. `::selection` combina `brand` (fondo) con `text` (color): `text/brand` = 14.56 ✅ con los valores actuales, pero es un par real que un guard que solo mire `text/bg` no ve.

**Consecuencia para el pedido** (hallazgo, no diseño): con la guarda "contraste AA bloquea guardar" aplicada a los pares que el producto realmente usa, el **tema por defecto actual no se podría guardar** (falla `action` como texto y el badge compuesto). El requisito "volver al tema por defecto reproduce el actual" y el requisito "AA bloquea guardar" **se contradicen** con los valores vigentes. `spec` tiene que resolver esa tensión explícitamente (declarando qué pares se validan y qué excepción aplica, o aceptando cambiar tokens del default) — no se puede cerrar en silencio.

## Blast radius (codegraph)

- En el worktree **`.codegraph/` existe pero está vacío** (sin `codegraph.db`): no hay índice propio de la rama `spec/tema-sitio`. El índice vigente vive en el worktree principal `/root/proyectos/ecommerce/.codegraph/codegraph.db`. Usé el CLI `codegraph` desde allí **solo como pista**, según la instrucción; la evidencia de código citada arriba salió siempre de `/root/proyectos/playnex-spec-tema`.

| Símbolo | `codegraph impact` (resumen) |
|---|---|
| `RootLayout` (`src/app/layout.tsx:21`) | 1 símbolo afectado (él mismo); **0 callers** (es el entrypoint del árbol). ⇒ tocar el root layout no rompe llamadas, pero cambia el shell de **todas** las rutas. |
| `viewport` (`src/app/layout.tsx:17`) | 1 símbolo (él mismo). |
| `runAdminMutation` (`admin-mutation.ts:144`) | **129 símbolos / 59 archivos**: 16 archivos de `src/features/admin/actions/**`, 15 de `application/**`, 8 de `features/vemper/**`, `features/antifraud/admin/commands.ts`, `data/catalog-admin-commands.ts`, `app/(admin)/admin/{configuracion,proveedores,proveedores/fallos}/page.tsx` y **23 archivos de test** (`tests/admin/*`, `tests/antifraud/*`, `tests/catalogo/*`, `tests/pagos/*`, `tests/vemper/*`). ⇒ cualquier cambio de firma/comportamiento del orquestador es de blast radius máximo; **usarlo, no modificarlo**. |
| `invalidateCatalog` (`src/lib/cache/catalog-cache.ts:9`) | 95 símbolos: `adminDeps`, `app/(admin)/**` (configuración, inventario, …), `features/vemper/**`. ⇒ la invalidación actual está cableada a `price`/`fx`; el tema no tiene tag. |
| `AdminSidebar` (`admin-sidebar.tsx:94`) | 5 símbolos: `AdminShell` (`admin-shell.tsx:23`), `AdminRouteLayout` (`app/(admin)/admin/layout.tsx:13`). ⇒ agregar/quitar un ítem de nav impacta solo el shell admin. |
| `getSession` (`src/lib/session/get-session.ts`) | consumido por 5 layouts (incluido `app/(admin)/admin/layout.tsx`) y ~40 routes/actions. No se toca, pero es el guard que el layout ya aplica. |

Sin `.codegraph/` propio del worktree, la tabla de flujos de la sección siguiente combina (a) estos consumers, (b) el CSS compilado (que prueba que **todos** los componentes consumen los tokens vía utilidades) y (c) inspección directa de archivos.

## Propiedades del cambio

| Propiedad | Respuesta | Implicación |
|---|---|---|
| **Reversible** | **Parcialmente.** El código se revierte con un revert del PR y una migración `down`. Pero deja **estado**: filas de historial append-only (trigger `forbid_mutation`) y el tema activo persistido; un revert no las borra. Las versiones publicadas quedan en la BD y el "tema vigente" sigue aplicándose si el código de lectura sigue en producción. | Riesgo mínimo **MEDIO** por estado no revertible con git. El rollback de datos exige decidir qué pasa con las filas (la política de borrado hoy es: `audit_log` y tablas append-only no se borran). |
| **Quién consume** | **Nadie externo al repo.** No hay partner, app móvil ni otro servicio que dependa del tema. El consumidor es el propio sitio (SSR/HTML) y el navegador (CSS vars + `themeColor`). | No aplica la señal "Cruza un contrato" externa. **Pero** sí hay un contrato **interno nuevo** entre la fila de BD y el CSS emitido, y entre la UI del admin y el preview: cualquier "shape" del tema publicado se convierte en contrato de render. |
| **Cuándo corre** | **No es recurrente.** No hay cron, cola ni poll: se lee al renderizar una request (si el tema se lee por request) o se emite en el shell. La única ejecución "sin humano" sería el cacheo/revalidación posterior a un publish. | No dispara `jobs-scheduling.md` ni presupuesto de job. **Sí** dispara la decisión de caché/render: si se lee por request, suma una query al path de **todas** las páginas (hoy el root layout no toca BD). |
| **Qué volumen** | Hoy: **0 filas** (no existe tabla de tema) y 9 tokens + 1 fuente. A 12 meses: del orden de decenas de versiones por tema (cada publish/reset agrega una fila, patrón append-only de plantillas), no millones. Riesgo de volumen = bajo. | El test no necesita fixture de volumen; sí necesita cubrir historial creciente (lista paginada o acotada, como ya hace el patrón de plantillas). |
| **Dinero / auth / datos sensibles** | **Toca autorización de admin** (mutaciones privilegiadas de `project.mdc` → "Admin"): quién puede cambiar el tema, con rate limit, audit y 401/403. **No** toca saldo, precios, permisos de usuario, sesión ni datos personales. Tampoco datos sensibles en el payload (solo tokens/hex/nombre de fuente). | Riesgo **ALTO** por ser mutación privilegiada de admin sobre un valor global, aunque no mueva dinero. Los tests de seguridad exigibles son 401/403/BFLA y rate limit (no IDOR: no hay recurso por usuario). |
| **Infra** | **Sí.** Migración nueva (tablas + grants + `schema.sql` regenerado), paso de deploy aparte. No toca arranque, Dockerfile ni `next.config.ts` (salvo que se decida otherwise). | Riesgo mínimo **MEDIO**; `database/SKILL.md` cargada. `runtime/topology.md` está **vacío en observabilidad/jobs** pero tiene lo necesario (host 7940 MiB, PG prod 1536 MB, pool app `max:5`, presupuesto endpoint p95 ≤ 500 ms). **Réplicas de la app: no figura** → ver `NO VERIFICADO`. |

## Flujos conectados

| Flujo conectado | ¿El cambio lo TOCA? (contrato/firma/evento/fila-clave compartida) | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| **Root layout / SSR** (`src/app/layout.tsx`) | **Sí, directo**: es donde vive `--font-sora` (`:6-9`), el `themeColor` (`:17-19`) y el `<html className>` (`:23`). Emitir tokens/fuente desde el servidor sin flash obliga a tocar este archivo; `generateViewport` es la única API válida para `themeColor` dinámico (y no puede convivir con `export const viewport`). | **No** (ningún test renderiza el root layout; `_not-found`/`_global-error` son las únicas rutas estáticas del build: `prerender-manifest.json` → 4 rutas) | **sin tests** / requerido **nivel 2** (happy + borde: sin fila ⇒ default; con fila ⇒ override) |
| **`generateViewport` / `theme-color`** | **Sí**: hoy `#0B0F19` hardcodeado en `layout.tsx:18`; un tema editable debe reflejarlo o queda desincronizado con el fondo. Consumidor: el navegador (barra del sistema móvil). | **No** | **sin tests** / requerido **nivel 1** (assert de que el theme-color sale del tema vigente) |
| **Tokens en tienda** (`src/app/(shop)/**`, `features/shop-home`, `product-detail`, `category-listing`, `cart/checkout` UI) | **Sí**: 45–144 archivos por token usan `bg-*`/`text-*`; el valor de `--color-*` cambia el render de todas estas pantallas, incluido el checkout (instrucciones de pago y QR: `features/checkout/components/qr-payment-view.tsx`, `qr-code-display.tsx`). | **No** (los tests de checkout prueban lógica de dinero, no el color) | **sin tests** / requerido **nivel 1** (gate determinista de literales + assert de que las utilidades resuelven a `var(--color-*)`) |
| **Tokens en auth** (`src/app/(auth)/**`, `features/auth-pages`) | **Sí** (mismo mecanismo). Formularios de login/registro son sensibles por accesibilidad: un `text`/`bg` mal elegido rompe la legibilidad del login. | **No** | **sin tests** / requerido **nivel 1** |
| **Tokens en cuenta** (`src/app/(cuenta)/**`, `features/cuenta`) | **Sí** | **No** | **sin tests** / requerido **nivel 1** |
| **Admin shell / nav** (`admin-shell.tsx:23`, `admin-sidebar.tsx:30-86`, `app/(admin)/admin/layout.tsx:13`) | **Sí**: un editor de tema necesita entrada de nav (el item "Configuración" ya existe, `:81-85`) y el shell consume tokens. | **Sí, parcial** — `tests/admin/authz-matrix.test.ts:70-88` (asserts de regex: layout con `getSession` sin mocks; logout real) | **happy path estructural** / requerido **nivel 2** |
| **`runAdminMutation` / `audit_log`** (`admin-mutation.ts:144-205`, `insert-audit.ts`, `audit_log`) | **Sí**: cualquier publish/reset/restore debe pasar por el orquestador (authz + rate limit + TX + audit). Si el cambio agrega una acción admin, entra a la **matriz authz** o la suite rompe. | **Sí, nivel 2+** — `tests/admin/authz.test.ts`, `authz-matrix.test.ts`, `settings.test.ts:87-96` (`SETTINGS_INVALID` 422 sin escribir), `tests/catalogo/admin-catalog.test.ts:151,268` (audit + IP basura), `tests/admin/settings.test.ts:161` (before/after del audit) | **happy + errores y bordes** / requerido **nivel 2** (y **nivel 3** si el publish se considera camino crítico por concurrencia de versión) |
| **Migraciones / grants** (`db/migrations/**`, `schema.sql`, `scripts/pg-grants.test.mjs`) | **Sí**: tablas nuevas para tema + historial + grants. Regenerar `schema.sql` (`.dbmate.yml`) y respetar la allowlist DELETE del test de grants. | **Sí, parcial** — `npm run test:migrations` (`scripts/verify-migrations.mjs`), `npm run test:pg-grants` (`scripts/pg-grants.test.mjs`: matriz CONNECT + `ALLOWLIST_DELETE`) | **happy path de esquema** / requerido **nivel 2** (idempotencia + grants + append-only) |
| **Caché / invalidación** (`catalog-tags.ts:1-14`, `catalog-cache.ts:9-18`, `adminDeps.invalidate`) | **Sí, si el tema se cachea**: hoy solo hay tags `catalog:price` / `catalog:fx` y `invalidateCatalog` está tipado a `CatalogInvalidationKind`. El tema no tiene tag ni kind; publicar un tema sin invalidar deja el sitio sirviendo el anterior (si se cachea) o exige invalidación por `revalidateTag`/`refresh`. | **Sí, indirecto** en la lógica de tags (se usa en tests de catálogo), pero **no** hay test de invalidación de tema | **happy path** / requerido **nivel 2** |
| **Test harness admin/PG** (`scripts/pg-test-harness.mjs`, `tests/admin/**`, `stryker.admin.config.json`) | **Sí**: la suite admin requiere DB cuyo nombre matchee `^playnex_(?:[a-z0-9]+_)*test$`; en este worktree el derivado es `playnex_spec_tema_test` y la sesión pide `playnex_spectema_test` ⇒ hay que fijar `PLAYNEX_TEST_DB`. `stryker.admin` muta **solo** `get-dashboard-metrics.ts`: un módulo nuevo de tema **no queda cubierto** por mutación. | **Sí** (el harness mismo y la suite admin) | **happy + bordes** / requerido **nivel 2** + decisión explícita sobre mutación (constitución → nivel 3 si es camino crítico) |
| **Correos** (`emails/**`, `emails/lib/email-brand.ts`, `src/features/checkout/lib/email/transactional-email.ts`) | **No debe tocarse.** Paleta propia (`email-brand.ts:4-13`) y hoy el envío productivo es texto plano (`transactional-email.ts:99-105`). El riesgo es **acoplamiento accidental**: que el tema se "reuse" en el correo o que la lista cerrada de fuentes del sitio se cuele en `fontFamily` del correo. | **Sí, parcial** — `src/features/checkout/lib/email/*` tiene tests de contrato de email (feature cuenta/checkout) | **happy + bordes** / requerido **nivel 2** + assert de "el correo no importa tokens del sitio" |
| **`src/proxy.ts` (headers)** | **No**, salvo que se agregue CSP para el `<style>` emitido: hoy no hay CSP ni headers de seguridad. Si el tema se aplica con `<style>` inline y algún día se agrega CSP sin nonce, se rompe. | **Sí** (predicado `isNoStorePath` con control negativo, docstring `:17`) | **happy + bordes** / requerido **nivel 2** (no cambia) |
| **`next/font` (bundle)** | **Sí, si la lista cerrada incluye fuentes nuevas**: self-hosting es en build (`font.md:11-13`), así que **todas** las fuentes candidatas se importan y descargan en build; el admin solo elige entre las ya empaquetadas. | **No** | **sin tests** / requerido **nivel 1** (assert de lista cerrada = conjunto importado) |
| **`sdd.paths.json` (gate de spec)** | **Gap, no cobertura**: `src/app/layout.tsx` y `src/app/globals.css` **no** son señales; un cambio de tema que solo toque esos dos archivos no dispara el gate. `src/features/admin/**` y `db/migrations/**` sí. | **Sí** (`.cursor/scripts/sdd/gate.test.mjs`) | **n/a** — hallazgo para que spec/apply decidan si ampliar señales (constitución: "señal faltante → se agrega al JSON"). |

**Candidato #1 a romperse en silencio** (flujo que el cambio toca y **no** tiene test): el par **root layout/SSR + tokens globales**. Es el único punto donde un error de emisión (variable mal nombrada, orden de cascada, valor inválido) deja el sitio entero ilegible y hoy **ningún test** lo detecta: ni el build (CSS válido), ni la suite admin (solo regex sobre el layout admin), ni un gate de literales (no existe).

## Riesgo

**Nivel: ALTO.**

Justificación (una línea por eje, con evidencia):
1. **Blast radius máximo**: los tokens se consumen en 618 archivos `.ts`/`.tsx` de `src/` (85–144 archivos por token) y el punto de emisión es el **root layout**; un valor inválido afecta el sitio entero, incluido checkout/login.
2. **Área sensible por `project.mdc`**: es una **mutación privilegiada de Admin** con datos globales; exige authz, rate limit, audit y tests 401/403/BFLA.
3. **No reversible del todo**: migración + tablas append-only + tema activo persistido; un revert de PR no limpia filas.
4. **Conflicto normativo abierto**: el default actual no cumple AA en los pares de `action` (2.86–3.71), y el pedido exige a la vez "AA bloquea guardar" y "default = actual". Sin resolución explícita en `spec`, la feature nace contradiciendo su propia guarda.
5. No hay consumidor externo ni movimiento de dinero ⇒ no es ALTO por esas razones; lo es por 1–4.

**Tamaño del cambio** (eje distinto del riesgo): **MEDIANO-GRANDE**. Estimación por superficies identificadas, no medida: ~15–25 archivos, del orden de 800–1.500 líneas con tests y migración. Incluye: migración + `schema.sql` regenerado, capa de datos/aplicación/actions del admin, componentes de UI (editor + preview + historial), emisión de CSS en el shell, `themeColor`, y suite de tests.

**Tipo**: **feature nueva con acoplamiento alto sobre un sistema existente**. No es un refactor de legacy en el sentido de `refactor-legacy.md` (no se reescribe el sistema visual), pero **sí** interviene el archivo fuente de la identidad visual compartida. Recomendación a `propose`/`spec`: plan **escalonado con rollback por paso** — los pasos que tocan `src/app/globals.css` / `src/app/layout.tsx` deben ser reversibles en un solo commit y verificables antes de sumar el editor del admin.

## Estado de tests (por flujo, con huecos visibles)

Escala de la constitución (→ Testing): **0** sin tests · **1** happy path · **2** happy + errores y bordes · **3** camino crítico (recovery + segundo eje + mutation).

| Flujo | Nivel hoy | Nivel requerido | Hueco (deuda visible) |
|---|---|---|---|
| Root layout / SSR / emisión de CSS | **0** | **2** | Sin test de: default sin fila, override con fila, ausencia de flash (orden del `<style>`), variables desconocidas. |
| `generateViewport` / theme-color | **0** | **1** | Sin assert de sincronía con el fondo vigente. |
| Tokens en tienda / auth / cuenta / admin (render) | **0** | **1** (más gate determinista) | **No existe** un gate de literales (`design-lint`/stylelint ausentes): nada falla si aparece un hex nuevo. Con 618 archivos consumiendo tokens, el único respaldo es la inspección manual de verify. |
| Admin shell / nav | **1 estructural** (`authz-matrix.test.ts:70-88`) | **2** | Falta el borde: item nuevo sin `aria-current`, ruta sin guard. |
| `runAdminMutation` / authz / rate limit / audit | **2** (`authz.test.ts`, `authz-matrix.test.ts`, `settings.test.ts`, `admin-catalog.test.ts`) | **2** (+ **3** si publish/reset es camino crítico por concurrencia) | La matriz authz exige fila por action nueva: el hueco es de la **feature**, no del orquestador. Si se usa versionado optimista, falta el test de `expectedVersion` viejo ⇒ 409 sin escribir (el patrón existe en plantillas, no en `main`). |
| Migraciones / grants | **2 parcial** (`test:migrations`, `test:pg-grants`) | **2** | El test de grants usa `ALLOWLIST_DELETE` (`product_images`, `jobs`, `provider_requests`): una tabla de tema con DELETE mal otorgado no lo detecta si no se agrega a la allowlist. Append-only del historial requiere su propio test de trigger. |
| Caché / invalidación | **1 indirecto** (tags de catálogo) | **2** | Sin tag/kind de tema; sin test "publicar invalida". |
| Correos | **2** (contrato de email en cuenta/checkout) | **2** | Sin assert de "el correo no depende de tokens del sitio". |
| `next/font` lista cerrada | **0** | **1** | Sin assert de que el set elegible = set importado en build. |
| `themeColor` ↔ fondo | **0** | **1** | Igual que el anterior; hoy hardcodeado. |

### Segundo eje (dimensión de la falla) — solo donde hay señal

- **Concurrencia**: **presente**. Dos admins publican sobre la misma fila de tema activa ⇒ TOCTOU si el guard es read-then-write. El proyecto ya tiene el patrón correcto (`SELECT … FOR UPDATE` en `settings.ts:85-98` y `email-templates.ts:49-62` con version optimista + `TEMPLATE_CONFLICT`), pero **no hay test de concurrencia de tema** (y en `main` no existe `TEMPLATE_CONFLICT`). ⇒ **deuda de dimensión** si `spec` elige versionado optimista sin test en BD real.
- **Cruza un contrato**: **presente, interno** (fila de BD → CSS emitido; editor → preview). No hay contrato entre servicios. ⇒ la clase de test es "un solo artefacto de shape" (p. ej. la lista cerrada de tokens) consumido por editor, validación y emisión, no dos listas a mano.
- **Depende del tiempo**: **no aplica** (sin TTL, expiry ni backoff). El historial ordena por versión/fecha, no decide por reloj.
- **Muta invariante de dinero/estado**: **presente en forma débil** — "siempre hay exactamente un tema publicado/vigente" es un invariante de estado (análogo a los índices parciales únicos `uq_page_one_draft`/`uq_page_one_published` del `page_versions` existente). Si se modela así, merece test de invariante; si se modela como fila única, `CHECK`/PK lo cubre.

## NO VERIFICADO

1. **Réplicas de la app en Dokploy**: `runtime/topology.md` no lo dice (`Hosts`/`Base de datos` no tienen conteo de instancias Next). Con >1 réplica, cualquier caché en memoria del tema no es confiable (`deploy-runtime.md:11`). No lo inventé.
2. **Orden de cascada real entre `:root` (app) y la clase de `next/font`**: `next/font` inyecta `--font-sora: "Sora", "Sora Fallback"` en una clase aplicada a `<html>`, y `globals.css` declara `:root{…}`. Ambos apuntan al **mismo elemento** con la **misma especificidad**; quién gana depende del orden de inyección del CSS en el `<head>` construido. No lo pude comprobar sin renderizar la página (no hay E2E ni `.next` de esta rama). Es un riesgo concreto para "cambiar la tipografía sin flash".
3. **Grants de las tablas del baseline** (`store_settings`, `audit_log`, `page_versions`, `storefront_pages`): **no hay `GRANT` explícito** para ellas en `db/migrations/**` (solo para tablas creadas en migraciones ≥ `0002`). Cómo se provisionaron en prod (¿`ALTER DEFAULT PRIVILEGES`? ¿runbook manual?) no está documentado en el repo que pude leer. ⇒ una tabla nueva **debe** traer su bloque de grants, y la provisión del baseline queda como incógnita.
4. **Estado de `playnex_test`/Docker local** y si `playnex_spectema_test` ya existe: no ejecuté ninguna conexión (política `test-infra`: solo loopback; sin confirmación de contenedor activo). La suite se auto-gatea sin DSN (`pg-test-harness.mjs` → `describeSuiteDatabase`), así que esto no bloquea el ciclo, pero condiciona correr los tests.
5. **Si `viewport.themeColor` fuera dinámico, cuánto cuesta en streaming**: la doc muestra el patrón `<Suspense>` alrededor de `<html>` (`generate-viewport.md:196-213`), pero no medí el impacto real (CLS/flash) en este repo. No hay build de esta rama para observar el HTML emitido.
6. **Presupuesto de performance**: `topology.md` fija p95 ≤ 500 ms por endpoint público, pero no hay medición de la query extra que implicaría leer el tema por request (pool `max:5` en un host de 7940 MiB compartido). No medido.
7. **`specs/plantillas-correo` / migraciones (R5, actualizado 2026-12-14)**: ya está en `main` con `db/migrations/0023_email_templates.sql`; `main` hoy llega a `0023`. El número de la migración de tema no se fija: `NNNN_site_theme.sql`, siguiente libre al mergear; los tests lo calculan dinámicamente.
8. **Contraste exacto con `color-mix(in oklab)`**: la medición de badges es sRGB alpha-blend; el compuesto final que pinta el navegador mezcla en oklab (verificado en el CSS compilado). La conclusión (por debajo de 3:1) es robusta, el segundo decimal no.

## Prueba de lectura

```text
Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
```

---

📚 Referencias cargadas: [`.cursor/agents/sdd-explore.md`, `constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `sdd-pipeline.mdc`, `project.mdc`, `codegraph.mdc`, `engram.mdc`, `explore-first.mdc`, `frontend-layers.mdc`, `nextjs-reference/SKILL.md`, `nextjs-reference/references/rol-por-archivo.md`, `nextjs-reference/references/versiones-seguridad.md`, `nextjs-reference/references/deploy-runtime.md`, `nextjs-reference/references/cache-render.md`, `frontend-reference/SKILL.md`, `frontend-reference/references/css-responsive.md`, `frontend-reference/references/design-language.md`, `frontend-reference/references/accessibility.md`, `database/SKILL.md`, `database/runtime/topology.md`, `database/schema/notes.md`, `backend-reference/SKILL.md`, `error-contract/SKILL.md`, `test-infra/SKILL.md`]
