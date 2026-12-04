# Explore — Catálogo y precios (PlayNexStore)

> Feature: `catalogo` · Repo: ecommerce · Fecha: 2026-12-03  
> **ENMIENDA stakeholders (2026-12-03, 2ª + corta FX/Vemper):** **4 precios** (client/reseller × BOB/USD), cada uno **MANUAL** (almacenado) o **DERIVADO** = costo × (1+margen) calculado en servidor al leer y al comprar; nunca persistido ni recalculado en batch. Sin descuentos por variante/fechas, sin `reseller_discount_pct`, sin piso `min_margin_pct` como mecanismo aparte. Validación única: precio ≥ costo cuando el costo es conocido. Migración **`0003`** (Acceso ya aplicó `0002_sessions`). Checkout congela `fx_rate_to_bob` **SIEMPRE** (BOB y USD). Vemper `0008` redefine `v_variant_availability` (Catálogo consume); `price_mode`/`commission_pct`/`list_price` = LEGADO.

## Memoria previa consultada

- Sesión nueva sin memoria del chat anterior. Evidencia del repo: `specs/catalogo/*`, `specs/pagos/*`, `specs/antifraude/*`, `specs/checkout-pago/*`, `specs/checkout-ui/*`, `specs/acceso/*`, `db/migrations/`, `.cursor/skills/database/schema/schema.sql`, `src/`, `data/`.
- **No existe** `specs/checkout/` como carpeta de fase SDD. Checkout vivo = maquetas `checkout-pago` / `checkout-ui` + DDL baseline `orders`.

## CodeGraph

- Existe `.codegraph/`. Blast radius display: `formatPrice` → product-card, order-summary; selector moneda en `StoreHeader` (hoy USD|VES).
- Sin resolver de precio servidor hoy; mocks + `effectiveUnitPriceCentavos` en cliente.

## Propiedades del cambio

- Migración aditiva `0003_catalogo_precios.sql`: 4 slots (client/reseller × BOB/USD) con modo `manual`|`derived`, monto y margen; backfill BOB desde `list_price`.
- Sin DROP de `list_price` ni de `unit_price()`; sin `CREATE OR REPLACE` de `v_variant_availability`.
- Resolver servidor `ResolvedUnitPrice` (manual/derivado + FX + piso de costo); sin create order ni adapters de pago en este apply.
- Caché por rol+moneda; selector UI BOB|USD (retirar VES); admin 4 slots + FX append-only con rate limit y audit.

## Blast radius (codegraph)

- Formatters, StoreHeader, mocks `data/*`, futuros DAL `price-resolver`.
- Schema: columnas aditivas en `product_variants`; `list_price` se mantiene (backfill); sin DROP `unit_price()`.
- Checkout/Pagos: consumidores del contrato; sus fases implementan freeze/cobro.
- Callers UI: product-card, order-summary, rutas shop/admin de catálogo y productos.

---

## 1. Qué existe hoy (evidencia)

### Shop — rutas mock

| Ruta | Fuente |
|---|---|
| `/`, `/catalogo`, `/categoria/[slug]`, `/productos/[id]` | mocks / hardcode |
| Selector header | `["USD","VES"]` — VES ≠ BOB |
| Precio cliente | promo en JS (`effectiveUnitPriceCentavos`) |

Dirección nueva: el front **nunca** elige columna ni convierte; recibe `ResolvedUnitPrice` del servidor.

### Schema / migraciones

| Pieza | Estado |
|---|---|
| `db/migrations/0001_baseline.sql` | Baseline aplicado |
| `db/migrations/0002_sessions.sql` | **Aplicado** (Acceso) |
| Catálogo precios | **Pendiente** → documentar como **`0003_catalogo_precios.sql`** |
| Checkout | Documentado por vecinos como **`0004`** (no se escribe aquí) |
| Pagos | **`0005`** |
| Antifraude | **`0006`** (artefactos existen; no tocar) |
| `product_variants.list_price` | Único monto NOT NULL; comentario histórico Bs |
| `discount_*`, `reseller_price_override` | Columnas baseline — **fuera del resolver** (Won't) |
| `cost_amount` / `cost_currency` | USD\|BOB; alimentan derivados |
| `unit_price(...)` / `list_price_from_cost(...)` | SQL legado — **fuera del camino de venta** |
| `exchange_rates` | Append-only USD→BOB |
| `store_settings` | `reseller_discount_pct`, `min_margin_pct`, `price_rounding_step` — solo step entra al resolver |
| `orders.currency` | CHECK = BOB — desalineado (Checkout `0004`) |
| 4 slots precio + modos | **No existen** |

### Vecinos

- **Acceso:** sesión/roles; bloquea apply admin hasta main.
- **Pagos** (`specs/pagos/*`): BOB→`qr_bob`|wallet; USD→`binance_pay`; reembolso a saldo BOB (enmienda paralela).
- **Antifraude** (`specs/antifraude/*`): consume `order.paid`; umbrales BOB; **no se edita** aquí.
- **Checkout-pago / checkout-ui:** maquetas; PayPal/centavos; **no se editan**.

---

## 2. Dirección cerrada (stakeholders — no reabrir)

1. Tienda primero (L*), admin después (A*).
2. Cada slot de precio (client/reseller × BOB/USD) es **manual** o **derivado**.
3. Derivado = `cost_in_currency × (1 + margin_pct/100)` + `round_up_to_step`; margen aplica con costo conocido (cualquier fulfillment), no solo proveedor.
4. Costo USD→BOB: × último `exchange_rates`; BOB→USD: ÷ misma tasa. Sin rate → `FX_RATE_MISSING`.
5. Derivados **nunca** se almacenan ni se recalculan en job; se calculan al leer y al comprar.
6. Eliminados del resolver: descuentos variante/fechas, `reseller_discount_pct`, piso `min_margin_pct` aparte.
7. Validación única: si hay costo, precio resuelto ≥ costo en esa moneda (`PRICE_BELOW_COST`).
8. Visibilidad: guest/customer/admin-en-tienda → audiencia `client`; reseller solo con sesión `reseller`. Caché por rol + moneda.
9. Contrato `ResolvedUnitPrice` para Checkout/Pagos. Pedido congela amount+currency+`fx_rate_to_bob` **SIEMPRE** (BOB y USD; Checkout `0004`).
10. Sin cablear create order / adapters en apply Catálogo.
11. Vemper `0008`: redefine `v_variant_availability` (Catálogo consume); linking `provider_*` fuera de A3; `price_mode`/`commission_pct`/`list_price` = LEGADO.

---

## 3. Flujos conectados

| Flujo | En scope? |
|---|---|
| Resolver manual/derivado + FX + piso costo | **SÍ** |
| Selector BOB/USD; caché rol+moneda | **SÍ** |
| Admin 4 slots (modo/monto/margen) + FX | **SÍ** |
| Migración `0003` | **SÍ** (doc; apply post-gate) |
| Freeze create order | **Contrato** → Checkout |
| Cobro QR/Binance | **Contrato** → Pagos |
| Vemper sync / `price_mode=commission` | **NO** |
| Reescribir antifraude/checkout specs | **NO** |

---

## 4. Blast radius

- Formatters, StoreHeader, mocks `data/*`, futuros DAL `price-resolver`.
- Schema: columnas aditivas en `product_variants`; `list_price` se mantiene (backfill); sin DROP `unit_price()`.
- Checkout/Pagos: consumidores del contrato; sus fases implementan freeze/cobro.

---

## 5. Caché

- Ninguna fn que resuelva o devuelva importe lleva `'use cache'`.
- PriceSlot dinámico (rol + moneda) en Suspense propio.
- Tests rechazo: guest no ve reseller; BOB no se sirve como USD.
- Writes admin/FX invalidan `catalog:price*` / `catalog:fx`.

---

## 6. Riesgo / dominio

| Eje | Valor |
|---|---|
| Tamaño | Grande |
| Riesgo | **ALTO** (dinero, FX, caché audiencia, freeze cross-fase) |
| Dominio | Alto — 4 slots × modo + costo + margen + FX |

Escalonado apply: M0 `0003` → L1 resolver+mutation → L2–L5 → A3/A4/A-FX.

---

## 7. Tests hoy

Cero sobre resolver/FX. Camino crítico → nivel 3 + mutation + invariante conversión/piso costo.

---

## 8. Tensiones

1. Schema `orders.currency` CHECK solo BOB y UI checkout-pago desalineada — diferido Checkout `0004` (congela `fx_rate_to_bob` SIEMPRE).
2. Mock VES vs dominio BOB|USD.
3. Apply necesita Acceso en main.
4. Vemper redefine `v_variant_availability` y el linking `provider_*`; Catálogo solo consume / no redefine (anotaciones a/b/c en spec).

---

## 9. Seguridad situacional

Mutaciones admin: authz, allowlist, audit, rate limit. Montos solo servidor. CSRF vía cookies Acceso. BFLA/mass assignment/FX missing en tests.

---

## 10. Verdict propose

Dirección cerrada por stakeholders. Propose **omitido**.

**dirección enmienda alcanza; propose omitido**

---

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a  
Lectura: .cursor/rules/herramientas-detalle.mdc 801a70f1

📚 Referencias cargadas: [sdd-pipeline.mdc, constitution-fases.mdc, database/schema.sql, nextjs-reference/cache-render, error-contract, mutation-testing, test-infra, specs/pagos|antifraude|acceso, db/migrations 0001+0002]
