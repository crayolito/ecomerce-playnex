# Tasks — catalog-energy-pass (Fase 1 · Catálogo / Parte B)

> Spec: `specs/catalog-energy-pass/spec.md` (aprobada 2026-12-01 sha256:9c62f52f7a3e).  
> Design: **omitido** (decisión de padre; composición/rutas/filtros viven en la spec).  
> Explore: `specs/catalog-energy-pass/explore.md` (riesgo MEDIO; tamaño grande).  
> **Scope de este `tasks.md`:** solo **Must Fase 1 (Catálogo / Parte B)**. Parte A energía/mobile = **fuera** (ciclo posterior).  
> Harness: sin Vitest formal hoy → **smoke Node estructurado ejecutable** sobre `filterAndSortProducts` (Could Vitest = deuda OK).  
> Feature: evolucionar `src/features/category-listing/` — **no** crear listing paralelo.

Flujos EN SCOPE sin suite (explore → caracterización antes de tocar):

| Flujo | Nivel | Cómo se cubre en unidades |
|---|---|---|
| `filterAndSortProducts` (+ filtros/sort/empty) | **2** | U2: caracterización → rewrite → tests ejecutables |
| `CategoryListingClient` + filtros/UI/paginación | **2** (UI) / lógica en lib | U3–U4; lógica cubierta en U2 |
| Rutas `/catalogo` + `/categoria/[slug]` + redirect | **1** | U5 + U6 build |
| Nav `HeaderCategory.href` / CTA / footer Catálogo | **1** | U1 asserts fixture + CTA |
| `Product` + densificado 24–30 + `platform` | **1** | U1 typecheck/conteo |
| `getCategoryBySlug` / productos catálogo | **1** | U5 resolve + page |

---

## Unidad 1 — Tipo `platform`, fixtures, hrefs y CTAs

**Flujos:** `Product` + `shopHomeMocks.products` + Nav `HeaderCategory.href` + CTA Home + footer Catálogo (`EN SCOPE`) — explore.  
**Criterios:** 4, 5, 13 (+ Should footer).  
**Pronóstico líneas:** ~280–380.

1. [x] **Caracterización pre-data/nav** — Assert actuales: `Product` **sin** `platform`; `shopHomeMocks.products.length === 12`; cada `HeaderCategory.href` = `/categorias/{id}`; footer link “Catálogo” → `#`; CTA “Ver todas las ofertas” en `products-section.tsx` → `href="#"`. Documentar que densificados sin PDP siguen `canNavigate` actual (AC 26 — no inventar links).
2. [x] **Extender `Product.platform`** — En `data/shop-home.types.ts`: `platform: "digital" | "mobile" | "pc" | "console" | "streaming"` obligatorio. Actualizar los **12** productos existentes con `platform` válido (typecheck verde con el set actual).
3. [x] **Densificar fixtures a 24–30** — En `data/shop-home.ts` (única fuente): `products.length ∈ [24, 30]`; cada fila con `platform` válido; distribuir por categorías existentes (puente `product.category === category.label` intacto); badges `{ "mas-vendido", "top-ventas" }` en un subconjunto para sort “Más vendidos”. No extender `data/product-detail` (Could / deuda).
4. [x] **Hrefs categorías → `/categoria/{id}`** — Todos los `HeaderCategory.href` = `/categoria/{id}` (cero `/categorias/`). Paneles Header **sin** hardcode de path (siguen consumiendo fixture).
5. [x] **Footer Catálogo + CTA ofertas** — `shopHomeMocks.footerGroups`: link “Catálogo” → `/catalogo`. En `products-section.tsx`: “Ver todas las ofertas” → `/catalogo` (no `#`).

**Verificación unidad:** typecheck/compilable; conteo productos ∈ [24,30]; assert hrefs/CTA/footer; `ProductCard`/`canNavigate` sin rediseño.  
**Commit sugerido:** `feat(catalog): platform, densificado y hrefs /categoria`

---

## Unidad 2 — Rewrite `filterAndSortProducts` + tests nivel 2

**Flujos:** `filterAndSortProducts` / `ProductListFilters` / `SortKey` (`EN SCOPE`, candidato #1 a romper en silencio) — explore.  
**Criterios:** 10, 11, 15.  
**Pronóstico líneas:** ~180–280.

6. [x] **Caracterización pre-rewrite (obligatoria)** — Smoke Node ejecutable que fija el comportamiento **actual** de `filterAndSortProducts` (query nombre, stock `todos|en-stock|agotado`, sort `precio|nombre`) sobre fixture densificado o slice ≥12 del mismo shape. Rojo = no tocar rewrite. Ubicación sugerida: `src/features/category-listing/lib/filter-sort-products.smoke.mjs` (o equivalente documentado).
7. [x] **Rewrite modelo + lib** — En `filter-sort-products.ts` (misma feature):
   - Quitar del modelo UI: `query` y `stock` (Must 14 — salen del panel).
   - `ProductListFilters`: categoría(s) opcional(es) / locked externo, `priceMinCents` / `priceMaxCents` (enteros inclusivos sobre `amountCents`), `platforms: Product["platform"][]`, `sort: SortKey`.
   - `SortKey`: `relevancia | precio-asc | precio-desc | mas-vendidos`.
   - Semántica (spec Must 9): relevancia = orden estable de entrada; precio asc/desc por `amountCents` + tie-break `name`; más vendidos = badge ∈ `{ "mas-vendido", "top-ventas" }` primero + tie-break `name`. **Sin** `soldCount`.
8. [x] **Tests nivel 2 ejecutables (post-rewrite)** — Reemplazar/ampliar el smoke para cubrir **al menos un caso** por: (a) rango precio inclusivo, (b) platform checklist, (c) **cada** sort key del brief, (d) empty (combinación sin matches). Correr sobre fixture densificado o slice representativo ≥24 del mismo shape. Script documentado para verify (p. ej. `node …smoke.mjs`). Vitest formal = Could/deuda.

**Verificación unidad:** smoke nivel 2 exit 0; firma nueva usada solo desde `category-listing`.  
**Commit sugerido:** `feat(category-listing): filtros precio platform y sorts`

---

## Unidad 3 — UI listing desktop (breadcrumb, contador, filtros, empty, cargar más)

**Flujos:** `CategoryListingClient` + `CategoryFilters` + `CategoryEmptyState` + grid (`EN SCOPE`) — explore.  
**Criterios:** 6, 7, 8, 9, 10 (empty+limpiar), 12 (pageSize 12), 14; Should `data-testid`.  
**Pronóstico líneas:** ~250–380.

9. [x] **Caracterización pre-UI client** — Assert estado actual: sin breadcrumb; contador vive dentro de filtros; filtros = search+stock+sort legacy; empty copy ≠ brief; sin “Cargar más”; layout sticky `lg:w-60` (no ~25/75). Listar archivos a tocar bajo `src/features/category-listing/` únicamente.
10. [x] **Props client compartido** — Evolucionar `CategoryListingClient` para `initialCategoryId: null | string` (null = catálogo; string = slug locked). Entrada productos + categorías del fixture. Defaults de filtros alineados a la lib nueva. Estado local de paginación client `pageSize = 12` (visibles = filtrados.slice(0, visibleCount)).
11. [x] **Breadcrumb + cabecera** — Breadcrumb: catálogo `Inicio / Catálogo`; categoría `Inicio / {label}`; Inicio → `/`. Cabecera: título (“Catálogo” o label) + `"{n} productos"` con **n = filtrados totales** (no solo visibles). `data-testid` en breadcrumb y contador.
12. [x] **Panel filtros desktop sticky ~25/75** — Reescribir `CategoryFilters`: checklist categoría **solo** si `initialCategoryId === null`; en categoría locked **sin** checklist (o equivalente locked, no cambiable). Precio min/max enteros; checklist platform; select sort Relevancia | Precio asc | Precio desc | Más vendidos. Sacar buscador y stock del UI. Layout `lg+`: sidebar sticky ~25% + grid ~75%; grid 2 cols mobile / 3–4 desktop. Touch targets ≥24px. `data-testid` en filtros.
13. [x] **Empty filtros + Limpiar + Cargar más** — Empty por filtros: copy **exacto** `"No encontramos productos con esos filtros"` + CTA **Limpiar filtros** (restaura defaults y vuelve a mostrar resultados). Empty por categoría vacía (musica/entretenimiento) **distinguible** (no exige copy de filtros). Botón “Cargar más” incrementa de a 12 hasta agotar filtrados; `data-testid` empty + cargar más. Reusar `CategoryProductGrid` / `ProductCard` sin rediseñar card.

**Verificación unidad:** inspección/estructura + testids; empty copy exacto; pageSize 12; feature sigue en `category-listing/`.  
**Commit sugerido:** `feat(category-listing): breadcrumb filtros sticky y paginación`

---

## Unidad 4 — Mobile bottom sheet de filtros

**Flujos:** `CategoryListingClient` mobile filtros (`EN SCOPE`) — explore.  
**Criterios:** 12 (sheet); Should sheet reutilizable mínimo + touch ≥24px.  
**Pronóstico líneas:** ~120–220.

14. [x] **Caracterización pre-sheet** — Assert: no existe bottom-sheet reutilizable; Account drawer = patrón dialog cercano (referencia, no copiar lateral). Decidir: componente mínimo bajo `category-listing` (o shared mínimo si el repo ya tiene dialog pattern) **sin** deps UI nuevas no pedidas.
15. [x] **Bottom sheet filtros** — Mobile: botón “Filtros” abre sheet con el mismo panel de filtros; a11y: focus trap, Escape, cerrar, label accessible (`role="dialog"` o equivalente). Desktop mantiene sidebar; sheet no duplica lógica de filter state (un solo estado en el client). Targets ≥24px.

**Verificación unidad:** sheet operable teclado/Escape; sin deps nuevas injustificadas.  
**Commit sugerido:** `feat(category-listing): bottom sheet filtros mobile`

---

## Unidad 5 — Rutas `/catalogo` + `/categoria/[slug]` + redirect + chrome

**Flujos:** Rutas nuevas + redirect `/categorias/*` + resolve categoría/todos + wire `StoreHeader`/`StoreFooter` (`EN SCOPE`) — explore.  
**Criterios:** 1, 2, 3, 16 (parcial build en U6).  
**Pronóstico líneas:** ~140–240.

16. [x] **Caracterización pre-rutas** — Assert: no existen `src/app/(shop)/catalogo/page.tsx` ni `src/app/(shop)/categoria/[slug]/page.tsx`; existe `categorias/[slug]/page.tsx` montando el client legacy; sin redirect legacy.
17. [x] **Resolve catálogo** — Extender `resolve-category-products` (o helper mínimo en la misma lib): categoría por slug intacta; fuente “todos los productos” para `/catalogo` desde `shopHomeMocks.products` (sin segunda fuente).
18. [x] **Pages compartiendo client** — Crear:
    - `src/app/(shop)/catalogo/page.tsx` → mismo client con `initialCategoryId={null}`.
    - `src/app/(shop)/categoria/[slug]/page.tsx` → mismo client con `initialCategoryId={slug}`; `generateStaticParams` cubre los **8** `HeaderCategory.id`; slug desconocido → `notFound()`.
    Ambas: Server Component + `Suspense` según precedente; montan `StoreHeader` + `StoreFooter` con props desde `shopHomeMocks` (mismo patrón que `categorias/[slug]`).
19. [x] **Redirect legacy** — `src/app/(shop)/categorias/[slug]/page.tsx` (o `next.config.ts` redirects): `/categorias/{slug}` → `/categoria/{slug}`. Preferir App Router `redirect` en la page legacy si mantiene static params; dejar de montar el listing ahí.

**Verificación unidad:** ambas pages montan el **mismo** client; 8 static params; redirect presente en código/config; chrome reusado.  
**Commit sugerido:** `feat(shop): rutas /catalogo /categoria y redirect legacy`

---

## Unidad 6 — Build smoke Fase 1

**Flujos:** Smoke todos EN SCOPE Fase 1 — explore/spec.  
**Criterios:** 15 (re-run), 16, 25, 26.  
**Pronóstico líneas:** ~0–40 (fixes menores solo).

20. [x] **Asserts estructurales de cierre** — Checklist: paths `catalogo` + `categoria/[slug]`; redirect legacy; cero `/categorias/` en hrefs fixture; CTA/footer → `/catalogo`; `products.length ∈ [24,30]` + `platform` en todos; feature solo bajo `category-listing/`; empty copy exacto; sin Route Handlers/API/pagos; sin Parte A (cero edits visuales PDP/cart/auth/account/support salvo colateral fixtures). Diff sin deps UI nuevas no declaradas.
21. [x] **Re-run tests nivel 2 + build** — Ejecutar smoke `filterAndSortProducts` (debe seguir verde). `npm run build` exit 0. Home sigue buildeando con densificado; `HeroCarousel` sin rediseño.

**Verificación unidad:** build verde; Must Fase 1 (AC 1–16) cubiertos o deuda explícita (Vitest formal / sync URL / soldCount / PDP densificados).  
**Commit sugerido:** `chore(catalog): cierre build Fase 1 catálogo`

> Si la unidad 6 no produce diff (build ya verde tras 5), se puede omitir el commit y dejar la verificación en el recibo de verify.

---

## Mapa tarea → criterio / flujo

| Tarea | Criterio(s) | Flujo (explore) |
|---|---|---|
| 1–5 | 4, 5, 13 (+ footer Should) | `Product`/fixtures + Nav hrefs + CTA + footer |
| 6–8 | 10, 11, 15 | `filterAndSortProducts` nivel 2 |
| 9–13 | 6–10, 12, 14 | `CategoryListingClient` + filtros/empty/grid |
| 14–15 | 12 | Mobile bottom sheet |
| 16–19 | 1–3 | Rutas + redirect + resolve + chrome |
| 20–21 | 15, 16, 25, 26 | Smoke / build Fase 1 |

## Fuera de scope (no crear tareas en este archivo)

- **Parte A energía/mobile** (Soporte → Auth → PDP → Carrito → Cuenta) — ciclo/tasks posteriores.
- Vitest formal + `npm test` (Could / deuda OK si smoke Node cubre nivel 2).
- Sync filtros ↔ querystring; campo `soldCount`; extender `product-detail` mocks.
- API / DAL / Route Handlers / auth runtime / pagos / admin / subpáginas `/cuenta/*`.
- Rediseño `ProductCard` para mostrar `platform`; rediseño atmósfera Home/`HeroCarousel`.
- Duplicar feature listing fuera de `src/features/category-listing/`.

---

## Pronóstico de presupuesto de revisión (400 líneas)

| Unidad | Pronóstico (add+del, excl. lock/specs/snapshots) | ¿>400? |
|---|---|---|
| 1 — platform + densificado + hrefs/CTA | ~280–380 | No |
| 2 — rewrite filter-sort + tests nivel 2 | ~180–280 | No |
| 3 — UI desktop listing | ~250–380 | No |
| 4 — bottom sheet mobile | ~120–220 | No |
| 5 — rutas + redirect + chrome | ~140–240 | No |
| 6 — build smoke | ~0–40 | No |

```
Riesgo de presupuesto 400 líneas: Medio
Unidades que lo superan: ninguna
¿Partir en PRs encadenados?: No
```

> 🔔 Si al densificar en U1 el diff de `data/shop-home.ts` se acerca a 400, apply parte productos nuevos en un commit follow-up dentro de la misma unidad lógica **antes** de mezclar con UI — no juntar U1+U3 en un solo commit.

---

📚 Referencias cargadas: [spec.md catalog-energy-pass, explore.md catalog-energy-pass, constitution-codigo.mdc → Testing, constitution-fases.mdc (lectura fase), codegraph filterAndSortProducts/CategoryListingClient/products-section/categorias page, specs/_done/product-detail/tasks.md (patrón unidades), sdd-workflow Fase 1 only]
