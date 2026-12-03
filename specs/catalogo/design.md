# Design — Catálogo y precios (PlayNexStore)

> Feature: `catalogo` · Enmienda 2026-12-03 · **Aprobación DEV: PENDIENTE** (gate sin sellar)  
> Parte de: `specs/catalogo/explore.md` + `specs/catalogo/spec.md` (enmienda 4 precios / BOB-USD)

## 1. Capas y ubicación

| Capa | Responsabilidad | Paths previstos |
|---|---|---|
| App Router (shop) | Rutas, Suspense, PriceSlot | `src/app/(shop)/...` |
| App Router (admin) | CRUD + FX | `src/app/admin/...` |
| Features UI | Presentación; sin HTTP/SQL | `src/features/{shop-home,category-listing,product-detail,admin}/` |
| DAL `server-only` | Queries, resolver precio | `.../data.ts`, `src/features/product-detail/lib/price-resolver.ts` |
| Acceso (externo) | `getSession`, `getPool` | fase Acceso |
| PostgreSQL | Columnas precio, `exchange_rates`, views | migración `0002` |

```
UI → Server Action / RSC → price-resolver (server-only) → SQL columnas/FX
                         ↘ audit_log / rate-limit (admin)
```

**Regla:** dominio de precio no importa Next cookies directo; sesión entra como `SessionDTO | null` + `currency: 'BOB'|'USD'`.

## 2. Migración aditiva `0002_catalogo_precios.sql` (documentada; no aplicada en esta sesión)

Archivo planificado: `db/migrations/0002_catalogo_precios.sql` (número **provisional**; **antes** de Checkout `0003`).

```sql
-- PseudodDL (evidencia columnas nuevas; apply real post-gate)
ALTER TABLE product_variants
  ADD COLUMN price_client_bob     numeric(14,2) CHECK (price_client_bob IS NULL OR price_client_bob >= 0),
  ADD COLUMN price_client_usd     numeric(14,2) CHECK (price_client_usd IS NULL OR price_client_usd >= 0),
  ADD COLUMN price_reseller_bob   numeric(14,2) CHECK (price_reseller_bob IS NULL OR price_reseller_bob >= 0),
  ADD COLUMN price_reseller_usd   numeric(14,2) CHECK (price_reseller_usd IS NULL OR price_reseller_usd >= 0),
  ADD COLUMN auto_convert         boolean NOT NULL DEFAULT false;

UPDATE product_variants
SET price_client_bob = list_price,
    price_reseller_bob = list_price
WHERE price_client_bob IS NULL;

-- NO DROP list_price; NO DROP FUNCTION unit_price
-- exchange_rates ya existe (append-only) — sin cambio estructural obligatorio
```

Post-migrate: regenerar `schema.sql` vía dbmate (`schema_file`) en la sesión de apply — **no** en esta sesión de specs.

`list_price` permanece NOT NULL (baseline); admin de publicación exige USD del rol cuando se habilita variante (`is_enabled`) según validación frontera (`VARIANT_PRICE_INCOMPLETE`).

Función SQL `unit_price(...)`: **fuera del camino de venta**; permanece en baseline por expand-contract. Checkout futuro usa el mismo resolver TS/SQL de Catálogo (paquete compartido o import `server-only`), no la función legado.

## 3. Resolver de precio

### 3.1 Entrada / salida

```ts
type ResolvePriceInput = {
  variantId: string;
  session: SessionDTO | null; // Acceso
  currency: "BOB" | "USD";
};

// Output = ResolvedUnitPrice (spec)
```

### 3.2 Algoritmo

1. Validar `currency` ∈ {BOB, USD} else `PRICE_CURRENCY_INVALID`.
2. `roleAudience = session?.role === 'reseller' ? 'reseller' : 'client'`.
3. Cargar variante habilitada + no deleted + producto visible; else not found / unavailable (código designado en apply; sin filtrar internos).
4. Leer `auto_convert` + columnas del rol.
5. Si `currency === 'USD'` o `!auto_convert`: tomar columna `price_{audience}_{currency}`; NULL → `VARIANT_PRICE_INCOMPLETE`.
6. Si `auto_convert && currency === 'BOB'`: exigir USD del rol; leer **último** `exchange_rates` ORDER BY `created_at DESC` (o `id` UUIDv7) WHERE base USD quote BOB; sin fila → `FX_RATE_MISSING`; `amount = round_up_to_step(usd * rate, store_settings.price_rounding_step)`; set `fxRateUsed = rate`.
7. Retornar DTO; **no** aplicar `reseller_discount_pct`, `discount_*`, `min_margin_pct`, commission.

### 3.3 Redondeo

Reutilizar semántica SQL existente `round_up_to_step` (misma regla en TS solo si se testea paridad con property; preferible llamar SQL IMMUTABLE en query de resolución para una sola fuente). Design elige: **una query SQL** que selecciona columna + opcionalmente calcula `round_up_to_step(usd * rate, step)` en el SELECT cuando `auto_convert`. El TS solo elige parámetros (audiencia, currency) — superficie Stryker = selector de args + armado de query, no una segunda aritmética divergente.

### 3.4 Reloj / FX

- “Último rate” = append más reciente; no UPDATE.
- Tests: insertar rate R1, resolver, insertar R2, resolver distinto; R1 intacto.

## 4. Caché

| Pieza | Cacheable? |
|---|---|
| Shell categoría/PDP (títulos, media `public_id`) | Sí, con tags `catalog:product:{id}` etc. |
| PriceSlot / cualquier importe | **No** `'use cache'` |
| Lista que embebe precios | Dinámica o PriceSlot por ítem |

Invalidación: mutación A3 precios / A-FX / A4 step → `revalidateTag('catalog:price')` + `catalog:fx`.

Asserts: guest vs reseller; BOB vs USD.

## 5. Front moneda

- `StoreHeader`: opciones `["BOB","USD"]`; eliminar `VES`.
- Tipos `data/shop-home.types.ts`: `currency: "BOB" | "USD"`.
- Preferencia: estado cliente (header); RSC dinámicos reciben moneda vía searchParam, cookie no-secreta, o prop desde client boundary — **design de apply**: searchParam `?currency=` o header prop a PriceSlot; default `BOB`.
- `formatPrice` / `formatVariantPrice`: usan `currency` del DTO; nunca asumen USD fijo.
- Eliminar uso de `effectiveUnitPriceCentavos` para descuentos; display = `amount` resuelto.

## 6. Admin

### 6.1 Allowlist variantes (A3)

| Permitido | Rechazado |
|---|---|
| name, sku, fulfillment `own_stock`\|`manual_chat`, `price_mode=fixed` (fijo servidor), 4 precios, `auto_convert`, `is_enabled`, `input_schema` v1, position | provider_*, commission, `price_mode=commission`, cost USD como driver de venta, `reseller_price_override` write |

Con `auto_convert=true`: UI marca BOB como preview (server) / no escribe BOB como fuente; exige `price_*_usd` del rol aplicable.

### 6.2 FX (A-FX)

- Form: rate > 0, monedas fijas USD→BOB.
- Action: INSERT only; rate limit; audit (after = nueva fila).
- No UI de UPDATE/DELETE (trigger DB refuerza).

### 6.3 Settings (A4)

- Writable: `price_rounding_step` (efecto FX).
- Visible sin efecto resolver: `reseller_discount_pct`, `min_margin_pct` (copy UI: “sin efecto en precio hasta definición stakeholders” o solo lectura) — **sin aplicar** en L1.
- No UI `default_commission_pct`.

### 6.4 Authz / rate limit / audit

- Cada Server Action: `getSession()` → admin else 401/403.
- Rate limit memoria (patrón Acceso); asunción 1 réplica documentada.
- `audit_log` before/after JSON allowlisted.

## 7. Errores

| code | status | Notas |
|---|---|---|
| `PRICE_CURRENCY_INVALID` | 422 | |
| `FX_RATE_MISSING` | 503 | Catálogo no puede cotizar BOB auto |
| `VARIANT_PRICE_INCOMPLETE` | 422 | |
| `VARIANT_POLICY_VIOLATION` | 422 | |
| `INPUT_SCHEMA_INVALID` | 422 | `errors[]` |
| `CATALOG_UNAVAILABLE` | 503 | |
| `UNAUTHENTICATED` | 401 | |
| `FORBIDDEN` | 403 | |
| `RATE_LIMITED` | 429 | `Retry-After` |

`Content-Type: application/problem+json`; `correlationId` obligatorio.

## 8. Contrato Checkout / Pagos (no implementado aquí)

```
Catalog.resolve(variant, session, currency)
  → ResolvedUnitPrice

Checkout.createOrder (fase Checkout):
  for each line: resolve again inside TX
  persist order.currency, order_items amounts, fx_rate snapshot
  ignore client-posted prices

Pagos (fase Pagos):
  if order.currency == BOB → qr_bob
  if order.currency == USD → binance_pay
  amount from order.total (frozen)
```

Señal: `specs/checkout` y `specs/pagos` actuales asumen solo BOB + `unit_price()` SQL — **reopen** en diferidos 1–2.

## 9. Testing

| Módulo | Nivel |
|---|---|
| price-resolver + FX | 3 + mutation + property conversión |
| Admin writes | 2 + BFLA + mass assignment + rate limit |
| UI selector | happy + no VES |
| Caché audiencia | assert HTML/payload |

Harness: `scripts/pg-test-harness.mjs` → `playnex_test` vía túnel; guards DSN. Cargar migraciones `0001`+`0002` en corrida de integración post-M0.

## 10. Orden de implementación (post-gate)

1. Acceso en main (preflight).
2. M0 migración `0002`.
3. L1 resolver + Stryker.
4. L2–L5 tienda + selector BOB/USD.
5. A1–A2.
6. A3 + A4 + A-FX.
7. Verify (constitution + AC + mutation).

## 11. Qué NO se diseña

- Create order, payments adapters, Vemper sync.
- Aplicación de overlays pendientes stakeholders.
- Cambios a `specs/checkout|pagos` en esta sesión.
- Edits a `schema.sql` / Dokploy / package.json aquí.

## 12. Checkpoint

Diseño listo para revisión DEV. **No** avanzar apply ni `sdd-gate approve` sin OK.

📚 Referencias cargadas: [constitution-fases.mdc, constitution-codigo.mdc, specs/catalogo/explore.md, specs/catalogo/spec.md, database/SKILL.md + schema.sql + notes.md, error-contract/SKILL.md, mutation-testing/SKILL.md, test-infra/SKILL.md, nextjs-reference/rol-por-archivo.md, nextjs-reference/cache-render.md, frontend-reference/SKILL.md]
