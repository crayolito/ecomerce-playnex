# Spec — product-detail

⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)
- `ProductCard` → nav Home → `/productos/{id}`: tocado, sin Vitest → **deuda explícita aprobada por el DEV** (opt-out prototipo; verify = `npm run build` + asserts estructurales)
- Feature `src/features/product-detail/*` (variante / qty / required fields / CTA disabled / tabs): tocado, sin Vitest → **misma deuda explícita** (nivel 2 UI no cableado a suite)
- Page `/(shop)/productos/[id]` + mocks `data/product-detail*`: tocados; tipado/build; sin suite de fixtures

## Problema

No existe la PDP (detalle de producto) bajo App Router: cero ruta `src/app/(shop)/productos/[id]/`, cero feature `src/features/product-detail/`, cero mocks `data/product-detail*`. En Home, `ProductCard` (`src/features/shop-home/components/product-card.tsx`) **no** enlaza a un detalle — solo botón «Comprar» local disabled si `agotado`. Falta maquetar el detalle estático (hero, variantes, info, caja de compra) reutilizando `StoreHeader` / `StoreFooter` / `formatPrice` **sin** modificar Header/Footer, y conectar navegación Home → `/productos/{id}` alineando al menos el id mock `prod-gift`.

## Scope (MoSCoW)

### Must

1. **Ruta App Router** `src/app/(shop)/productos/[id]/page.tsx` — detalle **estático** (Server Component que compone; islas `'use client'` solo donde haya estado UI). Resuelve producto desde mock tipado por `params.id`. Id desconocido → `notFound()` (borde documentado).
2. **Feature** `src/features/product-detail/components/` con (archivos kebab-case → export PascalCase):
   - `ProductHero`
   - `VariantSelector`
   - `VariantCard`
   - `ProductInfo`
   - `PurchaseBox`
   - `QuantityStepper`
   - `RequiredFieldsForm`
   - `PriceBreakdown`
   - + contenedor client opcional si hace falta orquestar estado (variante seleccionada, qty, valores de campos requeridos) sin meter fetch/HTTP.
3. **Mocks tipados** `data/product-detail.types.ts` + `data/product-detail.ts`:
   - Tipos mínimos: `Product`, `Variant` (`id`, `name`, `precioCentavos`, `stock`: `available` | `out_of_stock`, `maxQuantity?`), `RequiredField`.
   - Fixture con **≥6 variantes** (exactamente el conteo del producto principal de demo: **≥5 `available` + ≥1 `out_of_stock`**).
   - **Una moneda: USD** en fixtures de detalle.
   - `serviceFeeCentavos` (o nombre equivalente) **opcional** en el mock del producto / breakdown — entero en centavos o ausente/`null`.
   - Vocabulario de stock de variantes **no** unifica ni renombra `StockStatus` de Home (`en-stock` | `agotado`) — contrato Home intacto.
4. **Reuso sin editar chrome:**
   - Importar `StoreHeader` + `StoreFooter` desde `shop-home` con las mismas props (datos desde `shopHomeMocks` o chrome mínimo en fixture de detalle).
   - **Prohibido** modificar `store-header.tsx` y `store-footer.tsx`.
   - Reusar `formatPrice` de `src/features/shop-home/lib/format-price.ts`: adaptar `Variant` → `Price` (`amountCents` = `precioCentavos`, `currency: "USD"`, `kind: "fijo"`) vía mapeo inline o helper thin en `src/features/product-detail/lib/` que **llame** a `formatPrice` (no reimplementar formateo).
5. **ProductHero:** imagen full width con radio grande; **`h1` + categoría fuera** de la imagen (no overlay sobre media).
6. **Layout:** 2 columnas desktop (~65% contenido / ~35% compra), stack en móvil; `PurchaseBox` **sticky en desktop** y vive **dentro de `main`** (no fuera del flujo principal / no portal al layout).
7. **VariantSelector:** paso etiquetado «1. Selecciona tu variante»; grid **3 columnas**; `VariantCard` con estados visuales `default` | `selected` | `out-of-stock` y `data-testid` distintivos (p. ej. por estado y/o `variant.id`); **sin** íconos de plataformas de terceros mezcladas (copy/íconos genéricos PlayNex).
8. **ProductInfo:** tabs o acordeón con paneles **Descripción** / **Cómo funciona** / **Términos**. **Sin** grilla de productos similares.
9. **PurchaseBox:**
   - Resumen de selección.
   - `QuantityStepper` (qty local; respeta `maxQuantity` del mock si está presente; no descuenta stock real).
   - `RequiredFieldsForm` con estados visuales **vacío / error visual / default** — **sin** validación real de negocio (formato email, etc.); el “error” es estado UI controlado (p. ej. touched + vacío), no reglas de servidor.
   - `PriceBreakdown`: subtotal + cargo (service fee) + total ligados a `qty × precio unitario` (+ fee si el mock lo trae); montos enteros en centavos; display vía `formatPrice` / helper thin; `tabular-nums`.
   - CTA **«Continuar»** `disabled` si: (a) no hay variante seleccionada, o (b) algún campo **requerido** está vacío. CTA habilitado = presentacional (**noop** / `type="button"` sin navegar a checkout); no cablea pagos.
10. **Navegación Home → detalle:** modificar `ProductCard` (preferido) — o, si el diseño lo exige, el wrapper en products — para que el card (o su CTA/área clicable) use `Link` a `/productos/{id}` con el `product.id` de Home. Alinear ids: el mock de detalle **debe** incluir al menos **`prod-gift`** (mismo id que `shopHomeMocks.products`). Productos Home sin entrada en mock de detalle: criterio de borde = `notFound()` al abrir esa URL (aceptable en prototipo) **o** fixture mínimo por id listado en Home — al menos gift card es obligatorio. **NO** tocar `store-header.tsx` ni `store-footer.tsx`.

### Should

- Conformidad visual shop-home: tokens `brand|bg|surface|text|muted|action`; hover/active `brightness-125` / `brightness-90`; focus `outline-action`; cero hex/rgb nuevos en feature.
- Semántica: `header` / `main` / `footer`; **un solo `h1`** en la page de detalle; labels reales en inputs del form; touch targets ≥ 24px en stepper/CTA/cards seleccionables.
- Íconos SVG inline (cero deps de icon pack; cero emoji-como-ícono).
- Placeholders: reutilizar `/public/placeholders/` alineados al producto Home cuando el id coincida; `width`/`height` (o contenedor dimensionado) + `alt` significativo.

### Could

- Más de un producto en `data/product-detail.ts` además de `prod-gift` (p. ej. otros ids de Home) para demos.
- Contenedor client nombrado (`product-detail-client.tsx` o similar) si simplifica el wiring de estado.

### Won't

- Pagos / pasarela / webhooks / checkout real.
- Auth / sesión / cookies / roles.
- API, DAL, Route Handlers, Server Actions, fetch a backend.
- Stock real / precios servidor / carrito persistente / descuento atómico.
- Instalar o escribir Vitest / Playwright / Jest en este ciclo (**deuda aceptada** por el DEV, mismo opt-out que shop-home).
- Modificar `store-header.tsx`, `store-footer.tsx`, `ShopLayout`, `RootLayout`, `globals.css` (tokens), admin, deploy/schema.
- Dependencias UI nuevas.
- Grilla «productos similares».
- Extraer `formatPrice` a `src/lib/` (refactor no pedido; Rule of Three aún no).

## Decisión de mock — RequiredFieldsForm (checkpoint DEV)

Producto demo tipo **gift-card / código por email** (`prod-gift`):

| Campo (label UI) | `required` | Notas |
|---|---|---|
| Correo de entrega | **sí** | Estado vacío → contribuye a CTA disabled; error visual si touched+vacío. Sin validación de formato email. |
| Nota | **no** | Opcional; vacío no bloquea CTA. |

Si en apply se prefiere un mock genérico con los mismos dos campos tipados vía `RequiredField[]` en el producto (sin hardcode de labels en el form), es **equivalente** siempre que el fixture de `prod-gift` declare esos labels/required exactamente como arriba.

## Disposición de flujos conectados

| Flujo (desde explore) | Disposición | Evidencia / plan |
|---|---|---|
| `ProductCard` → nav Home (`product-card.tsx`) | **EN SCOPE** | Añade `Link` (o equivalente) a `/productos/{id}`. Criterio de aceptación + assert estructural; sin Vitest → deuda opt-out. |
| `ProductsSection` / `ShopHomePage` `/` | **FUERA DE SCOPE / no afectado** | No se editan si el Link vive **solo** en `ProductCard`. Firma de `ProductsSection` / composición de page Home intactas. (Si apply eligiera Link en ProductsSection en vez de ProductCard, ese archivo pasaría a EN SCOPE — el Must permite uno u otro; path en scope incluye ambos globs posibles.) |
| `StoreHeader` (firma props) | **FUERA DE SCOPE / no afectado** | Solo import en page detalle; **diff prohibido** en `store-header.tsx`. |
| `StoreFooter` (firma props) | **FUERA DE SCOPE / no afectado** | Solo import; **diff prohibido** en `store-footer.tsx`. |
| `formatPrice` + tipo `Price` | **EN SCOPE (consumo)** | Import + mapeo Variant→Price; **sin** cambiar firma de `formatPrice` ni tipos de `shop-home.types`. |
| Nueva page `/(shop)/productos/[id]` | **EN SCOPE** | Nace acá; resuelve mock; `notFound` si id ausente. |
| Feature `src/features/product-detail/*` | **EN SCOPE** | UI PDP + estado local; criterios Must 2–9. |
| Mocks `data/product-detail*` | **EN SCOPE** | Fuente tipada; id `prod-gift` alineado; ≥6 variantes. |
| `ShopLayout` / `RootLayout` / tokens | **FUERA DE SCOPE / no afectado** | Solo consumo de tokens existentes; sin editar layouts/`globals.css`. |
| `AdminHomePage` `/admin` | **FUERA DE SCOPE / no afectado** | Cero imports/edits bajo `(admin)/`. |
| Auth / sesión / carrito real | **FUERA DE SCOPE / no afectado** | Sin cookies/middleware/carrito persistente. |
| Checkout / pasarela / precios servidor | **FUERA DE SCOPE / no afectado** | CTA/precios display mock; sin cobro. |
| Deploy / schema / jobs | **FUERA DE SCOPE / no afectado** | Pedido no los incluye. |

## Testing — escala y segundo eje

### Clasificación de flujos nuevos / tocados

| Flujo | Nivel | Justificación |
|---|---|---|
| Page detalle estática + ProductHero + ProductInfo (tabs/acordeón presentacional) | **1** | Composición / props. |
| Navegación ProductCard → `/productos/{id}` | **1** | Link + id; sin negocio. |
| Selección de variante + QuantityStepper + RequiredFieldsForm + CTA disabled + PriceBreakdown | **2** | Lógica de UI local (habilitación, totales, estados visuales). |
| `formatPrice` (reuso) | **1** | Helper existente; mapeo thin sin reimplementar. |

**Camino crítico (nivel 3):** ninguno — no hay dinero/auth/webhooks cableados en runtime.

### Opt-out de harness de tests (declarado)

Prototipo UI **sin camino crítico**. El DEV declara **Won't Vitest** en este ciclo (igual que shop-home). Happy path verificable = **`npm run build` exit 0** + asserts estructurales abajo. Eso **no** cierra la escala nivel 2 del PurchaseBox/CTA: queda **deuda explícita** (ver 🛑).

### Segundo eje (camino crítico)

No hay flujo nivel 3 en scope. Señales ausentes (declaradas):

- sin concurrencia
- no cruza contrato HTTP (nadie externo consume API; HTML solo browser)
- no depende del tiempo de negocio
- no muta invariante de dinero/estado en runtime (precios mock decorativos; CTA no cobra)

### Propiedades del cambio (explore) → criterios derivados

- **Recurrente:** no — N/A.
- **Consumidor externo:** no — N/A (sin OpenAPI ni paridad).
- **Volumen que crece:** fixture de variantes = N fijo ≥6 (cerrado en mock). Criterio: variantes viven solo en `data/product-detail.ts`; no se inventa segunda lista en componentes. Paginación/catálogo API = deuda futura (ver 🛑).

## Criterios de aceptación (verificables)

1. **Ruta:** existe `src/app/(shop)/productos/[id]/page.tsx`; al resolver un id presente en el mock (al menos `prod-gift`) renderiza la PDP; id desconocido invoca `notFound()` (o exporta `notFound` de Next de forma verificable en el archivo).
2. **Feature components:** existen bajo `src/features/product-detail/components/` los ocho componentes Must (nombres de archivo kebab-case / exports PascalCase listados arriba), más contenedor client si se usó.
3. **Mocks tipados:** existen `data/product-detail.types.ts` y `data/product-detail.ts` con `Product`, `Variant`, `RequiredField`; el producto `prod-gift` (u el producto principal linkeado desde Home) tiene **≥6** variantes con **≥5** `available` y **≥1** `out_of_stock`; moneda de precios de detalle = **USD**; `precioCentavos` entero; fee opcional en centavos enteros o ausente.
4. **Chrome reusado sin diff:** la page de detalle importa y renderiza `StoreHeader` y `StoreFooter`; el diff del feature **no** modifica `src/features/shop-home/components/store-header.tsx` ni `store-footer.tsx`.
5. **formatPrice:** PriceBreakdown (u helper de feature) obtiene strings de display llamando a `formatPrice` de shop-home (directo o vía helper thin); no hay segundo formateador de centavos duplicado en product-detail.
6. **ProductHero:** imagen full-width con border-radius grande; `h1` y categoría **no** están superpuestos sobre la imagen.
7. **Layout:** en viewport desktop el main usa layout ~2 columnas (~65/35); en móvil apila; `PurchaseBox` tiene sticky en desktop y está **dentro** de `<main>`.
8. **Variantes:** texto de paso incluye «1. Selecciona tu variante»; grid de 3 columnas; cada `VariantCard` expone `data-testid`; estados default/selected/out-of-stock distinguibles (clase/`data-*`/testid); sin marcas/íconos de plataformas de terceros.
9. **ProductInfo:** solo paneles Descripción / Cómo funciona / Términos (tabs o acordeón); **ausencia** de sección/grilla de productos similares en la page.
10. **PurchaseBox / CTA:** sin variante seleccionada → CTA Continuar `disabled`; con variante pero required vacío → `disabled`; con variante + requireds no vacíos → CTA enabled pero **sin** navegación a checkout/pago (noop). `PriceBreakdown` muestra subtotal/cargo/total coherentes con `qty × unitario` (+ fee mock si existe). RequiredFieldsForm cubre estados vacío / error visual / default según Must 9.
11. **Required fields fixture:** `prod-gift` declara campo requerido «Correo de entrega» y opcional «Nota» (o labels equivalentes vía `RequiredField[]` como en la decisión de mock).
12. **Navegación Home:** `ProductCard` (o products) incluye `Link` a `/productos/{product.id}`; al menos el card de `prod-gift` apunta a `/productos/prod-gift`.
13. **Tokens only / cero deps nuevas:** archivos nuevos/modificados de product-detail (+ toque ProductCard) sin literales hex/rgb/hsl de producto; `package.json` sin deps UI nuevas en este ciclo.
14. **Sin cableado prohibido:** sin Route Handlers/Server Actions de auth/pagos/catálogo; sin cliente HTTP en componentes de presentación; admin/layouts/globals sin cambios.
15. **Build:** `npm run build` termina con exit code 0.
16. **Semántica base:** page detalle con un solo `h1`; inputs del form con labels asociados; controles interactivos focusables.

## 🛑 El pedido tal cual deja deuda

- **Falta / se saltea:** suite Vitest del flujo nivel 2 (CTA disabled, variante OOS no seleccionable, totales qty×precio, required vacío) | **Costo después:** regresiones silenciosas en lógica UI de compra | **Para cerrarlo bien:** instalar runner + tests de bordes PurchaseBox/VariantSelector (+ smoke Link Home→detalle).
- **Falta / se saltea:** patrón de consumo paginado / estados loading-vacío-error para catálogo unbounded (variantes hoy = lista cerrada de mock) | **Costo después:** al cablear API se arrastra “traer todo al cliente” | **Para cerrarlo bien:** al cablear catálogo real, paginación/load-more y estados; mocks PDP pueden seguir acotados.
- **Falta / se saltea:** destino real del CTA «Continuar» (checkout) | **Costo después:** PDP queda en callejón presentacional | **Para cerrarlo bien:** feature checkout posterior con precios servidor + authz.

**Disposición pedida por el DEV en el brief:** dejar Vitest / API / auth / pagos / stock real como **deuda explícita / Won't**. El checkpoint de aprobación de esta spec confirma esa elección.

¿Lo cerramos bien, o lo dejo como deuda explícita? → **Deuda explícita** (salvo que el DEV revierta al aprobar).

## Deuda explícita

| Ítem | Estado | Nota |
|---|---|---|
| Vitest / tests nivel 2 PurchaseBox–CTA–variantes + Link Home | **Aceptada (prototipo)** | Opt-out DEV; verify = build + asserts. |
| Checkout / pagos / precios servidor | Won't | CTA noop. |
| Auth / sesión / carrito / stock reales | Won't | UI display only. |
| Paginación catálogo / variantes unbounded | **Aceptada hasta API** | Mock N fijo ≥6. |
| Extraer `formatPrice` a `src/lib/` | Won't este ciclo | Acoplamiento cross-feature aceptado. |

## Paths en scope

- `src/app/(shop)/productos/[id]/page.tsx`
- `src/features/product-detail/components/**`
- `src/features/product-detail/lib/**`
- `data/product-detail.ts`
- `data/product-detail.types.ts`
- `src/features/shop-home/components/product-card.tsx`
- `src/features/shop-home/components/products-section.tsx`

> Nota gate: `products-section.tsx` entra al glob solo si apply elige el Link ahí; si el Link queda solo en `product-card.tsx`, ese archivo puede quedar sin diff (glob de más = ruido aceptable vs rechazar commit). **Header/Footer explícitamente fuera.**

📚 Referencias cargadas: [constitution-codigo, constitution-fases, explore.md product-detail, specs/_done/shop-home/spec.md (patrón opt-out/verify), format-price.ts, product-card.tsx, frontend-layers (contexto UI)]

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

## Enmiendas (reconciliación 2026-12-14)

> Se registran las enmiendas ya descritas por `specs/paginas-html` y `specs/home-editable` (R8), sin agregar contrato nuevo. Re-sello autorizado por escrito por el dev.

| Origen | Sección / línea afectada | Enmienda |
|---|---|---|
| `specs/paginas-html` | `:35`, `:68`, `:91`, `:139` | El panel Descripción puede renderizar HTML sanitizado (`descriptionHtml`) vía `SanitizedHtml` (excepción al invariante sin `dangerouslySetInnerHTML`); el footer/chrome de la página es el de `home-editable` (R2), no `SiteFooter`. |

Aprobado por dev: 2026-12-14 sha256:ab9acbbb7d46
