# Tasks — product-detail

> Spec: `specs/product-detail/spec.md` (aprobada 2026-12-01 sha256:a58e686cd3c7).  
> Design: **omitido** (ruta mediana; composición y fixtures viven en la spec).  
> Explore: `specs/product-detail/explore.md` (riesgo BAJO).  
> Opt-out Vitest/Playwright: **deuda explícita aceptada** (prototipo). Caracterización = asserts estructurales + `npm run build` (no harness unit).  
> Flujos EN SCOPE sin suite (explore/spec): `ProductCard` → nav Home; feature `product-detail/*`; page `/(shop)/productos/[id]`; mocks `data/product-detail*`; consumo `formatPrice`.

---

## Unidad 1 — Tipos y mocks tipados

**Flujos:** Mocks `data/product-detail*` (`EN SCOPE`) — explore.  
**Criterios:** 3, 11.  
**Pronóstico líneas:** ~100–180.

1. [x] **Caracterización pre-data** — Assert: no existen `data/product-detail.ts` ni `data/product-detail.types.ts`; no inventar listas de variantes dentro de componentes.
2. [x] **Tipos en `data/product-detail.types.ts`** — Crear `Product`, `Variant` (`id`, `name`, `precioCentavos`, `stock`: `available` | `out_of_stock`, `maxQuantity?`), `RequiredField`. Stock de variantes **independiente** de `StockStatus` Home (`en-stock` | `agotado`). Centavos enteros; fee opcional en centavos o ausente/`null`.
3. [x] **Fixtures en `data/product-detail.ts`** — Producto principal **`prod-gift`** (id alineado a Home) con **≥6** variantes (**≥5** `available` + **≥1** `out_of_stock`); moneda **USD**; `RequiredField[]` con «Correo de entrega» **required** y «Nota» opcional; `serviceFeeCentavos` opcional. Placeholders reutilizan paths de Home cuando el id coincida. Una sola fuente `/data` (sin segunda lista en UI).

**Verificación unidad:** types + fixture `prod-gift` cumplen conteo/stock/campos; tipado compilable.  
**Commit sugerido:** `feat(product-detail): tipos y fixtures tipados prod-gift`

---

## Unidad 2 — Componentes presentacionales + format thin

**Flujos:** Feature `src/features/product-detail/*` (`EN SCOPE`, parcial) + consumo `formatPrice` (`EN SCOPE` consumo) — explore.  
**Criterios:** 2 (parcial), 5, 6, 8, 9, 13.  
**Pronóstico líneas:** ~220–340.

4. [x] **Caracterización pre-feature** — Assert: no existe `src/features/product-detail/`; `formatPrice` y firma `Price` de shop-home intactos; Header/Footer sin diff previsto.
5. [x] **Helper thin `format` (opcional)** — Si hace falta, `src/features/product-detail/lib/` que mapee `Variant` → `Price` (`amountCents` = `precioCentavos`, `currency: "USD"`, `kind: "fijo"`) y **llame** a `formatPrice` de shop-home. Prohibido reimplementar formateo ni extraer a `src/lib/`.
6. [x] **`ProductHero`** — `product-hero.tsx`: imagen full-width radio grande; **`h1` + categoría fuera** de la imagen (sin overlay); `width`/`height` + `alt`; tokens only; SVG inline si aplica.
7. [x] **`VariantCard` + `VariantSelector`** — Paso etiquetado «1. Selecciona tu variante»; grid **3 columnas**; estados visuales `default` | `selected` | `out-of-stock`; `data-testid` distintivos; sin íconos/marcas de plataformas de terceros. Props controladas (selección desde contenedor padre / unidad 3).
8. [x] **`ProductInfo`** — Tabs o acordeón solo paneles **Descripción** / **Cómo funciona** / **Términos**; **sin** grilla de productos similares; tokens only.

**Verificación unidad:** 4 piezas + helper (si hubo) existen; mapeo llama a `formatPrice`; tokens only; cero deps nuevas.  
**Commit sugerido:** `feat(product-detail): hero variantes e info presentacionales`

---

## Unidad 3 — PurchaseBox e islas de estado UI

**Flujos:** Feature `product-detail/*` nivel 2 UI (`EN SCOPE`, **sin Vitest — deuda**) — explore.  
**Criterios:** 2 (resto), 7 (sticky PurchaseBox), 10, 13, 16 (labels/focus).  
**Pronóstico líneas:** ~220–360.

9. [x] **Caracterización pre-purchase** — Assert: faltan `PurchaseBox`, `QuantityStepper`, `RequiredFieldsForm`, `PriceBreakdown` (y contenedor client si aplica). Documentar que CTA/totales/required quedan sin suite (deuda opt-out).
10. [x] **`QuantityStepper`** — Qty local; respeta `maxQuantity` del mock si existe; touch targets ≥24px; tokens only.
11. [x] **`RequiredFieldsForm`** — Campos desde `RequiredField[]`; estados visuales **vacío / error visual / default** (touched+vacío); **sin** validación de formato email; labels asociados a inputs.
12. [x] **`PriceBreakdown`** — Subtotal + cargo (fee) + total = `qty × unitario` (+ fee mock si existe); centavos enteros; display vía `formatPrice` / helper thin; `tabular-nums`.
13. [x] **`PurchaseBox` (+ contenedor client opcional)** — Resumen de selección; orquesta variante/qty/requireds; CTA «Continuar» `disabled` sin variante o con required vacío; habilitado = **noop** (`type="button"`, sin checkout); sticky **desktop**; vive pensado para ir **dentro de `main`**.

**Verificación unidad:** cluster compra completo; reglas CTA verificables por inspección/assert estructural; sin HTTP/pagos.  
**Commit sugerido:** `feat(product-detail): PurchaseBox con estado local UI`

---

## Unidad 4 — Page `/(shop)/productos/[id]`

**Flujos:** Nueva page `/(shop)/productos/[id]` (`EN SCOPE`) — explore.  
**Criterios:** 1, 4, 7, 9 (ausencia similares), 14, 16 (un solo `h1`).  
**Pronóstico líneas:** ~60–120.

14. [x] **Caracterización pre-page** — Assert: no existe `src/app/(shop)/productos/[id]/page.tsx`; `ShopLayout` / `RootLayout` / `globals.css` / `(admin)` / `store-header.tsx` / `store-footer.tsx` **sin** cambios previstos.
15. [x] **Page detalle** — Server Component: resuelve producto desde mock por `params.id`; id desconocido → `notFound()`; compone `StoreHeader` + `StoreFooter` (props desde `shopHomeMocks` o chrome mínimo del fixture) + feature product-detail; layout desktop ~65/35, stack móvil; `PurchaseBox` sticky **dentro de `<main>`**; **un solo `h1`**; sin `'use client'` en la page salvo islas importadas.

**Verificación unidad:** ruta existe; chrome reusado sin diff Header/Footer; `notFound` presente; sin cableado API/admin.  
**Commit sugerido:** `feat(shop): page productos/[id] estática`

---

## Unidad 5 — Link Home → detalle (`ProductCard`)

**Flujos:** `ProductCard` → nav Home (`EN SCOPE`, candidato #1 a romper en silencio; **sin Vitest — deuda**) — explore.  
**Criterios:** 12, 13, 14.  
**Pronóstico líneas:** ~15–40.

16. [x] **Caracterización pre-Link** — Leer `product-card.tsx`: hoy sin `Link`/`href` a detalle; botón Comprar local. Assert: no editar Header/Footer; preferir Link **solo** en `ProductCard` (dejar `products-section.tsx` sin diff salvo que el diseño lo exija).
17. [x] **Navegación `ProductCard`** — Envolver card o CTA/área clicable con `Link` a `/productos/{product.id}`; al menos `prod-gift` → `/productos/prod-gift`. No cambiar firma de stock Home ni tocar chrome.

**Verificación unidad:** diff mínimo en ProductCard; href con `product.id`; Header/Footer intactos.  
**Commit sugerido:** `feat(shop-home): ProductCard enlaza a /productos/[id]`

---

## Unidad 6 — Build de cierre y asserts estructurales

**Flujos:** Smoke todos EN SCOPE — explore/spec.  
**Criterios:** 15 (+ re-chequeo 1–16).  
**Pronóstico líneas:** ~0–20 (solo fixes menores si el build falla; sin features nuevas).

18. [x] **Assert anti-cableado** — Diff sin Route Handlers/Server Actions/auth/pagos/fetch en presentación; `package.json` sin deps UI nuevas; cero hex/rgb/hsl nuevos en product-detail (+ ProductCard); Header/Footer/layouts/globals/admin sin cambios.
19. [x] **Build de cierre** — `npm run build` exit 0. Checklist: feature 8 componentes (+ client si hubo); mocks ≥6 / ≥1 OOS / `prod-gift` + required fields; grid 3 + testids; CTA reglas por inspección; Link Home; un `h1`; sin Vitest exigido (deuda).

**Verificación unidad:** build verde; Must 1–16 cubiertos o deuda documentada.  
**Commit sugerido:** `chore(product-detail): cierre build y asserts estructurales`

> Si la unidad 6 no produce diff (build ya verde tras 5), se puede omitir el commit y dejar la verificación en el recibo de verify.

---

## Mapa tarea → criterio / flujo

| Tarea | Criterio(s) | Flujo (explore) |
|---|---|---|
| 1–3 | 3, 11 | Mocks `data/product-detail*` |
| 4–8 | 2, 5, 6, 8, 9, 13 | Feature product-detail (presentacional) + `formatPrice` consumo |
| 9–13 | 2, 7, 10, 13, 16 | Feature product-detail (PurchaseBox / nivel 2 UI) |
| 14–15 | 1, 4, 7, 9, 14, 16 | Page `/(shop)/productos/[id]` |
| 16–17 | 12–14 | `ProductCard` → nav Home |
| 18–19 | 15 (+ todos) | Smoke EN SCOPE |

## Fuera de scope (no crear tareas)

Vitest/Playwright (deuda aceptada); checkout/pagos/precios servidor; auth/sesión/carrito/stock reales; API/DAL/Route Handlers/Server Actions; editar `store-header.tsx` / `store-footer.tsx` / `ShopLayout` / `RootLayout` / `globals.css` / `(admin)`; extraer `formatPrice` a `src/lib/`; grilla productos similares; deps UI nuevas; paginación catálogo unbounded.

---

## Pronóstico de presupuesto de revisión (400 líneas)

| Unidad | Pronóstico (add+del, excl. lock/specs/snapshots) | ¿>400? |
|---|---|---|
| 1 — Tipos + mocks | ~100–180 | No |
| 2 — Presentacionales + format thin | ~220–340 | No |
| 3 — PurchaseBox + estado UI | ~220–360 | No |
| 4 — Page `[id]` | ~60–120 | No |
| 5 — Link ProductCard | ~15–40 | No |
| 6 — Build + asserts | ~0–20 | No |

```
Riesgo de presupuesto 400 líneas: Bajo
Unidades que lo superan: ninguna
¿Partir en PRs encadenados?: No
```

📚 Referencias cargadas: [spec.md product-detail, explore.md product-detail, constitution → Testing (opt-out prototipo / deuda), sdd-workflow ruta mediana, specs/_done/shop-home/tasks.md (patrón unidades)]
