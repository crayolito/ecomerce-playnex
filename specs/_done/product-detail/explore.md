# Explore — product-detail

> Maquetar Detalle de Producto UI estática. Reutilizar `StoreHeader` / `StoreFooter` **sin modificarlos**. Navegación Home → `/productos/[id]`. Componentes nuevos: ProductHero, VariantSelector, VariantCard, ProductInfo, PurchaseBox, QuantityStepper, RequiredFieldsForm, PriceBreakdown. Mocks en `data/product-detail.ts` + types. Sin API/auth/checkout real. Cero deps nuevas.

## Memoria previa consultada

- #1651 Explore shop-home BAJO → riesgo BAJO, ruta mediana; mocks en `/data`; feature `src/features/shop-home/`; tokens conformidad; deuda tests / SVG inline. Implica: **mismo patrón** para product-detail (feature folder + data tipada + conformidad).
- #1654 shop-home Home estática aplicada → componentes kebab-case / export PascalCase; `format-price` en `lib/`; page Server Component; Vitest deuda. Implica: reutilizar `formatPrice` desde `src/features/shop-home/lib/format-price.ts`; page detalle como RSC que compone islas cliente.
- #1657 shop-home archivado PASS → verify = `npm run build` + asserts; sin suite; deuda Vitest / buscador / auth / pagos / stock / carrito reales. Implica: product-detail hereda el mismo piso de verify salvo que el DEV cierre deuda de tests; no cablear checkout.
- #1655 Verify shop-home PASS → cero hex en feature; tokens-only. Implica: conformidad visual, sin literales de color/spacing.
- #1652 / #1653 Spec + tasks shop-home → opt-out Vitest declarado; Won't API/auth/pagos. Implica: si product-detail sigue prototipo UI, spec debe **re-declarar** opt-out o cerrar tests del flujo con lógica (CTA disabled / variantes).
- sin resultados para "product detail variant formatPrice" (decision) / "product-detail" (bugfix)
- Repo gana: memoria dice shop-home cerrado; **hoy** en disco existen `StoreHeader`/`StoreFooter`/`ProductCard`/`formatPrice` y **no** existe ruta `/productos/[id]` ni `data/product-detail*`.

---

## Qué existe hoy (evidencia)

| Pieza | Estado |
|---|---|
| Stack | Next `16.4.6` (Active LTS), React 19.3, Tailwind 4.3.3, TypeScript ^5 |
| Runtime | Self-hosted asumido (`project.mdc`). `next.config.ts`: `cacheComponents` + `partialPrefetching`; **sin** `output: 'standalone'` |
| Shop `/` | `ShopHomePage` compone Header + Hero + Products + WhyUs + Payments + Footer |
| Shop layout | `ShopLayout` — solo `bg-bg text-text` flex; **no** monta Header/Footer (viven en la page) |
| Ruta detalle | **No existe** `app/(shop)/productos/[id]/` (glob 0) |
| `StoreHeader` | `'use client'`; props `{ categories, currencyLabel, cartCount }`; sticky; **no modificar** (pedido) |
| `StoreFooter` | Server-safe; props `{ description, groups, copyright }`; **no modificar** |
| `ProductCard` | **Sin `Link` / sin `href` a detalle** — solo botón "Comprar" local. Stock label `en-stock`/`agotado` |
| `formatPrice` | `src/features/shop-home/lib/format-price.ts` — centavos enteros + `Price` (`USD`\|`VES`, kind `fijo`\|`desde`) |
| Mocks Home | `data/shop-home.ts` + `shop-home.types.ts`; products ids: `prod-gift`, `prod-stream`, `prod-mobile`, `prod-game`, `prod-wallet`, `prod-vpn` (agotado) |
| Tokens | `globals.css`: brand/bg/surface/text/muted/action + Sora |
| Feature product-detail | **No existe** bajo `src/features/` |
| `data/product-detail*` | **No existe** |
| Tests | Cero en el proyecto (sin script `test`, sin Vitest/Playwright) |
| Deps UI | Sin lucide / headless-ui / form libs — alinea con “cero deps nuevas” |

### Patrones detectados (a seguir)

1. **Feature-based Next**: `src/app/(shop)/…` = routing; UI de dominio en `src/features/<feature>/components/` (kebab-case file → PascalCase export) + `lib/` local.
2. **Mocks tipados en `/data`**: una fuente por superficie (`shop-home.ts` ya; product-detail → `data/product-detail.ts` + `data/product-detail.types.ts`).
3. **Page Server Component** ensambla chrome + secciones; `'use client'` solo en hojas interactivas (Header ya es client; selector/stepper/form/tabs también).
4. **Tokens conformidad**: utilidades `bg-bg`, `bg-surface`, `text-text`, `text-muted`, `bg-action`, focus `outline-action`, hover `brightness-125` / active `brightness-90` — mismo oficio que shop-home.
5. **Chrome por page**, no en layout: detalle debe **importar** `StoreHeader`/`StoreFooter` desde `shop-home` con las mismas props (reusar campos de `shopHomeMocks` o duplicar chrome mínimo en fixture de detalle **sin cambiar** los componentes).
6. **Placeholders SVG** en `public/placeholders/` — reutilizar paths de imagen de Home cuando el id de producto coincida.

### Tensiones a declarar (no resolver acá)

- **Navegación Home → detalle exige tocar `ProductCard`** (o un wrapper en `ProductsSection`): hoy no hay enlace. El pedido prohíbe modificar Header/Footer, **no** ProductCard. Cambio de UI/navegación en Home = flujo conectado tocado.
- **Vocabulario de stock distinto**: Home `StockStatus = "en-stock" \| "agotado"`; pedido de variantes `available \| out_of_stock`. No renombrar campos de Home (triage de contrato). Types nuevos en `product-detail.types`; no unificar “de paso”.
- **`formatPrice` vive dentro de `shop-home/lib`**: reutilizar = import cross-feature. Extraer a `src/lib/` sería refactor no pedido (Rule of Three aún no); el pedido pide reusar el de shop-home → acoplamiento explícito aceptable en este ciclo.
- **Alineación de ids**: para que `/productos/[id]` desde Home funcione, el mock de detalle debe incluir al menos un producto cuyo `id` exista en `shopHomeMocks.products` (p. ej. `prod-gift`). Spec fija cuál(es).
- **CTA “Continuar”**: UI-only; destino real de checkout **fuera de scope** (como shop-home). Spec debe decir qué hace el botón habilitado (noop / `#` / disabled forever until next feature).
- **PurchaseBox sticky desktop** + formularios/tabs: varias islas cliente con estado local → **flujo con lógica** (habilitación CTA), no solo maqueta pasiva.
- **Una moneda**: `formatPrice` tipa `USD|VES`; mocks Home ya usan solo USD — detalle igual (una moneda en fixtures).
- **ProductInfo**: tabs o acordeón; **sin** sección “productos similares”.
- Grid variantes **3 columnas**, conteo múltiplo de 3, ≥6 (5 available + 1 out_of_stock).

---

## Blast radius (codegraph)

Consultas: `codegraph_explore` StoreHeader/StoreFooter/formatPrice/ProductCard/navegación; CLI `codegraph impact` / `callers`.

| Símbolo | Callers / impacto (codegraph) | Tests |
|---|---|---|
| `StoreHeader` | **1 caller**: `src/app/(shop)/page.tsx`. Impact: header + page. Pedido: **reusar sin editar** → blast de *lectura/import* en page detalle nueva; firma intacta. | sin tests |
| `StoreFooter` | **1 caller**: `src/app/(shop)/page.tsx`. Igual: import desde page detalle, **sin editar**. | sin tests |
| `formatPrice` | **Callers**: `ProductCard` (product-card.tsx). Impact: formatPrice → ProductCard → ProductsSection. Reuso desde product-detail **agrega callers**; no cambia firma si solo se importa. | sin tests |
| `Price` (tipo) | Callers: `formatPrice`, `shop-home.types` / mocks. Reuso tipado desde product-detail mocks. | n/a |
| `ProductCard` | Callers: `ProductsSection` → `ShopHomePage`. Impact Product type: ProductCard, ProductsSection, shop-home mocks/types. **Navegación a `/productos/[id]` lo TOCA** (añadir Link/href). | sin tests |
| `ProductsSection` | Callers vía page Home. Solo tocado si el Link vive aquí en vez de en ProductCard. | sin tests |
| `ShopHomePage` | Entry `/`. Tocada solo si ProductCard/ProductsSection cambian (composición sigue igual). | sin tests |
| `ShopLayout` / `RootLayout` | No requieren cambio para añadir ruta hija bajo `(shop)`. | sin tests |
| Ruta `/productos/[id]` + feature `product-detail/*` + `data/product-detail*` | **No existen** en el grafo. Blast futuro: page nueva + consumidores internos de la feature. | n/a |
| Admin `/admin` | Aislado — **no tocado**. | — |

**Resumen blast radius:** acotado a (1) **nueva** feature/ruta/mocks, (2) **edición mínima** de `ProductCard` (o ProductsSection) para Link a `/productos/[id]`, (3) imports de Header/Footer/`formatPrice` sin cambiar sus firmas. Fallo de UI detalle no rompe admin ni APIs (no hay). Riesgo silencioso: romper layout de Home al cablear el Link, o divergir tokens.

---

## Propiedades del cambio

| Propiedad | Respuesta |
|---|---|
| **Reversible** | Sí — UI + mocks estáticos + Link en Home; revert de archivos. Sin migraciones ni mutación de BD. |
| **Quién consume** | Nadie externo (sin API pública, partner ni app móvil). HTML para browser. → no dispara “Cruza un contrato”. |
| **Cuándo corre** | Bajo demanda (request de page). No cron/cola/listener. |
| **Qué volumen** | Prod hoy: **0** filas de catálogo real. Fixture detalle: **≥6** variantes (fijo en mock). A 12 meses: volumen catálogo desconocido; este cambio no procesa filas de prod. |
| **Dinero / auth / datos sensibles** | **No en runtime**: sin auth, sin pasarela, sin precios servidor, sin mutar saldo. UI **muestra** precio mock + campos requeridos decorativos; CTA no cobra. Área *catálogo* de `project.mdc` dispara planificación SDD, no eleva sola a ALTO sin wiring. |
| **Infra** | No: sin migraciones, esquema, Dockerfile, nixpacks, exporters ni timers. |

---

## Clasificación

| Eje | Valor | Justificación |
|---|---|---|
| **Tamaño** | **Mediano** | Feature nueva (~8 componentes) + `data/` + ruta dinámica + toque de navegación en Home. No trivial (1 archivo); no multi-capa backend. |
| **Riesgo** | **BAJO** | Reversible; blast acotado; sin API/auth/pagos reales; tokens ya fijados; Header/Footer firmas intactas. Residual: lógica local CTA/variantes sin tests + posible desalineación de ids mock. |
| **Complejidad de dominio** | Baja en este ciclo | Maqueta estática de PDP; dominio checkout/stock real no se cablea. |
| **Tipo** | Feature UI nueva + micro-intervención en ProductCard legacy-de-un-ciclo | No refactor legacy de riesgo medio/alto. `refactor-legacy.md` **no** aplica. |
| **Framework** | Next.js 16 App Router (no Angular, no Nest) | Skills: `nextjs-reference` + `rol-por-archivo` / `deploy-runtime` / `versiones-seguridad`. Runtime: **self-hosted**. Next 16.4.6 Active LTS → no eleva riesgo. |
| **Frontend** | Modo **CONFORMIDAD** | Tokens + oficio shop-home. Cargar `frontend-reference` (design-language, a11y, css-responsive, state-data para estado local UI) en apply/verify. |

### ¿Alcanza ruta mediana SDD?

**Sí.** Pipeline: `explore` → `spec` (checkpoint) → `apply` → `verify`.  
`propose` / `design` / `tasks` **opcionales**: el patrón ya está fijado por shop-home; no hay decisión de arquitectura abierta de alto riesgo. `tasks.md` puede ayudar por volumen de componentes pero **no es obligatorio** para mediana si spec deja criterios y paths claros.

---

## Flujos conectados

| Flujo conectado | ¿El cambio lo TOCA? (contrato/firma/evento/fila-clave compartida) | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| `ProductCard` → nav Home (`product-card.tsx`) | **sí** — hoy sin href; debe exponer navegación a `/productos/[id]` (Link u equivalente) usando `product.id` | no | sin tests / happy path navegación + estado agotado; **candidato #1 a romperse en silencio** |
| `ProductsSection` / `ShopHomePage` `/` | **sí (indirecto)** — consumen ProductCard; layout Home puede verse afectado por el Link | no | sin tests / smoke render Home |
| `StoreHeader` (firma props) | **no** (reuso import-only; **prohibido** editar) | no | — / n/a |
| `StoreFooter` (firma props) | **no** (reuso import-only; **prohibido** editar) | no | — / n/a |
| `formatPrice` + tipo `Price` | **sí (consumo)** — PriceBreakdown/PurchaseBox importan sin cambiar firma | no | sin tests / tipado en build; Vitest formatPrice sigue deuda shop-home |
| Nueva page `/(shop)/productos/[id]` | **sí** — nace acá; resuelve mock por `id` | no | sin tests / smoke + id desconocido (borde) |
| Feature `src/features/product-detail/*` (nuevo) | **sí** — UI PDP + estado local (variante, qty, required fields, tabs, sticky box, CTA disabled) | no | sin tests / **flujo con lógica** → happy + errores/bordes (CTA sin variante / campos vacíos / variante OOS); o **opt-out prototipo** explícito en spec |
| Mocks `data/product-detail*` (nuevo) | **sí** — fuente tipada; ids alineados a Home | no | n/a (fixtures); tipado en build |
| `ShopLayout` / `RootLayout` / tokens | **no** — consume tokens existentes | no | — |
| `AdminHomePage` `/admin` | **no** | no | — |
| Auth / sesión / carrito real | **no** | no | crítico futuro → nivel 3 |
| Checkout / pasarela / precios servidor | **no** — CTA/precio display mock | no | crítico futuro → nivel 3 + 2º eje |
| Deploy / schema / jobs | **no** | n/a | — |

**Candidato #1 a romperse en silencio:** `ProductCard` (único punto de Home que debe ganar navegación **sin** tests). Segundo: lógica CTA disabled en PurchaseBox/RequiredFieldsForm sin asserts.

### Deuda de tests (visible)

- Infra de tests: **inexistente** (post shop-home / foundation).
- Flujos tocados: todos **sin tests**.
- Naturaleza: selección de variante + validación de campos requeridos + disabled CTA = **flujo con lógica** → escala constitución nivel 2 (happy + errores + bordes). `data-testid` en VariantCard (pedido) facilita asserts futuros / verify estructural.
- Camino crítico (dinero/auth) **no cableado** → opt-out prototipo **admisible** si el DEV lo declara otra vez en spec (como shop-home). Sin declaración, spec debe planear tests del flujo con lógica.
- Verify esperado si opt-out: `npm run build` + asserts estructurales (feature folder, mocks ≥6 variantes / 1 OOS, grid 3, testids, sin deps nuevas, Header/Footer sin diff, tokens-only).

### Segundo eje (caminos críticos existentes)

Ningún flujo **existente** de dinero/auth/webhooks/fulfillment está cableado ni se toca.

| Señal | ¿Presente en lo que se toca? | ¿Cubierta hoy? |
|---|---|---|
| Concurrencia | no (UI local) | n/a |
| Cruza un contrato | no (sin API externa) | n/a |
| Depende del tiempo | no | n/a |
| Muta invariante de dinero/estado | **no** (precio display; sin debit) | n/a |

Deuda de dimensión: **ninguna aplicable** en este ciclo (no hay camino crítico runtime).

---

## Handoff a spec / apply

- Paths esperados (evidencia de patrón, no diseño cerrado):  
  - `src/app/(shop)/productos/[id]/page.tsx`  
  - `src/features/product-detail/components/*` (8 piezas del pedido)  
  - `data/product-detail.ts` + `data/product-detail.types.ts`  
  - toque mínimo `src/features/shop-home/components/product-card.tsx` (navegación)
- Reusar: `StoreHeader`, `StoreFooter`, `formatPrice`, tokens, placeholders, props chrome de `shopHomeMocks` donde baste.
- No tocar: firmas/implementación de Header/Footer; admin; globals/tokens salvo pedido incompleto de token faltante; deps nuevas.
- Design-language: **CONFORMIDAD** (no creación).
- Riesgo **BAJO** + tamaño **mediano** → ruta mediana alcanza.

---

## Referencias cargadas

- `.cursor/rules/constitution-codigo.mdc`
- `.cursor/rules/herramientas-detalle.mdc`
- `.cursor/skills/nextjs-reference/SKILL.md`
- `.cursor/skills/nextjs-reference/references/rol-por-archivo.md`
- `.cursor/skills/nextjs-reference/references/deploy-runtime.md`
- `.cursor/skills/nextjs-reference/references/versiones-seguridad.md`
- `.cursor/skills/frontend-reference/SKILL.md` (índice; design-language/a11y/css/state en apply)

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1
