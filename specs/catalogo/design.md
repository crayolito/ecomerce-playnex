# Design — Catálogo y precios (PlayNexStore)

> Feature: `catalogo` · Enmienda stakeholders **2ª** + corta FX/Vemper (2026-12-03) · **Aprobación DEV: PENDIENTE** (gate sin sellar)  
> Fuentes: `specs/catalogo/explore.md` + `specs/catalogo/spec.md`  
> Migración **`0003_catalogo_precios.sql`** (post Acceso `0002_sessions`).

## 1. Capas y ubicación

| Capa | Responsabilidad | Paths previstos |
|---|---|---|
| App Router (shop) | Rutas, Suspense, PriceSlot | `src/app/(shop)/...` |
| App Router (admin) | CRUD + FX | `src/app/admin/...` |
| Features UI | Presentación; sin HTTP/SQL | `src/features/{shop-home,category-listing,product-detail,admin}/` |
| DAL `server-only` | Queries, resolver precio | `.../data.ts`, `src/features/product-detail/lib/price-resolver.ts` |
| Acceso (externo) | `getSession`, `getPool` | fase Acceso (`0002_sessions` aplicado) |
| PostgreSQL | 4 slots (modo/monto/margen), `exchange_rates`, cost | migración **`0003_catalogo_precios.sql`** |

```
UI → Server Action / RSC → price-resolver (server-only) → SQL slots + FX + cost
                         ↘ audit_log / rate-limit (admin)
```

**Regla:** dominio de precio no importa Next cookies directo; sesión entra como `SessionDTO | null` + `currency: 'BOB'|'USD'`.

## 2. Migración aditiva `0003_catalogo_precios.sql`

- Archivo: `db/migrations/0003_catalogo_precios.sql`
- **Orden:** después de `0002_sessions` (aplicado), **antes** de Checkout `0004` y Pagos `0005`.
- **Modo:** aditivo; **sin** DROP `list_price` ni función `unit_price()`.

### 2.1 Columnas por slot (×4: client/reseller × BOB/USD)

Cada slot `price_{audience}_{currency}`:

| Columna | Tipo | Reglas |
|---|---|---|
| `price_{audience}_{currency}_mode` | `text` NOT NULL DEFAULT `'manual'` | CHECK ∈ {`manual`, `derived`} |
| `price_{audience}_{currency}_amount` | `numeric(14,2)` NULL | Si `manual`: obligatorio al publicar; si `derived`: **no** fuente de verdad (no persistir amount calculado) |
| `price_{audience}_{currency}_margin_pct` | `numeric(8,4)` NULL | Si `derived`: obligatorio ≥ 0; si `manual`: ignorado |

`cost_amount` / `cost_currency` (baseline USD\|BOB) alimentan slots derivados.

```sql
-- PseudodDL (apply post-gate; nombres definitivos en migración real)
ALTER TABLE product_variants
  ADD COLUMN price_client_bob_mode text NOT NULL DEFAULT 'manual'
    CHECK (price_client_bob_mode IN ('manual', 'derived')),
  ADD COLUMN price_client_bob_amount numeric(14,2) CHECK (... >= 0 OR NULL),
  ADD COLUMN price_client_bob_margin_pct numeric(8,4) CHECK (... >= 0 OR NULL),
  -- ... repetir client_usd, reseller_bob, reseller_usd ...

UPDATE product_variants
SET price_client_bob_mode = 'manual',
    price_client_bob_amount = list_price,
    price_reseller_bob_mode = 'manual',
    price_reseller_bob_amount = list_price
WHERE price_client_bob_amount IS NULL;

-- USD slots: sin backfill de monto → incompletos hasta admin
-- NO DROP list_price; NO DROP FUNCTION unit_price
```

Post-migrate: regenerar `schema.sql` vía dbmate en sesión apply — **no** en esta sesión de specs.

`list_price` permanece NOT NULL (baseline); compatibilidad legado hasta expand Checkout.

## 3. Resolver de precio

### 3.1 Entrada / salida

```ts
type ResolvePriceInput = {
  variantId: string;
  session: SessionDTO | null;
  currency: "BOB" | "USD";
};
// Output = ResolvedUnitPrice (spec): variantId, amount, currency, roleAudience,
// priceMode manual|derived, fxRateUsed string|null — sin costo/margen/provider
```

### 3.2 Visibilidad (audiencia)

| Sesión | `roleAudience` |
|---|---|
| Sin sesión, `customer`, admin navegando tienda | `client` |
| `reseller` (sesión válida) | `reseller` |

Caché de display: clave **rol + moneda**; asserts anti-fuga guest↔reseller y BOB↔USD.

### 3.3 Algoritmo

1. Validar `currency` ∈ {BOB, USD} → else `PRICE_CURRENCY_INVALID`. **VES prohibido.**
2. Determinar `roleAudience` (tabla arriba).
3. Cargar variante habilitada + producto visible; políticas fulfillment.
4. Leer modo del slot `price_{audience}_{currency}_mode`.
5. **Manual:** `amount = stored amount`; NULL → `VARIANT_PRICE_INCOMPLETE`; `priceMode = manual`; `fxRateUsed = null` salvo auditoría interna (no expuesta).
6. **Derivado:** exige `cost_amount` + `cost_currency` + `margin_pct` ≥ 0 en slot.
   - Convertir costo a moneda del slot con **último** `exchange_rates` (USD→BOB append-only).
   - Costo USD→BOB: `× rate`; costo BOB→USD: `÷ rate`; sin rate cuando hace falta → `FX_RATE_MISSING`; `fxRateUsed = rate` (string).
   - `amount = round_up_to_step(cost_in_currency × (1 + margin_pct/100), store_settings.price_rounding_step)`.
   - **Nunca** INSERT/UPDATE del amount derivado en BD; **nunca** job batch de recálculo.
7. **Piso único:** si costo conocido, `amount >= cost_in_same_currency` (misma regla de redondeo); si no → `PRICE_BELOW_COST`.
8. **ELIMINADO del camino:** descuentos variante/fechas, `reseller_discount_pct`, `min_margin_pct` como piso aparte, `unit_price()` SQL, `list_price_from_cost` en venta.
9. Retornar `ResolvedUnitPrice`.

### 3.4 Redondeo

Una fuente aritmética (TS **o** SQL inmutable en query — elegir en apply; property test paridad). `price_rounding_step` desde `store_settings`.

### 3.5 Reloj / FX

- Último rate = fila más reciente append-only.
- Tests: R1 resolve, insert R2, siguiente lectura cambia; R1 intacto.

## 4. Caché

| Pieza | Cacheable? |
|---|---|
| Shell categoría/PDP (títulos, media) | Sí + tags producto |
| PriceSlot / cualquier importe | **No** `'use cache'` |
| Lista con precios | PriceSlot dinámico por ítem o RSC dinámico |

Invalidación: A3 precios / A-FX / A4 step → `revalidateTag('catalog:price*')`, `catalog:fx`.

## 5. Front moneda

- Selector **BOB | USD**; retirar VES de tipos y header.
- Front **nunca** convierte ni elige columna; solo muestra `ResolvedUnitPrice.amount`.
- Retirar `effectiveUnitPriceCentavos` y lógica promo cliente.

## 6. Admin

### 6.1 Allowlist variantes (A3)

| Permitido | Rechazado |
|---|---|
| 4 slots (modo + monto o margen), `is_enabled`, `input_schema` v1, fulfillment `own_stock`\|`manual_chat`, `price_mode=fixed` (marcador CHECK, no precio) | `provider_*` write, `price_mode=commission`, commission, Vemper sync |

Derivado: UI puede mostrar preview servidor; **no** persistir amount calculado.

**Cruce Vemper (Catálogo no redefine):**
- **(a)** `v_variant_availability`: la redefine Vemper `0008` (fail-closed por saldo). Catálogo la **consume**; `0003` no hace `CREATE OR REPLACE`.
- **(b)** Linking variante↔`provider_variants` y slots derivados de `provider_*` = superficie `admin/proveedores` (Vemper), fuera de A3.
- **(c)** `price_mode` / `commission_pct` / `list_price` = **LEGADO** (Vemper `0008`): sin DROP en `0003`; resolver no los lee para cobrar; backfill BOB desde `list_price` se mantiene.

### 6.2 FX (A-FX)

INSERT `exchange_rates` USD→BOB only; rate limit; audit; sin UPDATE/DELETE expuesto.

### 6.3 Settings (A4)

- **Efecto resolver:** `price_rounding_step` únicamente.
- `reseller_discount_pct`, `min_margin_pct`: columna baseline puede quedar; **sin efecto** en resolver (lectura o oculto).

### 6.4 Authz

Admin + rate limit + `audit_log` allowlist (patrón Acceso).

## 7. Contrato Checkout / Pagos (no implementado en apply Catálogo)

```
Catalog.resolve → ResolvedUnitPrice

Checkout (0004):
  re-resolve en TX create
  congela amount + currency + orders.fx_rate_to_bob SIEMPRE (BOB y USD)
  numeric(14,6) NOT NULL > 0; nunca fx=1
  sin fila exchange_rates → FX_RATE_MISSING (no crea pedido)
  ResolvedUnitPrice.fxRateUsed puede ser null (slot sin conversión) — distinto de la columna del pedido

Pagos:
  cobra orders.total en orders.currency
  reembolso: user_id → wallet BOB (USD × fx_rate_to_bob congelado); invitado → original_method manual
```

## 8. Testing

| Módulo | Nivel |
|---|---|
| Resolver manual/derivado + FX + piso costo | 3 + mutation Stryker + invariante |
| Admin 4 slots / FX | 2 + BFLA |
| Caché audiencia | asserts payload/HTML |

Harness: `playnex_test`; migraciones `0001`+`0002`+`0003` en integración post-M0.

## 9. Orden post-gate

1. Preflight Acceso en `main`.
2. M0 `0003`.
3. L1 resolver + mutation.
4. L2–L5 + selector.
5. A1–A4 + A-FX.
6. Verify.

## 10. Diferidos (Catálogo)

| # | Ítem | Dueño |
|---|---|---|
| 1 | Freeze create order + `fx_rate_to_bob` **SIEMPRE** (BOB y USD) | Checkout `0004` |
| 2 | Job Cloudinary delete imágenes | Catálogo ops |

## 11. Checkpoint

Diseño listo para revisión DEV. Gate **sin sellar**.

## Prueba de lectura

Lectura: .cursor/rules/constitution-codigo.mdc **2c261a0a**  
Lectura: .cursor/rules/constitution-fases.mdc **e3160314**

📚 Referencias: [specs/catalogo/explore.md, spec.md, database/SKILL.md, error-contract, mutation-testing, test-infra, nextjs-reference/cache-render]