# Archive — shop-home

> Fecha de cierre: 2026-12-01  
> Verify: `verify.md` → **PASS**  
> Spec aprobada: sha256:859eaa6adbfd  
> Destino: `specs/_done/shop-home/`  
> Design: omitido (ruta mediana)

## Qué cambió

Home estática de cliente/revendedor en `/`, solo UI (sin API/auth/pagos reales):

1. **Mocks tipados** — `data/shop-home.types.ts` + `data/shop-home.ts` (Product, Badge, StockStatus, Price en centavos enteros, Slide, Feature, FooterLinkGroup, etc.); helper `src/features/shop-home/lib/format-price.ts`.
2. **Placeholders** — `public/placeholders/` (SVG slides/productos/pays) con `width`/`height` + `alt` significativos.
3. **Feature `shop-home`** — componentes Must: `StoreHeader`, `HeroCarousel`, `ProductsSection`, `ProductCard`, `WhyUsSection`, `FeatureCard`, `PaymentMethods`, `StoreFooter` (+ `category-icon`).
4. **Page** — `src/app/(shop)/page.tsx` ensambla Header → Hero → main (Productos / WhyUs / PaymentMethods) → Footer; datos solo desde `data/shop-home`. Server Component; `'use client'` solo en header y carrusel.

Unidades 1–7 de `tasks.md` **hechas**. `npm run build` exit 0. Layouts, tokens, admin **intactos**.

## Por qué

El shell foundation (logo + H1 + link admin) no era la Home de tienda. Este ciclo llena la primera feature real bajo `src/features/` y fija `/data` como fuente única de mocks, sin cablear negocio.

## Cómo probar

```bash
npm run build          # debe exit 0
npm run dev            # → http://localhost:3000/  (ruta /)
```

Smoke visual en `/`:

- Header sticky (logo PlayNexStore, categorías, buscador presentacional, carrito sin badge con qty 0, Login).
- Hero carrusel (peek, flechas/dots si N>1; 1 slide → sin controles).
- Grilla productos 1/2/4; al menos un `agotado` con Comprar disabled; precios vía `format-price`.
- WhyUs ×3, PaymentMethods por prop, Footer con logo + columnas.
- Tokens only (sin hex en feature); un solo `h1`; landmarks header/nav/main/section/footer.

## Deuda anotada (explícita, aceptada)

| Ítem | Estado | Cierre esperado |
|---|---|---|
| Vitest / tests nivel 2 carrusel + `format-price` | **Aceptada (prototipo)** | Instalar runner + tests de bordes (teclado, 1-slide, reduced-motion, montos) |
| Buscador / auth / pagos / stock / carrito reales | **Won't** (chrome presentacional) | Features dedicadas al cablear backend |
| Paginación / loading/vacío/error en catálogo (`ProductsSection`) | **Aceptada hasta API** | Al cablear catálogo: grid paginado/load-more + estados |
| token-lint / design-lint | Recomendado (verify) | Ciclo tooling |
| `text-[10px]` badge carrito | Menor | Alinear a escala tipográfica cuando exista |
| Sin `.git` / sin commits por unidad | Hallazgo de cierre | Inicializar git y commitear por unidad (abajo) |
| `npm run sdd:verify` ausente | Tooling incompleto | Cuando exista harness SDD en `package.json` |

## Commits / unidades

**Repo sin `.git`** → no hay historial ni commits por unidad. **Sin commit de cierre** (pedido explícito).

| Unidad | Contenido | Commit | Hallazgo |
|---|---|---|---|
| 1 — Tipos + fixtures + format-price | `data/*`, `format-price.ts` | — | Sin commit (sin git) |
| 2 — Placeholders | `public/placeholders/` | — | Sin commit |
| 3 — ProductCard + FeatureCard | cards | — | Sin commit |
| 4 — StoreHeader | header sticky | — | Sin commit |
| 5 — HeroCarousel | carrusel React+CSS | — | Sin commit |
| 6 — Sections + footer | Products/WhyUs/Payment/Footer | — | Sin commit |
| 7 — Page + build | `(shop)/page.tsx` | — | Sin commit |
| Verify | asserts + build | N/A | PASS |

Presupuesto por unidad: todas &lt; ~400 líneas (tasks). Al inicializar git: un commit por unidad o PRs encadenados si el diff agregado crece.

## Commits sugeridos (cuando exista git)

No incluir secretos, `.env*`, ni archivos de debug.

```
feat(shop-home): tipos y fixtures tipados con format-price
chore(public): placeholders SVG para shop-home
feat(shop-home): ProductCard y FeatureCard presentacionales
feat(shop-home): StoreHeader sticky presentacional
feat(shop-home): HeroCarousel React+CSS sin deps
feat(shop-home): sections productos why-us pagos y footer
feat(shop): ensamblar Home estática cliente/revendedor
docs(sdd): archivar shop-home en specs/_done
```

Cierre de esta carpeta: mover `specs/shop-home` → `specs/_done/shop-home` (hecho en archive; **sin commit** porque no hay `.git`).

## Paths tocados (referencia)

- `src/app/(shop)/page.tsx`
- `src/features/shop-home/components/**`
- `src/features/shop-home/lib/format-price.ts`
- `data/shop-home.ts`
- `data/shop-home.types.ts`
- `public/placeholders/**`

Fuera de scope intacto: `ShopLayout`, `RootLayout`, `globals.css`, `(admin)/**`.

📚 Referencias: verify.md PASS, spec.md, tasks.md, explore.md, constitution (fases/código).
