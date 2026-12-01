# Explore — cart-view

> Maquetar vista **Carrito de Compras** (UI estática con mocks). Reutilizar `StoreHeader` / `StoreFooter`. Layout 2 columnas `grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-6` (utilidad ya en `globals.css`). Columna izq: lista `CartItem` + “Seguir comprando”; aside sticky: `OrderSummary`. Encabezado fuera del grid. Estados: filled (2–3 disponibles + 1 promo + 1 no disponible), empty (`EmptyCart`), out-of-stock-en-carrito. Sin lógica de pago real, sin persistencia real. Placeholders genéricos; tokens existentes.

## Memoria previa consultada

- #1671 [bugfix] Tailwind no emite `grid-cols-[1fr_380px]` → fix utilidad en `src/app/globals.css` `@layer utilities` con media `width >= 64rem`. **Implica:** cart-view **debe reusar la misma clase** en JSX; no reinventar grid ni duplicar CSS salvo que la utilidad se rompa otra vez.
- #1664 [decision] Verify product-detail PASS → opt-out Vitest; verify = `npm run build` + asserts; Header/Footer `git diff --exit-code`. **Implica:** mismo piso de verify posible si el DEV re-declara opt-out; no asumir suite Vitest instalada.
- #1661 [decision] Spec product-detail → Won't Vitest/API/auth/pagos como deuda; stock variantes `available|out_of_stock` no unifica Home. **Implica:** cart types propios en `/data`; no renombrar stock de Home; opt-out hay que **re-declarar** en spec de cart-view.
- #1666 [discovery] ProductCard link solo con mock PDP (`getProductById`). **Implica:** “Seguir comprando” puede apuntar a `/` o a un producto con fixture; no inventar ids sin fixture PDP.
- #1657 [decision] shop-home archivado PASS → deuda explícita: Vitest, buscador/auth/pagos/stock/**carrito reales**. **Implica:** esta feature cierra la maqueta de carrito, **no** el carrito real; no cablear persistencia ni checkout.
- #1662 [decision] Tasks product-detail → ruta mediana sin design; componentes partidos; presupuesto Bajo. **Implica:** cart-view puede ir mediana igual si spec fija paths/criterios.
- sin resultados específicos para query `"cart-view"` / feature carrito UI (solo deudas “carrito reales” en archive shop-home).
- Repo gana sobre memoria: **hoy** ya existen PDP (`product-detail`), stub `pedido/[id]`, utilidad grid 1fr+380px, y **no** existe ruta/feature cart.

---

## Qué existe hoy (evidencia)

| Pieza | Estado |
|---|---|
| Stack | Next `16.4.6` (Active LTS), React 19.3, Tailwind 4.3.3, TypeScript ^5 |
| Runtime | **Self-hosted** asumido (`project.mdc` / Dokploy). `next.config.ts`: `cacheComponents` + `partialPrefetching`; **sin** `output: 'standalone'`; sin Dockerfile/nixpacks en repo |
| Shop layout | `ShopLayout` — solo `bg-bg text-text` flex; **no** monta Header/Footer (viven en cada page) |
| Páginas patrón chrome | `page.tsx` (home), `productos/[id]/page.tsx`, `pedido/[id]/page.tsx` — todas: `StoreHeader` + main + `StoreFooter` con props de `shopHomeMocks` |
| Ruta / feature cart | **No existe** (`grep` cart/carrito solo en header badge + meta layout; glob `features/cart*` = 0) |
| `StoreHeader` | `'use client'`; props `{ categories, currencyLabel, cartCount }`; link carrito **`href="#"`** (L88–99); badge si `cartCount > 0` |
| `StoreFooter` | Server-safe; props `{ description, groups, copyright }` |
| `ProductTile` | **Privada** en `product-hero.tsx` (L41–61); `TILE_PX = 144`; `TILE_SHADOW = "shadow-[0_8px_24px_rgba(0,0,0,0.55)]"`; `data-testid="product-tile"` — **no exportada** |
| `ProductTileMini` | Exportada; tile ~aspect-square + nombre; **otro rol** (related), no el visual PDP 144px |
| `QuantityStepper` | Exportada; props `{ value, min?, max?, disabled?, onChange }`; label fijo **"Cantidad"** + `id="qty-label"` hardcodeado (colisión si N steppers) |
| `PriceBreakdown` | Exportada; `unitPriceCentavos`, `quantity`, `serviceFeeCentavos?`; líneas Subtotal / Cargo de servicio / Total — **sin línea Descuento** |
| Promo / precios | `effectiveUnitPriceCentavos`, `isPromotionActive` en `product-detail/lib/promotion-price.ts`; `formatVariantPrice` → `formatPrice` (USD fijo) |
| Grid 1fr+380px | Utilidad documentada en `globals.css` L63–72; ya usada en `product-detail-client.tsx` L54 + aside `lg:sticky lg:top-20 h-fit` |
| Tokens | `:root` / `@theme`: brand, bg, surface, text, muted, action + Sora. **No hay token green/success/discount** |
| Fixtures `/data` | `shop-home*`, `product-detail*`, `status-modal*` — **sin** `cart*` |
| Tests | Cero archivos `*.test/spec.*`; `package.json` sin script `test` / Vitest |
| Deps UI | Sin lucide/headless/form libs — iconos SVG inline (patrón Header/Stepper) |

### Patrones detectados (a seguir)

1. **Feature-based Next**: ruta en `src/app/(shop)/…`; UI en `src/features/<feature>/components/` (kebab-case → PascalCase) + `lib/` local si hace falta.
2. **Mocks tipados en `/data`**: una fuente por superficie → cart-view → `data/cart-view.ts` + `data/cart-view.types.ts` (o nombre acordado); reusar paths de imagen de placeholders existentes; campos inciertos → `null`.
3. **Page Server Component** ensambla chrome + vista; `'use client'` solo en hojas interactivas (stepper, vaciar, editar mock).
4. **Chrome por page**, no en layout: importar Header/Footer desde `shop-home` con props de `shopHomeMocks` (o chrome mínimo en fixture cart **sin** editar componentes salvo decisión explícita de cablear `href` del carrito).
5. **Tokens conformidad (modo CONFORMIDAD)**: `bg-bg`, `bg-surface`, `text-text`, `text-muted`, `bg-action` / `text-action`, focus `outline-action`, hover `brightness-125` / active `brightness-90`, `tabular-nums` en montos. Token faltante (verde descuento) → **pedido incompleto**, no literal.
6. **Aside sticky**: patrón PDP — sticky en el `<aside>` del layout, no dentro del card de resumen.
7. **CTA disabled**: patrón `PurchaseBox` / `ProductCard` — misma clase disabled opacity-40 + cursor-not-allowed.
8. **Verify heredado**: build + asserts estructurales; opt-out Vitest solo si DEV lo declara otra vez (prototipo, no camino crítico cableado).

### Tensiones a declarar (no resolver acá)

- **`ProductTile` no exportado** vs brief “mismo visual ProductTile PDP”: extraer a módulo compartido **toca** `product-hero` (flujo PDP) vs duplicar constantes/markup en cart (deuda visual / Drift).
- **`QuantityStepper` con label “Cantidad” + id fijo**: en carrito N ítems → ids duplicados y label ruidoso; reusar as-is vs extensión (prop `hideLabel` / `labelId`) que **toca** PDP.
- **`PriceBreakdown` sin descuento**: OrderSummary pide línea promo → extender componente (toca PurchaseBox/PDP) vs OrderSummary propio que reusa `formatVariantPrice` + criterio fee (duplica shape visual).
- **Demo EmptyCart vs filled**: un solo mock default + ruta/query/`[preview]` vs dos páginas; segundo array vacío obligatorio en fixture.
- **Token verde descuento ausente**: design-language manda PARÁ; alternativas con tokens existentes (`text-action`, `text-muted` + line-through) requieren OK del DEV.
- **Link Header `href="#"`**: cablear a `/carrito` (o similar) **edita** `StoreHeader` → blast a Home/PDP/pedido; brief no lo pide explícito.
- **Área carrito** en `project.mdc` dispara planificación (este ciclo SDD); **no** implica pagos reales en este pedido.
- **Montos en UI**: display mock con aritmética de promo existente; CTA “Proceder al pago” no cobra (stub/`#`/disabled policy a fijar en spec).

---

## Blast radius (codegraph)

Consultas: `codegraph_explore` StoreHeader/StoreFooter/ProductTile/QuantityStepper/PriceBreakdown/promo helpers; CLI `codegraph impact` / `callers`.

| Símbolo | Callers / impacto (codegraph) | Tests |
|---|---|---|
| `StoreHeader` | Callers: `ShopHomePage`, `ProductDetailPage`, `PedidoStubPage` (6 hops incl. pages). Impact 7 símbolos. Pedido: **reusar**; editar `href` carrito = TOCA las 3 pages. | sin tests |
| `StoreFooter` | Mismos 3 pages. Impact 7. Reuso import-only si no se edita. | sin tests |
| `ProductTile` (privada) | **1 caller**: `ProductHero` only. Extraer/exportar → edita `product-hero.tsx` → ProductHero → ProductDetailClient → PDP. | sin tests |
| `ProductTileMini` | Callers: `RelatedProducts` → ProductDetailClient. **No** sustituye visual 144px del brief. | sin tests |
| `QuantityStepper` | Callers: `PurchaseBox` → ProductDetailClient. Impact 5. Cambiar API/label → TOCA PDP. | sin tests |
| `PriceBreakdown` | Callers: `PurchaseBox` → ProductDetailClient. Impact 5. Agregar línea descuento → TOCA PDP. | sin tests |
| `formatVariantPrice` | Callers: PriceBreakdown, VariantCard, PurchaseBox (+ formatVariant). Impact 10. Import-only desde cart = OK si firma intacta. | sin tests |
| `formatPrice` | Callers: formatVariantPrice + ProductCard. Impact 14. No tocar firma. | sin tests |
| `effectiveUnitPriceCentavos` | Callers: VariantCard, PurchaseBox, related-products. Impact 12. Reuso import-only. | sin tests |
| `isPromotionActive` | Callers: VariantCard, ProductHero (+ client). Impact 9. Reuso import-only. | sin tests |
| `lg:grid-cols-[1fr_380px]` (CSS) | Usado en `product-detail-client.tsx`. Cart reusa clase; **no** borrar utilidad. | n/a |
| Ruta cart + `features/cart-view/*` + `data/cart-view*` | **No existen** en el grafo. Blast futuro = feature nueva. | n/a |
| Admin / APIs / auth | Aislados — **no tocados** en este brief. | — |

**Resumen blast radius:** acotado a (1) **nueva** ruta/feature/mocks, (2) **imports** de Header/Footer + helpers de precio sin cambiar firmas, (3) **opcional** tocar `ProductTile` / `QuantityStepper` / `PriceBreakdown` / `StoreHeader` solo si spec elige extraer/extender/cablear link. Fallo de UI carrito no rompe APIs (no hay). Riesgo silencioso: romper PDP al “mejorar” stepper/breakdown de paso, o perder el grid 2 cols si se abandona la utilidad CSS.

---

## Propiedades del cambio

| Propiedad | Respuesta |
|---|---|
| **Reversible** | Sí — UI + mocks estáticos (+ opcional Link header). Revert de archivos. Sin migraciones ni mutación de BD. |
| **Quién consume** | Nadie externo (sin API pública, partner ni app móvil). HTML para browser. → no dispara “Cruza un contrato”. |
| **Cuándo corre** | Bajo demanda (request de page). No cron/cola/listener/retry. |
| **Qué volumen** | Prod hoy: **0** carritos reales. Fixture: **~3–4** ítems filled + **0** empty (arrays fijos). A 12 meses: volumen carrito real desconocido; este cambio **no** procesa filas de prod. |
| **Dinero / auth / datos sensibles** | **No en runtime**: sin auth, sin pasarela, sin persistencia, sin mutar saldo. UI **muestra** subtotal/descuento/fee/total mock; CTA no cobra. Área *Carrito / checkout* de `project.mdc` dispara planificación SDD; **no** eleva sola a ALTO sin wiring de pagos (mismo criterio que product-detail explore). |
| **Infra** | No: sin migraciones, esquema, Dockerfile, nixpacks, exporters ni timers. (Reusar utilidad CSS existente ≠ cambio de arranque.) |

---

## Clasificación

| Eje | Valor | Justificación |
|---|---|---|
| **Tamaño** | **Mediano** | Feature nueva (CartItem, OrderSummary, EmptyCart, page, fixtures 2 estados) + reuso chrome/pricing. No trivial; no multi-capa backend. |
| **Riesgo** | **BAJO** | Reversible; blast acotado a UI nueva; sin API/auth/pagos reales; tokens ya fijados; Next 16.4.6 Active LTS. Residual: lógica local (CTA disabled si OOS, promo display) sin tests + decisiones de extracción que podrían tocar PDP. |
| **Complejidad de dominio** | **Baja** en este ciclo | Maqueta estática de carrito; dominio checkout/stock/pago real no se cablea. Composición de estados UI (empty / OOS / promo) es presentación, no dominio rico. |
| **Tipo** | Feature UI nueva (+ posibles micro-extensiones a product-detail si se extrae tile/stepper) | No refactor legacy de riesgo medio/alto. `refactor-legacy.md` **no** aplica. |
| **Framework** | Next.js 16 App Router (no Angular, no Nest) | Skills: `nextjs-reference` + `rol-por-archivo` / `deploy-runtime` / `versiones-seguridad`. Runtime: **self-hosted**. |
| **Frontend** | Modo **CONFORMIDAD** | Tokens + oficio shop-home/PDP. Cargar `frontend-reference` (design-language, a11y, css-responsive, state-data local) en apply/verify. |

### ¿Alcanza ruta mediana SDD?

**Sí.** Pipeline: `explore` → `spec` (checkpoint) → `apply` → `verify`.  
`propose` / `design` / `tasks` **opcionales**: el patrón ya está fijado por shop-home + product-detail. Subir a completa **solo si** el DEV exige extracción compartida de `ProductTile`+API stepper+PriceBreakdown en el mismo ciclo (ahí conviene `propose` con plan escalonado: UI cart primero sin tocar PDP, extracción después).

---

## Flujos conectados

| Flujo conectado | ¿El cambio lo TOCA? (contrato/firma/evento/fila-clave compartida) | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| Nueva ruta carrito + `features/cart-view/*` | **sí** — crea el flujo (page + componentes + mocks) | no | sin tests / happy path render filled+empty + bordes OOS/CTA disabled (**candidato #1 a romperse en silencio** si no hay asserts/build gate) |
| `EmptyCart` (estado vacío) | **sí** — obligatorio; consume mock array vacío | no | sin tests / happy path empty |
| `OrderSummary` + montos mock (subtotal/descuento/fee/total) | **sí** — lógica de display (promo + fee criterio PriceBreakdown); CTA disabled si ítem no disponible | no | sin tests / happy + bordes (promo on/off, fee ausente, CTA disabled) — **flujo con lógica** |
| `StoreHeader` (firma props) | **no** si solo import; **sí** si se cambia `href="#"` → `/carrito` o `cartCount` desde mock cart | no | sin tests / smoke header en 3 pages si se edita |
| `StoreFooter` (firma props) | **no** (reuso import-only) | no | — / n/a |
| `QuantityStepper` → `PurchaseBox` (PDP) | **no** si reuso as-is o copia local; **sí** si se extiende API (label/id) | no | sin tests / regresión PDP stepper si se toca |
| `PriceBreakdown` → `PurchaseBox` (PDP) | **no** si OrderSummary nuevo; **sí** si se agrega línea descuento al breakdown compartido | no | sin tests / regresión PDP totales si se toca |
| `ProductTile` / `ProductHero` (PDP) | **no** si se duplica visual en cart; **sí** si se extrae módulo compartido | no | sin tests / regresión hero tile si se extrae |
| `formatVariantPrice` / `effectiveUnitPriceCentavos` / `isPromotionActive` | **sí (consumo)** — import sin cambiar firma | no | sin tests / tipado en build; Vitest format/promo sigue deuda product-detail |
| `formatPrice` + Home `ProductCard` | **no** (indirecto vía formatVariantPrice; firma intacta) | no | deuda shop-home |
| Grid utility `lg:grid-cols-[1fr_380px]` + PDP layout | **sí (consumo CSS)** — misma clase; no eliminar de `globals.css` | no | smoke visual PDP+cart |
| Stub `pedido/[id]` / checkout real | **no** en este brief (CTA no debe cablear pago real) | no | — |
| Home `/` catálogo | **no** salvo Link “Seguir comprando” → `/` (navegación outbound, sin editar Home) | no | smoke opcional |

### Segundo eje (caminos críticos existentes)

Ningún flujo **conectado y cableado** es camino crítico de dinero/auth/webhooks en este ciclo (CTA no cobra; sin persistencia). Señales de dimensión sobre **display** de totales mock:

| Señal | ¿Presente? | ¿Cubierta hoy? | Nota |
|---|---|---|---|
| Concurrencia | no (sin mutación compartida) | n/a | — |
| Cruza un contrato | no (sin API externa) | n/a | — |
| Depende del tiempo | no (promo mock estática; `isPromotionActive` no usa clock) | n/a | — |
| Muta invariante de dinero/estado | **no** (solo render) | n/a | Si más adelante el carrito muta totales/stock → eleva a crítico |

**Deuda de nivel (visible):** todos los flujos tocados están en **sin tests** frente a requerido happy+bordes para lógica de CTA/OOS/empty. Misma clase de deuda aceptada en shop-home/product-detail — spec debe **re-declarar** opt-out o cerrar asserts/Vitest.

**Deuda de dimensión:** ninguna señal de segundo eje aplicable a runtime crítico hoy.

---

## Señales `sdd.paths.json`

Estado actual: `specRequired.paths` incluye `**/features/checkout/**`, `**/app/**/checkout/**`, pagos, auth, dal, proxy, etc. **No** lista `cart` / `carrito`.

| Señal | ¿Agregar? | Motivo |
|---|---|---|
| `**/features/cart*/**` o `**/features/cart-view/**` | **Opcional / recomendable cuando deje de ser maqueta** | Gate temprano si mañana nace lógica de carrito real; para UI estática el ciclo SDD ya corre por pedido |
| `**/app/**/carrito/**` (o `/cart`) | **Opcional** alineado al path de ruta que fije spec | Simetría con checkout paths |
| Tocar `**/features/checkout/**` | **No en este brief** | Pedido explícito: sin pago real |

No compensar con prosa: si se agrega señal, va al JSON.

---

## Decisiones abiertas (críticas para spec)

1. **ProductTile:** ¿extraer export compartido (`product-tile.tsx`) desde `product-hero` (toca PDP) o **duplicar** markup/`TILE_PX`/`TILE_SHADOW` dentro de cart-view (deuda visual aceptada)?
2. **Empty vs filled:** ¿default filled en `/carrito` + empty vía query/`?empty=1` / ruta preview / toggle cliente mock, o dos entrypoints? Fixture debe exponer **ambos** arrays.
3. **Token descuento (verde):** ¿DEV aprueba token nuevo (nombre/hex) en `globals.css`, o descuento solo con tokens actuales (`text-action` / `text-muted` + line-through) sin verde?
4. **OrderSummary vs PriceBreakdown:** ¿componente nuevo en cart (recomendado para no tocar PDP) que copie criterio fee + agregue línea descuento, o extender `PriceBreakdown` (blast PDP)?
5. **QuantityStepper en lista:** ¿reuso con label visible “Cantidad”, extensión (`hideLabel`/`id` único — toca PDP), o stepper cart-local?
6. **Ruta canónica:** ¿`/carrito` (ES) vs `/cart`? Afecta Link Header y “Seguir comprando”.
7. **Cablear Header `href="#"` → ruta carrito:** ¿dentro de este ciclo o Won't explícito (deuda navegación)?
8. **CTA “Proceder al pago”:** destino mock (`#`, `/pedido/...`, disabled forever) — no checkout real.
9. **Vitest:** ¿opt-out prototipo re-declarado (como product-detail) o asserts/Vitest mínimos para empty/OOS/CTA?
10. **`cartCount` en Header:** ¿sigue el de `shopHomeMocks` o refleja length del mock cart en la page carrito (solo esa page)?

---

## Recomendación de ruta SDD

- **Ruta: mediana** — `explore` → `spec` (checkpoint) → `apply` → `verify`.
- Saltar `propose` / `design` / `tasks` salvo que spec elija un paquete de extracciones compartidas (ProductTile + Stepper API + PriceBreakdown) en el mismo PR → entonces `propose` con pasos y rollback.
- Apply debe declarar modo **conformidad** y citar tokens/estados leídos de PDP/Header antes de editar cualquier chrome compartido.
- Verify: `npm run build` + asserts estructurales (existencia ruta, EmptyCart, OOS badge, utilidad grid intacta, HEX_CLEAN en feature); Header/Footer diff exit 0 **si** spec prohíbe editarlos.

---

## Lectura (prueba sdd.readproof.json)

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a  
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

📚 Referencias cargadas: `constitution-codigo.mdc`, `herramientas-detalle.mdc`, `nextjs-reference/SKILL.md`, `nextjs-reference/references/rol-por-archivo.md`, `nextjs-reference/references/deploy-runtime.md`, `nextjs-reference/references/versiones-seguridad.md`, `frontend-reference/SKILL.md`, `frontend-reference/references/design-language.md`, `frontend-layers.mdc` (adjunto al leer TSX)
