# Spec — category-listing

⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)
- Nav Categorías → `/categorias/{slug}`: tocado (habilita destino), sin Vitest → **deuda explícita / opt-out prototipo** (verify = `npm run build` + asserts estructurales)
- Feature `src/features/category-listing/*` (filtros stock/orden + buscador + empty states): tocado, sin Vitest → **misma deuda** (flujo nivel 2 UI sin suite)
- `ProductCard` (nuevo caller desde listing): tocado por reuso, sin Vitest → **deuda explícita** (misma regla de Link condicional; sin editar firma)
- Page `/(shop)/categorias/[slug]` + mocks `/data` (shop-home o extensión): tipado/build; sin suite de fixtures

## Problema

Los 8 links del nav Categorías (`CategoriesPanel` / `CategoriesMobileList`) apuntan a `/categorias/{HeaderCategory.id}` y hoy **404**: no existe `src/app/(shop)/categorias/[slug]/` ni feature `src/features/category-listing/`. Falta la vista de venta por categoría (productos + filtros + buscador) mock estática, reutilizando `StoreHeader` / `StoreFooter` / `ProductCard` / `formatPrice` sin editar chrome, con puente **slug (`id`) → `label` → `Product.category`** (filtrar por slug directo falla: `Product.category` es el label legible). Cats `musica` y `entretenimiento` no tienen productos en Home → empty state obligatorio.

## Scope (MoSCoW)

### Must

1. **Ruta App Router** `src/app/(shop)/categorias/[slug]/page.tsx` — listing **estático** (Server Component que compone; isla `'use client'` solo para filtros/buscador/orden). Patrón espejo de `productos/[id]`: `params: Promise<…>`, `generateStaticParams` desde las 8 categorías mock, `Suspense` + body async, slug desconocido → `notFound()`.
2. **Feature** `src/features/category-listing/` (kebab-case → PascalCase) con al menos:
   - Contenedor / page body que resuelve categoría + productos.
   - Isla cliente de filtros: **buscador por nombre** (match case-insensitive, precedente `CategoriesPanel`), **stock** (`todos` | `en-stock` | `agotado` — vocabulario `StockStatus` Home), **orden** (`precio` | `nombre`).
   - Layout: **sidebar filtros a la izquierda + grid a la derecha en `lg+`**; en viewport menor, **filtros arriba** del grid.
   - Grid de `ProductCard` (import desde shop-home; **sin** editar `product-card.tsx` salvo que un bug de tipado lo fuerce — pedido = reuso; firma intacta).
   - Empty state cuando la categoría no tiene productos **o** cuando filtros/search dejan cero resultados (copy distinguible o mismo vacío con contexto claro).
3. **Puente slug → productos (contrato de datos):**
   - Slug URL = `HeaderCategory.id`.
   - Resolver categoría: `categories.find(c => c.id === slug)`.
   - Productos: `products.filter(p => p.category === category.label)` (fuente Home-shaped).
   - **Prohibido** filtrar con `product.category === slug`.
4. **Fuente de fixtures:** categorías + productos desde `/data` existente (`shop-home` / `shopHomeMocks`) como origen; si hace falta archivo hermano tipado que **reexporte** o derive de esa fuente, OK — **prohibido** inventar una segunda lista divergente de categorías/productos. Ampliar `shopHomeMocks.products` (Home-shaped) es opcional (Should); si no se amplía, las 6 cats con 1 producto y las 2 vacías deben funcionar con empty state.
5. **Una moneda / precios:** display vía `ProductCard` → `formatPrice` existente; precios en centavos enteros (`Price.amountCents`); moneda única alineada al mock Home (no mezclar USD+VES en el listing). No reimplementar formateo.
6. **Chrome sin editar:**
   - Page importa `StoreHeader` + `StoreFooter` con props desde `shopHomeMocks` (mismo patrón que Home/PDP).
   - **Prohibido** modificar `store-header.tsx`, `store-footer.tsx`, `ShopLayout`, `RootLayout`, `globals.css` (tokens).
7. **Título de página:** un solo `h1` con el `label` de la categoría resuelta (o equivalente semántico único).

### Should

- Conformidad visual: tokens `brand|bg|surface|text|muted|action`; hover/active `brightness-125` / `brightness-90`; focus `outline-action`; cero hex/rgb/hsl nuevos en feature.
- Ampliar fixtures Home-shaped en `/data` para ≥2 productos en al menos una categoría con productos (densidad demo) **sin** romper shape de `Product` / `HeaderCategory` ni ids que Home/PDP ya consumen.
- `data-testid` en controles de filtro/stock/orden y en el empty state (para asserts estructurales / smoke futuro).
- Touch targets ≥ 24px en controles interactivos de filtros; labels asociados a inputs.

### Could

- Contador visible de resultados tras filtrar (“N productos”).
- Reset de filtros en un control.
- Más productos mock en varias categorías (siempre Home-shaped, misma fuente).

### Won't

- API / DAL / Route Handlers / Server Actions / fetch de catálogo.
- Auth / sesión / cookies / roles / admin.
- Pagos / checkout / carrito persistente / precios servidor.
- Unificar vocabulario stock Home ↔ PDP (`en-stock`|`agotado` vs `available`|`out_of_stock`).
- Mapear `productDetailMocks` directo a `ProductCard` sin adaptador (shape distinto).
- Editar `StoreHeader` / `StoreFooter` / panel Categorías (salvo bug bloqueante no previsto).
- Dependencias UI nuevas (lucide, headless, etc.).
- Instalar o escribir Vitest / Playwright / Jest en este ciclo (**opt-out prototipo** — misma deuda que shop-home / product-detail).
- Paginación server-side / infinite scroll (catálogo mock cerrado; ver 🛑).

## Disposición de flujos conectados

| Flujo (desde explore) | Disposición | Evidencia / plan |
|---|---|---|
| Nav Categorías → `/categorias/{slug}` (`CategoriesPanel` / `CategoriesMobileList`) | **EN SCOPE** (habilita destino) | Mismos `href`/`id`; **sin** editar paneles si la ruta nace con esos slugs. AC: las 8 cats de mock tienen page; smoke build. Sin Vitest → deuda opt-out. |
| `StoreHeader` / `StoreFooter` (chrome shop) | **FUERA DE SCOPE / no afectado** (firma) | Solo import en page nueva; **diff prohibido** en `store-header.tsx` / `store-footer.tsx`. |
| `ProductCard` + nav a PDP (`getProductById`) | **EN SCOPE** (nuevo caller) | Reuso; misma regla `canNavigate`; **sin** cambiar firma del card. AC: grid renderiza cards; Link solo si mock PDP + no agotado. |
| `ShopHomePage` `/` + `ProductsSection` | **FUERA DE SCOPE / no afectado** | No se editan page ni `ProductsSection`. Si se amplían mocks, **shape** `Product`/`HeaderCategory` intacta (solo filas nuevas opcionales). |
| `ProductDetailPage` `/productos/[id]` | **FUERA DE SCOPE / no afectado** | Sin cambio de firma; Links desde cards del listing usan la misma PDP. |
| Feature `category-listing/*` + ruta `[slug]` | **EN SCOPE** | Nace acá; filtros/search/orden = lógica UI. AC Must 1–7 + criterios abajo. |
| Mocks `/data` (shop-home y/o extensión) | **EN SCOPE** | Fuente categorías + productos; tipado en build. |
| `PedidoStubPage` | **FUERA DE SCOPE / no afectado** | Solo chrome compartido; no se edita la page. |
| Admin `/admin` | **FUERA DE SCOPE / no afectado** | Cero imports/edits bajo `(admin)/`. |
| Auth / sesión / checkout / pagos / webhooks | **FUERA DE SCOPE / no afectado** | Sin cableado. |
| Deploy / schema / jobs | **FUERA DE SCOPE / no afectado** | Pedido no los incluye. |

## Testing — escala y segundo eje

### Clasificación de flujos nuevos / tocados

| Flujo | Nivel | Justificación |
|---|---|---|
| Page listing estática + chrome + grid de cards | **1** | Composición / props. |
| Nav Categorías → destino `[slug]` | **1** | Ruta + `generateStaticParams` / `notFound`. |
| Buscador + filtro stock + orden precio/nombre + empty states | **2** | Lógica de UI local (happy + bordes). |
| Reuso `ProductCard` / `formatPrice` | **1** | Caller nuevo; sin reimplementar. |

**Camino crítico (nivel 3):** ninguno — sin dinero/auth/webhooks en runtime.

### Opt-out de harness de tests (declarado)

Prototipo UI **sin camino crítico**. El DEV declara **Won't Vitest** en este ciclo (precedente shop-home / product-detail). Happy path verificable = **`npm run build` exit 0** + asserts estructurales abajo. Eso **no** cierra la escala nivel 2 de filtros/orden/search: queda **deuda explícita** (ver 🛑).

### Segundo eje (camino crítico)

No hay flujo nivel 3 en scope. Señales ausentes (declaradas):

- sin concurrencia
- no cruza contrato HTTP (nadie externo consume API; HTML solo browser)
- no depende del tiempo de negocio
- no muta invariante de dinero/estado en runtime (precios mock decorativos vía `ProductCard`)

### Propiedades del cambio (explore) → criterios derivados

- **Recurrente:** no — N/A.
- **Consumidor externo:** no — N/A (sin OpenAPI ni paridad).
- **Volumen que crece:** fixture cerrado (6 productos + 8 cats hoy). Criterio: listado consume solo `/data` tipado Home-shaped; no segunda lista en componentes. Paginación/catálogo API = deuda futura (ver 🛑).

## Criterios de aceptación (verificables)

1. **Ruta:** existe `src/app/(shop)/categorias/[slug]/page.tsx`; `generateStaticParams` (o equivalente estático) cubre los **8** `HeaderCategory.id` de `shopHomeMocks.categories`; slug desconocido invoca `notFound()` de forma verificable en el archivo.
2. **Feature folder:** existe `src/features/category-listing/` con componentes (y `lib/` si aplica) que implementan layout + isla de filtros; archivos kebab-case / exports PascalCase.
3. **Puente slug→label→productos:** el resolver de productos de categoría usa `category.label` contra `Product.category` (no compara contra el slug); verificable en el código de feature/`lib` (grep/assert estructural).
4. **Cats con productos:** para al menos un slug con productos en fixture (p. ej. `gift-cards`), el grid renderiza ≥1 `ProductCard` cuyo producto pertenece a esa categoría.
5. **Cats vacías:** para `musica` y `entretenimiento` (cero productos Home hoy) la UI muestra **empty state** visible (texto/testid), no un grid vacío silencioso.
6. **Filtro stock:** control con valores `todos` | `en-stock` | `agotado`; con fixture que tenga ambos stocks en una cat (o tras ampliar Should), seleccionar `agotado` deja solo productos `stock === "agotado"` (y análogo `en-stock`); `todos` no excluye por stock.
7. **Buscador:** filtrar por substring del `name` case-insensitive; sin matches → empty state (no crash).
8. **Orden:** opciones `precio` y `nombre`; orden por precio usa `price.amountCents`; orden por nombre es lexicográfico estable sobre `name`.
9. **Layout responsive:** en breakpoint `lg+` filtros en sidebar izquierda y grid a la derecha; bajo `lg`, filtros apilados arriba del grid (clases/estructura verificables en el markup).
10. **Chrome reusado sin diff:** page importa y renderiza `StoreHeader` y `StoreFooter`; el diff del ciclo **no** modifica `store-header.tsx` ni `store-footer.tsx`.
11. **ProductCard reusado:** el grid importa `ProductCard` de shop-home; **no** cambia la firma exportada del card (salvo deuda explícita no pedida). Precios visibles pasan por el camino `formatPrice` ya usado por el card.
12. **Una moneda:** productos del listing usan una sola `Price.currency` coherente con el mock (sin mezcla USD/VES en la misma vista de categoría).
13. **Tokens only / cero deps nuevas:** archivos nuevos de category-listing sin literales hex/rgb/hsl de producto; `package.json` sin deps UI nuevas en este ciclo.
14. **Sin cableado prohibido:** sin Route Handlers/Server Actions de catálogo/auth/pagos; sin cliente HTTP en componentes de presentación; admin/layouts/globals sin cambios.
15. **Semántica base:** un solo `h1` en la page de categoría; controles de filtro focusables y con label accesible.
16. **Build:** `npm run build` termina con exit code 0.

## 🛑 El pedido tal cual deja deuda

- **Falta / se saltea:** suite Vitest del flujo nivel 2 (stock filter, sort precio/nombre, search sin matches, empty `musica`/`entretenimiento`) | **Costo después:** regresiones silenciosas en lógica de filtros | **Para cerrarlo bien:** instalar runner + tests de bordes de la isla cliente (+ smoke ruta/slug).
- **Falta / se saltea:** ampliar fixtures para densidad de venta (1 producto/cat hoy; `musica`/`entretenimiento` vacías) | **Costo después:** demo pobre / empty states permanentes en 2 cats | **Para cerrarlo bien:** más filas Home-shaped en `/data` (Should de esta spec) sin segunda fuente.
- **Falta / se saltea:** patrón de consumo paginado / loading-vacío-error para catálogo unbounded | **Costo después:** al cablear API se arrastra “traer todo y filtrar en cliente” | **Para cerrarlo bien:** al cablear catálogo real, paginación/load-more + filtros server-side; mocks pueden seguir cerrados.
- **Falta / se saltea:** API real de catálogo / stock servidor | **Costo después:** listing queda presentacional | **Para cerrarlo bien:** feature de catálogo backend + contrato compartido.

**Disposición pedida por el DEV en el brief (scope OK + deuda documentada):** dejar Vitest / API / auth / pagos como **deuda explícita / Won't**; empty state obligatorio para cats sin productos; ampliar fixtures = Should, no bloqueante. El checkpoint de aprobación de esta spec confirma esa elección.

¿Lo cerramos bien, o lo dejo como deuda explícita? → **Deuda explícita** (salvo que el DEV revierta al aprobar).

## Deuda explícita

| Ítem | Estado | Nota |
|---|---|---|
| Vitest / tests nivel 2 filtros–orden–search–empty | **Aceptada (prototipo)** | Opt-out DEV; verify = build + asserts. |
| Ampliar fixtures (densidad; rellenar musica/entretenimiento) | **Should / no bloqueante** | Empty state Must mientras sigan vacías. |
| Paginación / filtros server-side catálogo unbounded | **Aceptada hasta API** | Mock cerrado. |
| API / auth / pagos / precios servidor | Won't | UI display only. |
| Unificar stock Home ↔ PDP | Won't | Vocabularios separados. |
| Editar Header/Footer / panel Categorías | Won't | Solo import. |

## Paths en scope

- `src/app/(shop)/categorias/[slug]/**`
- `src/features/category-listing/components/**`
- `src/features/category-listing/lib/**`
- `data/shop-home.ts`
- `data/shop-home.types.ts`
- `data/category-listing.ts`
- `data/category-listing.types.ts`

> Nota gate: globs `data/category-listing*` solo aplican si apply crea archivo hermano que derive/reexporte de shop-home; si todo vive en `shop-home*`, esos paths pueden quedar sin diff (glob de más = ruido aceptable vs rechazar commit). **Header/Footer/ProductCard explícitamente fuera** salvo reuso por import. Ampliar solo `data/shop-home.ts` (productos) es el camino preferido si se hace Should de densidad.

📚 Referencias cargadas: [constitution-codigo, constitution-fases, explore.md category-listing, specs/_done/product-detail/spec.md (patrón opt-out/verify), shop-home.types.ts, frontend-reference (design-language / state-data señalados para apply)]

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Aprobado por dev: 2026-12-01 sha256:8534a63b5e76
