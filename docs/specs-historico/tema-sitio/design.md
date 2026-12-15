# Diseño — Tema del sitio editable por el admin (`tema-sitio`)

> Fase: `sdd-design` · Estado: **borrador para checkpoint (NO sellado)**.
> Spec sellado de referencia: `specs/tema-sitio/spec.md` (sello `2026-12-15 sha256:71a819d1252e`). **No se edita el spec sellado.**
> Base: `origin/main` @ `ecc4970` · worktree `../playnex-design-tema` · rama `spec/tema-sitio-design`.
> Alcance de esta sesión: **solo `specs/**`** (este archivo y `tasks.md`); sin cambios en `src/**`, `db/**` ni `apply`.
> Dependencias de orden declaradas por el dev: se aplica **después** de `paginas-html` y `home-editable`. Se consume el contrato de chrome de `specs/home-editable/design.md` (`data-chrome="header"`, `data-chrome="footer"`, `data-section=*`, solo tokens semánticos) sin acoplarse.

## 0. Hechos verificados en este worktree (el repo manda sobre el spec/explore)

| Hecho | Evidencia en `ecc4970` / worktree | Consecuencia de diseño |
|---|---|---|
| La tipografía NO es `next/font/google`: H5 ya la reemplazó por `next/font/local` con `src/app/fonts/sora-latin.woff2` + `OFL.txt` | `src/app/layout.tsx:2-11`; `git log -1 -- src/app/layout.tsx` = `c1bb1f1 feat(H5): Sora self-hosted con next/font/local y licencia OFL`; `specs/housekeeping-2/spec.md` AC-H5.1/H5.5 | **Conflicto con spec D2/AC-TEMA-8** (exige `next/font/google` y prohíbe que quede en `src/`). Se reporta objeción O1 y se diseña con `next/font/local` para no romper H5 ni el build sin red. |
| `main` hoy tiene migraciones hasta `0024_entrega_chat_inbox_index.sql`; `0023` es `email_templates` | `ls db/migrations \| tail -5` | `NNNN_site_theme.sql` usa el **siguiente libre al mergear** (hoy sería `0025`, pero no se hardcodea). El test calcula la última migración dinámicamente. |
| Root layout: `localFont` con `variable: "--font-sora"`, `weight: "400 700"`, `display: "swap"`; `export const viewport = { themeColor: "#0B0F19" }`; layout sincrónico | `src/app/layout.tsx:6-25` | Debe migrar a layout `async`, `generateViewport` (no pueden convivir `viewport` y `generateViewport`) y `<html style={...}>`. |
| `globals.css` tiene 9 colores en `:root`, `@theme inline`, `--font-sans: var(--font-sora)`, sombras y utilidad `elevate-interactive` | `src/app/globals.css:3-96` | Se agrega `--color-action-text` y `--font-site`; no se tocan sombras ni utilidades existentes. |
| **55 archivos / 102 ocurrencias** de `text-action` en `src/**` (links, mensajes de error, íconos, badges compuestos `bg-action/15\|20 text-action`) | `rg -l text-action src \| wc -l` = 55; `rg -o text-action src \| wc -l` = 102 | La decisión de `action-text` exige sweep de consumidores **fuera de los Paths del spec**; se reporta objeción O2. |
| El admin consume tokens (`bg-bg`, `bg-surface`, `text-text`, `text-muted`, `text-action`) | `src/app/(admin)/admin/layout.tsx:28`; `admin-sidebar.tsx:107-132`; `admin-shell.tsx:45-54` | Un tema activo afecta también al admin; se aísla el shell admin con una paleta base fija (D5). |
| `runAdminMutation`/`runAdminRead` existen y no se deben tocar | `src/features/admin/data/admin-mutation.ts:144-219` | Se reusan tal cual: `invalidate: null`, `preflight` propio, authz/rate limit/audit/TX del orquestador. El 23505 se mapea a `THEME_CONFLICT` dentro de `mutate`. |
| `next/font/local` acepta `src`, `weight` rango (`"400 700"`), `display`, `preload` (default `true`) | `node_modules/next/dist/compiled/@next/font/dist/local/index.d.ts`; `node_modules/next/dist/docs/01-app/03-api-reference/02-components/font.md:112-196,650-740` | Las 3 fuentes pueden ser variables self-hosted con pesos 400–700; `preload: true` solo Sora, `preload: false` + `display: "swap"` en alternativas. |
| `.dbmate.yml` apunta `schema_file: .cursor/skills/database/schema/schema.sql`; migraciones `db/migrations/` | `.dbmate.yml`; `scripts/verify-migrations.mjs` | `schema.sql` canónico a regenerar es `.cursor/skills/database/schema/schema.sql`. |
| `home-editable` (rama `spec/home-editable-design`) expone chrome en `(shop)/layout.tsx` y hooks `data-chrome="header\|footer"`, `data-section` | `git show spec/home-editable-design:specs/home-editable/design.md` §D7 | `tema-sitio` no importa código de `home-editable`; solo consume tokens globales. No hace falta un punto de extensión nuevo de `home-editable`. |
| No existe CSP hoy; `proxy.ts` solo maneja cache/referrer | `src/proxy.ts`; spec §12 | El `style` inline del `<html>` queda declarado como contrato para la CSP futura (§D3.6). |

## 1. Arquitectura general

```
BD PostgreSQL
  ├─ site_theme (singleton id=true; 9 colores + font_key + is_active + version + auditoría)
  ├─ site_theme_versions (append-only; snapshot de 9 colores + font_key + change_kind + restored_from_version)
  └─ audit_log (orquestador existente: site_theme.publish|restore|reset)

Código puro / isomorfo (sin server-only, sin pg; server + cliente)
  src/lib/theme/tokens.ts          THEME_COLOR_KEYS, FONT_KEYS, THEME_DEFAULTS, tipos
  src/lib/theme/contrast.ts        luminancia WCAG, ratio2, CONTRAST_TEXT_PAIRS (14), CONTRAST_UI_PAIRS (2), evaluateContrast
  src/lib/theme/derive-action-text.ts  deriveActionText(colors) exacto/memoizable -> HexColor | null
  src/lib/theme/validation.ts      normalizeHex, themeSchema (Zod strict), validateThemeDraft -> errores semánticos
  src/lib/theme/emission.ts        themeToCssVars(theme, actionText), buildThemeStyle(snapshot)
  src/lib/theme/react-css-vars.d.ts augmentación local de CSSProperties (sin `any`/casts)

Código server-only
  src/lib/theme/cache-tag.ts       SITE_THEME_TAG = "site:theme"
  src/lib/theme/read.ts            getActiveThemeSafe() + unstable_cache + fail-soft + validación de fila
  src/lib/theme/server-reader.ts   (o dentro de read.ts) lectura SQL parametrizada de la fila activa

Render SSR
  src/app/layout.tsx               async RootLayout: localFont x3, <html style={buildThemeStyle(snapshot)}>, generateViewport()
  src/app/globals.css              :root + --color-action-text + --font-site; @theme inline --font-sans: var(--font-site)

Admin (solo rol admin, runAdminMutation/runAdminRead sin cambios de firma)
  src/features/admin/data/theme.ts              publishTheme, restoreTheme, resetTheme, readThemeState, listThemeVersions
  src/features/admin/application/theme.ts       precheck/contraste + specs de mutación/lectura + DTOs
  src/features/admin/actions/theme.ts           5 Server Actions (D10)
  src/app/(admin)/admin/tema/page.tsx           RSC force-dynamic + guard + loader
  src/features/admin/components/admin-theme-*.tsx  editor, preview client-side, ratios, historial, diálogo confirmación
  src/app/(admin)/admin/layout.tsx              wrapper con paleta base fija (aislamiento del admin)
  admin-sidebar.tsx                             ítem "Tema del sitio" en NAV_ITEMS

Migración / DB
  db/migrations/NNNN_site_theme.sql             siguiente libre al mergear (hoy 0025)
  .cursor/skills/database/schema/schema.sql     regenerado con dbmate dump local
```

Principios: **una sola fuente de verdad de tokens/contraste** compartida por servidor, preview y tests; **el cliente nunca manda colores derivados, CSS, HTML, versión ni `isActive`**; **default = HTML sin `style`**; **fallo de BD = tema por defecto, nunca 500**; **el admin no depende del tema activo para ser operable**; **restaurar es aditivo (crea versión nueva) y nunca borra historial**.

## 2. Decisiones de diseño y trade-offs

### D1 — Modelo de tokens: 9 editables + `action-text` derivado (Q-TEMA-CONTRAST-01)

**Decisión.** Se mantienen **exactamente 9 colores editables** (`brand`, `bg`, `surface`, `text`, `muted`, `action`, `success`, `warning`, `danger`) y **1 fuente** (`sora|inter|manrope`). Se agrega **un token derivado de solo lectura `action-text`** (no editable, no columna de BD, no clave de payload):

```ts
type ThemeColors = {
  brand: string; bg: string; surface: string; text: string; muted: string;
  action: string; success: string; warning: string; danger: string;
};
type ThemeDefinition = { colors: ThemeColors; fontKey: FontKey };
// Snapshot interno cacheado (no viaja al cliente en el contrato de actions):
type ThemeSnapshot = { theme: ThemeDefinition; actionText: HexColor; version: number; isActive: boolean };
```

**Por qué dos tokens y no uno (verificado con cálculo WCAG 2.x sRGB, no de memoria).**
Fórmula: `lin(x) = x<=0.04045 ? x/12.92 : ((x+0.055)/1.055)^2.4`; `L = 0.2126*R + 0.7152*G + 0.0722*B`; `ratio = (max(L1,L2)+0.05)/(min(L1,L2)+0.05)`; `ratio2 = round(ratio, 2)`; pasa texto si `ratio2 >= 4.5` y UI no-texto si `ratio2 >= 3.0`.

- `bg #0B0F19` tiene `L=0.004830`; `surface #151c2b` tiene `L=0.011644`.
- Para que `text #FFFFFF` sobre `action` cumpla `>=4.5`, el `action` debe tener `L <= 1.05/4.5 - 0.05 = 0.183333`.
- Para que `action` (usado como texto/enlace) sobre `surface` cumpla `>=4.5`, necesita `L >= 4.5*(0.011644+0.05)-0.05 = 0.227396` (y sobre `bg`, `L >= 0.196734`).
- `0.183333 < 0.227396`: **ningún color único** puede ser a la vez fondo de botón con texto blanco ≥4.5 y enlace accesible ≥4.5 sobre `surface`.
- `#2563EB` tiene `L=0.153152`: `text/action = 5.1686 → 5.17` ✅, pero `action/surface = 3.2956 → 3.30` y `action/bg = 3.7051 → 3.71` ❌ como texto.
- El color más cercano en RGB a `#2563EB` que cumple `>=4.5` crudo contra `bg` y `surface` es **`#2782f1`** (`L=0.227475`; `action-text/bg = 5.0607 → 5.06`; `action-text/surface = 4.5013 → 4.50`; distancia RGB 31.64, `d²=1001`). Pero `#FFFFFF` sobre `#2782f1` da `3.7841 → 3.78` ❌; por eso `action` sigue `#2563EB` para botones y `action-text` cubre enlaces/texto sobre fondo oscuro.

**Derivación determinista de `action-text` (`deriveActionText(colors)`).**
1. Calcula las condiciones de contraste contra `bg` y `surface` como unión de intervalos cerrados de luminancia factible en `[0,1]` (`L <= lo(Lbg|Ls)` o `L >= hi(Lbg|Ls)`); si la intersección es vacía devuelve `null` (ningún texto podría cumplir ambos; la validación fallará también en `text/bg` o `text/surface`).
2. Busca exhaustivamente en `r ∈ [0,255]` y `g ∈ [0,255]` (65 536 combinaciones) el `b` entero más cercano a `action.b` que caiga en algún intervalo factible, usando una LUT de 256 entradas de `lin(c)` y búsqueda binaria en `b` por intervalo; verifica el ratio **crudo** (`>= 4.5`, sin redondear) contra `bg` y `surface`.
3. Elige el candidato que minimiza distancia euclídea RGB al `action`; desempate determinista por `(r,g,b)` lexicográfico. Memoización por `${action}|${bg}|${surface}` (servidor: cacheado junto al snapshot; cliente: `useMemo`/Map acotado).
4. `deriveActionText(THEME_DEFAULTS)` devuelve exactamente `#2782f1` (test obligatorio). Si `action` ya cumple ambos pares (p. ej. fondo claro con `action` oscuro), devuelve el mismo `action` (distancia 0).

Trade-off del algoritmo: búsqueda exacta de 65k combinaciones (~decenas de ms en el peor caso, medida de prototipo ~26 ms primera llamada en Node) vs una heurística HSL más barata. Se elige la exactitud porque corre solo al llenar caché, al validar/publish y con memoización en el preview; una heurística podría dejar `action-text` en 4.49 y crear drift entre preview y servidor.

**Por qué no se persiste `action-text` en la BD.** Es una función pura de `(action, bg, surface)`; persistirlo permitiría una columna/fila incoherente (SQL manual, bug, migración), exigiría validar de nuevo al leer y ampliaría el payload/auditoría. Derivarlo en el lector cacheado mantiene la invariante por construcción y deja `site_theme` con los 9 colores del spec. Costo: si en el futuro cambia el algoritmo, los temas guardados podrían variar levemente; se mitiga congelando el algoritmo con tests y declarando cualquier cambio como cambio de contrato.

**Pares de contraste (fuente única `CONTRAST_PAIRS`, actualiza D6/AC-TEMA-5/7 por decisión del dev).**

Pares de texto (umbral 4.5, `ratio2 >= 4.5`), 14 pares:

| # | Par (fg/bg) | Default con `THEME_DEFAULTS` + `action-text #2782f1` |
|---|---|---|
| 1 | `text/bg` | 19.15 ✅ |
| 2 | `text/surface` | 17.03 ✅ |
| 3 | `muted/bg` | 8.21 ✅ |
| 4 | `muted/surface` | 7.30 ✅ |
| 5 | `text/action` (texto de botón sobre relleno) | 5.17 ✅ |
| 6 | `text/brand` (= `::selection`) | 14.56 ✅ |
| 7 | `action-text/bg` | 5.06 ✅ |
| 8 | `action-text/surface` | 4.50 (raw 4.5013) ✅ |
| 9 | `success/bg` | 9.96 ✅ |
| 10 | `success/surface` | 8.86 ✅ |
| 11 | `warning/bg` | 11.47 ✅ |
| 12 | `warning/surface` | 10.20 ✅ |
| 13 | `danger/bg` | 6.92 ✅ |
| 14 | `danger/surface` | 6.16 ✅ |

Pares UI no-texto (umbral 3.0, `ratio2 >= 3.0`), comprobación separada `CONTRAST_UI_PAIRS`:

| Par | Uso real | Default |
|---|---|---|
| `action/bg` | `:focus-visible` outline (`2px solid var(--color-action)`), bordes/íconos sobre `bg` | 3.71 ✅ |
| `action/surface` | bordes/íconos/foco sobre `surface` | 3.30 ✅ |

El default queda **14/14 texto + 2/2 UI**; la guarda de publicación y el reset son coherentes (se levanta el bloqueo R7 del spec sin editar el spec; se registra como precisión en §5). `evaluateContrast` reporta todos los fallos (no corta en el primero) con `fields["<fg>/<bg>"] = ["CONTRAST"]`; si `deriveActionText` devuelve `null`, se reportan los dos pares de `action-text` y se rechaza la publicación.

**Badges/pills compuestos (`bg-action/15|20` + texto).** El fondo translúcido compuesto no es un par de tokens y con `action-text` seguiría por debajo de 4.5 (3.75 sobre `surface`, 4.32 sobre `bg`). Para que el default y cualquier tema válido no tengan un caso AA roto en componentes propios, se reemplazan los compuestos de acción por pares validados:
- `src/features/shop-home/components/category-nav.tsx` (pill “Ver todas”): `bg-surface ... text-action-text` (par `action-text/surface` 4.50) sobre header `bg-bg/95`.
- `src/features/admin/components/admin-product-variants.tsx`, `admin-fx-card.tsx`, `admin-product-table.tsx`, `admin-customers-table.tsx`: `border border-action bg-bg text-action-text` (par `action-text/bg` 5.06; borde no-texto `action/bg` 3.71).
- `src/features/admin/components/admin-sidebar.tsx` activo: `bg-bg text-action-text`.
- Se mantienen `bg-action` + `text-text` (botones) y `border-action`/`outline-action` (no-texto, umbral 3.0).

**Tokens CSS emitidos.** `themeToCssVars(theme, actionText)` devuelve exactamente **11** propiedades:
`--color-brand`, `--color-bg`, `--color-surface`, `--color-text`, `--color-muted`, `--color-action`, `--color-action-text`, `--color-success`, `--color-warning`, `--color-danger`, `--font-site: var(--font-<fontKey>)`.
`THEME_DEFAULTS` incluye los 9 colores literales actuales + `fontKey: "sora"`; el CSS default incluye `--color-action-text: #2782f1` y el test de paridad valida que coincide con `deriveActionText(THEME_DEFAULTS)`. `action-text` no es editable en el editor: se muestra como swatch/valor de solo lectura recalculado al tipear `action`, `bg` o `surface`.

**Enmienda del spec (re-sellado 2026-12-14 por T1/T3/T5):** AC-TEMA-1 sigue con 9 claves editables; AC-TEMA-5/7 pasan a 14 pares de texto con `action-text` en lugar de `action` + 2 pares UI no-texto; AC-TEMA-9 emite 11 props; AC-TEMA-6/12/17 usan `THEME_DEFAULTS` con `action-text` derivado; AC-TEMA-8 queda con `next/font/local` y paths `src/app/fonts/**`; el default ya no está “bloqueado”; el sweep queda diferido por T5. Todo queda reflejado en `spec.md`, en la tabla de precisión §5 y en `tasks.md`.

### D2 — Persistencia: migración `NNNN_site_theme.sql` separada del código

**Decisión.** Aditiva, sin datos semilla, `NNNN_site_theme.sql` (siguiente libre al mergear; al escribir este diseño `main` llega a `0024`, así que sería `0025`, pero tests y documentación no asumen número fijo). `dbmate` sigue siendo paso de deploy aparte (`docs/dbmate-migrate.md`); no se cablea a `next start`, `Dockerfile` ni `instrumentation`.

Contrato SQL (sin `color_action_text`; derivado en app):

```sql
CREATE TABLE site_theme (
  id            boolean PRIMARY KEY DEFAULT true CHECK (id),
  color_brand   text NOT NULL CHECK (color_brand   ~ '^#[0-9a-f]{6}$'),
  color_bg      text NOT NULL CHECK (color_bg      ~ '^#[0-9a-f]{6}$'),
  color_surface text NOT NULL CHECK (color_surface ~ '^#[0-9a-f]{6}$'),
  color_text    text NOT NULL CHECK (color_text    ~ '^#[0-9a-f]{6}$'),
  color_muted   text NOT NULL CHECK (color_muted   ~ '^#[0-9a-f]{6}$'),
  color_action  text NOT NULL CHECK (color_action  ~ '^#[0-9a-f]{6}$'),
  color_success text NOT NULL CHECK (color_success ~ '^#[0-9a-f]{6}$'),
  color_warning text NOT NULL CHECK (color_warning ~ '^#[0-9a-f]{6}$'),
  color_danger  text NOT NULL CHECK (color_danger  ~ '^#[0-9a-f]{6}$'),
  font_key      text NOT NULL CHECK (font_key IN ('sora','inter','manrope')),
  is_active     boolean NOT NULL DEFAULT true,
  version       integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE site_theme_versions (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  version               integer NOT NULL CHECK (version >= 1),
  color_brand           text NOT NULL CHECK (color_brand   ~ '^#[0-9a-f]{6}$'),
  -- … las 8 restantes con el mismo CHECK …
  font_key              text NOT NULL CHECK (font_key IN ('sora','inter','manrope')),
  change_kind           text NOT NULL CHECK (change_kind IN ('publish','restore','reset')),
  restored_from_version integer NULL,
  changed_by            uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_site_theme_versions_version UNIQUE (version),
  CONSTRAINT ck_site_theme_versions_restore
    CHECK ((change_kind = 'restore') = (restored_from_version IS NOT NULL)),
  CONSTRAINT ck_site_theme_versions_restore_prev
    CHECK (restored_from_version IS NULL OR restored_from_version < version)
);

CREATE TRIGGER trg_site_theme_versions_append_only
  BEFORE UPDATE OR DELETE ON site_theme_versions
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Grants en DO $$ con IF EXISTS pg_roles (patrón 0023_email_templates.sql):
--   playnex_app_prod / playnex_app_qa:
--     GRANT SELECT, INSERT, UPDATE ON TABLE site_theme TO ...;
--     GRANT SELECT, INSERT ON TABLE site_theme_versions TO ...;  -- append-only
-- Sin DELETE en ninguna → ALLOWLIST_DELETE de scripts/pg-grants.test.mjs intacta.

-- migrate:down
DROP TABLE IF EXISTS site_theme_versions;
DROP TABLE IF EXISTS site_theme;
```

- **Down destructivo:** si hubiera datos, hacer `pg_dump` de ambas tablas y pedir confirmación explícita al dev antes de ejecutarlo en producción (constitución → datos destructivos). En LOCAL es parte del test de migración.
- **Esquema canónico:** regenerar `.cursor/skills/database/schema/schema.sql` con `dbmate dump` en LOCAL; `test:migrations` verde.
- **Concurrencia (D11 del spec, sin cambios de firma de `runAdminMutation`).** Toda mutación abre `BEGIN` (orquestador existente) → `SELECT version, is_active, color_*, font_key FROM site_theme WHERE id = true FOR UPDATE` (0 filas ⇒ `actual=0`; si `expectedVersion !== actual` ⇒ `THEME_CONFLICT`, rollback sin audit) → upsert condicional:
  `INSERT ... ON CONFLICT (id) DO UPDATE SET ..., version = site_theme.version + 1, updated_at = now() WHERE site_theme.version = $expected RETURNING version` → si 0 filas ⇒ `THEME_CONFLICT` → `INSERT INTO site_theme_versions (version = expected+1, snapshot, change_kind, restored_from_version, changed_by)` en la **misma TX** → audit del orquestador. Un `23505` en esta TX se captura dentro de `mutate` y se re-lanza como `BusinessError(THEME_CONFLICT)` para no caer en el mapeo genérico `CATALOG_CONFLICT` del orquestador.
- **Restore:** lee `site_theme_versions` por `version` (inexistente ⇒ `THEME_VERSION_NOT_FOUND` 404), valida snapshot (defensa contra fila corrupta; si no valida ⇒ `THEME_INVALID`), y publica una versión nueva `version = actual+1` con `change_kind='restore'`, `restored_from_version = N`; no muta filas históricas. Restaurar la versión vigente crea una versión nueva idéntica (permitido).
- **Reset:** si ya es default (sin fila con `expected=0`, o fila `is_active=false` con colores default + `sora`) y `expectedVersion` coincide ⇒ **no-op 200** `{version, noop:true}`, sin bump ni historial; el orquestador audita el intento (`before=after`). Si no ⇒ `version = actual+1`, escribe defaults + `sora` + `is_active=false`, inserta historial `reset` con defaults. El reset no borra historial.
- **Auditoría:** `site_theme.publish` / `site_theme.restore` / `site_theme.reset`, `entity_type='site_theme'`, `entity_id='true'`, `before/after = {colors: 9 claves, fontKey, version, isActive}` (+ `restoredFromVersion` en restore); nunca CSS/HTML/body crudo. La escritura del audit ocurre en la misma TX del orquestador; si falla, rollback total.
- **No-op y audit:** `runAdminMutation` siempre inserta audit cuando `mutate` devuelve outcome (incluido reset no-op); el `before/after` refleja el estado sin cambio.

### D3 — Emisión SSR sin FOUC y sin penalizar caché

**Decisión.**

1. **Lectura cacheada.** `getActiveThemeSafe(): Promise<ThemeSnapshot | null>`:
   - `unstable_cache(readActiveThemeRow, ["site-theme"], { tags: [SITE_THEME_TAG], revalidate: false })` con `SITE_THEME_TAG = "site:theme"` en un único módulo (`src/lib/theme/cache-tag.ts`).
   - `readActiveThemeRow` consulta `SELECT ... FROM site_theme WHERE id = true AND is_active = true`; si no hay fila devuelve `null`; si hay fila parsea con Zod/validación pura (defensa contra corrupción/SQL manual), deriva `actionText = deriveActionText(colors)`, valida los 14+2 pares; si algo falla loguea `site_theme.read.invalid` (sin valores sensibles) y devuelve `null` (default).
   - `getActiveThemeSafe` envuelve la promesa cacheada en `try/catch` **fuera** del callback cacheado: loguea `site_theme.read.failed` con `correlationId` y devuelve `null`; el rechazo no queda cacheado (el próximo request reintenta). Un fallo de BD nunca produce 500 por un valor cosmético; en build sin BD devuelve default.
   - Las 3 mutaciones (`publish`, `restore`, `reset`) llaman `revalidateTag(SITE_THEME_TAG, { expire: 0 })` **después** de `runAdminMutation` devolver `ok`, fuera de `mutate` (test estructural). Si `revalidateTag` falla, se loguea `site_theme.revalidate.failed` con `correlationId` y se devuelve igual el `ok` ya commiteado (el estado persistido es correcto; se documenta como incidente operativo, con mitigación: nuevo publish/reinicio de instancia).
2. **Root layout SSR sin flash.** `src/app/layout.tsx` pasa a `async`:
   ```tsx
   const snapshot = await getActiveThemeSafe();
   return (
     <html lang="es" className={`${sora.variable} ${inter.variable} ${manrope.variable} h-full antialiased`}
           style={buildThemeStyle(snapshot)}>
       ...
     </html>
   );
   ```
   - `buildThemeStyle(snapshot)`: `null` o `!isActive` ⇒ `undefined` (React no emite atributo `style`; HTML del elemento `<html>` idéntico al actual en default); activo ⇒ objeto de 11 propiedades via `themeToCssVars(snapshot.theme, snapshot.actionText)`. El `style` inline del `<html>` viaja en el primer HTML → sin flash y sin JS de cliente (`documentElement.style` prohibido, AC-TEMA-26).
   - El layout **no** lee `cookies()`, `headers()` ni `searchParams` para el tema; `getActiveThemeSafe` no usa APIs dinámicas, así que no fuerza render dinámico por sí mismo. `unstable_cache` evita 1 query en el path de todas las páginas (pool `max:5`).
   - `style` se tipa con augmentación local `src/lib/theme/react-css-vars.d.ts` (claves `--*` en `CSSProperties`); sin `any` ni casts.
3. **`generateViewport` dinámico.** Se elimina `export const viewport`; se exporta `export async function generateViewport(): Promise<Viewport>` que usa el mismo `getActiveThemeSafe()` y devuelve `{ themeColor: snapshot?.theme.colors.bg ?? THEME_DEFAULTS.bg }`. No contiene `#0B0F19` literal; default = `THEME_DEFAULTS.bg`.
4. **`globals.css`.** En `:root`: se agregan `--color-action-text: #2782f1` y `--font-site: var(--font-sora)`; se conservan los 9 colores y sombras. En `@theme inline`: `--font-sans: var(--font-site)` y `--color-action-text: var(--color-action-text)`. La utilidad `font-sans` compilada pasa a resolver `var(--font-site)`, que hereda del `<html>`; en default resuelve `var(--font-sora)`.
5. **Paridad default.** `THEME_DEFAULTS` es la única fuente de los valores por defecto en código; el test parsea `src/app/globals.css` y compara los 9 colores + `--color-action-text` con `deriveActionText(THEME_DEFAULTS)`; cualquier divergencia pone rojo. Ningún hex de token se duplica en `features/admin/**`.
6. **CSP futura.** El `style` es un **atributo** inline sobre `<html>`, no un `<style>` con texto libre. Si mañana se agrega CSP (`style-src 'self'`), los atributos inline quedan bloqueados salvo directiva explícita (`style-src-attr 'unsafe-inline'` o política equivalente soportada por el navegador objetivo); un hash/nonce de `<style>` no aplica directo a `style` attr y cambiarlo implicaría cambiar D4 del spec. Decisión: **no se toca CSP en esta feature**; se registra como contrato para quien agregue CSP (chequeo obligatorio + alerta en `proxy.ts`/tests de headers) y se documenta la alternativa futura (endpoint de CSS con URL hasheada/cacheada, que perdería el “primer byte sin request extra”). Si CSP bloquea el atributo, el sitio no debe fallar el SSR; solo perdería el tema custom (el default seguiría por `:root`).
7. **Modo degradado y caché multi-réplica.** `unstable_cache` es por instancia; con más de una réplica la invalidación entre réplicas no está verificada (topology no declara réplicas): deuda con trigger. Sin `revalidate` por tiempo, una edición directa por SQL no se refleja hasta el próximo publish (consecuencia documentada).

### D4 — Tipografía cerrada self-hosted y aislamiento de fuentes (objeción O1)

**Decisión (asume la objeción O1, pendiente de confirmación del dev).** Lista cerrada `sora | inter | manrope` con `next/font/local` para las 3 (no `next/font/google`), preservando el espíritu de D2 y H5: self-hosting en build, sin red a `fonts.googleapis.com`/`fonts.gstatic.com`, mismos pesos 400/600/700 (cubiertos por variable font `weight: "400 700"`), `display: "swap"`.
- Activos a versionar en `src/app/fonts/` en `apply`: `sora-latin.woff2` (ya existe), `inter-latin.woff2`, `manrope-latin.woff2` + textos de licencia OFL correspondientes si aplica; el apply debe descargar de la fuente oficial, verificar que sean fuentes variables/cobertura latin 400–700 y registrar tamaño + SHA-256 en el reporte de verify (no inventar URLs ni hashes acá). Si no se obtuvieran assets/permiso, la lista cerrada no se puede cumplir con H5 y el apply se bloquea.
- Configuración en `src/app/layout.tsx` (o `src/app/fonts.ts` importado por layout, sin duplicar instancias):
  ```ts
  const sora = localFont({ variable: "--font-sora", src: "./fonts/sora-latin.woff2",
    weight: "400 700", style: "normal", display: "swap", preload: true });
  const inter = localFont({ variable: "--font-inter", src: "./fonts/inter-latin.woff2",
    weight: "400 700", style: "normal", display: "swap", preload: false });
  const manrope = localFont({ variable: "--font-manrope", src: "./fonts/manrope-latin.woff2",
    weight: "400 700", style: "normal", display: "swap", preload: false });
  ```
  Las 3 clases de variable van en `<html>`; `--font-site: var(--font-<clave>)` selecciona la activa. Sora mantiene `preload: true`; alternativas `preload: false` y `display: "swap"` (FOUT de alternativas sigue siendo deuda §17 del spec; medir CWV si aparece queja).
- Contrato de listas (test de una sola fuente): `FONT_KEYS` (tokens) = `FONT_KEYS` del enum Zod = CHECK de `NNNN_site_theme.sql` (parseado del `.sql`) = variables `--font-*` importadas/usadas en `layout.tsx`. `fontKey` fuera de la lista, con otra caja, coma o `var(--x)` ⇒ `THEME_INVALID` 422.
- Mapeo de AC-TEMA-8 a H5: se testea `display === "swap"`, `sora.preload === true`, `inter/manrope.preload === false`, y que el rango de pesos cubre `400`, `600` y `700` (en `localFont` variable = `"400 700"`; si un asset no fuera variable, se deberá declarar array de pesos equivalente). El texto literal “import next/font/google” del spec queda obsoleto por H5; ver O1.

### D5 — Aislamiento del admin, errores, restore/reset y “un tema roto no deja el admin inutilizable”

**Decisión.**

1. **Admin con paleta base fija.** El layout del route group admin (`src/app/(admin)/admin/layout.tsx`) envuelve el shell en un contenedor con `style={buildThemeStyle(DEFAULT_SNAPSHOT)}` (derivado de `THEME_DEFAULTS` + `actionText` derivado), además de `bg-bg text-text`. Así, aunque el tema activo sea un tema custom extremo (o una fila corrupta que el lector rechace), las variables `--color-*`/`--font-site` dentro del admin se resuelven a la paleta base y el panel sigue siendo legible/operable. El admin no lee el tema activo para renderizar sus controles; `/admin/tema` lee el tema solo para poblar el editor y el preview, y el **preview scopea** sus variables a un contenedor interno (no toca `<html>` ni `documentElement`).
2. **Doble barrera de lectura.** Si `site_theme` tiene una fila corrupta/manual inválida, `readActiveThemeRow` valida forma/hex/contraste/derivación y devuelve `null` + log; el sitio público sirve default. En admin, la lectura directa de DB para el editor devuelve error inline (`THEME_INVALID`/`CATALOG_UNAVAILABLE` con `correlationId`) sin tumbar la página; el botón **Volver al tema por defecto** sigue disponible (o si la fila no se puede leer, un reset con `expectedVersion` leído de la fila / mensaje de recuperación) para recuperar el sitio.
3. **Errores nuevos** en `src/lib/errors/codes.ts` (+ `ERROR_HTTP_STATUS` + `DEFAULT_TITLES`): `THEME_INVALID` 422, `THEME_CONTRAST_FAILED` 422, `THEME_CONFLICT` 409, `THEME_VERSION_NOT_FOUND` 404. 401/403/429 salen del orquestador. El payload de error no lleva `currentVersion`; la UI refetchea en 409. En UI, cada error muestra `code` + `correlationId` (contrato `error-contract`); el fallo genérico de persistencia sigue saliendo del orquestador como `CATALOG_UNAVAILABLE` 503 (deuda conocida del orquestador; no se modifica su firma ni su mapeo).
4. **Rollback de un clic / restore / reset.**
   - **Restaurar versión anterior (un clic + confirmación):** en `/admin/tema`, si existe versión anterior a la vigente, botón primario “Restaurar versión anterior (vN-1)” que llama `restoreSiteThemeAction({ expectedVersion: vigente, version: N-1 })` tras confirmación semántica; crea versión nueva `change_kind='restore'` y guarda `restored_from_version`. El historial lista las últimas 50 versiones con Restaurar por fila (mismo flujo).
   - **Reset al tema por defecto:** botón con confirmación; llama `resetSiteThemeAction({ expectedVersion })`; deja `is_active=false` + defaults + `sora`, emite `undefined` (sin `style`) y conserva historial. Si ya está en default y `expectedVersion` coincide, no-op 200 (`noop:true`) sin bump/historial (audit del intento).
   - **Restauración = aditiva:** nunca borra versiones; se puede volver atrás restaurando la versión que se quiera; no hay `DELETE`.
   - **Confirmación accesible:** se reutiliza el patrón de modal cliente existente (`role="dialog"`, `aria-modal="true"`, foco atrapado y devuelto, Escape cierra; patrón visto en `admin-stock-units-modal.tsx`/`admin-refund-decision-modal.tsx`), sin `window.confirm` nativo no estilizable. En `apply` se verificará foco inicial/retorno y operable por teclado.
5. **Flujo transaccional de acciones** (sin tocar `runAdminMutation`/`runAdminRead`):
   - `publishSiteThemeAction(raw)`: precheck de dominio → `BusinessError(THEME_INVALID | THEME_CONTRAST_FAILED)`; el `themeSchema` strictObject del orquestador es 2ª barrera; `mutate` hace lock/check/upsert/history; audit lo agrega el orquestador; después de `ok`, `revalidateTag`.
   - `restoreSiteThemeAction(raw)`: valida `expectedVersion` y `version >= 1`; lock/check; carga snapshot histórico; si no existe → `THEME_VERSION_NOT_FOUND`; si inválido → `THEME_INVALID`; upsert+history `restore`; post-ok revalidate.
   - `resetSiteThemeAction(raw)`: lock/check; no-op si ya default; si no, defaults + `is_active=false` + history `reset`; post-ok revalidate.
   - `readSiteThemeAction({})` y `listSiteThemeVersionsAction({limit?})`: `runAdminRead`, sin mutación ni rate limit; `limit` entero 1..50, default 50; DTOs según spec §7 (historial sin colores; el restore lee snapshot completo por versión en servidor).
   - `AUTHZ_MATRIX` de `tests/admin/authz-matrix.test.ts` suma las 5 actions (la suite falla si falta una); tests 401/403/rate limit por action.
6. **Allowlist / anti mass-assignment.** Precheck valida claves; campos extra de raíz (`isActive`, `version`, `updatedBy`, `css`, `innerHTML`) se rechazan (`VALIDATION_FAILED` del strictObject o `THEME_INVALID` según nivel); nunca se pasa el body crudo al ORM; los valores derivados/estado/versión los fija el servidor. `normalizeHex` acepta solo `^#[0-9a-fA-F]{6}$` (trim + lowercase) y rechaza 3/8 dígitos, sin `#`, `rgb()`, nombres, `;`, `<>`, `{}`; la BD repite el CHECK como última barrera.

### D6 — Q-TEMA-PREVIEW-01: vista previa (decisión)

**Decisión: preview client-side scopeado dentro de `/admin/tema` (panel de vista previa con las mismas funciones puras), SIN cookie ni query en rutas públicas y SIN leer draft en el root layout.** No se implementa en este ciclo una ruta real de preview del storefront. Si en el futuro se pide preview de rutas reales, debe hacerse como route group/route handler admin-only dedicado (nunca `?preview=`/cookie leída por `src/app/layout.tsx`).

Comparación evaluada:

| Opción | Cómo funciona | A favor | En contra / modos de fallo | Reversibilidad |
|---|---|---|---|---|
| **A. Panel client-side scopeado en `/admin/tema` (elegida)** | El editor mantiene el draft en estado local; calcula `validateThemeDraft` + derive + ratios en vivo; aplica `themeToCssVars` como `style` inline a un contenedor del panel que muestra los 14 pares + 2 UI, tipografía, chrome de muestra con `data-chrome`, badges/botones/inputs. No persiste ni toca `<html>`. | Cero impacto en caché/render público; cero rutas/endpoints nuevos; cero CSRF/superficie de authz extra; feedback inmediato sin request; funciona aunque falle DB/red; mismas funciones puras que el servidor; cumple AC-TEMA-26. | No renderiza las rutas reales ni componentes completos; puede divergir si un componente usa literales/alpha no tokenizados (mitigación: gate de literales/hex, muestra de cada rol y par, verificación manual post-publicación con rollback de un clic). | Alta: solo UI local; quitar el panel no deja estado ni rutas; no toca DB ni layout raíz. |
| B. Route group/route handler admin-only de preview + cookie de borrador | `/admin/tema/preview` valida sesión admin y `forced-dynamic`, renderiza una página de muestra del storefront; el borrador viaja por cookie HttpOnly/signed o se lee de un draft guardado; preview no-store/noindex. | Ve componentes reales del chrome/home con el borrador; útil para revisar layout real. | Requiere ruta/route handler nuevo y manejo de cookie firmada/validada (tamper → validar o default), no-store y noindex; multi-pestaña compite por la cookie; más superficie de authz; el root layout sigue emitiendo el tema activo y el preview debe re-scopear vars en un wrapper (no puede cambiar `<html>` sin volver dinámico al público); riesgo de cachear preview si falta header; trabajo adicional de render de componentes server con datos de catálogo. | Media-alta: quitar ruta/cookie; sin migración; pero la cookie puede quedar residual en el navegador y hay que limpiarla/expirarla. |
| C. Preview admin-only con query param que codifica el draft (p. ej. base64 de colores/fuente) | Ruta de preview valida JSON contra el schema puro en cada request y aplica vars a un wrapper. | Sin estado servidor; multi-pestaña natural; sin cookie. | URL larga con tokens (se registra en logs/historial), debe validar cada parámetro, riesgo de cache/CDN si se ignora query, sigue necesitando ruta/wrapper y authz admin; no resuelve ver el árbol real sin datos extra; se descarta por superficie y logs. | Alta (route handler sin estado), pero más código de validación/parseo y superficie. |
| D. Guardar un borrador en BD / iframe del sitio con `postMessage` | Tabla draft o iframe con script que inyecte variables en `documentElement`. | Ve el sitio real. | Viola el modelo de datos del spec (solo publicada + historial), el AC-TEMA-26 (`documentElement.style` prohibido), agrega estado/migración y riesgos de seguridad/aislamiento. | Baja/compleja; descartada. |

**Modos de fallo de la decisión A y mitigaciones.**
- **Divergencia preview vs sitio real:** cubierta por paridad de funciones puras + test de literales/hex (solo `THEME_DEFAULTS`/globals) + muestra representativa de todos los pares y roles (botón, link, error, badge, card, input, texto muted, selection simulada, tipografía) + verificación manual de `/`, `/catalogo`, login, carrito/checkout y `/admin/tema` tras publicar, con reset/restore inmediato si algo se ve mal.
- **Draft inválido en el preview:** si un hex está mal o el contraste falla, el preview sigue mostrando el último valor válido o el valor actual y el botón Publicar queda `disabled`; `deriveActionText` puede devolver `null` → se muestra “sin color accesible para action-text con este bg/surface” y se bloquea publicar; nunca se aplica CSS arbitrario (solo valores normalizados y variables con nombre fijo).
- **Página recargada:** el borrador local se pierde (no hay draft persistido); el editor recarga el tema vigente desde el servidor; es el comportamiento esperado del spec (solo hay publicado + versiones) y se avisa en UI.
- **Preview no apto para rutas reales:** se registra como deuda/posible evolución B con trigger explícito (pedido del dev de preview real); no bloquea este ciclo.

### D7 — Adopción de `action-text` en consumidores (objeción O2)

**Decisión.** Se define la semántica de tokens para consumidores:
- **Texto/links/errores/íconos foreground sobre `bg` o `surface`:** `text-action-text` (contraste validado 5.06/4.50 en default).
- **Relleno de botón/acción:** `bg-action` con `text-text` (contraste `text/action` 5.17 validado); no se usa `text-action` sobre `bg-action` sin validar.
- **Bordes, foco, `caret`, `outline`, `ring`:** `action` (transición UI no-texto 3.0: `action/bg` 3.71, `action/surface` 3.30).
- **Compuestos tintados (`bg-action/15|20` + texto):** no son pares de tokens validados; se reemplazan por pares validados (D1) en los 5 lugares identificados.
- **Sweep:** reemplazar las 102 ocurrencias `text-action` en 55 archivos por `text-action-text` (revisando caso por caso que ninguna sea texto sobre `bg-action` sólido; los botones existentes usan `text-text`). Incluye `hover:text-action`, `marker:text-action`, errores, iconos y badges; los `outline-action`/`border-action`/`caret-action` no se convierten. El test estructural verifica que no quede la utilidad `text-action` en `src/**` (excepto la definición en `globals.css` si se mantiene) y que los 6 compuestos (6 archivos) quedaron con pares validados.
- Costo/riesgo: toca archivos de tienda/auth/cuenta/admin/home/product-detail fuera de los `Paths en scope` del spec sellado → **objeción O2**; se coordina con `home-editable` (aplicar después de su merge; solo clases, sin tocar data-fetching/schema). Sin este sweep, los enlaces/errores con `action` #2563EB seguirían fallando AA (3.71/3.30) y la promesa “admin no publica tema que incumpla AA” sería falsa para el default.

### D8 — Relación con `home-editable` y otros flujos

- `tema-sitio` consume **solo tokens semánticos globales** y los hooks ya acordados (`data-chrome="header"`, `data-chrome="footer"`, `data-section="hero|promotions|why_us|payments"`); no importa componentes ni datos de `home-editable`, y `home-editable` no importa `src/lib/theme/**`. El chrome del home (header sticky `bg-bg/95`, etc.) cambia de color/tipografía automáticamente por variables CSS.
- Los únicos cambios en archivos de `home-editable` son el sweep de `text-action → text-action-text` y los compuestos de `category-nav.tsx` (D7); no se modifica el schema `HomeContent` ni su contrato. No se requiere un punto de extensión nuevo de `home-editable`; si en el apply aparece una necesidad (p. ej. un color de campaña fuera de tokens), se registra como pregunta abierta y no se inventa un campo.
- **Correos aislados:** `emails/**` no importa `src/lib/theme/**` ni `globals.css`; `emails/lib/email-brand.ts` no cambia; test estructural + snapshot de render (AC-TEMA-25). Publicar tema no cambia correos.
- **Páginas legales (`paginas-html`)**: son consumidoras de tokens; no requieren cambios funcionales; el sweep de `text-action` puede tocar archivos de esas features si existen al mergear (se audita en apply con `rg text-action src`).
- **Caché de catálogo (`catalog-tags.ts`/`catalog-cache.ts`)**: no se reutiliza `CatalogInvalidationKind` ni se modifica `invalidateCatalog`; el tema tiene su tag único `site:theme` y `revalidateTag` propio en las actions (spec D8/AC-TEMA-20).

### D9 — Admin UI, celular, accesibilidad y estados

- **Ruta `/admin/tema`** (`src/app/(admin)/admin/tema/page.tsx`): RSC `export const dynamic = "force-dynamic"`, guard en layout + defensa en página (`getSession()` → `redirect("/login")`; no admin → `redirect("/")`, patrón `admin/configuracion/page.tsx`). Carga tema vigente (lectura directa, no cacheada, para editar con `expectedVersion` exacto) e historial (50); pasa DTOs a la isla cliente. Entrada en `NAV_ITEMS` (`admin-sidebar.tsx`) con `aria-current` existente; icono de `admin-nav-icons.tsx`.
- **Isla cliente `AdminThemeView`:**
  - 9 controles de color: cada uno con `<label htmlFor>` real, input hex (`aria-describedby` rol del token + error; `inputMode="text"`, `autoComplete="off"`, `spellCheck={false}`) sincronizado con `<input type="color">` etiquetado; al editar normaliza al validar; valor no válido muestra error por campo con `role="alert"`/`aria-describedby`; no usa placeholder como label.
  - Select de fuente con las 3 claves; muestra tipografía aplicada en preview.
  - `action-text` derivado: swatch y valor hex de solo lectura, con leyenda “derivado de action + bg + surface”.
  - Panel de vista previa: contenedor con `style={themeToCssVars(theme, actionText)}` (scopeado; nunca `document.documentElement`), fondo y muestras que cubren los 14 pares de texto + 2 UI, `::selection` simulada (bloque con bg-brand/text-text), botón primario (`bg-action text-text`), link (`text-action-text`), card (`bg-surface text-text`), muted, estados success/warning/danger, badge compuesto corregido, input, foco visible (`outline-action`) y muestra de fuente; en pantallas chicas el panel se apila debajo del editor y puede colapsarse; sin overflow horizontal.
  - Tabla de ratios: 14 filas de texto (`par | ratio | umbral 4.5 | pass/fail`) + sección UI no-texto (2 filas, umbral 3.0), recalculada en vivo con `evaluateContrast`; marca el par fallido y deshabilita **Publicar** (`disabled`) con mensaje accesible (`aria-live`/`role="alert"`); publicar también deshabilitado si no hay cambios o hay hex inválido.
  - Envío con `useTransition`/`disabled`; resultado de publicar/restaurar/reset anunciado por `aria-live="polite"` (errores `role="alert"`); en 409 `THEME_CONFLICT`: refetch de tema/historial + banner “Otra persona publicó la versión N; recargamos el tema vigente”, sin sobrescribir a ciegas.
  - Historial: últimas 50 filas (`version`, `change_kind`, `created_at`, actor `full_name`, `restored_from_version`), botón Restaurar con confirmación; botón primario “Restaurar versión anterior” si aplica; Reset con confirmación; sin borrar.
  - Foco visible, orden de tabulación natural, targets táctiles ≥44px (`min-h-11`), contraste del panel admin con paleta base fija; textos de ayuda/errores con `code`+`correlationId`.
- **Mobile/global:** el tema solo cambia colores y `font-family`; no introduce layout nuevo. Verificación manual en 375/768/1280: header/chrome, carrusel, cards, tablas admin, editor (controles 1 columna, tabla con scroll horizontal accesible o tarjetas, historial apilado), sin overflow horizontal; cambiar tipografía puede variar anchos de texto → revisar truncados (`min-w-0`) y botones con labels largos. `prefers-reduced-motion` existente no se altera.
- **Accesibilidad global:** todos los pares de texto AA 4.5 (14) + UI no-texto 3.0 (2) validados al publicar; foco visible usa `outline-action` (pasa 3.0); `::selection` text/brand validado; fuentes `display: swap`; el editor operable solo con teclado; preview decorativo con `aria-hidden` donde corresponda y tabla con `<caption>`/headers de columna.

### D10 — Seguridad y contrato de acciones (resumen operativo)

| Amenaza / señal | Control de diseño | Verificación |
|---|---|---|
| Mutación privilegiada admin | `runAdminMutation`: sesión → `role==='admin'` → rate limit 30/min → precheck → Zod strict → TX {mutate + audit} | Tests 401/403/429 + `authz-matrix` (5 actions) |
| Inyección CSS/HTML | Lista cerrada de claves + `^#[0-9a-f]{6}$` + `fontKey` enum; emisión solo de hex normalizados y `var(--font-<clave>)`; sin `<style>`/`dangerouslySetInnerHTML`; `normalizeHex` trim/lowercase | Payloads maliciosos ⇒ 422, 0 filas; CHECK en SQL directo; grep de `dangerouslySetInnerHTML`/`<style>` = 0 en feature |
| Mass assignment / allowlist | Zod strictObject + allowlist; servidor fija versión/isActive/derivado; nunca body al ORM | Campos extra ⇒ 422; tests PG |
| XSS en `style` | React escapa atributo; valores restringidos a hex y mapa de fuente cerrado; `style` SSR en `<html>` | Payload con `<>"'` ⇒ 422; grep/usuario verificado |
| CSRF | Server Actions con cookie de sesión (mismo criterio admin); sin endpoint REST/Route Handler nuevo | Inspección de diff; no aplica token extra |
| IDOR/BOLA/BFLA | Singleton global; authz por rol en cada action y ruta; frontend solo oculta | 401/403 por action, `/admin/tema` con/sin sesión/rol |
| Secretos/PII | Audit solo colors/fontKey/version/flags/restoredFromVersion; log de degradado con `correlationId`, sin valores ni sesión | Asserts de audit y log |
| Concurrencia | Lock `FOR UPDATE` + upsert condicional `WHERE version = expected` + `UNIQUE(version)` en historial | 8 publicaciones y 8 restores paralelos ⇒ 1 ok, 7 × 409 |
| Debug/seed | Sin endpoints nuevos; sin seed de migración | Inspección de diff |

Acciones (nombres exactos para `AUTHZ_MATRIX`): `publishSiteThemeAction`, `restoreSiteThemeAction`, `resetSiteThemeAction`, `readSiteThemeAction`, `listSiteThemeVersionsAction`. La action `publishSiteThemeAction` recibe solo `{ expectedVersion, theme: { colors: 9 claves, fontKey } }`; restore `{ expectedVersion, version }`; reset `{ expectedVersion }`; read `{}`; list `{ limit? }` (1..50). `expectedVersion: 0` = primera publicación; nunca se saltea versión.

## 3. Flujos, fallos y rollback

### 3.1 Flujo feliz de publicación

1. Admin abre `/admin/tema`: layout fija paleta base; RSC valida sesión/rol; carga tema vigente (lectura directa) + historial 50; isla cliente inicializa editor y preview con `THEME_DEFAULTS` si no hay custom.
2. Edita colores/fuente: cada cambio normaliza/valida localmente con las mismas funciones puras; `deriveActionText` recalcula; tabla 14+2 y preview se actualizan; Publicar se habilita solo si no hay errores, no hay fallo de contraste y hay cambios respecto de lo publicado.
3. Publicar llama `publishSiteThemeAction`; servidor valida shape/hex/fuente/contraste, abre TX, lock+check de versión, upsert condicional (v+1, `is_active=true`), inserta versión histórica y audit en la misma TX; commit; `revalidateTag("site:theme", { expire: 0 })`; UI muestra éxito/`version` nueva y refresca datos.
4. Próximo request SSR lee `getActiveThemeSafe()` (cache miss tras tag), valida, deriva, emite `<html style="--color-...">` y `themeColor`; el HTML llega con el tema en el primer byte (sin flash).
5. **Rollback un clic:** “Restaurar versión anterior” o Restaurar en historial → `restoreSiteThemeAction` crea v+1 con los valores de la versión elegida y `restored_from_version`; `revalidateTag`; o Reset → `is_active=false` y sin `style`.

### 3.2 Modos de fallo y comportamiento esperado

| Fallo | Comportamiento | Mitigación / evidencia |
|---|---|---|
| BD no disponible al renderizar páginas públicas | `getActiveThemeSafe()` → `null` ⇒ default; log `site_theme.read.failed` con `correlationId`; sin 500; sin cachear el fallo | Test unit con reader inyectado que rechaza (2 llamadas ⇒ 2 intentos) |
| Build sin BD | `next build` y prerender de `_not-found` usan default; no falla build | Test/verify build real; deuda themeColor en `_not-found` ya declarada |
| Fila corrupta / contraste inválido por SQL manual | Lector valida y devuelve default + log `site_theme.read.invalid`; admin muestra error inline y ofrece reset/restore | Tests de lector con fila corrupta; CHECK de hex en BD |
| Tema activo extremo/legible pero feo | Contraste AA garantiza legibilidad; admin con paleta fija sigue operable; reset/restore de un clic | Test estructural de aislamiento admin + manual |
| Conflicto 409 (otra sesión/otra pestaña) | Rollback sin escritura ni audit; UI refetchea y avisa, no sobrescribe | Test PG concurrencia (8 paralelos) + test de aplicación |
| Contraste falla (varios pares) | 422 `THEME_CONTRAST_FAILED` con todos los pares en `fields`; 0 escrituras; audit 0; UI mantiene draft y muestra todos los fallos | Tests unitarios calibrados 4.50/4.49 y 3.00/2.99 + PG |
| Hex/fuente/campo extra | 422 `THEME_INVALID`/`VALIDATION_FAILED`; 0 escrituras | Tabla de verdad §8.3 + tests |
| `deriveActionText` sin candidato | Devuelve `null`; validación falla ambos pares action-text; publicar bloqueado; preview avisa | Test unitario con `bg`/`surface` incompatibles |
| `revalidateTag` lanza tras commit | El cambio ya quedó persistido; action devuelve ok y loguea `site_theme.revalidate.failed`; tema público puede quedar viejo hasta próximo publish/reinicio | Test estructural de orden; runbook/deuda multi-réplica |
| Migración no aplicada / falla deploy | El código no arranca migrate; si la tabla no existe el lector fail-soft a default; deploy de migración rojo deja versión previa sirviendo | `test:migrations`; `dbmate` paso aparte |
| CSP futura bloquea `style` attr | El atributo se ignora, sitio sigue con default de `:root` (no rompe SSR); requiere directiva CSP o cambio de estrategia | Deuda/contrato §D3.6; test al introducir CSP |
| Fuente alternativa no preload | FOUT de la tipografía elegida hasta cargar woff2; `display: swap` evita texto invisible | Deuda §17 spec; medir CWV si hay queja |
| Preview no refleja ruta real | Diferencia visual posible en componentes no cubiertos; riesgo mitigado por muestra completa + gate de literales + verificación manual post-publicación | Deuda declarada; opción B futura |

### 3.3 Rollback de la feature

- **Código:** revert del PR; sin fila en `site_theme` el layout nuevo no emite `style` (y el layout viejo ignora las tablas). El sweep `action-text` requiere revertir también `globals.css`/`tokens` para dejar la paleta previa; es un revert conjunto del PR.
- **Esquema:** `dbmate down` de `NNNN_site_theme.sql` borra `site_theme_versions` y `site_theme`; es destructivo solo del tema, sin cascade a negocio; exige dump previo + confirmación del dev si hay datos (no tocar prod sin eso).
- **Operativo sin deploy:** Reset al default (`is_active=false`) es el rollback de negocio y conserva historial; Restore de versión anterior es el rollback puntual.

## 4. Pruebas y trazabilidad (mapa de verificación)

| Archivo (`tests/**`, `node --test`) | Qué cubre | ACs (ver `tasks.md` para detalle) |
|---|---|---|
| `tests/theme/tokens.test.ts` | `THEME_COLOR_KEYS` 9, `THEME_DEFAULTS` vs `globals.css` (9 + action-text derivado), FONT_KEYS; sin hex duplicado en admin | AC-TEMA-1, 2 |
| `tests/theme/derive-action-text.test.ts` | Default `#2782f1`, nearest exacto, ya accesible devuelve action, fondo claro/mixto, sin candidato `null`, determinismo, memoización no obligatoria | AC-TEMA-5/7/9 (nuevo) |
| `tests/theme/contrast.test.ts` | 14 pares texto + 2 UI; 4.50/4.49, 3.00/2.99; default 14/14 + 2/2; tabla de ratios exacta; todos los fallos reportados | AC-TEMA-5, 6, 7 |
| `tests/theme/validation.test.ts` | Hex normalización y todos los inválidos §8.3, claves 8/10/extra, fontKey inválido, CSS inyectado, strict object | AC-TEMA-1, 3, 4, 8, 24 |
| `tests/theme/emission.test.ts` | `themeToCssVars` 11 props, `buildThemeStyle` undefined default/inactivo, activo mapa; augmentación sin casts | AC-TEMA-9, 10, 26 |
| `tests/theme/layout-structural.test.ts` | `layout.tsx` async, sin `<style>`/`dangerouslySetInnerHTML`, sin `export const viewport`, sin literal `#0B0F19`, `style` directo, `generateViewport`; admin isolation style | AC-TEMA-10, 11, 26, 27 |
| `tests/theme/fonts.test.ts` | Contrato `FONT_KEYS` = Zod = CHECK SQL = variables layout; localFont weights rango 400–700, display swap, preload Sora true/alternativas false | AC-TEMA-8 |
| `tests/theme/emails-isolation.test.ts` | Sin imports de theme/globals en `emails/**`; `email-brand.ts` intacto; snapshot render | AC-TEMA-25 |
| `tests/theme/schema.test.ts` | Migración calcula última dinámicamente, up/down, CHECK/trigger/grants, `schema.sql` actualizado, append-only | AC-TEMA-18, 19 |
| `tests/theme/repository.test.ts` | Publish/restore/reset, versionado, 404/409/422, audit, invariantes, noop, allowlist | AC-TEMA-3/4/6/12/13/14/16/17/24 |
| `tests/theme/concurrency.test.ts` | 8 publishes + 8 restores paralelos ⇒ 1 ok / 7 conflictos, 1 fila historial/audit | AC-TEMA-15 |
| `tests/theme/reader.test.ts` / `degraded.test.ts` | Cache reader/tag, fail-soft, log `correlationId`, no cachear fallo, fila corrupta → default | AC-TEMA-20, 21 |
| `tests/admin/authz-matrix.test.ts` (extiende) | 5 actions en matriz; sin huérfanas; guard layout admin; nav item estructural | AC-TEMA-22, 27 |
| `tests/admin/theme-actions.test.ts` | 401/403/429, payloads, audit before/after, precheck codes, UI structural asserts (`disabled`, `aria-*`, labels, confirmación) | AC-TEMA-22, 23, 24, 27 |
| `tests/theme/adoption.test.ts` (nuevo) | Cero `text-action` foreground en `src/**`; compuestos corregidos; solo tokens en theme files; literales permitidos | AC-TEMA-26 y sweep D7 |

**Runner:** `scripts/run-theme-tests.mjs` (patrón `run-admin-tests.mjs`: `--import stub-server-only --experimental-strip-types --test --test-concurrency=1`, gateado por `describeSuiteDatabase` para tests PG). `package.json`: `"test:theme": "node scripts/run-theme-tests.mjs"` e inclusión en `test:unit`/`test` (solo script; no dependencias nuevas). Mutación (Stryker) no cubre `src/lib/theme/**`: deuda con trigger (spec §17 ítem 6).

**Verificación manual obligatoria en `verify`:** HTML emitido (`<html style>`, `theme-color` meta) con tema custom vs default; publish → recarga de `/` y ruta estática refleja tema; flujo visual en 375/768/1280 en tienda, login, cuenta, carrito/checkout, admin; teclado y foco en `/admin/tema`; tema custom extremo + admin operable; restore/reset de un clic; CSP check no aplicable aún.

## 5. Precisión sobre el spec sellado (no editado) y objeciones

### 5.1 Precisiones derivadas de las decisiones del dev (no cambian el cuerpo sellado)

| Spec sellado (referencia) | Precisión de diseño | Motivo |
|---|---|---|
| D1/AC-TEMA-1 | Siguen siendo **9 claves editables**; `action-text` es derivado y no se envía/persiste | Decisión Q-TEMA-CONTRAST-01 |
| D6/AC-TEMA-5/6/7 | 14 pares de texto usan `action-text/bg|surface` (reemplazan `action/bg|surface` como texto); 2 pares UI no-texto con `action` a 3.0; default pasa 14/14 + 2/2 | Decisión contraste + imposibilidad matemática de un solo token |
| AC-TEMA-7 (bloqueo R7) | El bloqueo se levanta con la solución de dos tokens; el default sigue con `action=#2563EB` y no cambia ningún hex editable | Decisión Q-TEMA-CONTRAST-01 |
| D4/AC-TEMA-9 | `themeToCssVars` emite 11 props (9 + `--color-action-text` + `--font-site`) | Token derivado |
| D3/AC-TEMA-18/19 | Migración `NNNN_site_theme.sql` sigue libre; hoy `main` tiene `0024`, no `0023`; sigue sin columna de `action-text` | Repo actual al diseñar |
| D9/AC-TEMA-27 | Tabla de ratios muestra 14 pares texto + sección de 2 pares UI no-texto; preview incluye badge corregido | Coherencia con D1 |

### 5.2 Objeciones (formato de 3 partes)

**O1 — Tipografía: H5 vs D2/AC-TEMA-8 del spec sellado**

❌ **Qué está mal:** el spec D2/AC-TEMA-8 exige importar `sora`, `inter` y `manrope` con `next/font/google` y fija pesos array `["400","600","700"]`, pero `main` ya cumplió H5 (`specs/housekeeping-2` AC-H5.1/H5.5): `src/app/layout.tsx` usa `next/font/local` con `src/app/fonts/sora-latin.woff2`, prohíbe `next/font/google` en `src/` y exige build sin tráfico a `fonts.googleapis.com`/`fonts.gstatic.com`. Además hoy no existen assets locales de Inter/Manrope.
💡 **Por qué:** seguir literalmente AC-TEMA-8 rompe H5, reintroduce dependencia de red en build (el propio repo ya tuvo fallos de build por descargar Sora de Google) y contradice la decisión de licencia/self-hosting; quedarse solo con localFont y Sora no cumple la lista cerrada de 3 fuentes del spec. Las dos exigencias selladas no pueden ser verdaderas a la vez sin enmendar una.
✅ **Mejor alternativa:** mantener la lista cerrada `{sora, inter, manrope}` y `next/font/local` para las 3 (Sora existente + agregar `inter-latin.woff2` y `manrope-latin.woff2` + licencias OFL en `apply`, verificando que sean variables 400–700 y registrando tamaño/SHA-256). Adaptar AC-TEMA-8 a: contrato `FONT_KEYS = CHECK SQL = enum Zod = variables layout`, `display:"swap"`, `preload:true` en Sora y `false` en alternativas, cobertura de pesos 400/600/700 por rango `"400 700"`. Requiere enmienda del dev al texto de AC-TEMA-8/D2; no edito el spec.

**O2 — Alcance/Paths: sweep de `action-text` y compuestos tintados fuera del spec sellado**

❌ **Qué está mal:** el spec lista `Paths en scope` acotados a `src/lib/theme/**`, admin, layout, globals, migración y tests; pero la decisión Q-TEMA-CONTRAST-01 (dos tokens) obliga a cambiar el uso de `text-action` en **55 archivos / 102 ocurrencias** de tienda, auth-pages, cuenta, carrito, checkout, product-detail, home, admin, etc., y a corregir 6 compuestos `bg-action/15|20` + texto (category-nav, product-variants, fx-card, product-table, customers-table, sidebar) que no son pares validados y seguirían bajo 4.5. Sin ese sweep, el default mantiene enlaces/errores en 3.30–3.71 y la guarda “el admin no puede publicar un tema que incumpla AA” no se cumple para el propio default.
💡 **Por qué:** los consumidores no están en el scope sellado; hacer el sweep sin aprobación viola “no ampliar scope por iniciativa”; no hacerlo viola la decisión 1 y la accesibilidad AA. Es un cambio de contrato visual (token de foreground) con blast radius amplio, no cosmética de un archivo.
✅ **Mejor alternativa:** aprobar enmienda de scope para incluir el sweep mecánico `text-action → text-action-text` (solo clases, sin lógica) y los 6 compuestos (6 archivos), ejecutado después de `home-editable`/`paginas-html`; añadir test estructural de que no queda `text-action` foreground y que los compuestos usan pares validados. Alternativa más acotada si se prefiere no tocar 55 archivos: aliasar `.text-action` en CSS a `action-text` (no recomendado: oculta la semántica de tokens, afecta cualquier futuro uso sobre fondo de acción y complica el gate). Queda pendiente decisión del dev.

### 5.3 Deuda técnica y riesgos abiertos (además de los del spec §16)

- **Fuentes alternativas:** agregar woff2/OFL de Inter/Manrope y validar calidad/cobertura latin; FOUT con `preload:false` ya es deuda del spec.
- **Invalidación multi-réplica:** `unstable_cache` por instancia; si hay más de una réplica, otra instancia puede servir el tema anterior hasta su próxima invalidación/restart. Trigger: réplicas >1 en Dokploy.
- **Pérdida de `revalidateTag`:** logueada, no bloquea el commit; sin TTL (`revalidate:false`), la instancia queda con tema viejo hasta nuevo publish/restart. Runbook operativo.
- **CSP futura:** `style` attr del `<html>` requiere directiva específica; documentado; agregar chequeo cuando se introduzca CSP.
- **Preview client-side no cubre rutas reales:** deuda declarada; opción B (route group admin-only) con trigger si se pide.
- **Mutación (Stryker) no cubre `src/lib/theme/**`:** deuda con trigger; tests unitarios nivel 2+
- **`CATALOG_UNAVAILABLE` genérico del orquestador** para fallos de DB del tema: no se cambia la firma; el UI muestra código+correlationId; deuda existente.
- **Sin E2E/render JSX:** emisión SSR/preview se valida manualmente + tests puros/estructurales (deuda de tooling del spec).

## Decisiones 2026-12-14

Registradas por el dev al inicio del apply (autorizan enmienda y re-sellado de `specs/tema-sitio`):

- **T1 — Dos tokens de acción.** `action` (relleno, default `#2563EB`) y `action-text` (derivado de solo lectura, default `#2782f1`). Los **14 pares de texto** deben cumplir contraste ≥4.5; UI no-texto (`action/bg`, `action/surface`) ≥3.0. Implementación según §D1 (`deriveActionText`), 11 props emitidas (`--color-action-text` incluido).
- **T2 — Vista previa acotada.** Panel en cliente en `/admin/tema` con alcance acotado (muestras + 14+2 pares); **no** renderiza rutas reales del sitio ni vuelve dinámico el layout raíz.
- **T3 — Fuentes auto-alojadas.** Inter, Manrope y Sora con assets/OFL en `src/app/fonts/**` vía `next/font/local` (patrón vigente de Sora en H5), rango `"400 700"`, `display: "swap"`; `preload: true` solo Sora (default) y `preload: false` alternativas; **sin Google Fonts en runtime ni build**. Paths del spec ampliados con `src/app/fonts/**`.
- **T4 — CSP diferida.** Sin CSP ni headers globales en este apply; queda para el ciclo Hardening (deuda §16/§17).
- **T5 — Sweep diferido.** El barrido `text-action → text-action-text` (55 archivos/102 ocurrencias), los 6 compuestos tintados y `tests/theme/adoption.test.ts` (Grupo D de `tasks.md`) **no** se ejecutan en esta sesión; se harán en sesión aparte sobre `main` integrado para evitar choques con ramas paralelas. Sí se crean los tokens nuevos y el código NUEVO usa `text-action-text`. El cierre queda en dos tramos: este apply (grupos A–C, E–I) y el sweep (Grupo D).

## 6. Preguntas abiertas (máximo 3)

1. **Q-TEMA-FONTS-01 — RESUELTA por T3 (2026-12-14):** se aprueba `next/font/local` con assets locales Inter/Manrope/Sora (+ OFL) y la adaptación de AC-TEMA-8.
2. **Q-TEMA-SCOPE-01 — DIFERIDA por T5 (2026-12-14):** el sweep y los 6 compuestos no se ejecutan en este apply; pasan al Grupo D de `tasks.md` en sesión aparte post-integración. El cierre de este apply los reporta como diferidos.
3. **Q-TEMA-CSP-01 — DIFERIDA por T4 (2026-12-14):** sin CSP ni headers globales en este apply; se decide al abrir el ciclo Hardening.

## 7. Prueba de lectura y referencias

```text
Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
Lectura: .cursor/rules/sdd-pipeline.mdc 1a6e1e24
```

📚 Referencias cargadas: [`specs/tema-sitio/spec.md`, `specs/tema-sitio/explore.md`, `specs/home-editable/design.md` (rama `spec/home-editable-design`), `specs/housekeeping-2/spec.md` y `design.md`, `specs/plantillas-correo/spec.md` (patrón migración), `src/app/layout.tsx`, `src/app/globals.css`, `src/app/(admin)/admin/layout.tsx`, `src/features/admin/**`, `db/migrations/**`, `.cursor/skills/nextjs-reference/SKILL.md` + `references/cache-render.md`/`versiones-seguridad.md`, `frontend-reference/SKILL.md` + `references/accessibility.md`/`design-language.md`, `database/SKILL.md` + `schema/notes.md`, `error-contract/SKILL.md`].
