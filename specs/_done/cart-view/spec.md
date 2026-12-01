# Spec — cart-view

⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)
- Nueva ruta `/carrito` + `features/cart-view/*` + mocks `data/cart-view*`: tocado, sin Vitest → **deuda explícita aprobada por el DEV** (opt-out prototipo; verify = `npm run build` + asserts estructurales)
- `EmptyCart` (estado vacío vía `?empty=1`): tocado, sin Vitest → **misma deuda**
- `OrderSummary` + `cart-totals` (subtotal / descuento / fee / total / CTA disabled por OOS): tocado, flujo con lógica, sin Vitest → **misma deuda**
- Consumo import-only `formatVariantPrice` / helpers promo (si se usan): tipado vía build; suite format/promo sigue **deuda product-detail**

## Problema

No existe la vista **Carrito de Compras** bajo App Router: cero ruta `src/app/(shop)/carrito/`, cero feature `src/features/cart-view/`, cero mocks `data/cart-view*`. El badge/link del carrito en `StoreHeader` sigue en `href="#"` y no hay superficie UI para filled / empty / ítem no disponible / resumen con descuento. Falta maquetar la vista estática (lista + resumen sticky + empty) reutilizando `StoreHeader` / `StoreFooter` y la utilidad CSS `lg:grid-cols-[1fr_380px]` ya presente en `globals.css`, **sin** cablear pagos, persistencia ni editar Header/Footer/PDP.

Fuente de blast radius: `specs/cart-view/explore.md`.

## Scope (MoSCoW)

### Must

1. **Ruta App Router** `src/app/(shop)/carrito/page.tsx` — Server Component que compone `StoreHeader` + `<main>` + `StoreFooter` (mismo patrón chrome que Home/PDP/pedido). Props de Header/Footer desde `shopHomeMocks` (o chrome mínimo en fixture cart **sin** editar los componentes).
2. **Demo empty vs filled (aprobado):**
   - Default `/carrito` → mock **filled**.
   - Query `?empty=1` → mock **vacío** y UI `EmptyCart`.
   - Fixture exporta **ambos** arrays/estados tipados (filled + empty).
3. **Feature** `src/features/cart-view/` con archivos kebab-case → export PascalCase:
   - `components/cart-view-client.tsx` — orquesta estado local mock (qty, eliminar, vaciar) sin fetch/HTTP.
   - `components/cart-item.tsx`
   - `components/order-summary.tsx`
   - `components/empty-cart.tsx`
   - `components/product-tile.tsx` — **duplicado visual** 144px + misma sombra que PDP (`TILE_PX` / `TILE_SHADOW`); **NO** extraer ni editar `product-hero.tsx`.
   - `lib/cart-totals.ts` — aritmética de display (centavos enteros; sin float).
4. **Layout:**
   - Encabezado **fuera** del grid: `h1` «Carrito de compras»; subtítulo «{n} producto(s) en tu carrito»; link «Vaciar carrito» a la derecha del subtítulo **solo si** hay ítems.
   - Luego grid: `grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-6` (**reusar** utilidad existente en `globals.css`; no reinventar ni borrar la regla).
   - Columna izq: lista `CartItem` + enlace «Seguir comprando» → Home `/`.
   - Aside: `lg:sticky lg:top-20 h-fit` con `OrderSummary` (sticky en el `<aside>`, no dentro del card).
5. **CartItem** (por ítem):
   - Imagen vía `ProductTile` local (visual 144px + sombra).
   - Nombre; línea `categoría · varianteNombre`.
   - Tag «Entrega instantánea» si `entregaInstantanea` (pill con **tokens existentes**, color distinto al texto base — p. ej. `bg-surface` / `text-action` / borde; **sin** hex nuevos).
   - `requiredFieldValue` readonly (si presente) + link «Editar» → `/productos/{productId}`.
   - **Stepper compacto local** en cart (mismas clases visuales que el de PDP; ids únicos por ítem). **NO** importar/editar `QuantityStepper` de PDP.
   - Precio unitario × cantidad = total de línea recalculado (display vía `formatVariantPrice` o helper thin que lo llame; `tabular-nums`).
   - Botón eliminar (ícono basurero SVG inline) en esquina superior derecha.
6. **Out-of-stock-en-carrito** (`disponible: false`):
   - Card atenuada; badge «Ya no disponible»; stepper **disabled**; solo acción eliminar.
7. **OrderSummary** (componente **nuevo** en cart; **NO** extender `PriceBreakdown` de PDP):
   - Título «Resumen del pedido».
   - Subtotal ({n} producto(s)).
   - Línea **Descuento** solo si promo activa — estilo `text-action`, signo negativo; **NO** inventar hex verde; **NO** agregar `--color-success`.
   - «Cargo por servicio» / «Cargo de servicio» si `serviceFeeCentavos` es `number` (mismo criterio que `PriceBreakdown`: `typeof === "number"`; ausente/`null` → no mostrar).
   - Divisor; **Total** destacado.
   - CTA «Proceder al pago →» full width; **disabled** si ≥1 ítem con `disponible: false`.
   - Microcopy candado SVG + «Pago seguro y encriptado».
   - CTA = `button` disabled o enabled **noop** / Link stub sin checkout real (sin pasarela).
8. **EmptyCart:** centrado; ícono carrito vacío SVG inline; «Tu carrito está vacío»; CTA «Explorar catálogo» → `/`.
9. **Mocks tipados** `data/cart-view.types.ts` + `data/cart-view.ts`:
   - `CartItem`: `{ id, productId, nombre, categoria, varianteNombre, imagenUrl, entregaInstantanea, requiredFieldValue?, cantidad, precioUnitarioCentavos, disponible }`.
   - Campos de carrito para resumen (declarados en types; valores mock de demo, no “precios de negocio reales”): p. ej. `promotion?: { activa: boolean; descuentoCentavos: number; etiqueta?: string } | null` y `serviceFeeCentavos?: number | null` a nivel carrito (o shape equivalente explícita).
   - Mock **filled:** 2–3 ítems `disponible: true`, **1** con promoción a nivel carrito activa (línea descuento visible), **1** `disponible: false` («Ya no disponible»).
   - Mock **empty:** array de ítems vacío.
   - Centavos enteros; display USD vía formateadores existentes; placeholders genéricos propios (reusar `/public/placeholders/` cuando aplique); **cero** copy de sitios externos.
10. **Reuso chrome sin editar:** import `StoreHeader` / `StoreFooter`; **prohibido** modificar `store-header.tsx` ni `store-footer.tsx` (link carrito permanece `#`).
11. **Solo UI estática / estado local mock:** sin API, BD, auth, pagos, persistencia de carrito.

### Should

- Conformidad visual shop/PDP: tokens `brand|bg|surface|text|muted|action`; hover/active `brightness-125` / `brightness-90`; focus `outline-action`; CTA disabled `opacity-40` + `cursor-not-allowed` (patrón PurchaseBox); cero hex/rgb de producto en feature.
- Semántica: `header` / `main` / `footer`; **un solo `h1`**; controles focusables; touch targets ≥ 24px en stepper/eliminar/CTA.
- `cartCount` en la page carrito puede reflejar `items.length` del mock **activo** (solo esa page; no edita Header).
- `data-testid` clave: p. ej. `cart-view`, `cart-item`, `cart-item-oos`, `order-summary`, `empty-cart`, `cart-checkout-cta`, `product-tile` (tile local).
- Link «Seguir comprando» y EmptyCart CTA apuntan a `/` (Home).

### Could

- Animación/motion corta (< 300ms) al eliminar ítem o vaciar (opcional; no bloquea).
- Etiqueta de promo en OrderSummary si el mock trae `etiqueta`.

### Won't

- Pagos / pasarela / webhooks / checkout real / cablear CTA a cobro.
- Auth / sesión / cookies / roles.
- API, DAL, Route Handlers, Server Actions, fetch, BD, migraciones.
- Persistencia real de carrito / stock servidor / precios servidor.
- Modificar `store-header.tsx`, `store-footer.tsx`, `ShopLayout`, `RootLayout`.
- Modificar `product-hero.tsx` / extraer `ProductTile` compartido; modificar `QuantityStepper` / `PriceBreakdown` / `PurchaseBox` de PDP.
- Unificar stepper cart ↔ PDP (**deuda Rule of Three** — documentada).
- Token `--color-success` / hex verde nuevo; tocar `globals.css` salvo bug demostrado de la utilidad grid (no esperado).
- Instalar o escribir Vitest / Playwright / Jest (**opt-out prototipo**, misma deuda que product-detail).
- Dependencias UI nuevas (lucide, etc.).
- Agregar señales `cart*` a `sdd.paths.json` en este ciclo (opcional post-maqueta; no compensar con prosa).

## Decisiones aprobadas por el DEV (defaults orquestador)

| # | Decisión | Estado |
|---|---|---|
| 1 | `ProductTile`: duplicar visual 144px + sombra en cart-view; **no** extraer / **no** editar `product-hero.tsx` | **OK** |
| 2 | Descuento: token `text-action` (no hex verde; no `--color-success`) | **OK** |
| 3 | Demo: `?empty=1` → EmptyCart; default filled | **OK** |
| 4 | Header/Footer: reuso import-only; **no** modificar; link carrito sigue `#` | **OK** |
| 5 | Vitest: opt-out prototipo; verify = `npm run build` + asserts estructurales | **OK** |
| — | Stepper: **compacto local en cart** (clon look); no tocar PDP `QuantityStepper` | **OK** (implícito / preferencia orquestador) |
| — | `OrderSummary` propio (no extender `PriceBreakdown`) | **OK** (implícito por Won't PDP) |
| — | Ruta canónica `/carrito` (ES) | **OK** (brief) |

## Disposición de flujos conectados

| Flujo (desde explore) | Disposición | Evidencia / plan |
|---|---|---|
| Nueva ruta carrito + `features/cart-view/*` | **EN SCOPE** | Crea page + componentes + lib; criterios Must 1–8; assert estructural + build. Sin Vitest → deuda opt-out. |
| `EmptyCart` (estado vacío) | **EN SCOPE** | `?empty=1` + mock vacío; criterio AC empty; sin Vitest → deuda. |
| `OrderSummary` + montos mock (subtotal/descuento/fee/total + CTA) | **EN SCOPE** | Lógica en `cart-totals` + UI; criterios AC totales/CTA; sin Vitest → deuda. |
| `StoreHeader` (firma props) | **FUERA DE SCOPE / no afectado** | Solo import; **diff prohibido** en `store-header.tsx`. Link `#` intacto. |
| `StoreFooter` (firma props) | **FUERA DE SCOPE / no afectado** | Solo import; **diff prohibido** en `store-footer.tsx`. |
| `QuantityStepper` → `PurchaseBox` (PDP) | **FUERA DE SCOPE / no afectado** | Cart usa stepper **local**; **cero** edits a `quantity-stepper.tsx`. |
| `PriceBreakdown` → `PurchaseBox` (PDP) | **FUERA DE SCOPE / no afectado** | `OrderSummary` nuevo; **cero** edits a `price-breakdown.tsx`. |
| `ProductTile` / `ProductHero` (PDP) | **FUERA DE SCOPE / no afectado** | Tile **duplicado** en `cart-view/components/product-tile.tsx`; **cero** edits a `product-hero.tsx`. |
| `formatVariantPrice` / `effectiveUnitPriceCentavos` / `isPromotionActive` | **EN SCOPE (consumo)** | Import sin cambiar firma; tipado en build. Promo de carrito puede ser campo mock propio (`promotion.activa` + `descuentoCentavos`) — reuso de helpers PDP **opcional** si encaja sin tocar firmas. |
| `formatPrice` + Home `ProductCard` | **FUERA DE SCOPE / no afectado** | Firma intacta; solo vía `formatVariantPrice` si se usa. |
| Grid utility `lg:grid-cols-[1fr_380px]` + PDP layout | **EN SCOPE (consumo CSS)** | Misma clase en JSX cart; **no** eliminar utilidad de `globals.css`. |
| Stub `pedido/[id]` / checkout real | **FUERA DE SCOPE / no afectado** | CTA noop; no cablea pago. |
| Home `/` catálogo | **FUERA DE SCOPE / no afectado** | Solo Link outbound «Seguir comprando» / EmptyCart → `/`; sin editar Home. |

## Testing — escala y segundo eje

### Clasificación de flujos nuevos / tocados

| Flujo | Nivel | Justificación |
|---|---|---|
| Page carrito + chrome + ProductTile local + EmptyCart presentacional | **1** | Composición / props. |
| CartItem lista + stepper local + eliminar/vaciar (estado mock) | **2** | Lógica UI local (qty, OOS disabled, remove). |
| OrderSummary + `cart-totals` (subtotal, descuento condicional, fee, total, CTA disabled si OOS) | **2** | Lógica de display + bordes. |
| Consumo `formatVariantPrice` (si aplica) | **1** | Helper existente; sin reimplementar formateo. |

**Camino crítico (nivel 3):** ninguno — CTA no cobra; sin auth/persistencia/mutación de dinero en runtime.

### Opt-out de harness de tests (declarado)

Prototipo UI **sin camino crítico**. El DEV declara **Won't Vitest** en este ciclo (igual que product-detail). Happy path verificable = **`npm run build` exit 0** + asserts estructurales abajo. Eso **no** cierra la escala nivel 2 de totales/CTA/OOS/empty: queda **deuda explícita** (ver 🛑).

### Segundo eje (camino crítico)

No hay flujo nivel 3 en scope. Señales ausentes (declaradas):

- sin concurrencia
- no cruza contrato HTTP (nadie externo consume API; HTML solo browser)
- no depende del tiempo de negocio (promo mock estática; sin clock)
- no muta invariante de dinero/estado en runtime (montos mock decorativos; CTA no cobra)

### Propiedades del cambio (explore) → criterios derivados

- **Recurrente:** no — N/A.
- **Consumidor externo:** no — N/A (sin OpenAPI ni paridad).
- **Volumen que crece:** fixture N fijo ~3–4 ítems filled + 0 empty. Criterio: ítems viven solo en `data/cart-view.ts`; no se inventa segunda lista en componentes. Colección carrito real / paginación = deuda futura (ver 🛑).

## Criterios de aceptación (verificables)

1. **Ruta:** existe `src/app/(shop)/carrito/page.tsx`; renderiza Header + main + Footer; default filled; con `searchParams` / query `empty=1` (o equivalente App Router tipado) muestra `EmptyCart`.
2. **Feature files:** existen exactamente (o al menos) los paths Must: `cart-view-client.tsx`, `cart-item.tsx`, `order-summary.tsx`, `empty-cart.tsx`, `product-tile.tsx`, `lib/cart-totals.ts`.
3. **Mocks:** existen `data/cart-view.types.ts` y `data/cart-view.ts` con tipo `CartItem` (campos Must 9) + promo/fee tipados; filled tiene 2–3 disponibles + 1 no disponible + promo activa con `descuentoCentavos` > 0; empty = array vacío exportado.
4. **Chrome sin diff:** page importa `StoreHeader` y `StoreFooter`; diff del feature **no** modifica `store-header.tsx` ni `store-footer.tsx`.
5. **Layout:** encabezado fuera del grid; markup usa clase `lg:grid-cols-[1fr_380px]` (y `gap-6`); aside con `lg:sticky lg:top-20 h-fit`; utilidad en `globals.css` **sigue presente**.
6. **Encabezado copy:** un `h1` «Carrito de compras»; subtítulo con conteo `producto(s)`; «Vaciar carrito» visible solo con ítems.
7. **CartItem filled:** muestra tile, nombre, categoría · variante, precio unitario y total línea = `precioUnitarioCentavos * cantidad` (vía `cart-totals` o equivalente); stepper local ajusta cantidad en estado cliente; eliminar quita el ítem del estado local.
8. **Entrega instantánea:** si `entregaInstantanea === true`, pill visible con tokens existentes (sin hex nuevos).
9. **Editar:** link a `/productos/{productId}` cuando hay valor editable / campo requerido mostrado.
10. **OOS:** ítem `disponible: false` → badge «Ya no disponible», card atenuada, stepper disabled, eliminar disponible; `data-testid` distinguible (p. ej. `cart-item-oos`).
11. **OrderSummary:** título «Resumen del pedido»; Subtotal con n; línea Descuento **solo** si promo activa, clase/token `text-action` y monto con signo negativo; Cargo de servicio **solo** si fee es `number`; Total = subtotal − descuento + fee (fee 0 si no aplica); microcopy candado + «Pago seguro y encriptado».
12. **CTA pago:** texto «Proceder al pago →»; **disabled** si existe ≥1 ítem no disponible; enabled = noop (no pasarela / no mutate servidor).
13. **EmptyCart:** con `?empty=1` (o tras vaciar a cero en cliente) UI centrada, copy «Tu carrito está vacío», CTA «Explorar catálogo» → `/`; `data-testid="empty-cart"` (o equivalente acordado).
14. **ProductTile local:** `TILE_PX = 144` y sombra equivalente a PDP; **archivo** `product-hero.tsx` sin diff.
15. **Stepper PDP intacto:** `quantity-stepper.tsx` y `price-breakdown.tsx` sin diff.
16. **Tokens / deps:** feature sin literales hex/rgb/hsl de producto; `package.json` sin deps UI nuevas; íconos SVG inline (cero emoji-como-ícono).
17. **Sin cableado prohibido:** sin Route Handlers/Server Actions de auth/pagos/carrito; sin cliente HTTP en presentación; admin/layouts sin cambios.
18. **Build:** `npm run build` termina con exit code 0.
19. **Asserts estructurales (verify):** existencia de rutas/archivos Must + presencia de strings/testids clave (`Carrito de compras`, `EmptyCart`/`empty-cart`, `Ya no disponible`, `Proceder al pago`, clase grid, `text-action` en descuento) comprobables por lectura/grep en CI local del verify.

## Aritmética de display (`cart-totals`) — contrato

- Entrada: ítems mock + `promotion` + `serviceFeeCentavos`.
- `lineTotalCentavos(item) = item.precioUnitarioCentavos * item.cantidad` (enteros).
- `subtotalCentavos` = suma de `lineTotalCentavos` de ítems **disponibles** (los OOS no suman al subtotal; siguen contando en `n` del subtítulo/lista).
- `descuentoCentavos` = si `promotion?.activa === true` entonces `promotion.descuentoCentavos` (entero ≥ 0); si no, 0 y **no** renderizar línea.
- `feeCentavos` = `typeof serviceFeeCentavos === "number" ? serviceFeeCentavos : 0`; mostrar línea fee solo si `typeof === "number"`.
- `totalCentavos = subtotalCentavos - descuentoCentavos + feeCentavos` (no negativo en display mock: si el fixture dejara total < 0, apply ajusta fixture — no inventar clamp de negocio sin pedirlo; preferir fixture coherente total ≥ 0).
- Formateo: `formatVariantPrice` (o thin wrapper) — **no** segundo formateador de moneda.

## 🛑 El pedido tal cual deja deuda

- **Falta / se saltea:** suite Vitest nivel 2 (totales, CTA disabled por OOS, empty via query, stepper/eliminar) | **Costo después:** regresiones silenciosas en lógica de display del carrito | **Para cerrarlo bien:** instalar runner + tests de `cart-totals` + smoke render Empty/OOS/CTA.
- **Falta / se saltea:** unificar `ProductTile` y QuantityStepper cart↔PDP | **Costo después:** drift visual / duplicación (Rule of Three) | **Para cerrarlo bien:** extracción compartida en ciclo posterior con plan escalonado.
- **Falta / se saltea:** cablear `StoreHeader` `href` → `/carrito` y carrito/persistencia reales | **Costo después:** navegación rota desde badge; maqueta aislada | **Para cerrarlo bien:** feature carrito real + update Header en ciclo con blast a Home/PDP/pedido.
- **Falta / se saltea:** patrón de consumo para colección carrito unbounded (loading/vacío/error/paginación) | **Costo después:** al cablear API se arrastra lista pelada | **Para cerrarlo bien:** al persistir carrito, estados de carga y contrato servidor.
- **Falta / se saltea:** destino real CTA «Proceder al pago» | **Costo después:** callejón presentacional | **Para cerrarlo bien:** checkout con precios servidor + authz.

**Disposición pedida por el DEV:** dejar Vitest / API / auth / pagos / Header link / unificación tile-stepper como **deuda explícita / Won't**. El checkpoint de aprobación de esta spec confirma esa elección.

¿Lo cerramos bien, o lo dejo como deuda explícita? → **Deuda explícita** (salvo que el DEV revierta al aprobar).

## Deuda explícita

| Ítem | Estado | Nota |
|---|---|---|
| Vitest / tests nivel 2 totales–CTA–OOS–empty | **Aceptada (prototipo)** | Opt-out DEV; verify = build + asserts. |
| Unificar ProductTile cart↔PDP | **Aceptada** | Duplicación visual deliberada. |
| Unificar stepper cart↔PDP | **Aceptada (Rule of Three)** | Stepper local en cart. |
| Link Header `#` → `/carrito` | Won't | Diff Header prohibido. |
| Checkout / pagos / precios servidor | Won't | CTA noop. |
| Auth / sesión / persistencia carrito / stock reales | Won't | UI display only. |
| Token success / verde descuento | Won't | `text-action` aprobado. |
| Extender PriceBreakdown con descuento | Won't | OrderSummary propio. |
| Señal `sdd.paths.json` cart* | Diferida | Cuando deje de ser maqueta. |
| Colección carrito unbounded / API | **Aceptada hasta API** | Mock N fijo. |

## Paths en scope

- `src/app/(shop)/carrito/page.tsx`
- `src/features/cart-view/components/**`
- `src/features/cart-view/lib/**`
- `data/cart-view.ts`
- `data/cart-view.types.ts`

> Header/Footer/PDP (`product-hero`, `quantity-stepper`, `price-breakdown`) y `globals.css` **explícitamente fuera** del diff permitido. Glob de más = ruido; no listar archivos Won't.

📚 Referencias cargadas: [constitution-codigo.mdc, constitution-fases.mdc, specs/cart-view/explore.md, specs/_done/product-detail/spec.md (patrón opt-out/verify), price-breakdown.tsx (criterio fee), product-detail.types.ts (promo shape referencia), frontend-reference/design-language (conformidad tokens)]

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Aprobado por dev: 2026-12-01 sha256:5ab19765929c
