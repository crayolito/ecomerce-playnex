# Explore: catalog-energy-pass

> Fase Catálogo (Parte B) primero; Parte A energía/mobile después. Sin API real. Evolucionar `category-listing`, no duplicar.

## Memoria previa consultada

- #1681 category-listing archived verify PASS → listing ya cerrado SDD en `/categorias/[slug]`; puente **slug→label→productos**; opt-out Vitest; musica/entretenimiento vacías = empty Must. Implica: este ciclo **migra** esa feature (rutas + filtros), no la reescribe desde cero.
- #1674 Verify category-listing PASS → AC 1–16 OK; 8 static paths; smoke `filterAndSortProducts`; fixtures densificados parcialmente (gift-cards 3 con ambos stocks). Implica: baseline funcional estable; cambiar SortKey/filtros es **rewrite de lib**, no tweak.
- #1666 ProductCard link solo con mock PDP → `canNavigate = !soldOut && getProductById(id)`; hoy solo ids con PDP linkean. Implica: densificar a 24–30 productos **no** habilita links PDP solos; riesgo de cards sin navegación (esperado salvo extender `data/product-detail`).
- #1695 Pulido visual extendido → elevate/targets ya tocó category-listing, cart empty, auth CTAs, support modal, account, PDP variants. Implica: Parte A no parte de cero en elevate; falta **atmósfera** (gradientes Hero-like) y mobile treatment más profundo en superficies listadas.
- #1694 AccountLayout + Resumen UI mock → `/cuenta` = Resumen + shell; subpáginas inexistentes. Implica: Parte A cuenta = **solo** Resumen + AccountLayout (alineado al brief).
- #1657 / #1664 / #1689 shop-home / product-detail / auth-pages PASS → patrón UI mock + verify = `npm run build` + asserts; opt-out Vitest recurrente.
- (bugfix) sin resultados para filtros/catálogo específicos.
- #1696 session_summary pulido → confirmación página-a-página sobrescrita; `/cuenta/*` faltantes = deuda no inventar.

## Qué existe hoy (evidencia repo)

### Category listing (Parte B — base a evolucionar)

| Pieza | Ubicación | Estado |
|---|---|---|
| Ruta | `src/app/(shop)/categorias/[slug]/page.tsx` | Única ruta listing; `generateStaticParams` desde `shopHomeMocks.categories`; Suspense + chrome Header/Footer |
| Client | `CategoryListingClient` | Cabecera label+description; filtros desktop sticky `lg:w-60`; sin breadcrumb; sin contador en header (contador vive **dentro** de filtros) |
| Filtros | `CategoryFilters` + `filterAndSortProducts` | **Hoy:** query nombre + stock `todos\|en-stock\|agotado` + sort `precio\|nombre`. Sticky `lg:sticky`. **No** hay: checklist categoría, rango precio, platform, relevancia / precio desc / más vendidos, bottom sheet |
| Grid | `CategoryProductGrid` | 2 cols → `xl:grid-cols-3`; reusa `ProductCard` shop-home |
| Empty | `CategoryEmptyState` | `reason: category \| filters`; copy distinto al brief ("Ningún producto coincide…"); **sin** CTA "Limpiar filtros" |
| Resolve | `getCategoryBySlug` / `getProductsForCategory` | Puente: slug = `HeaderCategory.id`; productos por `product.category === category.label` |
| `/catalogo` / `/categoria/[slug]` | — | **No existen** |
| Redirect `/categorias/*` | — | **No existe** |
| Paginación / Cargar más | — | **No existe** (muestra todos los filtrados) |
| Breadcrumb | — | **No existe** en listing |

### Product type + fixtures

- `data/shop-home.types.ts` → `Product`: `id, name, description, category, categoryIcon, image*, badge, price, stock`. **Sin** `platform`. Badge ya incluye `"mas-vendido"` (etiqueta visual, no métrica de ventas).
- `Price`: `amountCents` + `kind` + `currency` USD|VES — filtro por rango debe usar `amountCents` (nunca float).
- `data/shop-home.ts`: **12 productos** (`prod-gift` … `prod-soft-office`). Categorías: 8 con `href: "/categorias/{id}"`. Footer "Catálogo" → `href: "#"`.
- Fuente única confirmada: Home, listing, chrome de PDP/cart/soporte/pedido consumen `shopHomeMocks`.

### Nav → `/categorias`

- `CategoriesPanel` / `CategoriesMobileList` usan `category.href` del fixture (no hardcodean path).
- Actualizar hrefs en `data/shop-home.ts` a `/categoria/{slug}` + redirect legacy cubre nav sin tocar paneles (mismo patrón category-listing archivado).

### ProductCard

- `src/features/shop-home/components/product-card.tsx`: elevate-interactive; Link PDP condicional; consumidores: `ProductsSection` (Home) + `CategoryProductGrid`.
- Extender `Product` con `platform` **obliga** densificar fixtures Home también (misma fuente) — cards Home no muestran platform hoy (campo nuevo puede quedar solo para filtros).

### Atmósfera Home (referencia Parte A / visual)

- `HeroCarousel`: fondo `radial-gradient` brand/action + fade inferior a `bg`; slides elevate; safe motion `prefers-reduced-motion`.
- Tokens: `--elevation-*` / `.elevate-interactive` / `shadow-elevate-*` / `pns-panel-in` en `globals.css`.
- Auth: `AuthLayout` + `MarketingPanel` (atmósfera marketing ya); forms con safe-area y scroll teclado.
- Account: drawer mobile overlay (`role="dialog"`) — patrón cercano a bottom sheet (drawer lateral, no sheet inferior).
- Support: `chat-coming-soon-modal` dialog con animación panel.
- **No** hay componente bottom-sheet reutilizable; Part B mobile "Filtros → bottom sheet" = pieza nueva o adaptación del patrón dialog/drawer existente.

### Parte A — superficies objetivo

| Superficie | Feature / ruta | Elevate hoy | Atmósfera Hero-like | En scope brief |
|---|---|---|---|---|
| Producto | `product-detail` / `/productos/[id]` | Parcial (tile, purchase-box, variants) | No | Sí |
| Carrito | `cart-view` / `/carrito` | Parcial (items, summary, empty) | No | Sí |
| Login/Registro | `auth-pages` | CTAs + layout | MarketingPanel sí | Sí |
| Cuenta Resumen+shell | `account` / `/cuenta` | Cards/sidebar | No | Sí (solo Resumen+AccountLayout) |
| Soporte | `support` / `/soporte` | Cards + modal | No | Sí |
| Home | shop-home | Hero atmósfera | Sí | **NO** |
| Admin / subpáginas cuenta | — | — | — | **NO** |

## Patrón / arquitectura detectada

- **Next.js App Router 16.4.6** (Active LTS según `versiones-seguridad.md`; verificación skill fechada 2026-09-22 — patch mensual a vigilar).
- **Runtime:** self-hosted asumido (`project.mdc` / Dokploy); `next.config.ts` **sin** `output: 'standalone'` explícito; `cacheComponents: true` → páginas dinámicas con Suspense (precedente categorías/PDP/carrito).
- Feature folders bajo `src/features/*` + pages thin en `src/app/(shop|auth|cuenta)/*` + mocks tipados en `/data`.
- Listing = Server page resuelve categoría/productos → Client filtra/ordena en memoria.
- UI prototipo: **sin Vitest runner** en package scripts; verify histórico = build + asserts + smoke Node de libs. Deuda opt-out explícita en features previas.
- Framework Angular/Nest: **no**. Skills: nextjs-reference + frontend-reference (UI).

## Blast radius (codegraph)

### `CategoryListingClient` / `filterAndSortProducts`

```
Impact CategoryListingClient → page categorias/[slug]
Impact filterAndSortProducts → CategoryListingClient → page categorias/[slug]
```

Rewrite de filtros/sort/paginación queda **acotado a feature category-listing** + nuevas pages/redirect. Callers externos de la lib: solo el client.

### `Product` / `shopHomeMocks` / `HeaderCategory`

```
Impact shopHomeMocks → page Home, productos/[id], carrito, soporte, categorias/[slug], pedido/[id]
Impact HeaderCategory → resolve-category-products, CategoryListingClient, StoreHeader, CategoriesPanel/MobileList, data/shop-home
Impact ProductCard → ProductsSection → Home; CategoryProductGrid → listing
```

- Extender `Product.platform` + densificar 24–30: **rompe typecheck** hasta actualizar todos los objetos en `shopHomeMocks.products` (y cualquier construct literal).
- Cambiar `HeaderCategory.href` `/categorias` → `/categoria`: afecta nav en **todas** las pages que montan `StoreHeader` (Home, PDP, cart, support, listing, pedido).
- ProductCard shape: si no se renderiza `platform`, blast UI Home = bajo; blast type = medio.

### Rutas nuevas / redirect

- Nuevos: `src/app/(shop)/catalogo/page.tsx`, `src/app/(shop)/categoria/[slug]/page.tsx`, redirect `categorias/*` → `categoria/*`.
- Deprecar o vaciar `categorias/[slug]` tras redirect (Next `redirect` / `next.config` redirects — decidir en spec; explore no propone).

### Parte A

- Touch visual en features ya elevate-parciales; blast = presentación, no contratos de datos (salvo no tocar copy/contratos de forms auth).
- Auth forms = superficie sensible UI (constitución Frontend) pero **sin** sesión/cookies/DAL (prototipo `preventDefault`).

## Propiedades del cambio

| Propiedad | Respuesta |
|---|---|
| **Reversible** | Sí — revert de PR; sin migraciones/BD. Redirect URLs + href fixtures se revierten juntos. → no fuerza MEDIO por irreversibilidad. |
| **Quién consume** | Nadie externo al repo (partner/app móvil). Consumidores = rutas Next + fixtures internos. → no ALTO por contrato externo. **Sí** hay cambio de path público interno (`/categorias`→`/categoria`) = contrato de URL de la tienda (tests de paridad redirect + hrefs). |
| **Cuándo corre** | Solo on-demand (request/navegación usuario). Sin cron/cola/listener. → no aplica jobs/topology. |
| **Qué volumen** | Hoy **12** productos mock; target **24–30**. En 12 meses (prod real): desconocido / N/A (sin API). Fixture de volumen = los 24–30 del densificado. |
| **Dinero / auth / datos sensibles** | **Precios** filtrados/ordenados en cliente (display mock, no cobro). **Auth pages** solo tratamiento visual (sin runtime auth). **Cuenta** muestra saldo mock en layout. No toca pagos/webhooks/sesión real. → no ALTO automático; auth UI dispara frontend-reference a11y/security baseline. |
| **Infra** | Rutas App Router + posible `redirects` en config; **sin** migraciones/esquema/deploy/nixpacks. → no dispara database skill. |

## Flujos conectados (tabla obligatoria)

| Flujo conectado | ¿El cambio lo TOCA? | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| `CategoryListingClient` + filtros/sort/empty/grid | **sí** — rewrite filtros (precio/platform/categoría/orden), breadcrumb, header contador, sticky 25/75, mobile sheet, cargar más 12, empty copy+limpiar | no (solo smoke Node histórico en verify archivado) | sin tests / **nivel 2** (lógica filtros+paginación) |
| `filterAndSortProducts` (+ modelo `ProductListFilters`/`SortKey`) | **sí** — firma y semántica cambian (deja stock/query-centric; entra price/platform/sort keys nuevos) | no suite; smoke ad-hoc previo | sin tests / **nivel 2** |
| `getCategoryBySlug` / `getProductsForCategory` | **sí** en `/categoria/[slug]`; `/catalogo` necesita variante "todos" (misma fuente products) | no | sin tests / happy path mínimo resolve |
| Rutas `/catalogo` + `/categoria/[slug]` + redirect `/categorias/*` | **sí** — rutas nuevas; contrato URL | no | sin tests / happy path build+static params |
| Nav `HeaderCategory.href` / CategoriesPanel|MobileList | **sí** — consumen href fixture (`/categorias`→`/categoria`) | no | sin tests / happy path hrefs |
| `Product` + `shopHomeMocks.products` densificado + `platform` | **sí** — tipo + 24–30 fixtures | no | sin tests / happy path type+conteo |
| `ProductCard` / `CategoryProductGrid` / Home `ProductsSection` | **sí** type/fixtures; UI card reuso sin rediseño pedido; Home grid crece con densificado | no | sin tests / happy path render |
| PDP `product-detail` (Parte A) | **sí** atmósfera/elevate/mobile; **no** contrato variantes/precio | no (opt-out previo) | sin tests / happy path visual (no crítico dinero runtime) |
| Cart `cart-view` (Parte A) | **sí** visual | no | sin tests / happy path visual |
| Auth login/register (Parte A) | **sí** visual/mobile; frontera sigue preventDefault | no | sin tests / happy path visual; **no** camino crítico auth runtime |
| Account Resumen + `AccountLayout` (Parte A) | **sí** visual/shell | no | sin tests / happy path visual |
| Support `/soporte` (Parte A) | **sí** visual | no | sin tests / happy path visual |
| Home `HeroCarousel` / shop-home page | **no** (explicitamente fuera Parte A); **sí** colateral fixtures densificados en ProductsSection | no | N/A visual / densificado = happy path Home sigue build |
| Admin | **no** | — | — |
| Subpáginas `/cuenta/*` inexistentes | **no** (no inventar) | — | — |
| API/pagos/webhooks | **no** | — | — |

### Candidatos #1 a romperse en silencio

1. **Lib de filtros/sort** sin tests nivel 2 tras rewrite (precio min/max, platform allowlist, “Más vendidos” sin métrica numérica hoy).
2. **Hrefs nav** si redirect existe pero fixtures siguen en `/categorias` (o al revés).
3. **`platform` obligatorio en tipo** sin actualizar los 12→N productos → build rojo.
4. **ProductCard links**: densificar ids sin PDP → muchas cards no clickeables (comportamiento actual; documentar en spec si se acepta).

### Segundo eje (flujos críticos)

Ningún flujo tocado es camino crítico runtime (dinero cobrado / auth real / webhooks / fulfillment). Señales:

| Señal | ¿Presente? | Cobertura |
|---|---|---|
| Concurrencia | no (estado React local) | N/A |
| Cruza un contrato | **URL pública** `/categorias`→`/categoria` + shape `Product` | sin test de paridad hoy → **deuda de dimensión** si se declara contrato de path |
| Depende del tiempo | no | N/A |
| Muta invariante dinero/estado | no (solo ordena `amountCents` en memoria) | N/A |

## Huecos de testing (deuda visible)

- Filtros/orden/empty/paginación listing: requerido **nivel 2**; actual **sin tests** (opt-out prototipo heredado de category-listing). Spec debe: renovar opt-out **o** cerrar con Vitest/smoke estructurado.
- Redirect + hrefs: sin test de paridad.
- Parte A visual: gate lenguaje visual verify (frontend); sin suite automatizada de UI.
- No hay `npm test` / Vitest en scripts del package hoy.

## Tamaño vs riesgo

| Eje | Valor | Justificación |
|---|---|---|
| **Tamaño** | **Grande** | Varias rutas, rewrite filtros, tipo+fixtures compartidos, nav hrefs, + Parte A en 5 superficies. |
| **Complejidad de dominio** | **Media** | Filtros client-side + allowlist platform + paginación; sin API/BD; puente categoría ya conocido. |
| **Riesgo** | **MEDIO** | Reversible; sin consumidores externos ni dinero/auth runtime; pero (1) cambio de contrato URL interno, (2) rewrite de lógica de listado nivel 2 sin tests, (3) extensión de tipo compartido con blast en todas las pages chrome, (4) Parte A toca formularios auth (UI sensible). No ALTO: prototipo sin frontera de cobro/sesión. |

Justificación en una línea: **cambio URL + lógica de catálogo sin suite + tipo compartido = MEDIO; no es ALTO porque no hay API/pagos/auth real.**

- Refactor legacy escalonado: **parcial** — evolucionar listing existente (no big-bang greenfield). Propose puede saltarse por decisiones fijadas; si Parte A+B juntas, **tasks** ordenan el rollout (Catálogo → Energía).

## Hallazgos que spec debe cerrar (sin proponer solución acá)

- Semántica de orden **"Más vendidos"** sin campo `soldCount` (¿badge `mas-vendido`? ¿campo nuevo en fixture?).
- Semántica **"Relevancia"** (orden fixture / badge / id).
- Checklist categoría solo en `/catalogo` vs preselección en `/categoria/[slug]` (¿filtro categoría locked?).
- Stock filter actual: ¿se elimina o se mantiene fuera de brief?
- Buscador por nombre actual: ¿sale del panel?
- Opt-out Vitest: ¿se reacepta o se cierra nivel 2 en este ciclo?
- Densificado 24–30: ¿cuántos ganan PDP en `product-detail`? (afecta clickeabilidad ProductCard).

## Ruta SDD sugerida

- **Proceso:** tamaño grande → pipeline completo *por defecto*; con decisiones ya fijadas:
  - **Saltar `propose`** (dirección cerrada: migrar listing, rutas, paginación cargar más, cuenta=Resumen+shell, sin API).
  - **No saltar `spec`** (checkpoint obligatorio: filtros nuevos, contrato URL, platform allowlist, empty copy, scope Parte A).
  - **`design`:** recomendado **liviano** (modelo filtros + mapa rutas/redirect + bottom sheet a11y) — o embeber en spec si el padre elige ruta mediana acelerada.
  - **`tasks`:** **recomendado** (Parte B luego Parte A; evita mezclar densificado con polish).
  - Alternativa mediana pura: **ciclo 1 solo Parte B** (`explore`✓ → spec → apply → verify) y **ciclo 2 Parte A** — reduce blast por sesión.

## Runtime / skills

- Next **16.4.6**, App Router, `cacheComponents`, self-hosted asumido.
- Skills cargadas para el resto del pipeline: nextjs-reference (+ rol-por-archivo, deploy-runtime, versiones-seguridad), frontend-reference (design-language / css-responsive / accessibility / state-data al aplicar UI).

---

📚 Referencias cargadas: [constitution-codigo, herramientas-detalle, nextjs-reference/SKILL + rol-por-archivo + deploy-runtime + versiones-seguridad, frontend-reference/SKILL, codegraph impact/callers/explore, engram mem_search/get #1681 #1674 #1666 #1695 #1694 #1696]

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
