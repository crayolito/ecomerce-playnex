# Tasks — shop-home

> Spec: `specs/shop-home/spec.md` (aprobada 2026-12-01 sha256:859eaa6adbfd).  
> Design: **omitido** (ruta mediana; composición y fixtures viven en la spec).  
> Explore: `specs/shop-home/explore.md` (riesgo BAJO).  
> Opt-out Vitest/Playwright: **deuda explícita aceptada** (prototipo). Caracterización = asserts estructurales + `npm run build` (no harness unit).  
> Flujos EN SCOPE sin suite (explore): `ShopHomePage` `/`, feature `src/features/shop-home/*`, mocks `data/*`.

---

## Unidad 1 — Tipos, fixtures y format-price

**Flujos:** Mocks `data/*` (`EN SCOPE`, tipado en build) — explore.  
**Criterios:** 3, 4 (helper), 7 (estados en fixtures: `agotado`, carrito 0, ≥1 slide).  
**Pronóstico líneas:** ~120–200.

1. [x] **Caracterización pre-data** — Assert: no existe `/data` (o está vacío de shop-home); no existe `src/features/shop-home/lib/format-price.ts`. Baseline documental; sin inventar fixtures en componentes.
2. [x] **Tipos en `data/shop-home.types.ts`** — Crear tipos: `Product`, `Badge`, `StockStatus`, `Price`, `Slide`, `Feature`, `FooterLinkGroup` (+ auxiliares mínimos: categoría header, método de pago visual, etc.). `Price` = entero en **centavos** (nunca float).
3. [x] **Fixtures en `data/shop-home.ts`** — Exportar slides, productos, features, métodos de pago, grupos footer, categorías header tipados. Obligatorio en fixtures: ≥1 producto `stock: agotado`; lista de slides usable con N=1 y N>1; copy genérico (sin marcas de terceros); carrito cantidad mock **0** para el header.
4. [x] **`format-price`** — Crear `src/features/shop-home/lib/format-price.ts`: formatea centavos enteros a string display; `tabular-nums` queda a cargo del consumidor CSS; sin aritmética float como fuente de verdad.

**Verificación unidad:** existen types + fixtures + helper; tipos compilables; fixtures incluyen estados UI Must.  
**Commit sugerido:** `feat(shop-home): tipos y fixtures tipados con format-price`

---

## Unidad 2 — Placeholders en public

**Flujos:** Assets `public/placeholders/**` (`EN SCOPE`) — explore / paths spec.  
**Criterios:** 5.  
**Pronóstico líneas:** ~40–90 (SVGs/markup paths; binarios no cuentan como texto).

5. [x] **Caracterización pre-placeholders** — Assert: `public/placeholders/` ausente o vacío; logo `public/brand/logo.jpeg` intacto (no mover).
6. [x] **Assets placeholder** — Crear `public/placeholders/` con SVG (o equivalentes livianos) para slides/productos/features/payment logos visuales. Paths estables referenciables desde fixtures o props. Dimensiones conocidas para `width`/`height` en markup posterior.

**Verificación unidad:** criterio 5 (existencia de carpeta + assets); sin tocar admin ni tokens.  
**Commit sugerido:** `chore(public): placeholders SVG para shop-home`

---

## Unidad 3 — ProductCard y FeatureCard

**Flujos:** Feature `shop-home` (nuevo, `EN SCOPE`) — explore.  
**Criterios:** 1 (parcial), 4 (consumo format-price), 7 (`agotado` → Comprar disabled), 10 (tokens only), 15 (cards solo fuera del hero).  
**Pronóstico líneas:** ~140–220.

7. [x] **Caracterización pre-cards** — Assert: `src/features/shop-home/components/` vacío o solo `.gitkeep`; no hay ProductCard/FeatureCard.
8. [x] **`ProductCard`** — `src/features/shop-home/components/product-card.tsx` (`ProductCard`): badge, imagen (`width`/`height` + `alt` significativo), categoría+ícono SVG inline, nombre, descripción 1 línea truncada, precio vía `format-price` (`fijo`|`desde`), stock, botón Comprar presentacional (`href` `#` o placeholder); `agotado` → `disabled`. Solo tokens `brand|bg|surface|text|muted|action`; oficio CTA Should.
9. [x] **`FeatureCard`** — `src/features/shop-home/components/feature-card.tsx` (`FeatureCard`): ícono SVG inline + título + copy; presentacional; tokens only.

**Verificación unidad:** componentes existen; ProductCard respeta disabled en agotado; sin deps nuevas; sin hex literales.  
**Commit sugerido:** `feat(shop-home): ProductCard y FeatureCard presentacionales`

---

## Unidad 4 — StoreHeader

**Flujos:** Feature `shop-home` (`EN SCOPE`); chrome presentacional — explore.  
**Criterios:** 1 (parcial), 6 (logo), 7 (badge carrito 0 ausente), 8 (header/nav), 10, 13 (sin auth real).  
**Pronóstico líneas:** ~160–240.

10. [x] **Caracterización pre-header** — Assert: no existe `StoreHeader`; shell actual de page aún sin header sticky.
11. [x] **`StoreHeader`** — `src/features/shop-home/components/store-header.tsx` (`StoreHeader`): sticky; desktop Logo | categorías (dropdown) | buscador (flex) | moneda | carrito+badge | Login; móvil: buscador colapsable + menú (categorías + Login). `'use client'` solo si hace falta interacción. Logo `public/brand/logo.jpeg`. Carrito qty 0 → **sin** badge en DOM. Controles presentacionales (`#`/placeholder). SVG inline; touch targets ≥24px Should; tokens only.

**Verificación unidad:** StoreHeader cumple layout Must + badge 0; sin cookies/sesión.  
**Commit sugerido:** `feat(shop-home): StoreHeader sticky presentacional`

---

## Unidad 5 — HeroCarousel

**Flujos:** Feature `shop-home` / carrusel nivel 2 (`EN SCOPE`, **sin Vitest — deuda**) — explore.  
**Criterios:** 1 (parcial), 7 (1 slide → sin flechas/dots), 8 (aria + teclado), 9 (cero deps carrusel), 15 (hero limpio).  
**Pronóstico líneas:** ~180–280.

12. [x] **Caracterización pre-carrusel** — Assert: no existe `HeroCarousel`; `package.json` sin libs slider/carousel. Documentar que bordes teclado/autoplay quedan sin suite (deuda).
13. [x] **`HeroCarousel`** — `src/features/shop-home/components/hero-carousel.tsx` (`HeroCarousel`, Client Component hoja): peek laterales; flechas + dots; slide = imagen + `href`; a11y teclado + `aria-label`; autoplay opcional con pausa hover/focus; respeta `prefers-reduced-motion`; **1 slide → no flechas ni dots**. React+CSS; cero deps; sin cards/overlays/stats; tokens only; SVG inline.

**Verificación unidad:** comportamiento 1-slide y a11y base verificables por inspección/assert estructural; sin deps nuevas en `package.json`.  
**Commit sugerido:** `feat(shop-home): HeroCarousel React+CSS sin deps`

---

## Unidad 6 — Sections y footer

**Flujos:** Feature `shop-home` (`EN SCOPE`) — explore.  
**Criterios:** 1 (resto), 11 (grid 1/2/4), 12 (PaymentMethods por prop), 6/8 (footer), 10.  
**Pronóstico líneas:** ~180–280.

14. [x] **Caracterización pre-sections** — Assert: faltan `ProductsSection`, `WhyUsSection`, `PaymentMethods`, `StoreFooter`.
15. [x] **`ProductsSection`** — Título + subtítulo izq.; link «Ver todas las ofertas» der. (presentacional); grid `ProductCard` **1 / 2 / 4** (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-4` o equiv.); consume mocks por props (una fuente `data/`).
16. [x] **`WhyUsSection`** — Sección con 3× `FeatureCard`; semántica `section`; un propósito.
17. [x] **`PaymentMethods`** — Etiqueta + logos desde **array prop** (chrome visual; sin pasarela/fetch).
18. [x] **`StoreFooter`** — Marca (logo, desc, redes SVG); 3 columnas Tienda/Cuenta/Legal desde `FooterLinkGroup`; wordmark + copyright; `footer` semántico.

**Verificación unidad:** cuatro piezas Must existen; grid y prop array verificables; tokens only.  
**Commit sugerido:** `feat(shop-home): sections productos why-us pagos y footer`

---

## Unidad 7 — Ensamblar Home y build de cierre

**Flujos:** `ShopHomePage` `/` (`EN SCOPE`) + smoke todos EN SCOPE — explore.  
**Criterios:** 2, 6, 8 (un solo `h1`, landmarks), 13, 14 (+ re-chequeo 1–15).  
**Pronóstico líneas:** ~40–90 (page) + 0 verify.

19. [x] **Caracterización pre-page** — Leer shell actual `src/app/(shop)/page.tsx` (logo+H1+link admin). Assert: `ShopLayout` / `RootLayout` / `globals.css` / `(admin)` **sin** cambios previstos. Baseline `npm run build` verde si el árbol parcial ya compila; si no, build al final de esta unidad.
20. [x] **Ensamblar page** — Reemplazar shell: Server Component que importa y compone StoreHeader → HeroCarousel → main (ProductsSection, WhyUsSection, PaymentMethods) → StoreFooter. Datos solo desde `data/shop-home`. **Exactamente un `h1`**. Landmarks `header`/`nav`/`main`/`section`/`footer`. Sin `'use client'` en la page. Sin tocar layout/admin/tokens.
21. [x] **Assert anti-cableado** — Diff sin Route Handlers/Server Actions/auth/pagos/fetch; `package.json` sin libs carrusel/icon pack; colores solo tokens en feature+page.
22. [x] **Build de cierre** — `npm run build` exit 0 (criterio 14). Checklist estructural criterios 1–15 (existencia componentes, mocks, placeholders, estados UI, hero limpio, sin Vitest exigido).

**Verificación unidad:** page compuesta; build verde; asserts Must.  
**Commit sugerido:** `feat(shop): ensamblar Home estática cliente/revendedor`

---

## Mapa tarea → criterio / flujo

| Tarea | Criterio(s) | Flujo (explore) |
|---|---|---|
| 1–4 | 3, 4, 7 (fixtures) | Mocks `data/*` |
| 5–6 | 5 | `public/placeholders/**` |
| 7–9 | 1, 4, 7, 10, 15 | Feature `shop-home` (cards) |
| 10–11 | 1, 6, 7, 8, 10, 13 | Feature `shop-home` (header) |
| 12–13 | 1, 7, 8, 9, 15 | Feature `shop-home` (carrusel) |
| 14–18 | 1, 6, 8, 10–12 | Feature `shop-home` (sections/footer) |
| 19–22 | 2, 6, 8, 13–14 (+ todos) | `ShopHomePage` `/` |

## Fuera de scope (no crear tareas)

Vitest/Playwright (deuda aceptada); paginación/loading/error de catálogo; auth/sesión; API/DAL/Route Handlers/Server Actions; pagos reales; tocar `ShopLayout`, `RootLayout`, `globals.css`, `(admin)`, deploy/schema; deps UI nuevas (lucide, carousel libs).

---

## Pronóstico de presupuesto de revisión (400 líneas)

| Unidad | Pronóstico (add+del, excl. lock/specs/snapshots) | ¿>400? |
|---|---|---|
| 1 — Tipos + fixtures + format-price | ~120–200 | No |
| 2 — Placeholders public | ~40–90 | No |
| 3 — ProductCard + FeatureCard | ~140–220 | No |
| 4 — StoreHeader | ~160–240 | No |
| 5 — HeroCarousel | ~180–280 | No |
| 6 — Sections + footer | ~180–280 | No |
| 7 — Page + build | ~40–90 | No |

```
Riesgo de presupuesto 400 líneas: Bajo
Unidades que lo superan: ninguna
¿Partir en PRs encadenados?: No
```

📚 Referencias cargadas: [spec.md shop-home, explore.md shop-home, constitution → Testing (opt-out prototipo / deuda), sdd-workflow ruta mediana, specs/_done/foundation-scaffold/tasks.md (patrón unidades)]
