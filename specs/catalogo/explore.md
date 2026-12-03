# Explore — Catálogo y precios (PlayNexStore)

> Feature: `catalogo` · Repo: ecommerce · Fecha exploración: 2026-12-03  
> **ENMIENDA stakeholders (2026-12-03):** invalida la dirección “todo en Bs / un `list_price` + SQL `unit_price(...)` para venta”. Nueva dirección: **4 precios por variante** (client/reseller × BOB/USD), `auto_convert` opcional, FX global append-only, selector **BOB/USD**. Sin carrito/checkout en scope de implementación; sí contrato consumible.

## Memoria previa consultada

- Sesión nueva sin memoria del chat anterior. Engram no bloquea: evidencia del repo (`specs/catalogo/*` previos, `specs/acceso/*`, `specs/base/*`, `specs/checkout/*`, `specs/pagos/*`, schema, `src/`, `data/`).

## CodeGraph

- Existe `.codegraph/`. MCP `codegraph_explore` usado sobre precio/formato/selector (`formatPrice`, `formatVariantPrice`, `StoreHeader`, mocks PDP).
- Blast radius display: `formatPrice` → product-card, order-summary emails, format-variant-price; selector moneda en `store-header`.

---

## 1. Qué existe hoy (evidencia)

### Shop — rutas mock / hardcode

| Ruta | Archivo | Fuente de datos |
|---|---|---|
| `/` (home) | `src/app/(shop)/page.tsx` | `shopHomeMocks` |
| `/catalogo` | `src/app/(shop)/catalogo/page.tsx` | mocks → `CategoryListingClient` |
| `/categoria/[slug]` | `src/app/(shop)/categoria/[slug]/page.tsx` | mock |
| `/productos/[id]` | `src/app/(shop)/productos/[id]/page.tsx` | `productDetailMocks`; params por **id** |

- Schema ya tiene `products.slug` UNIQUE activo — tensión `[id]` → `[slug]`.
- Moneda display mock: **USD** (`data/shop-home.ts`); tipos `Price.currency: "USD" | "VES"`.
- Selector header: opciones `["USD", "VES"]` en `src/features/shop-home/components/store-header.tsx` — **VES = bolívar venezolano, NO es BOB**. Estado local; no convierte precios.
- Imágenes: placeholders; **sin** SDK Cloudinary en deps de app.
- `page_versions` / CMS home: fuera de scope (home solo destacados).

### Precio en cliente (conflicto con dirección nueva)

- `effectiveUnitPriceCentavos` calcula promo en JS.
- Callers: `PurchaseBox`, `VariantCard`, `related-products`.
- `PriceBreakdown` multiplica centavos × qty en cliente.
- Dirección nueva: el front **nunca** convierte ni elige columna; recibe `ResolvedUnitPrice` del servidor.

### Admin — UI mock

- CRUD productos en memoria; `/admin/configuracion` placeholder.
- Sin pantalla de tipo de cambio; sin 4 precios por variante.
- `canAccessAdmin`: solo `role === "admin"` (mock; auth real = fase Acceso).

### Schema / SQL (baseline `0001`)

Fuente: `.cursor/skills/database/schema/schema.sql` (+ espejo `db/migrations/0001_baseline.sql`).

| Pieza | Estado |
|---|---|
| `product_variants.list_price` | `numeric(14,2) NOT NULL` — comentario histórico Bs |
| `price_mode` fixed\|commission | Commission + provider fuera de venta propia esta fase |
| `discount_*`, `reseller_price_override` | Columnas presentes; **overlays pendientes stakeholders** — no dependen del resolver nuevo |
| `cost_amount` / `cost_currency` | USD\|BOB; Vemper/comisión = pregunta abierta |
| `unit_price(...)` SQL | Promo + reseller% + piso margen — **legado fuera del camino de venta** tras enmienda |
| `list_price_from_cost(...)` | Existe; **no** llamar en venta hasta stakeholders |
| `exchange_rates` | Append-only (`forbid_mutation` UPDATE/DELETE); `base` USD / `quote` BOB |
| `store_settings` | `reseller_discount_pct`, `min_margin_pct`, `price_rounding_step`, `default_commission_pct` |
| `orders.currency` | `CHECK (currency = 'BOB')` — desalineado con contrato multi-moneda |
| `auto_convert` / 4 columnas precio | **No existen** — migración aditiva `0002` documentada |

### Acceso / Base / Checkout / Pagos (contratos vecinos)

- **Acceso:** `getSession()` → `null` \| `customer` \| `reseller` \| `admin`. Catálogo mapea audiencia precio. Admin A* exige `admin`.
- **Base:** PG 18, dbmate, harness `playnex_test`, retención backups. Job Cloudinary delete = deuda Catálogo (notes.md).
- **Checkout** (`specs/checkout/*`): aún “todo en Bs” + `unit_price()` en TX create; freeze en `order_items`. **Desalineado** con 4 precios / BOB\|USD — Catálogo no reescribe esos artefactos.
- **Pagos** (`specs/pagos/*`): `qr_bob`, `binance_pay`, wallet; montos desde `orders.total` BOB. Contrato Catálogo: BOB→QR, USD→Binance; implementación = Pagos.

---

## 2. Dirección cerrada (enmienda — no reabrir sin stakeholders)

1. **Tienda primero, admin después** (slices L* → A*).
2. Precio de venta = **resolver servidor** por `roleAudience` × `currency` ∈ {BOB, USD}; front no calcula.
3. Cuatro montos editables por variante + flag `auto_convert`.
4. `auto_convert=true`: verdad = USD del rol; BOB = `round_up_to_step(usd * latest_usd_bob_rate, price_rounding_step)` al **leer** y al **comprar** (Checkout). No batch de BOB almacenados.
5. FX global: insert append-only en `exchange_rates`; invalida caché de precios.
6. Sin cablear carrito/checkout/Vemper en apply Catálogo; sí **contrato** `ResolvedUnitPrice`.
7. Preguntas abiertas (diseño **sin** depender): descuento variante+fechas, reseller% global, comisión Vemper, piso margen.

---

## 3. Flujos conectados

| Flujo | Relación | En scope Catálogo? |
|---|---|---|
| Resolver precio rol+moneda + FX | Corazón | **SÍ** |
| Selector BOB/USD (fix VES) | Display | **SÍ** |
| Caché role+currency / PriceSlot | Riesgo fuga | **SÍ** |
| Admin 4 precios + auto_convert + FX | Mutación dinero | **SÍ** |
| Migración `0002` columnas | Schema aditivo | **SÍ** (doc + apply post-gate) |
| Create order freeze moneda | Checkout | **Contrato solo** |
| Cobro QR/Binance | Pagos | **Contrato solo** |
| Vemper commission / list_price_from_cost | Futuro | **NO** (pregunta abierta) |
| `page_versions` CMS | — | **NO** |

---

## 4. Blast radius

- **DTO / formatters:** `formatPrice`, `formatVariantPrice`, tipos `data/shop-home.types`, PDP mocks.
- **Header:** `StoreHeader` selector VES→BOB.
- **DAL futuro:** `unit-price-args` deja de armar args de `unit_price()` SQL; nace **price-resolver** (TS + queries columnas/FX).
- **Checkout/Pagos specs:** consumidores del contrato; reapertura en sus fases (diferidos).
- **Schema:** `product_variants` + uso de `exchange_rates`; `list_price` se mantiene (backfill); sin DROP `unit_price` function.

---

## 5. Caché (riesgo #1)

- `cacheComponents: true` en Next; hoy casi sin `'use cache'` en precio.
- Estrategia: shell/media cacheable **sin** montos; **PriceSlot** dinámico (sesión + moneda del request).
- Clave de audiencia: **rol + moneda**. Tests rechazo: guest no ve reseller; respuesta BOB no embebe USD incorrecto (y viceversa).
- Append FX o write admin precios → invalidar tags `catalog:price*` / `catalog:fx`.
- **Prohibido** `'use cache'` en cualquier fn que resuelva o devuelva importe.

---

## 6. Complejidad de dominio y riesgo

| Eje | Valor | Por qué |
|---|---|---|
| Tamaño | **Grande** | Varias capas, migración, admin FX, front moneda, contrato cross-fase |
| Riesgo | **ALTO** | Dinero, multi-audiencia caché, FX, desalineación Checkout/Pagos |
| Dominio | **Alto** | 4 listas + auto_convert + freeze; overlays stakeholders aplazados |

Escalonado de apply (post-gate): M0 migración `0002` → L1 resolver+tests → L2–L5 tienda → A3/A4/A-FX. Rollback por paso = revert migración aditiva / feature flags no inventados: slices apagables dejando mocks solo si no se mergeó M0 en prod sin backfill.

---

## 7. Nivel de tests hoy

| Flujo | Tests |
|---|---|
| Precio SQL / resolver | **Cero** |
| Selector moneda | **Cero** (UI mock) |
| FX | **Cero** |
| Admin authz precio | Depende Acceso |

Camino crítico dinero → **nivel 3** + segundo eje (tiempo si hay ventana futura; invariante conversión; contract DTO) + **mutation** sobre resolver/FX.

---

## 8. Tensiones explícitas

1. Spec/design/tasks **previos** (2026-12-02) aprobaban “todo en Bs” + Won’t `exchange_rates`/ALTER → **invalidar** aprobación; gate **sin** sellar hasta DEV.
2. Checkout/Pagos docs asumen BOB + `unit_price()` → diferidos dueños.
3. Mock VES vs dominio BOB.
4. `list_price` NOT NULL vs 4 columnas nuevas (backfill + exigir USD al publicar).
5. Apply sigue necesitando **Acceso** en main (sesión/roles).

---

## 9. Seguridad situacional disparada

- Mutaciones admin precios/FX → authz admin, allowlist, audit_log, **rate limit**, validación frontera.
- Lectura/compra precio → valor crítico **solo servidor**; cliente no impone monto.
- CSRF si cookies de sesión (Acceso).
- Tests: BFLA admin, mass assignment, manipulación moneda/monto ignorada, FX missing → error contrato.

---

## 10. Verdict propose

Dirección de enmienda **cerrada por stakeholders** (4 precios + auto_convert + FX + BOB/USD). Propose formal **omitido**. Riesgo ALTO se mitiga con slices + caché documentada + contrato cross-fase + máx. 3 diferidos.

**dirección enmienda alcanza; propose omitido**

---

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a  
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

📚 Referencias cargadas: [sdd-pipeline.mdc, constitution-fases.mdc, database/SKILL.md + schema/schema.sql + notes.md, nextjs-reference/cache-render + rol-por-archivo, frontend-reference (índice), error-contract/SKILL.md, mutation-testing (señal), test-infra (señal), codegraph_explore precio/header, specs/acceso|base|checkout|pagos]
