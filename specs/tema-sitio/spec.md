# Spec — Tema del sitio editable por el admin

> Feature: `tema-sitio` · Repo: PlayNexStore `ecommerce` · Worktree `/root/proyectos/playnex-spec-tema` · Rama `spec/tema-sitio`
> Fecha: 2026-12-13 · Estado: **APROBADA** por el dev (autorización escrita en el pedido de la sesión; sello formal al pie) · Riesgo: **ALTO** · Tamaño: **MEDIANO-GRANDE**
> Base: `specs/tema-sitio/explore.md` (evidencia del repo, única fuente de blast radius) + decisiones D1–D18 del dev.
> **Única escritura de esta fase:** este archivo (más la línea de aprobación que agrega el gate). Sin código, sin migración, sin `.cursor/sdd.paths.json`, sin `design.md`/`tasks.md`, sin commits.

⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)
- **Root layout / emisión SSR** (`src/app/layout.tsx`): tocado, hoy **sin ningún test** → se cubre con **caracterización de los módulos puros** (`src/lib/theme/**`: `buildThemeStyle`, `themeToCssVars`, contraste, defaults) + **verificación manual del HTML emitido** en `verify` (deuda de tooling declarada en §17: no hay runner de render/JSX en `--experimental-strip-types`).
- **Tokens en tienda / auth / cuenta / admin** (consumo por utilidades): tocado **solo por valor en runtime**; el contrato (nombre de token y `var(--color-*)`) **no cambia** → se cubre con el test de paridad `THEME_DEFAULTS ↔ globals.css` + test de nombres de token, y el default emite **cero** CSS nuevo. Sin gate visual automatizado (deuda §17).
- **`generateViewport` / theme-color**: tocado, sin test → caracterización estructural (layout sin el literal `#0B0F19`, sin `export const viewport`, `themeColor` desde el snapshot).

### Disposición de flujos conectados (1:1 con `explore.md` §Flujos conectados)

> Una fila de `explore.md` = una fila acá. Sin disposición no se pasa a design.

| # | Flujo (`explore.md`) | Disposición | AC / test que lo cubre |
|---|---|---|---|
| 1 | Root layout / SSR | **EN SCOPE** | AC-TEMA-9, 10 (unit de `themeToCssVars`/`buildThemeStyle` + estructural del layout). Hoy nivel 0 → **caracterización**: el test de paridad `THEME_DEFAULTS ↔ globals.css` y el "default emite `undefined`" fijan el comportamiento actual antes de tocar el archivo. HTML emitido: manual (deuda §16.3). |
| 2 | `generateViewport` / theme-color | **EN SCOPE** | AC-TEMA-11 (estructural + manual del meta tag). |
| 3 | Tokens en tienda (shop, product-detail, category-listing, cart/checkout UI) | **EN SCOPE (solo valor en runtime)** | AC-TEMA-2 (paridad default) + AC-TEMA-9 (nombres de token intactos) + AC-TEMA-10 (default = sin style ⇒ render idéntico). Sin test de render (nivel 0 hoy): la red es "el default no emite nada nuevo". |
| 4 | Tokens en auth | **EN SCOPE (solo valor en runtime)** | Ídem #3. El contrato `var(--color-*)` no cambia; el par `text/bg|surface` del login está en la guarda de contraste (AC-TEMA-5/6). |
| 5 | Tokens en cuenta | **EN SCOPE (solo valor en runtime)** | Ídem #3. |
| 6 | Admin shell / nav | **EN SCOPE** | AC-TEMA-27 (ítem de nav con `aria-current` heredado de `admin-sidebar.tsx:120`) + AC-TEMA-22 (guard de la ruta). Se **extiende** el assert estructural de `authz-matrix.test.ts:70-88`, no se reescribe. |
| 7 | `runAdminMutation` / `audit_log` | **EN SCOPE (se usa, no se modifica la firma)** | AC-TEMA-12, 13, 15, 22, 23, 24. Regresión: `authz.test.ts`, `settings.test.ts`, `admin-catalog.test.ts` deben seguir verdes sin cambios (AC-TEMA-28). |
| 8 | Migraciones / grants | **EN SCOPE** | AC-TEMA-18, 19 (up/down, `schema.sql`, trigger, `ALLOWLIST_DELETE` intacta). |
| 9 | Caché / invalidación | **EN SCOPE** | AC-TEMA-20 (tag única + `revalidateTag` post-`ok`, estructural) + AC-TEMA-21 (degradado). |
| 10 | Test harness admin/PG | **EN SCOPE** | `PLAYNEX_TEST_DB` fijado en el harness de la feature; tests nuevos en `tests/theme/**` y `tests/admin/`. Mutación: deuda §16.6 (no se declara nivel 3). |
| 11 | Correos (`emails/**`, `email-brand.ts`) | **FUERA DE SCOPE / no afectado** | Evidencia: no hay import de `src/lib/theme/**` ni de `globals.css` desde `emails/**`, y el tema nunca escribe `emailBrand` (`emails/lib/email-brand.ts:4-13`). Guard de regresión: AC-TEMA-25. |
| 12 | `src/proxy.ts` (headers) | **FUERA DE SCOPE / no afectado** | Evidencia: el archivo no entra en `## Paths en scope` (diff = 0) y hoy no hay CSP; el `style` inline del `<html>` es un atributo y **también** cae bajo `style-src-attr` si se agrega CSP (deuda §16.8), pero no hay `<style>` inyectado. Riesgo declarado en §17. |
| 13 | `next/font` (bundle) | **EN SCOPE** | AC-TEMA-8: contrato de lista cerrada (claves = variables importadas = CHECK = enum) y de pesos/preload. |
| 14 | `sdd.paths.json` (gate) | **EN SCOPE como deuda** | No se toca en esta fase (§Paths, nota); se agrega en apply — deuda §16.2 con trigger. |

## 1. Problema y contexto

Hoy la identidad visual del sitio está **cementada en dos archivos** y solo se cambia con deploy:

| Qué existe | Evidencia verificada en el worktree |
|---|---|
| 9 tokens de color en `:root` + `@theme inline` que mapea utilidades a `var(--color-*)` | `src/app/globals.css:2-33` |
| Elevación (sombras) separada de color | `src/app/globals.css:14-16`, `28-30` |
| Tipografía Sora vía `next/font/google`, `variable: "--font-sora"`, pesos 400/600/700 | `src/app/layout.tsx:2-10` |
| `themeColor` **hardcodeado** `#0B0F19` con `export const viewport` | `src/app/layout.tsx:17-19` |
| `@theme inline --font-sans: var(--font-sora)` (la utilidad `font-sans` compilada contra `var(--font-sora)`) | `src/app/globals.css:29` + CSS compilado `.font-sans{font-family:var(--font-sora)}` |
| Paleta de correo **propia y separada** (clara) | `emails/lib/email-brand.ts:4-13` |
| Ninguna tabla/columna de tema | `schema.sql`: `rg -ni "theme|font_family|color_"` → 0 |
| Ninguna superficie admin de tema | `src/app/(admin)/admin/` (14 rutas; no hay `tema/`) |
| Ningún tag de caché de tema | `src/lib/cache/catalog-tags.ts:5-9` (solo `catalog:price|fx`) |

**Falta:** que el admin, sin deploy, elija colores y tipografía de la **web** dentro de un conjunto cerrado y validado, con vista previa, versionado, restore, reset al default y auditoría — aplicándose en SSR sin flash y sin inyectar texto libre. Los consumidores son globales: 618 archivos `.ts`/`.tsx` en `src/`, 45–144 archivos por token (explore §3). Un valor inválido deja el sitio entero ilegible, incluido checkout y login.

### 1.1 Verificado en el worktree vs. asumido (no se disfraza de hecho)

| Dato | Estado | Cómo se comprobó / qué falta |
|---|---|---|
| 9 tokens y sus hex | **Verificado** | Lectura de `src/app/globals.css:2-10` |
| `themeColor` hardcodeado y `export const viewport` | **Verificado** | `src/app/layout.tsx:17-19` |
| Sora con 400/600/700 y `variable: "--font-sora"` | **Verificado** | `src/app/layout.tsx:2-10` |
| `@theme inline` compila `.font-sans{font-family:var(--font-sora)}` | **Verificado** | CSS compilado en `origin/main` + `globals.css:29` |
| `unstable_cache`/`revalidateTag(tag,{expire})` existen en Next 16 | **Verificado** | `node_modules/next/dist/server/web/spec-extension/revalidate.d.ts` y docs locales |
| `generateViewport` excluye `export const viewport` | **Verificado** | `node_modules/next/dist/docs/.../generate-viewport.md` |
| Trigger `forbid_mutation()` existente | **Verificado** | `schema.sql:40` |
| `storefront_pages`/`page_versions` existen sin uso | **Verificado** | `schema.sql:711-723,1187-1193` + `rg` en `src/` = 0 |
| Ratios de contraste del default | **Verificado por cálculo** | Fórmula WCAG sobre los 9 hex; ±0.01 declarado en AC-TEMA-7 |
| Numeración de migración (R5) | **Verificado** | `main` hoy llega a `0023` (`0022_default_currency.sql`, `0023_email_templates.sql`); esta feature usa `NNNN_site_theme.sql`, **siguiente libre al mergear**; los tests calculan la última migración y no asumen número |
| Invalidación de caché entre réplicas | **NO VERIFICADO** | `runtime/topology.md` no declara réplicas ⇒ deuda §16.5 |
| Comportamiento de `themeColor` en streaming | **NO VERIFICADO** | No se mide; deuda §16.7 |
| Color real del badge compuesto en runtime | **Verificado por cálculo (2.86)** | Derivado de `bg-action/15`; no se emite como token |

## 2. Objetivo / No objetivos

**Objetivo.** Un solo tema activo para la web, editable por `admin`, con: (a) guardas que **no permiten guardar** un tema ilegible (hex inválido, CSS inyectado, contraste insuficiente, fuente fuera de lista); (b) **emisión SSR** por variables CSS validadas; (c) **vista previa** antes de publicar; (d) **versionado inmutable** con restore/reset/auditoría; (e) default que reproduce **exactamente** el sitio actual.

**No objetivos.** Correos (paleta propia, §D13); temas por usuario/sucursal; CSS o fuentes arbitrarias; modo claro como feature (variante/toggle/`prefers-color-scheme`); scheduling de temas; preview de sitio completo; edición de tokens derivados (elevación/sombras).

### 2.1 Requisito no funcional del pedido

El pedido **no** trae intervalo, latencia ni SLA. La única promesa temporal es **"sin flash"**, y no se resuelve con polling sino con **emisión SSR en el primer byte** (atributo `style` del `<html>`) — verificado como camino, no medido en este ciclo. La frescura tras publicar la garantiza `revalidateTag` inmediato post-`ok` (AC-TEMA-20); el costo es el modo degradado y la invalidación no verificada entre réplicas. La latencia del editor (`disabled` en vivo, tabla de 14 ratios al tipeo) es client-side sobre funciones puras, sin request por tecla. FOUT de `inter`/`manrope` queda como deuda §16.4 (trigger: medición de CWV o queja).

## 3. Decisiones del dev (D1–D18) — documentadas, no se re-preguntan

| # | Decisión | Por qué | Alternativa descartada |
|---|---|---|---|
| **D1** | Tokens editables: **exactamente los 9** de `globals.css:2-10` (`brand #000295`, `bg #0B0F19`, `surface #151c2b`, `text #FFFFFF`, `muted #94aeb8`, `action #2563EB`, `success #34d399`, `warning #fbbf24`, `danger #f87171`). Nombres **no** cambian. Se agrega el token derivado de solo lectura **`action-text`** (calculado en app, no editable ni columna de BD) para texto/links de acción sobre `bg`/`surface`; `action` queda para relleno de botones y UI no-texto (decisión T1, 2026-12-14). Elevación/sombras/gradientes fuera (derivados). | El nombre del token es el contrato con 618 consumidores; tocarlo es cambio de contrato. Sombras no son color y no tienen par de contraste. | Exponer `--elevation-*` (sin par de contraste posible → guarda vacía) o tokens nuevos (ampliar identidad sin pedido). |
| **D2** | Fuentes: lista cerrada de **3**, todas **`next/font/local`** auto-alojadas con su licencia **OFL** en `src/app/fonts/` (`sora-latin.woff2` + `inter-latin.woff2` + `manrope-latin.woff2` y textos OFL): `sora` (default), `inter`, `manrope`. Import en `layout.tsx` con `variable` `--font-sora/--font-inter/--font-manrope`; rango de pesos `"400 700"`, `display: "swap"`; `preload: true` solo en Sora (default) y `preload: false` en las alternativas, sin Google Fonts en runtime ni build (decisión T3, 2026-12-14; patrón H5 de `src/app/fonts/`). El admin elige la **clave**; no sube fuentes ni pasa URL/CSS. Agregar una fuente = código + CHECK de BD + bundle. | Self-hosting vía `next/font/local` (H5 ya vigente en `main`): sin red a Google en build/runtime, todas las candidatas se empaquetan y el admin solo elige entre ellas. Los pesos cubren 400/600/700 con variable `"400 700"`. | Fuentes arbitrarias por URL (SSRF/privacidad/FOIT), o subset dinámico (bundle impredecible). |
| **D3** | Persistencia: migración **`NNNN_site_theme.sql`** (siguiente libre al mergear; `main` hoy llega a `0023`; R5). Tabla singleton `site_theme` + historial append-only `site_theme_versions`. La fila activa **siempre es válida**; `is_active=false` ⇒ tema por defecto. Reset guarda defaults + `sora` + `is_active=false` + `version+1`. | Mismo patrón que `store_settings` (`id boolean PK CHECK (id)`) y el de `specs/plantillas-correo` (ya en `main`, migración `0023_email_templates.sql`: activa + historial con `forbid_mutation()` + grants). Dedicated tables > reuso: dan trigger/grants propios. | Reusar `storefront_pages`/`page_versions` (existen **sin uso**, `schema.sql:711-723,1187-1193`): `status draft/published/archived` + `content jsonb` no expresan el CHECK por columna ni el trigger de historial, y su `DELETE` no está restringido. |
| **D4** | Emisión SSR: el tema activo se emite como **`style` inline en `<html>`** con las 10 custom properties `--color-*` (los 9 colores + `--color-action-text`, derivado) y `--font-site: var(--font-<clave>)` (11 props en total; decisión T1, 2026-12-14). Si el tema es default (sin fila o `is_active=false`) **no se emite style** (HTML idéntico al actual). Prohibido `<style>`, `dangerouslySetInnerHTML`, CSS/fuente arbitraria. `globals.css` pasa a `@theme inline --font-sans: var(--font-site)` + `:root { --font-site: var(--font-sora) }`. `layout.tsx` reemplaza `export const viewport` por `generateViewport` async con `themeColor` = bg activo (default `#0B0F19`). | `style` en `<html>` llega en el primer byte → **sin flash**; los valores ya están validados y el mapa de fuente es cerrado. `generateViewport` es la única API válida: no se puede exportar `viewport` y `generateViewport` a la vez (doc `generate-viewport.md:17-19`). | `<style>` con texto interpolado (superficie de inyección), o clase por tema precompilada (N temas × rebuild). |
| **D5** | Caché: `getActiveTheme()` con `unstable_cache` (Next 16) y tag **`site:theme`**; publish/restore/reset invalidan con `revalidateTag("site:theme", { expire: 0 })` **después del COMMIT**. Si la lectura de BD falla → default + log del fallo (modo degradado deliberado, **nunca 500** por un valor cosmético). `unstable_cache` es por instancia: con >1 réplica la invalidación entre réplicas **no está verificada** (deuda con trigger). | Evita una query por request en el path de **todas** las páginas (pool `max:5`, host compartido). `revalidateTag(tag, { expire })` es la firma de 16 (verificado en `next/dist/server/web/spec-extension/revalidate.d.ts`). | Leer la BD en cada render (1 query extra global, sin medir) o `revalidate: 30` (hasta 30 s de tema viejo con publish reciente). |
| **D6 (R7, resuelto por T1)** | Contraste: **fuente única de pares y umbrales**. **4.5:1** para los **14 pares de texto**: `text/bg`, `text/surface`, `muted/bg`, `muted/surface`, `text/action`, `text/brand` (= `::selection`), `action-text/bg`, `action-text/surface` (texto/links de acción sobre fondos; token derivado de solo lectura), `success/bg`, `success/surface`, `warning/bg`, `warning/surface`, `danger/bg`, `danger/surface`. **3.0:1 para UI no-texto real** en comprobación separada: `action/bg`, `action/surface` (bordes/íconos/outline). Medición WCAG 2.x sRGB; ratio redondeado a 2 decimales; **pasa si `ratio2 ≥ umbral`** → borde falsable 4.50 pasa / 4.49 falla y 3.00 pasa / 2.99 falla. El default con `action #2563EB` y `action-text` derivado `#2782f1` cumple **14/14 texto + 2/2 UI**; el bloqueo R7 se levanta (decisión T1, 2026-12-14). El barrido de consumidores `text-action → text-action-text` y los compuestos tintados quedan **diferidos por T5** a una sesión aparte post-integración. | Umbral de texto 4.5 y UI no-texto 3.0; 3.0 no habilita texto. 14 pares únicos de texto + 2 UI. | Un único token `action` no puede cumplir a la vez `text/action` y `action/surface` a 4.5 (ver cálculo R7); por eso `action` + `action-text` derivado. |
| **D7** | Códigos nuevos en `src/lib/errors/codes.ts` (+ `ERROR_HTTP_STATUS` + `DEFAULT_TITLES`): `THEME_INVALID` 422 (shape/hex/fuente/llave extra/CSS inyectado), `THEME_CONTRAST_FAILED` 422 (con `fields` por par), `THEME_CONFLICT` 409, `THEME_VERSION_NOT_FOUND` 404. **Ajuste declarado:** `currentVersion` **no** viaja en el error — `ActionErrorShape` es `{ok:false,error:{code,correlationId,fields?}}` (`src/lib/errors/action-error.ts:3-7`) y no tiene campo para eso; va al `detail` del log y la UI **refetchea** (D9). No se reusa `CATALOG_CONFLICT`. 401/403/429 salen del orquestador. | El code es el contrato; el catálogo de textos vive en `codes.ts` (ya centralizado, `defaultTitleForCode:321`). | Reusar `CATALOG_CONFLICT`/`SETTINGS_INVALID` (el cliente haría `switch` sobre un código de otro dominio). |
| **D8** | Orquestación: se reusa **`runAdminMutation` tal cual** (sesión → rol → rate limit → precheck → Zod → TX{mutación+audit} → invalidar). **No** cambia `AdminDeps` (`admin-mutation.ts:30-38`) ni `CatalogInvalidationKind`; el `MutationSpec.invalidate` va en **`null`** y la action llama `revalidateTag` después de `ok`. El precheck (función pura) valida shape con `themeSchema.safeParse` + contraste; el Zod del orquestador es 2.ª barrera. Lógica testeable sin `next/headers`. | Blast radius de `runAdminMutation` = 129 símbolos/59 archivos (explore): se usa, no se modifica. `invalidate: null` ya es el patrón de settings (`application/config.ts:74`). | `runAdminAction` (no existe en `main`; es de `specs/plantillas-correo`) o tocar la firma del orquestador. |
| **D9** | Superficie: ruta nueva **`/admin/tema`** (RSC + islas cliente) + ítem en `NAV_ITEMS` (`admin-sidebar.tsx:29-86`). Editor de 9 colores (texto hex + color picker), select de 3 fuentes, **panel de vista previa** que cubre todos los pares, tabla de ratios pass/fail **en vivo**, Publicar deshabilitado con error, historial (últimas 50) con Restaurar, Reset con confirmación. El preview usa **las mismas funciones puras** que el servidor (`themeToCssVars`/`validateThemeDraft`); no persiste ni afecta otras requests. En 409: refetch + mensaje, sin sobrescribir a ciegas. | Un solo artefacto de validación (front y back) evita "el preview aprobó y el server rechazó". | Preview por endpoint (I/O extra en el orquestador) o iframe del sitio real (caro y filtrable). |
| **D10** | Acciones: `publishSiteThemeAction({expectedVersion, theme:{colors,fontKey}})`, `restoreSiteThemeAction({expectedVersion, version})`, `resetSiteThemeAction({expectedVersion})`, `readSiteThemeAction()`, `listSiteThemeVersionsAction({limit?})`. Entran a `tests/admin/authz-matrix.test.ts` (`AUTHZ_MATRIX:18-46`). `expectedVersion: 0` = primera publicación. | La matriz es contrato estructural: una action sin fila pone la suite en rojo (verificado `authz-matrix.test.ts:48-68`). | Exponer un Route Handler (sería HTTP y exigiría RFC 9457 completo). |
| **D11** | Versionado: **antes del upsert**, `SELECT version FROM site_theme FOR UPDATE` (0 filas ⇒ actual = 0); si `expectedVersion !== actual` ⇒ `THEME_CONFLICT` (sin fila, solo `0` es válido: **nunca** se inserta `vN+1` por un `expected` inventado). Con la fila leída/bloqueada, upsert condicional atómico (`INSERT … ON CONFLICT (id) DO UPDATE … WHERE site_theme.version = $expected RETURNING`; **0 filas ⇒ `THEME_CONFLICT`**) + INSERT de la versión nueva en la **misma TX** + `audit_log`. Restore copia una versión histórica y crea una versión **nueva**; nunca modifica historial. Nada de `DELETE`. | El pre-read bajo lock fija la versión esperada; el `WHERE` del `DO UPDATE` sigue siendo la barrera atómica para el insert concurrente. PG re-evalúa el `WHERE` tras el lock de la fila en conflicto ⇒ el perdedor ve 0 filas (garantía real, no read-then-write). | Solo el upsert condicional sin pre-read (con `expected>0` y sin fila insertaría una versión salteada) o `UPDATE … WHERE version=$expected` sobre fila preexistente (no cubre la primera publicación). |
| **D12** | Defaults: **`THEME_DEFAULTS` es la única fuente** y coincide con los 9 valores de `globals.css:2-10` (test que **parsea el CSS**). Default activo ⇒ `buildThemeStyle` devuelve `undefined` (sin style) y `themeColor = THEME_DEFAULTS.bg` (`#0B0F19`). Test de que `layout.tsx` ya no hardcodea `#0B0F19`. | "Reset = actual" solo es verdad si el default vive en un lugar y se verifica contra el CSS. | Duplicar los hex en el editor (drift silencioso). |
| **D13** | Correos **fuera de alcance**: `emails/**` no importa `src/lib/theme/**` ni `globals.css`; `emailBrand` sigue fijo (`emails/lib/email-brand.ts:4-13`). Test de no-acoplamiento; publicar un tema no cambia la paleta/fuente del correo. | La paleta de correo es clara y propia; el tema es de UI oscura. Acoplarlos rompe plantillas y entregabilidad. | Derivar `emailBrand` del tema (el admin rompería correos transaccionales). |
| **D14** | Seguridad: solo `admin` (401 sin sesión, 403 customer/reseller), rate limit 30/min del orquestador, audit con actor/IP, allowlist estricta (nunca el body entero), valores del servidor (el cliente no manda CSS/HTML/version/isActive), sin secretos en logs, sin endpoints de debug. CSRF no aplica (Server Actions con cookie de sesión). Tests 401/403/BFLA por acción. | Es mutación privilegiada de Admin (`project.mdc` → área crítica) sobre un valor **global**. | Un endpoint público o un "preview URL" (superficie extra sin authz). |
| **D15** | Testing: **nivel 2** general + **concurrencia real PG** (8 publishes paralelos ⇒ 1 efecto, 7 × 409), contrato de **una sola lista** (`FONT_KEYS` = CHECK de la migración = enum Zod = variables importadas), invariantes (≤1 fila `site_theme`, `version` única), migración up/down + `schema.sql` regenerado + grants/append-only, paridad del default, emisión (style solo con tema custom), sin aplicación client-side (`grep documentElement.style`), sin imports de tema en `emails/**`. Tests con `--experimental-strip-types` (sin JSX): se testean **módulos puros y el core de datos**, no TSX; la verificación visual del preview/SSR es manual y deuda de tooling. | El runner no soporta JSX (`scripts/run-admin-tests.mjs` usa `--experimental-strip-types`); prometer tests de render sería inventar tests que no corren. | E2E/Playwright (no está en `package.json`) declarado como deuda, no como criterio. |
| **D16** | Enmiendas a specs sellados en tabla con evidencia (§16). | Cambiar el cuerpo de una spec sellada invalida su sello; re-sella solo el dev. | Editar specs ajenas desde esta sesión (prohibido por fase). |
| **D17** | Deuda explícita en tabla con costo/dueño/trigger (§17). | Deuda invisible = el modo de falla que este SDD elimina. | Declarar "todo cubierto". |
| **D18** | Pedido incompleto con el bloque 🛑 (§17): se expone la tensión AA/default y se **recomienda** aceptarla como deuda explícita (el dev autorizó recomendación documentada, no pregunta). | No se cierra en silencio una contradicción del pedido. | Elegir en silencio: cambiar el default (rompe "reset = actual") o no bloquear por AA (rompe la guarda). |

## 4. Alcance (MoSCoW)

### Must
- Migración `NNNN_site_theme.sql` (`site_theme` + `site_theme_versions` + trigger + grants) y `schema.sql` regenerado.
- `src/lib/theme/**`: tokens/defaults, validación (shape+hex+fuente), contraste (14 pares), emisión (`themeToCssVars`/`buildThemeStyle`), lector cacheado con modo degradado, tag única.
- Emisión SSR en `src/app/layout.tsx` + `globals.css` (`--font-site`, `@theme inline`), `generateViewport` dinámico.
- Admin: datos (`data/theme.ts`), aplicación (`application/theme.ts`), 5 actions, ruta `/admin/tema`, editor + preview + ratios en vivo + historial (50) + restore + reset, ítem de nav.
- Auditoría (`site_theme.publish|restore|reset`, `entity_type='site_theme'`, `entity_id='true'`), concurrencia optimista, rate limit, 401/403.
- Tests: puros (node), contrato de listas, autorización por action, concurrencia PG real, migración+grants, no-acoplamiento de correos; runner `test:theme` (`scripts/run-theme-tests.mjs`) e inclusión en `test:unit`/`test`.

### Should
- Mensaje de conflicto con "otra persona publicó; recargá" y refetch automático del tema vigente.
- Tooltip/ayuda por token (rol del token) y marca visual del par que falla en la tabla de ratios.
- `aria-live` para el resultado de publicar/restaurar/reset.

### Could
- Exportar el historial como JSON en pantalla (sin endpoint nuevo).
- Copiar el CSS resultante al portapapeles (solo lectura, para diseño).

### Won't (este ciclo)
- Correos (`emails/**`): paleta fija y separada (D13).
- Temas por usuario/rol/moneda; multi-tema; programación de publicación (`scheduled_at`).
- CSS arbitrario, fuentes externas, subida de archivos de fuente, `@font-face` propio.
- Modo claro como feature (variante/toggle/`prefers-color-scheme`); el guard es **solo contraste**, no "mantener oscuro".
- Preview del sitio completo o de rutas reales; comparación visual pixel-diff.
- Editar tokens derivados (elevación, sombras, `color-mix` de badges).
- Migrar `emails/**`, `src/proxy.ts`, `next.config.ts`, `Dockerfile`.

## Paths en scope

- `src/lib/theme/**`
- `src/features/admin/actions/**`
- `src/features/admin/application/**`
- `src/features/admin/data/**`
- `src/features/admin/components/**`
- `src/features/admin/lib/**`
- `src/app/(admin)/admin/tema/**`
- `src/app/(admin)/admin/layout.tsx`
- `src/app/(admin)/layout.tsx`
- `src/app/layout.tsx`
- `src/app/globals.css`
- `src/app/fonts/**`
- `src/lib/errors/codes.ts`
- `db/migrations/NNNN_site_theme.sql`
- `.cursor/skills/database/schema/schema.sql`
- `tests/admin/**`
- `tests/theme/**`
- `scripts/run-theme-tests.mjs`
- `package.json`
- `specs/tema-sitio/**`

> **Por qué NO se edita `.cursor/sdd.paths.json` en esta sesión:** el JSON es config del gate (no de la feature) y esta fase tiene una única escritura permitida. Hoy **no** es señal `src/app/layout.tsx` ni `src/app/globals.css` (verificado: `specRequired.paths` no los lista), o sea un cambio que solo toque esos dos archivos **no** dispararía la exigencia de spec. Se agrega **en el apply**, junto al diff que lo justifica, como deuda con trigger (§17, ítem 2) — agregarlo ahora sin el código sería un cambio de gate sin verificación.
>
> **Notas de precisión sobre los paths:** `package.json` solo cambia para el script `test:theme` y su inclusión en `test:unit`; `scripts/run-theme-tests.mjs` es el runner nuevo. `src/app/(admin)/layout.tsx` **no existe hoy** (verificado: `src/app/(admin)/` solo contiene `admin/`); se lista porque es el lugar natural de un guard de route group si el apply lo necesita — si no se crea, el glob no matchea nada. `src/app/(admin)/admin/layout.tsx` ya es el guard real (`getSession` → `redirect`), no se espera diff ahí salvo ajuste de nav.
>
> **Archivos fuera del diff aunque el feature los "mencione":** `emails/**`, `src/proxy.ts`, `next.config.ts`, `Dockerfile*`, `.cursor/sdd.paths.json` y `schema.sql` raíz. No se listan como globs para no invitar diffs que la constitución prohíbe en esta fase.

## 6. Modelo de datos (contrato de la migración `NNNN_site_theme.sql`)

### `site_theme` — fila activa (singleton, editable)
| Columna | Tipo | Regla |
|---|---|---|
| `id` | `boolean PRIMARY KEY DEFAULT true` | `CHECK (id)` — una sola fila (patrón `store_settings`) |
| `color_brand`,`color_bg`,`color_surface`,`color_text`,`color_muted`,`color_action`,`color_success`,`color_warning`,`color_danger` | `text NOT NULL` | c/u: `CHECK (color_x ~ '^#[0-9a-f]{6}$')` (minúsculas; la app normaliza) |
| `font_key` | `text NOT NULL` | `CHECK (font_key IN ('sora','inter','manrope'))` |
| `is_active` | `boolean NOT NULL DEFAULT true` | `false` = tema por defecto |
| `version` | `integer NOT NULL DEFAULT 1` | `CHECK (version >= 1)` |
| `updated_by` | `uuid REFERENCES users(id) ON DELETE SET NULL` | actor |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` | se setea explícito en el upsert |

### `site_theme_versions` — historial append-only
| Columna | Tipo | Regla |
|---|---|---|
| `id` | `uuid PRIMARY KEY DEFAULT uuidv7()` | `uuidv7()` nativo (PG18, `notes.md`) |
| `version` | `integer NOT NULL` | `UNIQUE (version)`, `CHECK (version >= 1)` |
| 9 columnas de color + `font_key` | idénticas a `site_theme` | snapshot exacto |
| `change_kind` | `text NOT NULL` | `CHECK (change_kind IN ('publish','restore','reset'))` |
| `restored_from_version` | `integer NULL` | `CHECK ((change_kind = 'restore') = (restored_from_version IS NOT NULL))` y `CHECK (restored_from_version < version)` |
| `changed_by` | `uuid REFERENCES users(id) ON DELETE SET NULL` | actor |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |

- **Trigger** `trg_site_theme_versions_append_only BEFORE UPDATE OR DELETE … EXECUTE FUNCTION forbid_mutation()` (función ya existe, `schema.sql:40`).
- **Grants** (`DO $$ … IF EXISTS pg_roles … $$`, patrón `0021_google_login.sql:24-30`): `playnex_app_prod`/`playnex_app_qa` → `SELECT, INSERT, UPDATE` en `site_theme`; `SELECT, INSERT` en `site_theme_versions` (**sin** UPDATE/DELETE). Sin DELETE, `ALLOWLIST_DELETE` de `scripts/pg-grants.test.mjs` **no** se toca.
- **up/down:** aditiva, sin backfill ni seed (los defaults viven en `THEME_DEFAULTS`). `down`: `DROP TABLE site_theme_versions; DROP TABLE site_theme;` (sin tablas dependientes). `schema.sql` se regenera con `dbmate dump` en LOCAL (`notes.md`).

### Sketch de contrato de la migración (lo finaliza `apply`, lo verifica `test:migrations`)

```sql
-- migrate:up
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
  color_brand           text NOT NULL CHECK (color_brand ~ '^#[0-9a-f]{6}$'),
  -- … las 8 restantes con el mismo CHECK …
  font_key              text NOT NULL CHECK (font_key IN ('sora','inter','manrope')),
  change_kind           text NOT NULL CHECK (change_kind IN ('publish','restore','reset')),
  restored_from_version integer NULL,
  changed_by            uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_site_theme_versions_version UNIQUE (version),
  CONSTRAINT ck_site_theme_versions_restore
    CHECK ((change_kind = 'restore') = (restored_from_version IS NOT NULL)),
  CONSTRAINT ck_site_theme_versions_restore_prev CHECK (restored_from_version < version)
);

CREATE TRIGGER trg_site_theme_versions_append_only
  BEFORE UPDATE OR DELETE ON site_theme_versions
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- migrate:down
DROP TABLE site_theme_versions;
DROP TABLE site_theme;
```

**Grants (bloque `DO $$` con `IF EXISTS pg_roles`, patrón `0021_google_login.sql:24-30`):** `playnex_app_prod`/`playnex_app_qa` ⇒ `GRANT SELECT, INSERT, UPDATE ON site_theme` y `GRANT SELECT, INSERT ON site_theme_versions`. Sin `DELETE` en ninguna ⇒ `ALLOWLIST_DELETE` de `pg-grants.test.mjs` no se toca. El `CHECK` de hex replica el charset de `normalizeHex` a propósito: la BD es la última barrera si algún camino saltea la app.

**Decisión D3 (reuso):** se usan tablas dedicadas, **no** `storefront_pages`/`page_versions` (existen sin uso, `schema.sql:711-723,1187-1193`, cero referencias en `src/`): el modelo draft/published/archived + `content jsonb` no da CHECK por columna, el historial no tiene `forbid_mutation()` ni grants restringidos, y reusarlo ataría el tema a un modelo de CMS que nadie cableó.

## 7. Contrato de acciones y códigos

Todas devuelven `ActionResult<T>` = `{ ok: true; data: T } | { ok: false; error: { code; correlationId; fields? } }` (`action-error.ts`).

| Acción | Payload (allowlist estricta) | `data` en éxito |
|---|---|---|
| `publishSiteThemeAction` | `{ expectedVersion: int ≥ 0, theme: { colors: { brand, bg, surface, text, muted, action, success, warning, danger }, fontKey: 'sora'\|'inter'\|'manrope' } }` | `{ version, theme: { colors, fontKey }, isActive: true }` |
| `restoreSiteThemeAction` | `{ expectedVersion: int ≥ 0, version: int ≥ 1 }` | `{ version, theme, restoredFromVersion }` |
| `resetSiteThemeAction` | `{ expectedVersion: int ≥ 0 }` | `{ version, noop: boolean }` (`noop: true` si ya estaba en default) |
| `readSiteThemeAction` | `{}` (sin payload) | `{ theme: { colors, fontKey } \| null, source: 'custom'\|'default', version, isActive }` |
| `listSiteThemeVersionsAction` | `{ limit?: int 1..50 }` (default 50) | `{ versions: Array<{ version, changeKind, createdAt, actor: { id, fullName: string \| null } \| null, restoredFromVersion \| null }> }` — `fullName` mapea `users.full_name` (nullable); **sin** colores salvo `version` solicitada; el restore lee la fila completa por `version` en el servidor |

**Códigos nuevos** (agregados a `codes.ts` + `ERROR_HTTP_STATUS` + `DEFAULT_TITLES`):

| Código | HTTP | Uso |
|---|---|---|
| `THEME_INVALID` | 422 | Shape, llave extra, hex inválido, CSS inyectado, `fontKey` fuera de lista |
| `THEME_CONTRAST_FAILED` | 422 | Par(es) bajo umbral; `fields` = `{ "<fg>/<bg>": ["CONTRAST"] }` |
| `THEME_CONFLICT` | 409 | `expectedVersion` ≠ versión vigente (0 filas del upsert condicional) |
| `THEME_VERSION_NOT_FOUND` | 404 | restore de una versión inexistente |

**Notas de contrato.** (a) `expectedVersion: 0` = primera publicación; si ya hay fila ⇒ 409. (b) `currentVersion` **no** viaja en el error (D7): la UI refetchea con `readSiteThemeAction`; el `detail` del `BusinessError` (solo log) lo incluye. (c) 401 `UNAUTHENTICATED`, 403 `FORBIDDEN`, 429 `RATE_LIMITED` los emite `runAdminMutation` sin cambios. (d) La action **no** recibe CSS, HTML, `isActive`, `version`, `updatedBy`: `z.strictObject` los rechaza (`VALIDATION_FAILED`) o el precheck los marca `THEME_INVALID` según §8.

## 8. Guardas: tokens, hex, contraste, fuentes

### 8.1 Lista cerrada y normalización
- `THEME_COLOR_KEYS` = `['brand','bg','surface','text','muted','action','success','warning','danger']` (9, orden fijo). Cualquier otra clave ⇒ `THEME_INVALID`; falta una ⇒ `THEME_INVALID` (las 9 son obligatorias).
- `normalizeHex(v)`: `trim()` → exige `^#[0-9a-fA-F]{6}$` → `toLowerCase()`. Se rechaza `#fff` (3), `#ffffffff` (8), `FFFFFF` (sin `#`), `rgb(...)`, `hsl(...)`, nombres CSS, vacío, longitud 7 sin `#`, separadores, y todo lo que no matchee exacto.
- `FONT_KEYS` = `['sora','inter','manrope']`; `fontKey` se compara **case-sensitive** (no se normaliza: la clave es contrato).

### 8.2 Tabla de pares y umbrales (fuente única `CONTRAST_PAIRS`)
| Par (fg/bg) | Umbral texto | Ratio del default (`action-text` `#2782f1`) | Estado default |
|---|---|---|---|
| `text/bg` | 4.5 | 19.15 | ✅ |
| `text/surface` | 4.5 | 17.03 | ✅ |
| `muted/bg` | 4.5 | 8.21 | ✅ |
| `muted/surface` | 4.5 | 7.30 | ✅ |
| `text/action` | 4.5 | 5.17 | ✅ |
| `text/brand` (= `::selection`) | 4.5 | 14.56 | ✅ |
| `action-text/bg` | 4.5 | 5.06 | ✅ |
| `action-text/surface` | 4.5 | 4.50 (raw 4.5013) | ✅ |
| `success/bg` · `success/surface` | 4.5 | 9.96 · 8.86 | ✅ |
| `warning/bg` · `warning/surface` | 4.5 | 11.47 · 10.20 | ✅ |
| `danger/bg` · `danger/surface` | 4.5 | 6.92 · 6.16 | ✅ |

14 pares únicos de texto, todos con umbral 4.5 (`text/selection(brand)` ≡ `text/brand`, un solo registro). Pares de UI no-texto en comprobación separada `CONTRAST_UI_PAIRS` con umbral **3.0**: `action/bg` (3.71 ✅) y `action/surface` (3.30 ✅); el 3.0 no habilita texto. Medición: luminancia relativa WCAG 2.x sRGB (`x ≤ 0.04045 ? x/12.92 : ((x+0.055)/1.055)^2.4`), `ratio = (Lmax+0.05)/(Lmin+0.05)`, `ratio2 = round(ratio, 2)`, **pass ⇔ `ratio2 ≥ umbral`**.
**T1 — resolución del R7 (2026-12-14):** `action` queda `#2563EB` para relleno/bordes/íconos y `action-text` es un token derivado de solo lectura calculado por `deriveActionText(colors)` (búsqueda determinista del hex más cercano a `action` que cumple ≥4.5 contra `bg` y `surface`; con el default devuelve `#2782f1`: `action-text/bg` 5.06 y `action-text/surface` 4.50). Así `text/action` se mantiene 5.17 (botones `bg-action text-text`) y los 14 pares de texto pasan en el default. `action-text` no se persiste ni se edita.
**Diferido por T5:** los compuestos tintados `bg-action/15|20` + `text-action` y el barrido de 55 consumidores quedan fuera de este apply (sesión aparte post-integración); en el código NUEVO se usa `text-action-text`. Se listan en `tasks.md` Grupo D.

### 8.3 Payloads inválidos (tabla de verdad de la guarda)
| Payload | Resultado | Escritura |
|---|---|---|
| `colors: { ..., fontUrl: "https://x" }` / `css`, `html`, `style`, `raw` | `THEME_INVALID` 422 | 0 |
| `colors` con 8 claves (falta `danger`) / 10 (extra `elevation`) | `THEME_INVALID` 422 | 0 |
| `brand: "#FFF"` / `"#ffff"` / `"FFFFFF"` / `"rgb(0,0,0)"` / `"red"` / `""` | `THEME_INVALID` 422 | 0 |
| `brand: "#000295;background:url(//x)"` / `"#000</style><script>"` / `"url(javascript:…)"` | `THEME_INVALID` 422 (el charset `^#[0-9a-f]{6}$` no admite `;<>(){}/:` espurios) | 0 |
| `fontKey: "roboto"` / `"Sora"` / `"inter, serif"` / `"var(--x)"` | `THEME_INVALID` 422 | 0 |
| Par bajo umbral (p. ej. `text:#767c78` sobre `bg:#0B0F19`, ratio 4.49) | `THEME_CONTRAST_FAILED` 422 con `fields["text/bg"]` | 0 |
| `expectedVersion` ≠ vigente | `THEME_CONFLICT` 409 | 0 (rollback de la TX) |
| `version` inexistente en restore | `THEME_VERSION_NOT_FOUND` 404 | 0 |
| Campo extra de nivel raíz (`isActive`, `version`, `updatedBy`) | `VALIDATION_FAILED` 422 (`strictObject`) | 0 |

Dos barreras: **precheck** (puro, devuelve el código semántico) y **Zod** del orquestador (shape). La BD es la última: `CHECK` de hex/`font_key`/`version` rechaza cualquier camino que saltee la app.

## 9. Emisión SSR, tipografía, theme-color y caché

- **CSS vars.** `themeToCssVars(theme, actionText)` ⇒ `{ "--color-brand": …, …, "--color-danger": …, "--color-action-text": …, "--font-site": "var(--font-inter)" }` (11 props exactas, incluido `--color-action-text` derivado por T1). `buildThemeStyle(snapshot)` ⇒ ese mapa **o `undefined`** si `snapshot === null` o `!snapshot.isActive`.
- **Módulos isomorfos vs. server-only.** `tokens.ts`, `contrast.ts` y `validate.ts` (con `themeToCssVars`/`buildThemeStyle`) no importan `server-only` ni `pg`: los consume el preview cliente y el server. `read.ts`/`cache-tag.ts` son server-only (lector/caché). Importar `src/lib/theme/**` desde un client component no debe arrastrar el pool.
- **Ubicación.** `style={buildThemeStyle(snapshot)}` en el `<html>` del root layout. El `<html>` ya lleva las 3 clases de `variable` de `next/font` (`--font-sora`, `--font-inter`, `--font-manrope`), así que `var(--font-inter)` siempre existe. El `style` inline gana sobre `:root` (inline > hoja) → override determinista, sin depender del orden de inyección.
- **Tipado (sin `any` ni `as` de tipo).** El mapa se tipa con claves que empiezan con `--` y se pasa al `style` de React con una **augmentación de módulo local** (`src/lib/theme/react-css-vars.d.ts`): se agrega a `CSSProperties` de React una firma de índice para esas claves (escape hatch documentado por `@types/react`; `tsconfig.json` incluye `**/*.ts`). Prohibido `as CSSProperties` sobre el objeto y `any`; `as const` en literales sí está permitido.
- **globals.css.** `:root` conserva los 9 hex y suma `--font-site: var(--font-sora)`; `@theme inline` cambia `--font-sans: var(--font-site)`. Verificado en el CSS compilado de `origin/main`: Tailwind emite `@layer theme{:root{--font-sans:var(--font-sora)}}` y la utilidad `.font-sans{font-family:var(--font-sora)}` (por el `inline`); con el cambio ambas apuntan a `var(--font-site)` y la cadena resuelve a `var(--font-sora)` en default. `body{font-family:var(--font-sans), …}` sigue funcionando por la misma indirección.
- **Sin flash.** El atributo `style` viaja en el primer HTML; no hay JS de cliente que aplique tema (`grep documentElement.style` = 0). `prefers-color-scheme` no participa.
- **`generateViewport`.** `src/app/layout.tsx` elimina `export const viewport` y exporta `export async function generateViewport(): Promise<Viewport>` con `themeColor: snapshot?.colors.bg ?? THEME_DEFAULTS.bg`. Se lee con el mismo lector cacheado (no usa `cookies()`/`headers()` → no fuerza dinámico por sí mismo), y en prerender/build sin BD el modo degradado devuelve el default (el build **no** falla).
- **Caché.** `getActiveTheme()` = `unstable_cache(readThemeRow, ["site-theme"], { tags: [SITE_THEME_TAG], revalidate: false })` con `SITE_THEME_TAG = "site:theme"` en `src/lib/theme/cache-tag.ts` (importado por lector **y** actions: una sola string). Invalidación en la action, **después** de `ok`: `revalidateTag(SITE_THEME_TAG, { expire: 0 })`. Sin `revalidate` por tiempo: la única fuente de frescura es el publish (una edición directa por `psql` no se refleja hasta el próximo publish — consecuencia documentada, no bug).
- **Rutas prerenderizadas.** El tag cubre el Data Cache; `verify` comprueba en `next build && next start` que un publish se refleja en `/` y en una ruta estática. `_not-found`/`_global-error` son la excepción cosmética conocida (deuda §16.7). Si una ruta prerenderizada no se refresca, se corrige con `export const dynamic`/revalidación explícita; no se deja silencioso.
- **Modo degradado.** `getActiveThemeSafe()` envuelve al lector: si la promesa rechaza, loguea `site_theme.read.failed` con `correlationId` (sin valores del tema) y devuelve `null` (⇒ default). El error **no** se cachea (el catch vive fuera del callback cacheado), así que el próximo request reintenta. Nunca 500 por un valor cosmético.

## 10. Admin UI, preview, historial, reset y accesibilidad

- **Ruta** `src/app/(admin)/admin/tema/page.tsx`: RSC, `export const dynamic = "force-dynamic"`, defensa en profundidad (`getSession` → `redirect("/login")` / `redirect("/")`) igual que `admin/configuracion/page.tsx:16,31-33`; lee con `readSiteTheme` + `listSiteThemeVersions(50)` y pasa datos a la vista cliente.
- **Nav:** ítem "Tema del sitio" en `NAV_ITEMS` (`admin-sidebar.tsx:29-86`) con `aria-current` ya implementado (`:120`).
- **Editor:** 9 filas (una por token) con `<label>` real asociado, input de texto hex (`aria-describedby` con ayuda del rol y el error) + `input type="color"` que **escribe** en el mismo estado; select de fuente con las 3 claves; contador/estado por fila.
- **Preview (T2):** panel acotado en cliente en `/admin/tema` (sin renderizar el sitio real) con una muestra que **cubre los 14 pares de texto + 2 UI no-texto** (texto, superficie, muted, botón `text/action`, link `action-text/bg` y `action-text/surface`, estados, `::selection` simulado, foco/borde `action/bg`) construido con `themeToCssVars` aplicado a un contenedor local (style scopeado al panel, no al documento) — mismas funciones puras que el server, sin persistir.
- **Lectura de `?preview=` sin volver dinámico el layout raíz (R7):** `src/app/layout.tsx` **no** lee `searchParams` ni `cookies`/`headers` para el tema; el preview del editor es el panel client-side de `/admin/tema` (arriba), no un `?preview=` en rutas públicas. Si design pide preview de rutas reales, debe ser una **ruta de preview propia** (p. ej. route group dedicado `(preview)` con su propio layout `force-dynamic`/lectura de borrador), nunca un query param o cookie leído por el root layout. Si la spec no lo resuelve, queda como pregunta de design nombrada **`Q-TEMA-PREVIEW-01`** (§16).
- **Tabla de ratios:** 14 filas de texto + 2 filas UI no-texto `par | ratio | umbral | pass/fail`, reactiva al tipeo, calculada con `evaluateContrast` (misma fuente que valida el server); `action-text` se muestra como swatch/valor de solo lectura derivado. Los pares que fallan marcan el botón Publicar como `disabled` y anuncian el motivo.
- **Historial:** últimas 50 versiones (`version`, `created_at`, actor, `change_kind`, `restored_from_version`), con "Restaurar" por fila (confirmación) — restaurar **crea** versión nueva.
- **Reset:** botón "Volver al tema por defecto" con confirmación explícita (dialog nativo/semántico, foco atrapado y devuelto — `accessibility.md`).
- **Estados:** loading (skeleton), vacío (sin personalizaciones = default), error (inline con `code` + `correlationId`), éxito (toast/`aria-live`), deshabilitado (sin cambios o con error). En 409: refetch + "otra persona publicó (v. N); recargamos el tema vigente", sin sobrescribir.
- **Accesibilidad AA:** labels explícitos (nunca solo placeholder), errores con `aria-describedby` + `role="alert"`, foco visible (el outline usa `--color-action` y el guard de contraste exige 3:1 para `action/bg|surface`), operable solo con teclado, un solo set de íconos del proyecto (el de `admin-nav-icons.tsx`).

## 11. Versionado, restore, reset y auditoría

- **Secuencia de una mutación** (dentro de `runAdminMutation`): `BEGIN` → `SELECT version FROM site_theme FOR UPDATE` (0 filas ⇒ actual = 0; si `expectedVersion !== actual` ⇒ `BusinessError(THEME_CONFLICT)`, rollback **sin** audit) → upsert condicional → si 0 filas ⇒ `THEME_CONFLICT` (rollback, **sin** audit) → `INSERT INTO site_theme_versions` con la versión nueva → `COMMIT` (+ audit del orquestador) → `revalidateTag` post-`ok`.
- **Upsert:** `INSERT INTO site_theme (id, color_*, font_key, is_active, version, updated_by) VALUES (true, …, $expected+1, $actor) ON CONFLICT (id) DO UPDATE SET color_* = EXCLUDED.color_*, font_key = EXCLUDED.font_key, is_active = true, version = site_theme.version + 1, updated_by = EXCLUDED.updated_by, updated_at = now() WHERE site_theme.version = $expected RETURNING version`. El pre-read ya rechazó `$expected > 0` sin fila, así que `VALUES ($expected+1)` solo inserta v1 cuando `$expected = 0`; si ya existe fila, el `DO UPDATE` con `WHERE version = 0` (siempre falso) devuelve 0 filas ⇒ 409.
- **Restore:** lee el snapshot de `site_theme_versions` por `version` (0 filas ⇒ `THEME_VERSION_NOT_FOUND` 404) y **publica esos valores** como versión nueva `change_kind='restore'`, `restored_from_version = N`. No modifica el historial (trigger + grants).
- **Reset:** escribe los 9 defaults + `sora` + `is_active = false` + `version+1`, y una versión `change_kind='reset'` con esos valores. Si ya está en default (sin fila, o `is_active=false` con los defaults) y `expectedVersion` coincide (0 si no hay fila) ⇒ **no-op 200** (`noop: true`): sin bump y sin fila de historial. El audit del **intento** lo escribe igual `runAdminMutation` (`site_theme.reset`, `before=after`), porque el orquestador audita la action, no el delta; la UI deshabilita el botón cuando `source=default` para no invocarla.
- **Concurrencia:** el perdedor recibe 0 filas del upsert (PG re-evalúa el `WHERE` tras el lock) ⇒ 409 sin escrituras; `UNIQUE(version)` del historial es la segunda red.
- **Auditoría:** actions `site_theme.publish` / `site_theme.restore` / `site_theme.reset`; `entity_type='site_theme'`; `entity_id='true'` (patrón settings); `before` = `{colors, fontKey, version, isActive}` previo (o `null` en la primera publicación), `after` = el nuevo + `restoredFromVersion` cuando aplica. **Nunca** CSS, HTML ni el body crudo. `insertAudit`/`audit_log` existentes (`trg_audit_log_append_only`) sin cambios.
- **Idempotencia:** reintentar el mismo publish con el mismo `expectedVersion` ⇒ el primero ganó, el segundo 409 (no duplica versión ni audit). Reset en default ⇒ no-op 200.

## 12. Seguridad

| Amenaza / señal | Control | Test |
|---|---|---|
| Mutación privilegiada de admin | `runAdminMutation`: `getSession` → `role==='admin'` → rate limit 30/min → precheck → Zod → TX+audit | 401 sin sesión, 403 customer/reseller, 429 al superar 30 |
| Inyección de CSS/HTML vía valores | Lista cerrada de claves + `^#[0-9a-f]{6}$` + `font_key` enum; emisión **solo** de valores validados; prohibido `<style>`/`dangerouslySetInnerHTML` | Payloads de §8.3 ⇒ 422, 0 filas; grep de `dangerouslySetInnerHTML` en el feature = 0 |
| Mass assignment | `z.strictObject` + allowlist explícita; el cliente no manda `version`/`isActive`/`updatedBy`/CSS | Campo extra ⇒ 422; `version` inyectada ignorada/rechazada |
| XSS en atributo `style` | React escapa el valor del atributo; el valor ya está restringido por charset | Payload con `<`/`>`/`"` ⇒ 422 antes de llegar al DOM |
| CSRF | Server Actions con cookie de sesión (mismo criterio que el resto del admin); no hay endpoint REST nuevo | Documentado: no aplica token extra; no se agrega endpoint |
| IDOR/BOLA | No hay recurso por usuario (singleton global); sí BFLA por rol | Matriz 401/403 por action (`authz-matrix.test.ts`) |
| Secretos / PII en logs y audit | Audit acotado a colors+fontKey+version+flags; log de degradado con `correlationId`, sin valores ni sesión | Asserts sobre el `before/after` del audit |
| Endpoints de debug/seed | No se agregan | Inspección del diff |
| Superficie futura (CSP) | Hoy no hay CSP (`proxy.ts` solo `Cache-Control`/`Referrer-Policy`); si se agrega, el `style` inline necesita `'unsafe-inline'`/hash | Riesgo declarado (§18), no se resuelve acá |

## 13. Testing

### Escala por flujo
| Flujo | Nivel | Qué exige |
|---|---|---|
| Tokens/defaults/hex/fuentes (puros) | 2 | happy + todos los bordes de §8.3 (unit, `node --test`) |
| Contraste (14 pares + bordes numéricos) | 2 | 4.50/4.49 y 3.00/2.99 con fixtures calibrados |
| Emisión (`themeToCssVars`/`buildThemeStyle`) | 2 | custom ⇒ 11 props; default/undefined ⇒ `undefined` |
| Publicar/restaurar/reset (datos + TX + audit) | 2 + **concurrencia** | PG real: versionado, 409, audit, invariante ≤1 fila |
| Lectura cacheada + degradado | 2 | wrapper: reader que rechaza ⇒ default + 1 log; sin cachear el fallo |
| Authz por action | 2 | 401/403 + matriz estructural |
| Migración/grants/append-only | 2 | up/down + `schema.sql` + trigger + grants sin UPDATE/DELETE |
| Correos (no acoplamiento) | 1 | grep de imports + `emailBrand` intacto |
| Preview / SSR visual | — | **manual** (deuda de tooling: runner sin JSX) |

### Segundo eje (dimensión de la falla)
| Señal | ¿Presente? | Clase de test |
|---|---|---|
| **Concurrencia** (misma fila `site_theme`) | **Sí** | BD real, **8 publishes en paralelo** con el mismo `expectedVersion` ⇒ 1 ok (v+1), 7 × 409, 1 fila de historial, 1 audit |
| **Cruza un contrato** | **Sí, interno** | Un solo artefacto de lista: `FONT_KEYS` = CHECK de la migración = enum Zod = variables importadas en `layout.tsx`; un test parsea los 3 y falla si divergen (no dos listas a mano) |
| **Depende del tiempo** | **No** | Sin TTL/expiry/backoff; el orden del historial es por `version`, no por reloj. Declarado |
| **Muta invariante de estado** | **Sí (débil)** | `count(site_theme) ≤ 1` (PK boolean) y `version` única en historial: test de invariante sobre BD real tras las 8 corridas |

**Mutación:** no se declara nivel 3 (el publish no mueve dinero ni auth de usuarios; el riesgo es blast radius, no integridad transaccional). Stryker no cubre `src/lib/theme/**` (`stryker.admin.config.json` muta solo `get-dashboard-metrics.ts`) ⇒ deuda con trigger (§17, ítem 6). Si el módulo se considerara camino crítico, `verify` ofrece configurarlo una vez sin bloquear.

**Vectores de borde obligatorios:** hex de 3/8 dígitos, sin `#`, mayúsculas (normaliza), `rgb()`, nombre CSS, `;`/`}`/`<`/`url(`; `fontKey` con otra caja/coma/`var()`; 8 o 10 claves de color; ratio 4.50 vs 4.49; `expectedVersion` viejo y 0; 8 concurrentes; reset redundante; restore inexistente; `limit` 0/51 de historial; payload con `isActive`/`version`/`css`.

### Archivos de test y qué AC cubre cada uno (mapa para `apply`/`verify`)

| Archivo (`tests/**`, `node --test`) | ACs | Corre contra |
|---|---|---|
| `tests/theme/tokens.test.ts` | AC-TEMA-1, 2 | node (parsea `globals.css`) |
| `tests/theme/validation.test.ts` | AC-TEMA-3, 4, 8 (claves/hex/fuente) | node |
| `tests/theme/contrast.test.ts` | AC-TEMA-5, 6 (bordes 4.50/4.49), 7 | node |
| `tests/theme/emission.test.ts` | AC-TEMA-9, 10 | node (sin JSX: asserts sobre el mapa y el source) |
| `tests/theme/layout-structural.test.ts` | AC-TEMA-11, 26 | node (regex sobre `layout.tsx`/`src/**`) |
| `tests/theme/fonts.test.ts` | AC-TEMA-8 (contrato de listas + pesos/preload) | node |
| `tests/theme/emails-isolation.test.ts` | AC-TEMA-25 | node |
| `tests/theme/schema.test.ts` | AC-TEMA-18, 19 (grants/trigger/`schema.sql`) | PG gated + texto |
| `tests/theme/repository.test.ts` | AC-TEMA-12, 13, 14, 16, 17, 24 | PG gated |
| `tests/theme/concurrency.test.ts` | AC-TEMA-15 (8 en paralelo) | PG gated |
| `tests/theme/degraded.test.ts` | AC-TEMA-21 | node (reader inyectado) |
| `tests/admin/authz-matrix.test.ts` (extiende) | AC-TEMA-22 | node (estructural) |
| `tests/admin/theme-actions.test.ts` | AC-TEMA-23, 24, 27 (parte estructural) | node + PG gated |

**Gating:** los tests PG usan el harness existente (`scripts/pg-test-harness.mjs`), que exige DB `^playnex_(?:[a-z0-9]+_)*test$`; en este worktree hay que fijar `PLAYNEX_TEST_DB` (explore §10). Un test que no puede correr en el runner actual **no se declara AC automatizado** — por eso la emisión visual y el `themeColor` en el meta son verificación manual con evidencia en el recibo.

## 14. Criterios de aceptación

> Convención: todo AC indica **cómo se verifica**. "Unit" = `node --test` sobre módulos puros; "PG" = `playnex_test` local (gated); "estructural" = assert sobre el source (patrón `authz-matrix.test.ts`); "manual" = `verify` con evidencia en el recibo.

1. **AC-TEMA-1 (lista cerrada de tokens).** `THEME_COLOR_KEYS` tiene **exactamente** 9 claves en orden `brand,bg,surface,text,muted,action,success,warning,danger`; coincide 1:1 con los nombres de `globals.css:2-10`. Un payload con 8 o 10 claves, o con clave desconocida, ⇒ `THEME_INVALID` 422 y **0 escrituras**. Elevación/sombras no son editables (no hay clave ni columna). *Unit + PG.*
2. **AC-TEMA-2 (paridad del default).** Un test **parsea** `src/app/globals.css`, extrae los 9 `--color-*` de `:root` y compara con `THEME_DEFAULTS` (comparación case-insensitive; `THEME_DEFAULTS` conserva el literal exacto, incluido `#0B0F19`). Divergencia ⇒ rojo. `THEME_DEFAULTS` es la única fuente (grep: el editor y el reset la importan; ningún hex de token duplicado en `features/admin/**`). *Unit + estructural.*
3. **AC-TEMA-3 (hex válido y normalización).** `#aabbcc` guarda `#aabbcc`; `#AABBCC` guarda `#aabbcc`; se rechazan `#abc`, `#aabbccdd`, `aabbcc`, `rgb(0,0,0)`, `hsl(0 0% 0%)`, `red`, `""`, `" "`. Rechazo ⇒ 422 `THEME_INVALID`, `fields` con la clave del token, **sin** fila nueva ni audit. *Unit + PG.*
4. **AC-TEMA-4 (CSS inyectado).** `#000295;background:url(//evil)`, `#000}</style><script>alert(1)</script>`, `url(javascript:alert(1))`, `expression(alert(1))` ⇒ 422 `THEME_INVALID` y 0 escrituras; el `CHECK` de la BD rechaza el mismo valor si se inserta por SQL directo (test PG: `INSERT` con `'#000;'` ⇒ error de constraint). El HTML emitido con un tema válido **no** contiene `<style` ni `</script`. *Unit + PG + estructural.*
5. **AC-TEMA-5 (contraste: pares y bordes).** `CONTRAST_TEXT_PAIRS` expone los 14 pares de texto de §8.2 (con `action-text/bg` y `action-text/surface`) con umbral **4.5**; `CONTRAST_UI_PAIRS` expone los 2 pares UI no-texto (`action/bg`, `action/surface`) con umbral **3.0**; `evaluateContrast` evalúa ambos grupos y devuelve 14 resultados de texto + 2 UI. Con fixtures calibrados: un par de texto que mide `4.50` **pasa** y uno que mide `4.49` **falla** (umbral 4.5); `3.00` pasa y `2.99` falla en UI no-texto; el umbral 3.0 no habilita ningún par de texto. El redondeo es a 2 decimales y el pass es `ratio2 ≥ umbral`. Si `deriveActionText` devuelve `null`, fallan ambos pares `action-text/*`. *Unit.*
6. **AC-TEMA-6 (contraste bloquea guardar).** Publicar con `text:#767c78` (ratio 4.49 vs `bg`) ⇒ 422 `THEME_CONTRAST_FAILED`, `fields` contiene `"text/bg"`, la versión vigente **no cambia**, 0 filas nuevas, 0 audit. Un tema que falla 3 pares devuelve los 3 en `fields` (nunca solo el primero). *PG.*
7. **AC-TEMA-7 (default con dos tokens y barrido diferido).** Con umbral de texto 4.5, `evaluateContrast(THEME_DEFAULTS)` con `deriveActionText` = `#2782f1` devuelve **14/14 pass** en texto y **2/2 pass** en UI no-texto; ratios medidos de los 14 pares de texto: `19.15 / 17.03 / 8.21 / 7.30 / 5.17 / 14.56 / 5.06 / 4.50 / 9.96 / 8.86 / 11.47 / 10.20 / 6.92 / 6.16` (±0.01), y UI `action/bg` 3.71 / `action/surface` 3.30. `deriveActionText(THEME_DEFAULTS) === "#2782f1"`; `action` sigue `#2563EB`. **T5:** el barrido de consumidores `text-action → text-action-text` (55 archivos) y los compuestos tintados quedan en `tasks.md` Grupo D para una sesión aparte post-integración; no bloquean el cierre de este apply y se reportan como diferidos. *Unit + PG (backend) + estructural (tokens nuevos).*
8. **AC-TEMA-8 (fuente de lista cerrada y auto-alojada).** `fontKey` fuera de `{sora,inter,manrope}` (incluye `"Sora"`, `"roboto"`, `"inter, serif"`, `"var(--x)"`) ⇒ 422 `THEME_INVALID`. Payload con `fontUrl`/`fontCss`/`css`/`html` ⇒ 422 sin escritura. Test de contrato: `FONT_KEYS` (Zod) = CHECK de la migración (parseado del `.sql`) = variables `--font-*` importadas en `layout.tsx`; las 3 fuentes son `next/font/local` desde `src/app/fonts/*.woff2` con licencia OFL en `src/app/fonts/**`, rango `"400 700"`, `display: "swap"`; `sora.preload === true` y `inter`/`manrope` `preload: false`; sin `next/font/google` ni URL a Google en runtime. *Unit + estructural.*
9. **AC-TEMA-9 (emisión con tema custom).** `themeToCssVars` devuelve exactamente `--color-{brand,bg,surface,text,muted,action,success,warning,danger}` = los hex guardados, `--color-action-text` = `deriveActionText(colors)` y `--font-site: var(--font-<clave>)`; `buildThemeStyle(snapshot activo)` devuelve ese mapa (11 props). `layout.tsx` aplica el mapa como `style` del `<html>` y **no** usa `<style>`, `dangerouslySetInnerHTML` ni `<link>` a fuentes. *Unit + estructural.*
10. **AC-TEMA-10 (default sin estilo).** `buildThemeStyle(null)` y `buildThemeStyle({...isActive:false})` ⇒ `undefined`; con snapshot default el `<html>` se renderiza **sin** atributo `style` (HTML byte-equivalente al actual para ese elemento). Test estructural: el layout pasa el resultado directo a `style` (sin fallback a string vacío/`"undefined"`). *Unit + manual (HTML emitido).*
11. **AC-TEMA-11 (theme-color).** `generateViewport()` devuelve `themeColor` = `colors.bg` del tema activo; con default = `#0B0F19`. `src/app/layout.tsx` **no** exporta `viewport` (ambos no pueden convivir) y **no** contiene el literal `#0B0F19`. *Estructural + manual (meta tag).*
12. **AC-TEMA-12 (publicar).** Con `expectedVersion=1`: la fila pasa a v2 con los valores nuevos, `is_active=true`, `updated_by`; se inserta **una** fila de historial v2 `change_kind='publish'`; `audit_log` recibe `site_theme.publish` con `entity_type='site_theme'`, `entity_id='true'`, `before={colors,fontKey,version:1,isActive}` y `after={…,version:2}`, **sin** CSS/HTML/body crudo. Si el audit falla, la TX revierte y no queda ni versión ni cambio. *PG.*
13. **AC-TEMA-13 (expectedVersion inválido ⇒ 409).** Con vigente v2, publicar con `expectedVersion=1` o `expectedVersion=0` ⇒ `THEME_CONFLICT` (`ERROR_HTTP_STATUS` 409), **0** escrituras, **0** audit, versión vigente sigue en 2; `readSiteThemeAction` sigue devolviendo v2 (la UI refetchea). Sin fila, `expectedVersion=1` ⇒ 409 (no se inserta v2 salteando v1). *PG.*
14. **AC-TEMA-14 (primera publicación).** Sin fila, publicar con `expectedVersion=0` inserta v1; repetir con `expectedVersion=0` o `expectedVersion=1` ⇒ 409. `site_theme.version` nunca es 0 ni salta números. *PG.*
15. **AC-TEMA-15 (concurrencia).** 8 `publishSiteThemeAction` en paralelo con el mismo `expectedVersion` ⇒ **exactamente 1** `ok` (v+1), **7** terminan en 409, `SELECT count(*) FROM site_theme` = 1, el historial tiene **1** fila nueva, `audit_log` tiene **1** evento `site_theme.publish`. Repetir con 8 restores del mismo `expectedVersion` ⇒ mismo resultado. *PG (concurrencia real).*
16. **AC-TEMA-16 (restore).** Restaurar la versión 1 cuando la vigente es 3 ⇒ vigente = v4 con los valores **de v1** (no los actuales), historial v4 `change_kind='restore'`, `restored_from_version=1`; las filas 1–3 quedan intactas (hash de contenido idéntico). Versión inexistente (99) ⇒ `THEME_VERSION_NOT_FOUND` 404 sin escritura. Restaurar la versión vigente crea una versión nueva idéntica (permitido, sin caso especial). *PG.*
17. **AC-TEMA-17 (reset).** Reset ⇒ fila con los 9 defaults + `sora`, `is_active=false`, `version+1`, historial `change_kind='reset'` con los defaults; `buildThemeStyle` ⇒ `undefined` (la emisión vuelve a "sin style"); el historial previo se conserva. Reset estando ya en default y con `expectedVersion` correcto ⇒ **no-op 200** (`noop: true`): sin bump y sin fila de historial; el audit del intento (`site_theme.reset`, `before=after`) queda registrado (el orquestador audita la action), y la UI deshabilita el botón en `source=default`. Reset con `expectedVersion` viejo ⇒ 409. *PG.*
18. **AC-TEMA-18 (historial inmutable).** Como rol de app, `UPDATE site_theme_versions` y `DELETE FROM site_theme_versions` fallan (trigger `forbid_mutation()` y/o `insufficient_privilege`); `SELECT/INSERT` funcionan; `site_theme` acepta `UPDATE` y **no** `DELETE`. `ALLOWLIST_DELETE` de `pg-grants.test.mjs` sin cambios y el test verde. *PG + `test:pg-grants`.*
19. **AC-TEMA-19 (migración).** `NNNN_site_theme.sql` (siguiente libre al mergear; `main` hoy llega a `0023`; R5) tiene `-- migrate:up`/`-- migrate:down`; `dbmate up` sobre BD limpia crea las 2 tablas + CHECKs + trigger + grants, y `dbmate down` las elimina sin residuos; correr `up` dos veces sobre el mismo esquema no falla por idempotencia del historial de dbmate. `schema.sql` regenerado contiene `site_theme`, `site_theme_versions`, el trigger y los CHECK (assert textual de los nombres). `tests/theme/schema.test.ts` **calcula** dinámicamente el número de la última migración (no asume `0024` ni otro fijo) y valida que la migración de tema es la siguiente libre. `npm run test:migrations` verde. *PG gated + estructural.*
20. **AC-TEMA-20 (caché + invalidación).** El lector importa `SITE_THEME_TAG` y lo pasa en `tags` de `unstable_cache`; las 3 actions mutantes llaman `revalidateTag(SITE_THEME_TAG, { expire: 0 })` **después** del `ok` (test estructural sobre el source: constante única + llamada presente + no dentro del `mutate`). El tag es literal `"site:theme"` en un solo archivo. En `next build && next start`, publicar y pedir `/` (y una ruta estática) devuelve el tema nuevo; `_not-found` se documenta como excepción cosmética. *Estructural + manual en `verify` (el cache de Next no corre en `node --test`).*
21. **AC-TEMA-21 (modo degradado).** Con un reader que rechaza, `getActiveThemeSafe()` devuelve `null` (⇒ tema default), **no** lanza, y emite **un** log `site_theme.read.failed` con `correlationId` y sin valores del tema; el fallo **no** queda cacheado (segunda llamada vuelve a intentar). *Unit con inyección del reader.*
22. **AC-TEMA-22 (authz 401/403).** Las 5 actions están en `AUTHZ_MATRIX` y el test estructural sigue verde (sin huérfanas). Sin sesión ⇒ 401 `UNAUTHENTICATED` y 0 escrituras/audit; sesión `customer` o `reseller` ⇒ 403 `FORBIDDEN` y 0 escrituras; `/admin/tema` sin sesión redirige a `/login` y con rol no-admin a `/`. Ninguna decisión de authz en cliente. *PG + estructural.*
23. **AC-TEMA-23 (rate limit).** La 31.ª mutación de tema dentro de 60 s ⇒ 429 `RATE_LIMITED` con `retryAfterSec` (>0) y 0 escrituras (reusa `ADMIN_MUTATION_LIMIT`/`checkRateLimit`). *Unit con `clock` inyectable (patrón `admin-mutation.ts:88-101`).*
24. **AC-TEMA-24 (allowlist / anti mass-assignment).** Payload con `isActive`, `version`, `updatedBy`, `innerHTML`, `css` ⇒ 422 (`VALIDATION_FAILED` del `strictObject` o `THEME_INVALID` del precheck) y 0 escrituras; el servidor **ignora** cualquier intento de fijar versión o estado activo (los pone la mutación). *PG.*
25. **AC-TEMA-25 (correos aislados).** Ningún archivo de `emails/**` importa `src/lib/theme/**` ni `src/app/globals.css`; `emails/lib/email-brand.ts` conserva sus 7 valores literales (assert exacto); publicar un tema **no** cambia la salida del renderer de correo (snapshot del HTML/texto de muestra antes/después, igual byte a byte). *Estructural + unit.*
26. **AC-TEMA-26 (sin aplicación client-side).** `grep -R "documentElement.style\|document.body.style\|setProperty('--color" src/` en el feature ⇒ **0** resultados; la única vía de aplicación es el `style` SSR del root layout; el preview scopea sus variables al contenedor del panel. *Estructural.*
27. **AC-TEMA-27 (admin UI).** La vista muestra el tema vigente o "tema por defecto"; 9 controles con `<label>` asociado; preview acotada en cliente que cubre los 14 pares de texto + 2 UI no-texto (decisión T2); tabla de ratios con pass/fail en vivo; **Publicar `disabled`** si hay error; en 409 refetchea y muestra el conflicto sin sobrescribir; historial de hasta 50 con Restaurar (confirmación) y Reset con confirmación; errores con `aria-describedby` + `role="alert"`; el resultado de una acción se anuncia por `aria-live`; flujo completable solo con teclado. *Manual (verify) + estructural (assert de `disabled`, `aria-*`, labels).*
28. **AC-TEMA-28 (calidad y no regresión).** `npm run build` (typecheck) y `npm run lint` verdes; `npm run test:theme`, `npm run test:admin-suite` y `npm run sdd:arch` verdes; **cero `any`** y **cero `as` de tipo** (se admite `as const`) en `src/lib/theme/**` y en el feature (el paso al `style` usa la augmentación de módulo, no un cast); ningún assert existente relajado; los tests de `checkout`/`entrega`/`admin`/`storefront` siguen verdes sin cambios de comportamiento. *CI local.*

### Cambios a asserts existentes — integración INT-14 (2026-12-15)

Al integrar `feat/tema-sitio` junto a `feat/pagos-config-admin` (`0029_payment_config_admin.sql` posterior a `0028_site_theme.sql`), se ajustan dos asserts de `tests/theme/schema.test.ts` que asumían que `0028` era la última migración del repo:

- **A1** deja de exigir que `0028_site_theme.sql` sea la última de `db/migrations`; exige que exista una única migración `*_site_theme.sql`, que los números no se repitan y que el número de tema no cambie. Las migraciones posteriores de otras features (p. ej. `0029`) son válidas.
- **A3** ejecuta los `dbmate down` necesarios para revertir las migraciones posteriores a `0028` (hoy `0029`) y luego el de `0028`, y verifica que el `down` de tema elimina `site_theme` y `site_theme_versions`. No se relaja el contrato del `down` de `0028`: se lo ejercita tras revertir lo que quedó encima.

## 15. Enmiendas a specs sellados

> Las enmiendas se aplican en sus propios ciclos; esta spec solo las lista con evidencia. Editar el cuerpo de una spec sellada invalida su sello; re-sella **solo el dev**.

| Spec (sello vigente) | Qué cambia | Sección / AC afectado | Tipo |
|---|---|---|---|
| `specs/_done/foundation-scaffold` (`4e55c944194a`) | Los 9 hex dejan de ser "los tokens" y pasan a ser **los defaults de un tema editable**; "tipografía Sora" pasa a "**Sora es el default de una lista cerrada de 3**"; se agrega `--font-site`/`generateViewport`. Los **valores por defecto no cambian** (AC 6 y 7 siguen siendo verdad para el default). | AC 6 (`:136`), AC 7 (`:137`), Paths (`:161-162`) | **Vinculante** |
| `specs/admin` (`0ea0ae23d68c`) | Nueva superficie `/admin/tema` + ítem de nav + 5 actions en la matriz authz y en el régimen de auditoría; el tema se suma a "mutaciones privilegiadas de admin" (AC-SEC-9/matriz). | Paths admin (`:22-29`), AC-SEC-9 (`:55b`), §4 MUST SEC | **Vinculante** |
| `specs/_done/auth-pages` | Aclaración **no vinculante**: "tokens/Sora existentes" se lee como "los defaults del tema"; su propio diff sigue **sin** tocar `layout.tsx`/`globals.css`. | `:100`, `:132`, `:145` | Aclaración |
| `specs/_done/shop-home` | Ídem: "Foundation dejó tokens/Sora" = defaults; su diff no cambia. | `:11`, `:61`, `:72` | Aclaración |
| `specs/_done/product-detail` | **Sin enmienda**: solo prohíbe tocar `layout/globals` en **su** diff; el contrato de nombres de token no cambia. | `:68`, `:96` | — |
| `specs/_done/cart-view` | **Sin enmienda**: solo prohíbe editar `globals.css` en su diff (la utilidad `lg:grid-cols-[1fr_380px]` sigue presente). | `:87`, `:119`, `:222` | — |
| `specs/_done/category-listing` | **Sin enmienda**: prohíbe modificar `layout/globals` en su diff. | `:33` | — |
| `specs/plantillas-correo` (ya en `main`, migración `0023_email_templates.sql`) | **Sin enmienda propia de tema**: la paleta de correo es **fija y separada** (`emails/lib/email-brand.ts`); su migración ya ocupa `0023`, por lo que el tema usa `NNNN_site_theme.sql` (siguiente libre al mergear, R5). | — | — |

## 16. Deuda explícita y pedido incompleto

### Decisiones del dev 2026-12-14 que resuelven las preguntas abiertas

- **T1 → `Q-TEMA-CONTRAST-01` resuelto (opción B):** dos tokens de acción, `action` (relleno, default `#2563EB`) y `action-text` derivado de solo lectura (default `#2782f1`); 14 pares de texto ≥4.5 + 2 pares UI no-texto ≥3.0. El default cumple 14/14 + 2/2; el badge compuesto y el sweep quedan diferidos por T5.
- **T2 → `Q-TEMA-PREVIEW-01` resuelto:** preview acotada en cliente en `/admin/tema`, sin renderizar el sitio real ni volver dinámico el layout raíz.
- **T3 → `Q-TEMA-FONTS-01` resuelto:** `next/font/local` con Inter/Manrope/Sora auto-alojadas y OFL en `src/app/fonts/**`; `preload: true` solo Sora (default), `false` alternativas; sin Google Fonts en runtime.
- **T4 → `Q-TEMA-CSP-01` diferido:** sin CSP ni headers globales en este ciclo; queda para el ciclo Hardening.
- **T5 → `Q-TEMA-SCOPE-01` diferido:** sweep `text-action → text-action-text` (55 archivos) y compuestos tintados + test centinela se ejecutan en sesión aparte post-integración (Grupo D de `tasks.md`); el código nuevo usa `text-action-text`.

### Deuda (costo · dueño · trigger)
| # | Ítem | Costo | Dueño | Trigger de retomada |
|---|---|---|---|---|
| 1 | ~~Bloqueo R7 de contraste~~ (resuelto por T1: `action` + `action-text` derivado; default 14/14 texto + 2/2 UI) | — | — | Cerrado vía enmienda T1 2026-12-14 |
| 1b | Sweep `text-action → text-action-text` (55 archivos/102 ocurrencias), 6 compuestos tintados y `tests/theme/adoption.test.ts` diferidos por T5 | Consumidores actuales siguen con `text-action` (no conformes AA como texto sobre `bg`/`surface`) hasta la sesión aparte | dev / frontend | Sesión de integración post-merge sobre `main`; ver `tasks.md` Grupo D |
| 2 | `src/app/layout.tsx` y `src/app/globals.css` **no** son señales de `.cursor/sdd.paths.json` | Un cambio futuro que solo toque esos 2 archivos no exige spec | apply (este ciclo) | Se agregan en el PR de apply, junto al diff que lo justifica |
| 3 | Sin E2E/render test (runner `--experimental-strip-types`, sin JSX) | La emisión SSR/preview se valida manual; una regresión de atributo no la ve la suite | dev / tooling | Cuando exista runner de render (Playwright/RTL) o al 2.º incidente de emisión |
| 4 | FOUT de las fuentes alternativas (`display: swap`, `preload: false`) | Parpadeo de tipografía en la 1.ª carga de `inter`/`manrope` | dev | Queja de CLS/percepción o medición de CWV |
| 5 | Invalidación de caché multi-réplica no verificada | Con >1 instancia, otra réplica sirve el tema viejo hasta su propio publish/restart | ops | Réplicas > 1 en Dokploy (hoy no figura en `topology.md`) |
| 6 | Mutation testing no cubre `src/lib/theme/**` | Un mutante en la comparación de umbral/hex podría sobrevivir | dev | Si el módulo se sube a nivel 3 o al agregar `stryker.theme.config.json` |
| 7 | `themeColor` dinámico no medido en streaming; `_not-found` prerenderizado queda con el `themeColor` del build | Meta theme-color desactualizado en rutas estáticas (cosmético) | dev | Medición de CLS o cambio de estrategia de render |
| 8 | Una CSP futura bloquearía el `style` inline del `<html>` sin `'unsafe-inline'`/hash (T4: CSP diferida al ciclo Hardening; no se agregan headers globales en este apply) | El tema dejaría de aplicarse en silencio al endurecer headers | dev | Ciclo Hardening (`proxy.ts`/`next.config.ts`) |

## 17. Riesgos y rollback

**Riesgos vivos.** (1) **Blast radius global:** un valor válido pero estéticamente malo afecta 618 archivos de UI — mitigado por preview + guarda; no hay gate visual (§16.3). (2) **Deriva de identidad:** el guard es de contraste, no de marca; un tema legible pero ajeno a PlayNex es posible — mitigado por auditoría, historial y reset. (3) **Caché:** una invalidación perdida deja el tema viejo hasta el próximo publish (una réplica, si hay más de una). (4) **Migración** = paso de deploy aparte; si falla, el deploy falla y la versión anterior sigue sirviendo (no está acoplada al boot).

**Rollback.**
- **Código:** revert del PR. La emisión está detrás de "sin fila = comportamiento actual", así que el estado de la BD **no** rompe el código viejo (el layout previo ignora la tabla).
- **Esquema:** `dbmate down` de `NNNN_site_theme.sql` borra las 2 tablas; es la única parte destructiva y **solo** sobre el tema (no hay cascade a datos de negocio).
- **Operativo (sin deploy):** "Volver al tema por defecto" (`reset`) ⇒ `is_active=false` ⇒ HTML idéntico al original. Es el rollback de negocio y no borra historial.

**Plan escalonado sugerido para el apply (cada paso verificable y reversible en un commit):**
1. Migración + grants + `schema.sql` + tests de esquema.
2. `src/lib/theme/**` puro (tokens/defaults/hex/contraste/emisión) + tests unitarios.
3. Emisión: `globals.css` (`--font-site`, `@theme inline`) + `layout.tsx` (style + `generateViewport`) — **con "sin fila = actual"**, verificado por build y HTML emitido antes de seguir.
4. Lector cacheado + modo degradado + tag.
5. Admin: `data/` + `application/` + 5 actions + matriz authz + tests PG (incluida concurrencia).
6. UI `/admin/tema` + nav + verificación manual (AA/teclado/preview).
7. Enmiendas y señales del gate en sus ciclos/PR.

## 18. Aprobación

La línea de aprobación la agrega el gate (`node .cursor/scripts/sdd/sdd-gate.mjs approve specs/tema-sitio`) al cerrar esta sesión, con la autorización escrita del **dev** en el pedido. Cualquier edición posterior del cuerpo invalida el hash.

```text
Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314
```

📚 Referencias cargadas: [`specs/tema-sitio/explore.md`, `.cursor/rules/constitution.mdc`, `constitution-codigo.mdc`, `constitution-fases.mdc`, `sdd-workflow.mdc`, `project.mdc`, `.cursor/skills/database/SKILL.md` + `database/schema/notes.md` + `database/runtime/topology.md`, `error-contract/SKILL.md`, `nextjs-reference/references/cache-render.md` + `versiones-seguridad.md`, `frontend-reference/references/accessibility.md` + `design-language.md`, `specs/admin/spec.md`, `specs/_done/foundation-scaffold/spec.md`, `specs/plantillas-correo/spec.md` (worktree externo)]

Aprobado por dev: 2026-12-15 sha256:71a819d1252e
