# Explore — Catálogo y precios (PlayNexStore)

> Feature: `catalogo` · Repo: ecommerce · Fecha exploración: 2026-12-01  
> Dirección **YA CERRADA** (no reabrir): lectura tienda primero, admin después. Precios solo vía SQL `unit_price()`; front nunca calcula. Sin carrito/checkout en scope.

## Memoria previa consultada

- Engram MCP no disponible en esta sesión → memoria previa vía Engram no se pudo consultar; se continúa con evidencia del repo (`specs/`, schema, `src/`, `data/`).

## CodeGraph

- Existe `.codegraph/` (`codegraph.db`). MCP `codegraph_explore` falló al registrar el cliente; se usó **CLI** `codegraph explore` / `codegraph impact` / `codegraph callers` con éxito.
- Anotación única: si el MCP vuelve a caer, el CLI alcanza para blast radius.

---

## 1. Qué existe hoy (evidencia)

### Shop — rutas mock / hardcode

| Ruta | Archivo | Fuente de datos |
|---|---|---|
| `/` (home) | `src/app/(shop)/page.tsx` | `shopHomeMocks` — hero/footer/métodos de pago mock; destacados = `products.filter(badge).slice(0, 8)` |
| `/catalogo` | `src/app/(shop)/catalogo/page.tsx` | `shopHomeMocks.categories` + `products` → `CategoryListingClient` |
| `/categoria/[slug]` | `src/app/(shop)/categoria/[slug]/page.tsx` | mock + `getCategoryBySlug` / `getProductsForCategory` |
| `/categorias/[slug]` | `src/app/(shop)/categorias/[slug]/page.tsx` | redirect legacy → `/categoria/{slug}` |
| `/productos/[id]` | `src/app/(shop)/productos/[id]/page.tsx` | `getProductById` + `productDetailMocks`; `generateStaticParams` por **id** |

- Links PDP: `ProductCard` → `` `/productos/${product.id}` `` (`src/features/shop-home/components/product-card.tsx`). Schema ya tiene `products.slug` UNIQUE activo — tensión `[id]` → `[slug]`.
- Moneda display mock: **USD** (`data/shop-home.ts` `currencyLabel: "USD"`; `formatVariantPrice` fuerza `currency: "USD"`). Dirección cerrada: todo en **Bs**.
- Imágenes: paths locales / placeholders vía `next/image`; **sin SDK Cloudinary** en `src/` ni en `package.json` dependencies.
- `page_versions` / CMS home: existen en schema (`storefront_pages`, `page_versions`) — **fuera de scope** (home solo conecta destacados; hero/footer siguen mock).

### Precio en cliente (conflicto con dirección)

- `effectiveUnitPriceCentavos` (`src/features/product-detail/lib/promotion-price.ts`) calcula promo en JS (centavos, % truncado).
- Callers: `PurchaseBox`, `VariantCard`, `related-products` (`lowestAvailablePriceCentavos` / `toRelatedProduct`).
- `PriceBreakdown` multiplica `unitPriceCentavos * quantity` (+ fee opcional) en cliente — display aritmético, no `unit_price` SQL.
- Comentarios en `order-summary` / `checkout-order-summary`: **no** extender `PriceBreakdown` (otros flujos de dinero UI).

### Admin — UI mock

- `AdminProductsView`: estado local desde `adminMocks.products`; drawer CRUD en memoria; sin BD.
- `/admin/configuracion`: `AdminPlaceholderView` — sin formulario `store_settings`.
- Sin pantallas dedicadas de variantes/categorías/descuentos con fechas (producto admin es fila plana: `variantCount`, `precioBaseCentavos`).
- `canAccessAdmin(role)` (`src/features/admin/lib/can-access-admin.ts`): solo `role === "admin"` — consumido por `AdminGuard` / layout. Comentario: **no es auth real**.
- `AdminSessionContext`: rol mock en cliente.

### Schema / SQL (fuente de verdad precios)

- `unit_price(list_price, promo_pct, reseller_pct, cost_bob, min_margin_pct, step)` — `.cursor/skills/database/schema/schema.sql` ~62–71 (espejo `db/migrations/0001_baseline.sql`).
- `list_price_from_cost(...)` existe — **NO llamar en esta fase** (deuda Vemper).
- `store_settings`: `reseller_discount_pct`, `min_margin_pct`, `price_rounding_step` (+ `default_commission_pct` fuera de UI de esta fase).
- Variantes: CHECK fuerza `own_stock|manual_chat` ⇒ `price_mode=fixed` y `provider_variant_id IS NULL`; `commission` ata a provider — **sin filas commission esta fase** (RIESGO 2 cerrado).
- `reseller_price_override` columna presente, comment schema: sin uso.
- Promo: `discount_pct` + ventana `discount_starts_at` / `discount_ends_at`.
- Disponibilidad: view `v_variant_availability`.
- `input_schema` jsonb en `product_variants` (default `[]`).
- `cost_currency` acepta USD|BOB en schema; fase: validador admin **solo BOB**, sin ALTER.
- `audit_log` tabla existe en schema; **cero** lecturas/escrituras desde `src/`.

### Tooling / dependencias ausentes en app

| Pieza | Estado |
|---|---|
| Zod | **No** en `package.json` dependencies (sí transitivo en lockfile vía otras deps). Deuda apply cuando se suelte veda `package.json`. |
| Cloudinary SDK | Ausente |
| `pg` / ORM en runtime app | `pg` solo en **devDependencies** (tests/migrations); **sin DAL** (`src/dal/` vacío / inexistente) |
| Sesión / role server | Sin `proxy.ts` / `middleware.ts`; auth pages son prototipo sin Server Action |
| Rate limit | Sin implementación en `src/` |
| Audit desde app | Sin |
| `'use cache'` | **Cero** matches en `src/` hoy |
| `cacheComponents` | `true` en `next.config.ts` (+ `output: "standalone"`) |

### Next / runtime

- `next@16.4.6` — Active LTS según `nextjs-reference/references/versiones-seguridad.md` (verificado skill; patch mensual es tarea periódica del dev).
- Runtime: **self-hosted** (`output: "standalone"`, Dokploy / `playnexstore.com` en `database/runtime/topology.md`).

---

## 2. Patrones a seguir

1. **Feature folders** bajo `src/features/<nombre>/` (components + lib) + thin pages en `src/app/(shop|admin)/…`.
2. **Fixtures únicos** en `/data` (`shop-home`, `product-detail`, `admin`) — shop, seed futuro y tests deben compartir forma; no inventar mocks paralelos.
3. **Tokens** en `src/app/globals.css` (`--color-*`, elevaciones, `@theme inline`) — UI en modo **conformidad** (frontend-reference): extender, no redescribir.
4. **Suspense** alrededor de `params` / listing — ya usado por requisito `cacheComponents` (PDP, catálogo, auth, carrito).
5. **Server Components** por defecto; `'use client'` en hojas interactivas (`CategoryListingClient`, `ProductDetailClient`, admin tables).
6. **DAL futuro**: patrón skill Next → módulos `import 'server-only'` (hoy no existe; Rule of Three sugiere `features/<x>/data.ts` hasta compartir entidades).
7. **Errores**: RFC 9457 / `{ ok:false, error:{ code, correlationId } }` vía error-contract — aún no hay Route Handlers/Actions de catálogo; al nacer, no inventar formato.
8. **RequiredFieldsForm**: no renombrar; mapper front de `input_schema` v1 → props actuales (`RequiredField`: `id`, `label`, `required`, `placeholder`, `inputType`). Pintar en PDP; **sin cablear checkout**.

---

## 3. Blast radius (codegraph)

### Símbolos / impactos CLI

| Símbolo | Impacto resumido (codegraph) |
|---|---|
| `PriceBreakdown` | → `PurchaseBox` → `ProductDetailClient` (2 callers directos; sin tests en hops) |
| `effectiveUnitPriceCentavos` | → `PurchaseBox`, `computePurchaseTotalCentavos`, `VariantCard`/`VariantSelector`, `related-products` (`lowestAvailablePriceCentavos`, `toRelatedProduct`) — **13** símbolos afectados |
| `getProductById` | → `ProductDetailBody`, `ProductCard`, `getRelatedProducts`, smoke catálogo |
| `RequiredFieldsForm` | → `PurchaseBox` (sin tests) |
| `canAccessAdmin` | → `AdminGuard` → `admin/layout`; duplicado lógico en `admin.smoke.mjs` |
| `CatalogoPage` (dispatch) | → `StoreHeader`, `CategoryListingClient`, `StoreFooter` |
| `formatVariantPrice` | grafo reportó impacto estrecho; callers reales vía `PriceBreakdown` + admin products view (import directo) |

### Flujos conectados (tabla obligatoria)

| Flujo conectado | ¿El cambio lo TOCA? | ¿Tiene test hoy? | Nivel actual / requerido |
|---|---|---|---|
| Home destacados (`ShopHomePage` / `ProductsSection` / `ProductCard`) | **sí** — conecta productos reales + precio desde SQL; href slug | smoke parcial vía catálogo/`getProductById` en filter smoke | happy path UI mock / **happy+errores+bordes** (lógica listado+precio) |
| `/catalogo` + filtros (`filterAndSortProducts`, `CategoryListingClient`) | **sí** — datos SQL + precio por rol | **sí** smoke `test:catalog` (filtro/sort + algo PDP) | happy+algunos bordes filtro / **nivel 2** (lógica) |
| `/categoria/[slug]` | **sí** — misma listing + resolve slug | indirecto (helpers) | parcial / **nivel 2** |
| PDP `/productos/[id]`→`[slug]` (`ProductDetailClient`, variantes, stock UI) | **sí** — slug, disponibilidad view, precio dinámico, input_schema paint | smoke catálogo toca helpers; **no** precio SQL ni slug | mock happy / **nivel 3** en tramo precio (dinero) |
| Precio unitario SQL `unit_price` + lectura rol (guest/customer vs reseller) | **sí** — corazón de la feature | **no** (cero tests SQL precio) | sin tests / **nivel 3** + segundo eje |
| Promo ventana (`discount_*`) | **sí** — `promo_pct` solo si vigente | **no** (solo `effectiveUnitPriceCentavos` client, sin fechas) | sin tests tiempo / **nivel 3** señal **Depende del tiempo** |
| `store_settings` (3 campos) → siguiente lectura | **sí** (admin write + shop read) | **no** | sin tests / **nivel 2–3** (afecta dinero) |
| Admin productos/variantes/categorías CRUD | **sí** (slice admin) | smoke admin = facets/`canAccessAdmin` **duplicado**, no CRUD real | sin tests persistencia / **nivel 2** + authz tests |
| `input_schema` Zod server-only + mapper → `RequiredFieldsForm` | **sí** (validación admin; paint PDP) | **no** | sin tests / **nivel 2** (lógica validación) |
| `v_variant_availability` | **sí** — stock visible tienda | **no** | sin tests / **nivel 2** |
| `canAccessAdmin` / sesión admin real | **sí** cuando deje de ser mock | smoke role string | UI-only / **authz real nivel 3** (BFLA) |
| Carrito / checkout / OrderSummary | **no** (scope explícito; no cablear) | n/a | — |
| `list_price_from_cost` / commission / exchange_rates / Vemper sync | **no** (deuda) | n/a | — |
| `page_versions` / CMS | **no** | n/a | — |
| Cloudinary delete / carga stock | **no** | n/a | — |

**Candidato #1 a romperse en silencio:** lectura de precio por audiencia (`unit_price` + rol) **sin tests** y con `cacheComponents: true` — fuga guest↔reseller o HTML cacheado con importe wrong.

---

## 4. Propiedades del cambio

| Propiedad | Respuesta |
|---|---|
| **Reversible** | Código/UI: sí (revert PR). Datos admin (productos, list_price, settings): quedan filas — no es solo revert de código. **No 100% reversible en datos** → riesgo mínimo MEDIO. Sin migraciones ALTER en fase. |
| **Quién consume** | Tienda web propia + panel admin. **No** partner/API externa en esta fase. Guest y reseller son audiencias del mismo HTML surface (riesgo de mezcla vía caché, no consumidor externo de contrato HTTP público versionado). Cruza contrato **front↔SQL/DTO interno**. |
| **Cuándo corre** | Request-driven (RSC/Actions). **No** cron/cola en scope. `topology.md`: jobs vacíos hoy. |
| **Qué volumen** | `topology.md` tablas grandes: **sin números** (filas hoy = desconocido). Catálogo inicial esperado bajo (decenas–cientos); sin cifra inventada → spec debe pedir N o fixture volumen cuando haya seed. |
| **Dinero / auth / datos sensibles** | **Sí** — precios (Bs), `list_price`, descuentos, margen; authz admin; rol reseller vs customer. → **riesgo ALTO**. |
| **Infra** | Sin ALTER/migración nueva planeada; runtime ya `standalone`. Gate `sdd.paths` no lista globs de catálogo/productos — tensión (abajo). Toca señal `cacheComponents` / posible `'use cache'` en design → diffPattern de cache en gate. |

---

## 5. RIESGO 1 — Caché (validación)

### Hechos del repo

- `next.config.ts`: `cacheComponents: true`, `output: "standalone"`.
- `cache-render.md` (Next 16): nada se cachea salvo `'use cache'`; **cachear datos por usuario sin key de audiencia = fuga**.
- Hoy: **ningún** `'use cache'` en `src/`. Rutas shop usan Suspense; PDP/`generateStaticParams` con mocks estáticos.

### Hipótesis → veredicto

| Hipótesis | Veredicto |
|---|---|
| Ninguna fn que llame `unit_price` o devuelva importe lleva `'use cache'` | **Aún no existen** esas fns; regla de diseño: **prohibido** marcarlas `'use cache'`. |
| Texto/imagen pueden cachearse con tag sin precio | **Válida** como estrategia — shell/catálogo estático sin montos. |
| Nodo precio dinámico lee rol del request + SQL; Suspense si el padre cacheado traga al hijo | **Obligatoria** con `cacheComponents`. |
| Criterio rechazo: HTML/caché de invitado con precio reseller | **Criterio de aceptación / test** — no solo prosa. |
| Audiencias: public vs reseller (guest ≡ customer en número: `reseller_pct=0`) | Alineado a schema comments + dirección cerrada. |

### Estrategia recomendada para `design.md`

1. **Capas de render por ruta shop:**  
   - Shell (header sin wallet real si aplica, footer, texto, imágenes Cloudinary por `public_id`): elegible a cache/tag **sin** importes.  
   - **PriceSlot** (Server Component **dinámico**, sin `'use cache'`): lee sesión/rol → `reseller_pct` 0 o `store_settings.reseller_discount_pct` → SQL `unit_price(...)` con promo vigente o 0 → DTO solo display Bs.  
2. Si el padre usa `'use cache'`, el PriceSlot **debe** ir en `<Suspense>` boundary propio (no tragado por el cache del padre).  
3. **Clave de audiencia:** no mezclar HTML public/reseller; guest y customer comparten número (`reseller_pct=0`) pero **nunca** servir cache reseller a public.  
4. Invalidación: tags de catálogo/producto para texto/media; settings/descuento → la **siguiente lectura dinámica** refleja precio (no reescribe `list_price`). Preferir `updateTag`/`revalidateTag(tag, profile)` según mutación admin (Next 16: 2º arg obligatorio).  
5. Test/regresión: snapshot o assert de respuesta — invitado no ve precio reseller (criterio rechazo).  
6. `generateStaticParams` actual por id mock: al pasar a SQL+slug, **no** prerender precios por audiencia en estático.

---

## 6. RIESGO 2 — list_price commission

- **Cerrado:** sin filas `price_mode=commission` (CHECK exige `provider_variant_id`). Sin ALTER. Sin UI commission/exchange_rates. Deuda Vemper: commission, pantallas, recálculo transaccional `list_price` / `list_price_from_cost`.

---

## 7. Dependencias Acceso / Zod (declaración; corrección DEV 2026-12-02)

**Base no entrega** DAL ni sesión/roles (fuera de alcance de Base). Los entrega la fase **Acceso** (`specs/acceso/`). Zod = chore aparte.

| Dependencia | ¿Existe? | Implicación |
|---|---|---|
| DAL `server-only` + pool PG | **No** | **Espera Acceso** en `main`; catálogo no inventa pool |
| Sesión server + role (`customer`/`reseller`/`admin`) | **No** (solo mock admin client) | **Espera Acceso**; precio por rol y authz admin bloquean apply |
| Zod | **No** en deps directas | **Espera chore Zod** en `main`; no tocar `package.json` en catálogo |
| Cloudinary | **No** SDK | URL desde `public_id` + config env; sin delete en fase |
| Rate limit + audit logging | Schema `audit_log` sí; app **no** | constitution-fases: mutaciones admin → audit; API pública → rate limit — **deuda a cerrar o explícita en spec** |
| Gate `sdd.paths.json` | Sin glob `**/features/product*/**`, `**/features/category*/**`, `**/features/shop-home/**`, `**/app/**/catalogo/**`, `**/app/**/productos/**` | Cambios de catálogo pueden commitearse sin spec salvo migración/cache regex — **tensión**: agregar señales en apply/spec o aceptar bypass consciente |

---

## 8. Tensiones (no resolver acá — mapear)

1. **Ruta `[id]` → `[slug]`** + `ProductCard`/`generateStaticParams` + redirects.  
2. **`PriceBreakdown` / `effectiveUnitPriceCentavos`** calculan en cliente vs “SOLO `unit_price` SQL”. Redirect: display recibe importe ya resuelto; eliminar/evitar aritmética de descuento en front.  
3. **USD mocks** vs **Bs** schema/dirección.  
4. **`RequiredField.id`** vs contrato `input_schema.key` — mapper, sin renombrar componente.  
5. **Zod ausente** + veda package.json.  
6. **Gate sdd.paths** sin globs de catálogo.  
7. **Admin auth** UI-only vs mutaciones que tocan dinero/catálogo.  
8. **Home**: destacados reales vs resto mock (sin `page_versions`).

---

## 9. Clasificación

| Eje | Valor | Justificación |
|---|---|---|
| **Tamaño** | **Grande** | Varias rutas shop + admin CRUD + settings + schema SQL + validación input_schema + Cloudinary display + posible DAL/sesión |
| **Complejidad de dominio** | **Media-alta** | Reglas de precio (promo ventana, reseller %, piso margen, step) viven en SQL; UI es CRUD + lectura. No exige DDD/Clean completo; sí DAL fino + tests nivel 3 en precio |
| **Tipo** | Feature sobre UI mock (acoplamiento a fixtures) + schema ya listo | Intervención greenfield de datos sobre skin existente |
| **Framework** | Next.js App Router 16.4.6, self-hosted standalone | Skills nextjs-reference cargadas |
| **Riesgo** | **ALTO** | Dinero (precios) + authz admin + caché multi-audiencia + ausencia DAL/sesión/tests de precio |

Refactor legacy formal: **no** (no hay motor de precios legacy en server; hay que **reemplazar** cálculo client). Plan escalonado ya está en la dirección (tienda → admin) — no big-bang.

---

## 10. Estado de tests — huecos y segundo eje

### Huecos de nivel (deuda visible)

- Precio SQL / audiencia: **sin tests** → requerido **nivel 3**.  
- Promo por ventana temporal: **sin tests**.  
- Admin CRUD persistente + BFLA: **sin tests** (smoke facetas ≠ producto).  
- `input_schema` Zod: **sin tests** (y sin Zod instalado).  
- Disponibilidad `v_variant_availability`: **sin tests**.  
- Cache fuga guest/reseller: **sin tests**.

### Segundo eje (camino crítico precio)

| Señal | ¿Presente? | ¿Cubierta hoy? |
|---|---|---|
| **Concurrencia** | Baja en lectura; admin writes concurrentes a misma variante posibles | **No** — deuda dimensión si spec incluye writes concurrentes |
| **Cruza un contrato** | DTO precio front↔DAL; `input_schema` v1 | **No** — deuda contract/parity |
| **Depende del tiempo** | Ventana promo | **No** — reloj inyectable requerido |
| **Muta invariante de dinero/estado** | `unit_price` ≥ piso margen; guest no ve reseller | **No** — property/invariante + test audiencia |

---

## 11. Seguridad situacional disparada (constitution-fases)

- Mutaciones admin catálogo/settings → **autorización por rol**, allowlist campos, **audit_log**, validación frontera.  
- Lectura precio → valor crítico **solo servidor**.  
- Endpoints/actions públicos de catálogo → **rate limiting** cuando existan.  
- CSRF si cookies de sesión.  
- Tests seguridad: BFLA admin, mass assignment en update producto/variante, manipulación de precio desde cliente ignorada.

---

## 12. Verdict propose

La dirección cerrada **cubre** el riesgo ALTO operativo mediante: (1) slices tienda→admin, (2) estrategia de caché documentada arriba para `design.md`, (3) exclusiones commission/Vemper/checkout, (4) precios solo SQL.

**dirección cerrada alcanza; propose omitido**

Queda como deuda explícita para spec (no reabre dirección): **Acceso** (DAL/sesión/roles) y **chore Zod** deben estar en `main` antes del apply; rate limit/audit; globs `sdd.paths`; tests nivel 3 precio + tiempo + audiencia caché.

---

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a  
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

📚 Referencias cargadas: [nextjs-reference/references/rol-por-archivo.md, nextjs-reference/references/cache-render.md, nextjs-reference/references/versiones-seguridad.md (runtime/LTS), database/SKILL.md + schema/schema.sql (+ baseline mirror), database/runtime/topology.md, frontend-reference/SKILL.md (índice, modo conformidad), error-contract/SKILL.md, constitution-fases.mdc]
