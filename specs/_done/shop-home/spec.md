# Spec — shop-home

⚠️ FLUJOS SIN COBERTURA (revisar antes de aprobar)
- `ShopHomePage` `/` + feature `src/features/shop-home/*` (incluye carrusel con estado local): tocados, sin Vitest → **deuda explícita aprobada por el DEV** (opt-out prototipo; verify = `npm run build` + asserts estructurales)
- Mocks `data/*`: tocados, n/a unit → tipado en build; sin suite de fixtures

## Problema

La ruta `/` (`src/app/(shop)/page.tsx`) hoy es un **shell placeholder** (logo + H1 + copy + link a `/admin`). Falta la Home estática de cliente/revendedor: header sticky, hero carrusel, grilla de productos, “por qué elegirnos”, métodos de pago visuales y footer — todo **solo UI**, sin API, auth ni pagos reales.

Foundation ya dejó tokens (`brand`/`bg`/`surface`/`text`/`muted`/`action`), tipografía Sora, logo en `public/brand/logo.jpeg` y carpetas LIVIANAS vacías. Este ciclo **llena** `src/features/shop-home/` por primera vez y crea `/data` como fuente única de mocks tipados. No reabre paleta, route groups ni admin.

## Scope (MoSCoW)

### Must

- Home estática cliente/revendedor en `/`. Solo UI. Sin lógica de negocio, Route Handlers, Server Actions, API, pagos ni auth reales.
- Composición: `src/app/(shop)/page.tsx` ensambla componentes separados bajo `src/features/shop-home/components/`:
  1. **StoreHeader** — sticky; desktop: Logo | categorías (dropdown) | buscador (flex restante) | moneda | carrito+badge | Login. Móvil: buscador colapsable; categorías + Login en menú.
  2. **HeroCarousel** — peek laterales; flechas + dots; cada slide = imagen + `href`; a11y teclado + `aria-labels`; autoplay opcional con pausa en hover/focus; **1 slide → sin flechas ni dots**. React + CSS, **cero deps** de carrusel. Respeta `prefers-reduced-motion` (sin autoplay forzado si reduced-motion).
  3. **ProductsSection** — título + subtítulo a la izquierda; link «Ver todas las ofertas» a la derecha; grid de `ProductCard` **1 / 2 / 4** columnas (mobile → sm → lg).
  4. **ProductCard** — badge (`top-ventas` | `popular` | `nuevo` | `oferta` | `mas-vendido`); imagen; categoría + ícono + nombre de categoría; nombre de producto; descripción 1 línea truncada; precio `fijo` | `desde`; stock `en-stock` | `agotado` (agotado → botón Comprar **disabled**); botón Comprar.
  5. **WhyUsSection** + **FeatureCard** ×3 (seguridad de códigos, pago QR local, soporte).
  6. **PaymentMethods** — etiqueta + logos desde **array prop** (chrome visual, no pasarela).
  7. **StoreFooter** — marca (logo, desc, redes); 3 columnas de links Tienda / Cuenta / Legal; wordmark + copyright.
- Mocks tipados en `data/`:
  - `data/shop-home.types.ts` — tipos: `Product`, `Badge`, `StockStatus`, `Price`, `Slide`, `Feature`, `FooterLinkGroup` (y los auxiliares mínimos que esos exijan).
  - `data/shop-home.ts` — fixtures que consumen esos tipos (slides, productos, features, métodos de pago, links de footer, categorías de header).
- **Precio:** entero en **centavos** (nunca float). Helper `src/features/shop-home/lib/format-price.ts` formatea para display.
- Placeholders en `public/placeholders/` con `width`/`height` explícitos en el markup (`next/image` o equivalente); `alt` significativo (no vacío genérico).
- Marca **PlayNexStore** + logo existente `public/brand/logo.jpeg`. Copy de productos **genérico** (prohibido nombres/marcas de terceros).
- Estados UI obligatorios en fixtures + render:
  - al menos un producto `agotado` (botón disabled);
  - carrito con cantidad **0** → **sin** badge visible;
  - carrusel con fixture de **1 slide** usable para verificar ausencia de flechas/dots (puede ser fixture de verificación o rama documentada; el componente debe comportarse así).
- Mobile-first; semántica `header` / `nav` / `main` / `section` / `footer`; **un solo `h1`** en la página.
- Íconos: **SVG inline** (sin lucide ni emoji-como-ícono).
- Colores solo vía tokens existentes: `brand`, `bg`, `surface`, `text`, `muted`, `action` (cero literales hex/rgb nuevos en JSX/CSS de la feature).
- `'use client'` solo en hojas interactivas (carrusel, menú móvil/dropdown/buscador colapsable según haga falta); la page permanece Server Component que compone.
- Hero **sin** cards/overlays/stats (cards solo en catálogo / features).
- Login / buscador / categorías / moneda / carrito / «Comprar» / «Ver todas las ofertas»: controles **presentacionales** (href `#` o rutas placeholder); **no** cablean auth, búsqueda, carrito ni checkout.

### Should

- Oficio de interacción alineado al CTA existente: `text-action` + `hover:brightness-125` / `active:brightness-90` + focus ring `action` donde aplique a links/botones.
- Touch targets ≥ 24px en controles del header/carrusel.
- `tabular-nums` en precios formateados.

### Could

- Autoplay del carrusel configurable por prop (default off o intervalo razonable); no es requisito de negocio.

### Won't

- Auth real / sesión / cookies / roles.
- API, DAL, Route Handlers, Server Actions, fetch a backend.
- Pagos reales, webhooks, pasarela (PaymentMethods = display).
- Stock real / precios servidor / carrito persistente.
- Buscador funcional (sin índice ni filtrado real).
- Instalar o escribir Vitest/Playwright/Jest en este ciclo (**deuda aceptada** por el DEV).
- Tocar `ShopLayout`, `RootLayout`, `globals.css` (tokens), admin, deploy/schema.
- Dependencias UI nuevas (carrusel libs, icon packs).

## Disposición de flujos conectados

| Flujo (desde explore) | Disposición | Evidencia / plan |
|---|---|---|
| `ShopHomePage` `/` (`src/app/(shop)/page.tsx`) | **EN SCOPE** | Reemplaza shell por composición Header/Hero/Productos/WhyUs/PaymentMethods/Footer. Criterio + verify build/asserts. |
| Feature `src/features/shop-home/*` (nuevo) | **EN SCOPE** | Nace acá; únicos productores de UI Home. Asserts de existencia de componentes Must. |
| Mocks `data/*` (nuevo) | **EN SCOPE** | Fuente única tipada; consumida por la page/feature. Tipado en `tsc`/build. |
| `ShopLayout` | **FUERA DE SCOPE / no afectado** | Header/Footer viven en la **page**, no se suben al layout; no se edita `src/app/(shop)/layout.tsx`. |
| `RootLayout` + tokens/Sora | **FUERA DE SCOPE / no afectado** | Solo se **consumen** tokens/clases existentes; no cambia firma ni `globals.css`. |
| `AdminHomePage` `/admin` | **FUERA DE SCOPE / no afectado** | Ningún import ni edición bajo `(admin)/`. |
| Auth / sesión | **FUERA DE SCOPE / no afectado** | Login es chrome; cero cookies/sesión/middleware. |
| Catálogo API / precios servidor | **FUERA DE SCOPE / no afectado** | Solo mocks en `data/`; `format-price` es display local sobre centavos enteros. |
| Checkout / pasarela / webhooks | **FUERA DE SCOPE / no afectado** | `PaymentMethods` = array de logos; sin handlers de cobro. |
| Pedidos / wallet / admin mutaciones | **FUERA DE SCOPE / no afectado** | Sin símbolos de pedidos/wallet; admin intacto. |
| Deploy / arranque / schema skill | **FUERA DE SCOPE / no afectado** | Pedido no los incluye; no se editan. |

## Testing — escala y segundo eje

### Clasificación de flujos nuevos

| Flujo | Nivel | Justificación |
|---|---|---|
| Composición Home estática (header, sections, footer, cards) | **1** | Presentación + props; sin negocio. |
| `HeroCarousel` (estado local, teclado, 1-slide, autoplay/pausa) | **2** | Lógica de UI (índice, controles, a11y). |
| `format-price` (centavos → string) | **1–2** | Helper puro; borde: montos 0 / no-float. |

**Camino crítico (nivel 3):** ninguno — no hay dinero/auth/webhooks cableados.

### Opt-out de harness de tests (declarado)

Prototipo UI **sin camino crítico**. El DEV declara **Won't Vitest** en este ciclo. Happy path verificable = **`npm run build` exit 0** + asserts estructurales listados abajo. Eso **no** cierra la escala nivel 2 del carrusel: queda **deuda explícita** (ver 🛑).

### Segundo eje (camino crítico)

No hay flujo nivel 3 en scope. Señales ausentes (declaradas):

- sin concurrencia
- no cruza contrato HTTP (nadie externo consume API; HTML solo browser)
- no depende del tiempo de negocio (autoplay del carrusel es UI cliente, no invariante)
- no muta invariante de dinero/estado en runtime (precios mock son decorativos)

### Propiedades del cambio (explore) → criterios derivados

- **Recurrente:** no — N/A.
- **Consumidor externo:** no — N/A (sin OpenAPI ni paridad).
- **Volumen que crece:** fixtures Home = N chico fijo (~4–12 productos). Criterio: mocks viven solo en `data/shop-home.ts` (una fuente); **no** se inventa segunda lista en componentes. Paginación real = deuda hasta catálogo API (ver 🛑).

## Criterios de aceptación (verificables)

1. **Estructura feature:** existen bajo `src/features/shop-home/components/` al menos: `StoreHeader`, `HeroCarousel`, `ProductsSection`, `ProductCard`, `WhyUsSection`, `FeatureCard`, `PaymentMethods`, `StoreFooter` (archivos `.tsx` con esos nombres o barrel que los exporte con esos nombres de componente).
2. **Page ensambla:** `src/app/(shop)/page.tsx` importa y renderiza esos bloques (ya no es solo el shell logo+H1+link admin como único contenido).
3. **Mocks tipados:** existen `data/shop-home.types.ts` y `data/shop-home.ts`; exportan/usan tipos `Product`, `Badge`, `StockStatus`, `Price`, `Slide`, `Feature`, `FooterLinkGroup`.
4. **Precio en centavos:** el tipo `Price` (o el campo de precio en `Product`) usa entero de centavos; `src/features/shop-home/lib/format-price.ts` existe y formatea sin aritmética float sobre el monto (sin `number` decimal como fuente de verdad del precio).
5. **Placeholders:** existe `public/placeholders/` con assets referenciados; imágenes de producto/slide usan `width` y `height` (o fill con contenedor dimensionado) y `alt` no vacío y no genérico tipo `"image"`.
6. **Marca:** logo `public/brand/logo.jpeg` visible en header y/o footer; copy de productos sin marcas de terceros (nombres genéricos PlayNex / descriptivos neutros).
7. **Estados UI:**
   - fixture con al menos un producto `stock: agotado` → botón Comprar `disabled`;
   - carrito cantidad 0 → badge de carrito **ausente** del DOM o `hidden`/no renderizado;
   - `HeroCarousel` con 1 slide → no renderiza flechas ni dots.
8. **Semántica / a11y base:** markup de la Home incluye `header`, `nav`, `main`, `section`(es), `footer`; **exactamente un `h1`** en la page; controles del carrusel con `aria-label` (o equivalente accesible); navegación de slides operable por teclado.
9. **Carrusel sin deps:** `package.json` no agrega librerías de carrusel/slider; implementación en React+CSS propia; íconos SVG inline (sin dependencia de icon pack nueva).
10. **Tokens only:** en archivos nuevos/modificados de la feature y page, colores vía utilidades/tokens `brand|bg|surface|text|muted|action` — sin hex/rgb/hsl literales nuevos de producto (salvo assets raster ajenos al CSS).
11. **Grid productos:** `ProductsSection` usa grid responsive 1 columna (base) / 2 / 4 en breakpoints coherentes (p. ej. `grid-cols-1 sm:grid-cols-2 lg:grid-cols-4` o equivalente documentado).
12. **PaymentMethods:** recibe logos/métodos por **prop** (array); no hardcodea fetch.
13. **Sin cableado prohibido:** no aparecen Route Handlers/Server Actions de auth/pagos/catálogo; no hay cliente HTTP en componentes de presentación; `ShopLayout`, `RootLayout`, `globals.css`, rutas `(admin)` **sin cambios** en el diff de este feature.
14. **Build:** `npm run build` termina con exit code 0.
15. **Hero limpio:** el bloque Hero/carrusel no introduce cards, stats strips ni overlays tipo badge flotante sobre el media.

## 🛑 El pedido tal cual deja deuda

- **Falta / se saltea:** suite Vitest (carrusel nivel 2: teclado, 1-slide, pausa autoplay / `prefers-reduced-motion`) | **Costo después:** regresiones de UI del carrusel sin red automática | **Para cerrarlo bien:** instalar runner + tests de bordes del carrusel (+ smoke de `format-price`).
- **Falta / se saltea:** patrón de consumo paginado + estados loading/vacío/error en `ProductsSection` (colección de catálogo unbounded en prod futura; hoy lista fija de mocks) | **Costo después:** el patrón “traer todo al cliente” se arrastra al catálogo real | **Para cerrarlo bien:** al cablear API de catálogo, grid con paginación/load-more y estados; mocks Home pueden seguir acotados.

**Disposición pedida por el DEV en dirección:** dejar ambas como **deuda explícita** (Won't Vitest; Home estática). El checkpoint de aprobación de esta spec confirma esa elección.

¿Lo cerramos bien, o lo dejo como deuda explícita? → **Deuda explícita** (salvo que el DEV revierta al aprobar).

## Deuda explícita

| Ítem | Estado | Nota |
|---|---|---|
| Vitest / tests nivel 2 carrusel + format-price | **Aceptada (prototipo)** | Opt-out DEV; verify = build + asserts. |
| Paginación / estados de catálogo en ProductsSection | **Aceptada hasta API** | Mocks fijos N chico; constitución → componentes de datos aplica al cablear backend. |
| Auth / buscador / carrito / stock / pagos reales | Won't | Controles presentacionales solamente. |

## Paths en scope

- `src/app/(shop)/page.tsx`
- `src/features/shop-home/components/**`
- `src/features/shop-home/lib/**`
- `data/shop-home.ts`
- `data/shop-home.types.ts`
- `public/placeholders/**`

📚 Referencias cargadas: [constitution-codigo, constitution-fases, explore.md shop-home, sdd.readproof.json, frontend-layers (contexto UI), foundation-scaffold spec (patrón verify)]

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

Aprobado por dev: 2026-12-01 sha256:859eaa6adbfd
