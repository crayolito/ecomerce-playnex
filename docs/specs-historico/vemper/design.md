# Design — Proveedores v2 (fulfillment automático multi-proveedor)

> Feature: `vemper` (carpeta histórica; el alcance es **N proveedores**) · v2: 2026-12-10 · v1: 2026-12-03
> Migración **`0008`** (aditiva) — **reservada, no se escribe en esta fase**
> Fuentes: `specs/vemper/explore.md` + `specs/vemper/spec.md` + código de `main` (`619561d`)
> **Aprobación DEV: PENDIENTE** · **Gate: sin sellar**

> **Enmiendas fundidas (2026-12-10, sesiones de enmiendas):** `ENMIENDA-01-paths.md` (sección Paths en el spec), `ENMIENDA-admin-proveedores.md` (E-1/E-2/E-3: tareas 4.11–4.13, U4 desbloqueada para `input_schema={}`) y la **enmienda de resiliencia** (AC-RES: columnas en §2.2, reglas en §8.3, prueba de 100 pedidos en §13). Detalle normativo: `spec.md` §3.9/§4/§11.

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

---

## 0. Enmienda v2 (2026-12-10)

La v1 asumía **un** proveedor (Vemper) y un modelo global de saldo. Esta v2:

| Qué | Antes (v1) | Ahora (v2) |
|---|---|---|
| Saldo / umbral / alerta | `store_settings.provider_low_balance_usd` (una columna) | `provider_accounts` (**una fila por proveedor**) |
| Proveedor en el SQL | `DEFAULT 'vemper'` + `'vemper'` literal en el INSERT del intent | `provider` entra por dato; `DEFAULT` eliminado |
| Vista de disponibilidad | `ELSE` genérico + `r.provider = 'vemper'` literal + `CROSS JOIN store_settings` | ramas explícitas `provider_code`/`provider_topup` + `LEFT JOIN provider_accounts`, **sin literales** |
| Costo | sólo USD | USD canónico, con `cost_source_*` y `credits_usd_rate` por proveedor |
| Idempotencia | misma clave + retry | **reconciliar antes de reintentar** cuando la ventana del proveedor venció (ZonaMovie: 10 min) |
| Webhooks | obligatorios | opcionales por proveedor (`has_webhooks`); ZonaMovie **no** los tiene |
| Puerto | `isAvailable()` global | **enmiendas A-1/A-2/A-3** en `specs/entrega-chat` (dueño) |

El detalle normativo vive en `specs/vemper/spec.md` §3. Acá queda cómo se implementa.

---

## 1. Capas y ubicación

```
app/api/webhooks/<provider>/route.ts        # HTTP: firma + insert idempotente (sólo has_webhooks)
app/api/internal/jobs/provider-sync/route.ts # HTTP: Bearer CRON_SECRET (por proveedor)
app/api/internal/jobs/provider-tick/route.ts # HTTP: Bearer CRON_SECRET (por proveedor)
  ↓
features/vemper/application/*               # casos de uso (orquestación)
  ↓                                          (sin next/*, sin pg directo)
features/vemper/domain/*                    # puro: lifecycle, clasificación, firma, reconciliación
features/vemper/ports/*                     # interfaces (cliente, fulfillment, cloudinary, alertas, cuentas)
  ↓
features/vemper/data/*                      # SQL (pool de Acceso) — incluye provider_accounts
features/vemper/adapters/<provider>/*       # HTTP de cada proveedor, Cloudinary
  ↓
PostgreSQL (rol app) · API v2 Vemper · API ZonaMovie · Cloudinary
```

| Pieza | Path previsto | Rol |
|---|---|---|
| Cuentas por proveedor | `src/features/vemper/data/provider-accounts.ts` | SQL de `provider_accounts` |
| Cliente (interfaz) | `src/features/vemper/ports/provider-client.ts` | Puerto genérico |
| Cliente Vemper | `src/features/vemper/adapters/vemper/http-vemper-client.ts` | Adapter · `server-only` |
| Cliente ZonaMovie | `src/features/vemper/adapters/zonamovie/http-zonamovie-client.ts` | Adapter · `server-only` (`X-API-Key`) |
| Puerto de fulfillment | `src/features/vemper/ports/provider-fulfillment-port.ts` | Implementa el contrato canónico de `0007` + enmiendas A-1/A-3 |
| Reconciliación | `src/features/vemper/domain/reconcile-window.ts` | Dominio puro (ventana, reloj inyectable) |
| Lifecycle puro | `src/features/vemper/domain/order-lifecycle.ts` | Dominio puro |
| Clasificación de errores | `src/features/vemper/domain/error-classification.ts` | Dominio puro |
| Firma webhook | `src/features/vemper/domain/signature.ts` | Dominio puro |
| Sync | `src/features/vemper/application/sync-catalog.ts` | Caso de uso |
| Linking admin | `src/features/vemper/application/link-provider-variant.ts` | Caso de uso |
| Ejecutar intent | `src/features/vemper/application/create-provider-order.ts` | Caso de uso (intent lo inserta Entrega) |
| Reconciliar orden | `src/features/vemper/application/reconcile-provider-order.ts` | Caso de uso |
| Webhook | `src/features/vemper/application/handle-webhook.ts` | Caso de uso |
| Reintentos pendientes | `src/features/vemper/application/retry-pending-orders.ts` | Caso de uso |
| Alertas | `src/features/vemper/application/raise-alerts.ts` | Caso de uso |
| Purga de requests | `src/features/vemper/application/purge-provider-requests.ts` | Caso de uso |
| Datos | `src/features/vemper/data/*.ts` | SQL |
| UI admin | `src/features/vemper/components/*` + `src/app/(admin)/admin/proveedores/**` | Presentación |
| Migración | `db/migrations/0008_vemper.sql` | DDL |

Reglas de dependencia: `domain` no importa `pg`, `next` ni `fetch`; `application` no importa `next/headers`; `adapters` es el único que conoce HTTP externo. El pool es **solo** `getPool()` de Acceso (un único pool).

---

## 2. Migración `0008_vemper.sql`

### 2.1 Decisión de reconciliación con Catálogo `0003`

| Elemento | Decisión | Motivo |
|---|---|---|
| `ck_variant_provider_link` | **DROP + ADD** sin acoplar a `price_mode` | El precio ya no vive en `price_mode`; exige solo el vínculo `provider_variant_id` |
| `ck_variant_commission_needs_cost` | **DROP** | Acoplado a `price_mode='commission'`; el costo lo exige el resolver de Catálogo para slots derivados, no este CHECK |
| `price_mode` | **LEGADO** (sin DROP) | Columna NOT NULL con CHECK; las variantes de proveedor usan `'commission'` como valor marcador inerte |
| `commission_pct` | **LEGADO** | Sin efecto en el resolver; `NULL` en nuevas variantes |
| `list_price` | **LEGADO** (sigue NOT NULL) | Catálogo `0003` lo backfillea; nuevas variantes de proveedor usan `0` como relleno inerte; **nunca** se muestra ni se usa para cobrar |
| Precio de venta | **Derivado** por Catálogo | `cost_amount`+`cost_currency='USD'` desde el espejo; monto calculado al leer/comprar, **nunca** almacenado |

> Consecuencia explícita: `price_mode`/`commission_pct`/`list_price` quedan como **legado**. Ningún flujo de Vemper los lee para decidir precio.

### 2.2 DDL propuesto (`-- migrate:up`)

```sql
-- migrate:up
BEGIN;

-- 1) Vínculo variante↔proveedor sin acoplar al modelo de precio.
ALTER TABLE product_variants DROP CONSTRAINT IF EXISTS ck_variant_provider_link;
ALTER TABLE product_variants ADD CONSTRAINT ck_variant_provider_link CHECK (
  (fulfillment_type IN ('provider_code', 'provider_topup')
     AND provider_variant_id IS NOT NULL)
  OR
  (fulfillment_type IN ('own_stock', 'manual_chat')
     AND provider_variant_id IS NULL)
);

-- 2) CHECK legado de comisión: fuera del camino de precio.
ALTER TABLE product_variants DROP CONSTRAINT IF EXISTS ck_variant_commission_needs_cost;

-- 3) Imagen propia: solo el public_id de Cloudinary; hash para no re-subir iguales.
ALTER TABLE provider_variants ADD COLUMN IF NOT EXISTS image_public_id text;
ALTER TABLE provider_variants ADD COLUMN IF NOT EXISTS image_hash text;

-- 4) Cuenta POR PROVEEDOR: saldo, umbral, tasa crédito→USD, capacidades.
--    Reemplaza el uso de store_settings.provider_low_balance_usd (que queda legado).
CREATE TABLE IF NOT EXISTS provider_accounts (
  provider                  text PRIMARY KEY
                            CHECK (provider ~ '^[a-z][a-z0-9_]{1,31}$'),
  display_name              text NOT NULL,
  enabled                   boolean NOT NULL DEFAULT false,
  cost_currency             text NOT NULL DEFAULT 'USD'
                            CHECK (cost_currency IN ('USD', 'CREDITS')),
  credits_usd_rate          numeric(14,6)
                            CHECK (credits_usd_rate IS NULL OR credits_usd_rate > 0),
  balance_amount            numeric(14,4),
  low_balance_threshold     numeric(14,4),
  balance_checked_at        timestamptz,
  low_balance_alerted_at    timestamptz,
  sync_interval_minutes     integer NOT NULL DEFAULT 15
                            CHECK (sync_interval_minutes > 0),
  stale_after_intervals     integer NOT NULL DEFAULT 3
                            CHECK (stale_after_intervals > 0),
  has_webhooks              boolean NOT NULL DEFAULT false,
  idempotency_window_seconds integer
                            CHECK (idempotency_window_seconds IS NULL
                                   OR idempotency_window_seconds > 0),
  -- Resiliencia (enmienda AC-RES, 2026-12-10): ritmo, concurrencia y circuit breaker por proveedor.
  max_concurrent_orders     integer NOT NULL DEFAULT 5
                            CHECK (max_concurrent_orders > 0),
  min_interval_ms           integer NOT NULL DEFAULT 0
                            CHECK (min_interval_ms >= 0),
  circuit_state             text NOT NULL DEFAULT 'closed'
                            CHECK (circuit_state IN ('closed', 'open', 'half_open')),
  circuit_threshold         integer NOT NULL DEFAULT 5
                            CHECK (circuit_threshold > 0),
  consecutive_failures      integer NOT NULL DEFAULT 0,
  circuit_opened_at         timestamptz,
  max_order_age_hours       integer NOT NULL DEFAULT 24
                            CHECK (max_order_age_hours > 0),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_provider_accounts_rate
    CHECK (cost_currency <> 'CREDITS' OR credits_usd_rate IS NOT NULL)
);

-- 5) Origen del costo en créditos (auditoría); el costo canónico sigue en USD.
ALTER TABLE provider_variants
  ADD COLUMN IF NOT EXISTS cost_source_amount numeric(14,4),
  ADD COLUMN IF NOT EXISTS cost_source_currency character(3);

-- 6) Ningún proveedor literal: fuera los DEFAULT 'vemper'.
ALTER TABLE provider_orders      ALTER COLUMN provider DROP DEFAULT;
ALTER TABLE provider_requests    ALTER COLUMN provider DROP DEFAULT;
ALTER TABLE provider_sync_runs   ALTER COLUMN provider DROP DEFAULT;
ALTER TABLE provider_variants    ALTER COLUMN provider DROP DEFAULT;

-- 7) Disponibilidad: FAIL-CLOSED POR PROVEEDOR, sin literales de proveedor.
--    Se oculta si el proveedor no tiene cuenta, está deshabilitado, saldo/umbral
--    NULL, saldo bajo, o su último sync 'ok' es más viejo que
--    sync_interval_minutes × stale_after_intervals (default 15 × 3 = 45 min).
CREATE OR REPLACE VIEW v_variant_availability AS
SELECT v.id AS variant_id,
       v.product_id,
       (v.is_enabled
        AND v.deleted_at IS NULL
        AND p.deleted_at IS NULL
        AND p.status = 'active'
        AND CASE v.fulfillment_type
              WHEN 'own_stock' THEN EXISTS (
                SELECT 1 FROM stock_units su
                WHERE su.variant_id = v.id AND su.status = 'available')
              WHEN 'manual_chat' THEN true
              WHEN 'provider_code' THEN
                COALESCE(
                  pv.is_active
                  AND pv.missing_since IS NULL
                  AND (pv.stock IS NULL OR pv.stock > 0)
                  AND pa.enabled
                  AND pa.balance_amount IS NOT NULL
                  AND pa.low_balance_threshold IS NOT NULL
                  AND pa.balance_amount >= pa.low_balance_threshold
                  AND EXISTS (
                    SELECT 1 FROM provider_sync_runs r
                    WHERE r.provider = pv.provider
                      AND r.status = 'ok'
                      AND r.finished_at >= now() - make_interval(
                            mins => pa.sync_interval_minutes * pa.stale_after_intervals)),
                  false)
              WHEN 'provider_topup' THEN
                COALESCE(
                  pv.is_active
                  AND pv.missing_since IS NULL
                  AND (pv.stock IS NULL OR pv.stock > 0)
                  AND pa.enabled
                  AND pa.balance_amount IS NOT NULL
                  AND pa.low_balance_threshold IS NOT NULL
                  AND pa.balance_amount >= pa.low_balance_threshold
                  AND EXISTS (
                    SELECT 1 FROM provider_sync_runs r
                    WHERE r.provider = pv.provider
                      AND r.status = 'ok'
                      AND r.finished_at >= now() - make_interval(
                            mins => pa.sync_interval_minutes * pa.stale_after_intervals)),
                  false)
              ELSE false  -- antes: ELSE trataba cualquier tipo desconocido como proveedor
            END) AS is_available
FROM product_variants v
JOIN products p ON p.id = v.product_id
LEFT JOIN provider_variants pv ON pv.id = v.provider_variant_id
LEFT JOIN provider_accounts pa ON pa.provider = pv.provider;

-- 6) Retención de provider_requests (90 días) por lotes, acotada al rol app.
CREATE OR REPLACE FUNCTION purge_provider_requests(max_rows integer DEFAULT 5000)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_count integer;
BEGIN
  WITH victims AS (
    SELECT id FROM provider_requests
    WHERE created_at < now() - interval '90 days'
    ORDER BY created_at
    LIMIT max_rows
  )
  DELETE FROM provider_requests pr
  USING victims v
  WHERE pr.id = v.id;
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;
REVOKE ALL ON FUNCTION purge_provider_requests(integer) FROM PUBLIC;

-- 7) Grants al rol app (idempotente; sin DELETE salvo provider_requests).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE provider_variants   TO playnex_app_prod;
    GRANT SELECT, INSERT, UPDATE ON TABLE provider_sync_runs  TO playnex_app_prod;
    GRANT SELECT, INSERT, UPDATE ON TABLE provider_orders     TO playnex_app_prod;
    GRANT SELECT, INSERT, DELETE ON TABLE provider_requests   TO playnex_app_prod;
    GRANT SELECT, INSERT, UPDATE ON TABLE webhook_events      TO playnex_app_prod;
    GRANT SELECT, INSERT, UPDATE ON TABLE deliveries          TO playnex_app_prod;
    GRANT EXECUTE ON FUNCTION purge_provider_requests(integer) TO playnex_app_prod;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE provider_variants   TO playnex_app_qa;
    GRANT SELECT, INSERT, UPDATE ON TABLE provider_sync_runs  TO playnex_app_qa;
    GRANT SELECT, INSERT, UPDATE ON TABLE provider_orders     TO playnex_app_qa;
    GRANT SELECT, INSERT, DELETE ON TABLE provider_requests   TO playnex_app_qa;
    GRANT SELECT, INSERT, UPDATE ON TABLE webhook_events      TO playnex_app_qa;
    GRANT SELECT, INSERT, UPDATE ON TABLE deliveries          TO playnex_app_qa;
    GRANT EXECUTE ON FUNCTION purge_provider_requests(integer) TO playnex_app_qa;
  END IF;
END $$;

COMMIT;
```

```sql
-- migrate:down
BEGIN;

-- Restaurar vista original (sin la condición de saldo).
CREATE OR REPLACE VIEW v_variant_availability AS
SELECT v.id AS variant_id,
       v.product_id,
       (v.is_enabled
        AND v.deleted_at IS NULL
        AND p.deleted_at IS NULL
        AND p.status = 'active'
        AND CASE v.fulfillment_type
              WHEN 'own_stock' THEN EXISTS (
                SELECT 1 FROM stock_units su
                WHERE su.variant_id = v.id AND su.status = 'available')
              WHEN 'manual_chat' THEN true
              ELSE COALESCE(pv.is_active AND pv.missing_since IS NULL
                            AND (pv.stock IS NULL OR pv.stock > 0), false)
            END) AS is_available
FROM product_variants v
JOIN products p ON p.id = v.product_id
LEFT JOIN provider_variants pv ON pv.id = v.provider_variant_id;

DROP FUNCTION IF EXISTS purge_provider_requests(integer);

-- Restaurar los DEFAULT 'vemper' (para que el `down` deje el esquema como estaba).
ALTER TABLE provider_orders      ALTER COLUMN provider SET DEFAULT 'vemper';
ALTER TABLE provider_requests    ALTER COLUMN provider SET DEFAULT 'vemper';
ALTER TABLE provider_sync_runs   ALTER COLUMN provider SET DEFAULT 'vemper';
ALTER TABLE provider_variants    ALTER COLUMN provider SET DEFAULT 'vemper';

ALTER TABLE provider_variants
  DROP COLUMN IF EXISTS cost_source_currency,
  DROP COLUMN IF EXISTS cost_source_amount;

DROP TABLE IF EXISTS provider_accounts;

-- store_settings.provider_low_balance_usd NO se toca: nunca se agregó en 0008.
ALTER TABLE provider_variants
  DROP COLUMN IF EXISTS image_hash,
  DROP COLUMN IF EXISTS image_public_id;

-- NOT VALID: no rompe filas existentes; se aplica a partir de acá.
ALTER TABLE product_variants ADD CONSTRAINT ck_variant_commission_needs_cost
  CHECK (price_mode <> 'commission' OR cost_amount IS NOT NULL) NOT VALID;
ALTER TABLE product_variants DROP CONSTRAINT IF EXISTS ck_variant_provider_link;
ALTER TABLE product_variants ADD CONSTRAINT ck_variant_provider_link CHECK (
  (fulfillment_type IN ('provider_code', 'provider_topup')
     AND provider_variant_id IS NOT NULL AND price_mode = 'commission')
  OR
  (fulfillment_type IN ('own_stock', 'manual_chat')
     AND provider_variant_id IS NULL AND price_mode = 'fixed')) NOT VALID;

COMMIT;
```

> `DROP CONSTRAINT` no borra datos; `down` no es destructivo y usa `NOT VALID` para no fallar con variantes de proveedor ya creadas. El `up` es idempotente (`IF EXISTS/IF NOT EXISTS`).

---

## 3. Precio derivado — contrato con Catálogo

Vemper **no** calcula precio de venta. Su única responsabilidad es alimentar el costo:

1. El sync escribe `provider_variants.cost` (USD) desde el proveedor.
2. Para cada variante vinculada (`product_variants.provider_variant_id = provider_variants.id`), el sync actualiza `product_variants.cost_amount = provider_variants.cost` y `cost_currency = 'USD'` en la **misma TX** del upsert del espejo.
3. El admin, al vincular, elige modo **derivado** y margen por slot (`price_{client,reseller}_{bob,usd}_margin_pct`). El monto **no** se persiste.
4. El resolver de Catálogo (`0003`) convierte costo USD→BOB con el último `exchange_rates`, aplica margen y `round_up_to_step`, y valida `amount >= costo`. Sin tasa → `FX_RATE_MISSING`.
5. Valores legados escritos al vincular: `price_mode='commission'` (marcador válido e inerte), `commission_pct=NULL`, `list_price=0`. No se leen.

**RECONCILIAR (Catálogo):** la allowlist admin de `0003` rechaza `provider_*` y `price_mode='commission'`. El linking de Vemper es una superficie **distinta** (`admin/proveedores`) y escribe esos campos por el camino de Vemper. Antes del apply, Catálogo debe confirmar que (a) no rompe su allowlist y (b) consume `v_variant_availability` con la condición de saldo.

---

## 4. Cliente HTTP Vemper

### 4.1 Config (env)

| Variable | Uso |
|---|---|
| `VEMPER_API_BASE_URL` | Base `.../api/v2` |
| `VEMPER_API_KEY` | Llave **por tienda** (una activa por usuario de Vemper) |
| `VEMPER_WEBHOOK_SECRET` | Verificación de firma |
| `VEMPER_HTTP_TIMEOUT_MS` | Timeout total (default 10s) |
| `VEMPER_HTTP_CONNECT_TIMEOUT_MS` | Timeout de conexión (default 5s) |

Formato exacto del header de auth y de la firma: **NO VERIFICADO (NV-5, NV-6)**. Se centraliza en el adapter para cambiarlo en un solo punto.

### 4.2 Contrato del puerto

```ts
export type VemperCall =
  | { ok: true; status: number; body: unknown }
  | { ok: false; kind: 'business' }                    // 400 uniforme
  | { ok: false; kind: 'rate_limited'; retryAfterMs: number | null }
  | { ok: false; kind: 'transient'; status: number }   // 5xx
  | { ok: false; kind: 'timeout' }
  | { ok: false; kind: 'config' };                     // 401/403/falta env

export interface VemperClient {
  listProducts(): Promise<VemperCall>;
  getBalance(): Promise<VemperCall>;
  createOrder(input: CreateOrderInput): Promise<VemperCall>;
  getOrder(orderId: string): Promise<VemperCall>;
}
```

### 4.3 Reglas

- **INV-1:** el adapter se invoca **fuera** de toda TX. Persistir el resultado es una TX corta posterior.
- Reintento **solo** en `rate_limited`, `transient`, `timeout`. `business` **no** se reintenta. `config` no se reintenta y dispara alerta.
- Reintentos de create usan **la misma** `idempotency_key`; nunca uno nuevo.
- Backoff: 250 ms → 1 s → 4 s con jitter ±20 %; máximo 3 reintentos por llamada (el reintento de negocio vive en el job).
- `provider_requests` registra `method`, `endpoint`, `status_code`, `duration_ms`, `correlation_id`, `error` **redactado** (sin key, sin headers, sin body con datos personales). Una fila por intento.
- El body de error del proveedor nunca se propaga al cliente ni se guarda en `order_items.failure_reason`.

---

## 5. Sync de catálogo + saldo

### 5.1 Disparo y single-flight

- Endpoint `POST/GET /api/internal/jobs/vemper-sync`, `Authorization: Bearer <CRON_SECRET>` comparado con `timingSafeEqual`; si el secreto no está configurado → 404/503.
- `SELECT pg_try_advisory_lock(hashtext('vemper:sync'))`. Si `false` → responder 200 `{ data: { skipped: 'in_progress' } }` sin trabajo. Liberar en `finally` con `pg_advisory_unlock`.
- Frecuencia objetivo 10–15 min (cron Dokploy = diferido #1). Si se solapan, gana la que tomó el lock.

### 5.2 Flujo

1. Adquirir lock; abrir `provider_sync_runs` (`status='running'`).
2. `GET /balance` y `GET /products` (externo, sin TX).
3. Para cada producto/imagen nueva o con hash cambiado: descargar (allowlist HTTPS, imagen, ≤5 MB) y subir a Cloudinary; recolectar `public_id` + hash. **(externo, sin TX)**
4. TX corta:
   - Upsert por `(provider, external_price_id)`; actualizar `cost`, `stock`, `is_active`, `currency`, `additional_fields`, `raw`, `last_seen_at`, `missing_since=NULL`, y `image_public_id`/`image_hash` si cambió.
   - Marcar `missing_since = now()` a los que ya no aparecen (sin borrar).
   - Actualizar `product_variants.cost_amount`/`cost_currency` de las vinculadas.
   - `provider_sync_runs`: `items_seen`, `items_changed`, `balance`, `status='ok'`, `finished_at`.
   - Evaluar transición de saldo (ver 5.3).
5. Fuera de la corrida (o una vez al día): `purge_provider_requests(5000)`.

**INV-8:** ningún paso toca `product_variants.is_enabled` ni `products.status`.

### 5.3 Saldo bajo y alerta (dedup, **por proveedor**)

- Se leen `provider_accounts.balance_amount` / `low_balance_threshold` **de ese proveedor** (`cost_currency` puede ser `USD` o `CREDITS`: la comparación es en la misma unidad, nunca mezclada).
- `low = balance IS NOT NULL AND threshold IS NOT NULL AND balance < threshold`.
- Actualizar `provider_accounts.balance_amount = balance` y `balance_checked_at = now()` siempre.
- Si `low` y `low_balance_alerted_at IS NULL` → emitir **una** alerta admin y setear `low_balance_alerted_at = now()`.
- Si deja de estar bajo → `low_balance_alerted_at = NULL` (permite la próxima alerta futura).
- `balance NULL`, umbral NULL, `enabled=false`, o último sync `status='ok'` de **ese** proveedor más viejo que `sync_interval_minutes × stale_after_intervals` → **ocultar** (fail-closed). La vista `v_variant_availability` es la fuente de verdad; no existe rama "fail-open".
- La alerta de saldo cubre sólo el caso "bajo"; NULL/stale se reflejan en el estado de la corrida y en la vista, sin inventar una alerta distinta.

### 5.5 Proveedor en créditos (ZonaMovie)

- `GET /plans` devuelve el precio en **créditos**; `GET /credits` (o `GET /me`) el saldo. El espejo guarda **USD**:
  `provider_variants.cost = round_half_up(creditos × provider_accounts.credits_usd_rate, 4)`
  y conserva el origen en `cost_source_amount` (créditos) / `cost_source_currency = 'CREDITS'`.
- `credits_usd_rate` obligatoria cuando `cost_currency='CREDITS'` (CHECK `ck_provider_accounts_rate`). Sin tasa → la variante **no** se publica y la corrida registra el motivo, no un costo inventado.
- Cambiar la tasa **no** reescribe filas ya calculadas: impacta el próximo sync (el precio se deriva, no se persiste).
- `is_trial: true` de `GET /plans` se refleja en el espejo para poder excluir los planes de prueba de la vista pública.

### 5.4 Presupuesto

| Job | Ítems | Queries | Tiempo |
|---|---|---|---|
| `vemper-sync` | ≤ 500 variantes por corrida | ≤ 20 | ≤ 30 s |
| `vemper-tick` | ≤ 50 órdenes | ≤ 20 | ≤ 30 s |

Upserts por lote (`unnest`), no loop de queries.

---

## 6. Linking admin de variantes

### 6.1 Superficie

Server Action o Route Handler admin (`src/app/(admin)/admin/proveedores/**`), `role === 'admin'`.

| Control | Regla |
|---|---|
| Authz | `getSession()` → `UNAUTHENTICATED`/`FORBIDDEN` |
| Rate limit | `checkRateLimit({ key: 'admin:vemper-link:<userId>', limit, windowMs })` |
| Allowlist de entrada | `productVariantId`, `providerVariantId`, `fulfillmentType` (`provider_code`/`provider_topup`), `inputSchema` (validado), `marginPct` por slot, `isEnabled` |
| Rechazos | `fulfillmentType` own_stock/manual_chat; campos extra; montos enviados por el cliente; `provider_*` con `provider_variant_id` nulo |
| Auditoría | `audit_log` action `variant.provider_link`, `actor_user_id`, `before/after` sin secretos |

### 6.2 Efecto en BD (una TX)

1. Validar que `provider_variants` existe y `is_active`, sin `missing_since`.
2. `UPDATE product_variants` con `fulfillment_type`, `provider_variant_id`, `input_schema`, slots derivados (`*_mode='derived'`, `*_margin_pct`), `cost_amount`/`cost_currency` desde el espejo, `price_mode='commission'` (legado), `list_price=0`, `is_enabled=false` salvo que el admin lo encienda explícitamente.
3. `audit_log`.
4. Invalidar caché de precio (`revalidateTag('catalog:price*')`) **post-commit**, si Catálogo ya la usa.

**El monto nunca se escribe.** Ver §3.

### 6.3 Field mapping (`input_schema`)

- `input_schema` declara las keys que el checkout debe capturar. Cada producto de recarga pide un campo distinto, y ese campo debe coincidir con la key declarada.
- **NV-4:** el campo exacto por producto no está verificado. La unidad U4 no arranca hasta verificarlo; el mapeo vive en datos/config, no hardcodeado en el dominio.

---

## 7. `ProviderFulfillmentPort` — contrato canónico (**enmendado**; dueño `specs/entrega-chat`)

> `specs/entrega-chat` es la fase **dueña** del contrato. Esta fase lo **implementa**, no crea un segundo puerto. Las tres enmiendas (A-1, A-2, A-3) se aprueban y aplican **en el spec dueño**; acá se describe cómo las consume el adapter.

**Contrato vigente hoy** (`src/features/entrega/ports/provider-fulfillment-port.ts`):

```ts
export type ProviderFulfillmentRequest = {
  orderItemId: string; orderId: string;
  providerVariantId: string; externalPriceId: string;
  quantity: number; inputData: Record<string, unknown>;
  idempotencyKey: string;      // "<order_item_id>-<attempt_no>"
  correlationId: string;
};
export type ProviderFulfillmentResult =
  | { kind: 'delivered'; content: unknown; externalOrderId: string | null; costTotalUsd: string | null }
  | { kind: 'pending'; externalOrderId: string | null }
  | { kind: 'failed'; code: string; retryable: boolean };
export interface ProviderFulfillmentPort {
  isAvailable(): boolean;
  fulfill(req: ProviderFulfillmentRequest): Promise<ProviderFulfillmentResult>;
}
```

**Contrato propuesto (enmienda, ver `specs/entrega-chat` §2.1):**

```ts
export type ProviderFulfillmentRequest = {
  orderItemId: string; orderId: string;
  provider: string;                       // A-1: 'vemper' | 'zonamovie' | ...
  providerVariantId: string; externalPriceId: string;
  quantity: number; inputData: Record<string, unknown>;
  idempotencyKey: string;                 // lógica: "<order_item_id>-<attempt_no>"
  attemptNo: number;                      // A-3
  previousAttemptAt: string | null;       // A-3: ISO del último intento HTTP
  externalRef: string;                    // A-3: "playnex:<order_item_id>"
  correlationId: string;
};
export interface ProviderFulfillmentPort {
  isAvailable(provider: string): boolean; // A-1
  fulfill(req: ProviderFulfillmentRequest): Promise<ProviderFulfillmentResult>;
  reconcile?(req: ProviderFulfillmentRequest): Promise<ProviderFulfillmentResult>; // A-3
}
```

- **A-1**: sin `provider` el puerto no puede elegir adapter entre dos proveedores; `isAvailable()` global deja de tener sentido.
- **A-2**: el intent lo inserta Entrega con `provider` resuelto desde `provider_variants.provider` (hoy `insertProviderIntent` escribe `'vemper'` a mano).
- **A-3**: `reconcile` es **opcional** en el contrato y **obligatorio** para proveedores con `idempotency_window_seconds` no NULL o `has_webhooks=false`.
- `content` es el dato entregable (código de Vemper, credenciales de ZonaMovie). El adapter **no** lo cifra ni lo persiste: lo devuelve y **Entrega** cifra y escribe `deliveries.content_enc` en `completeProviderDelivery(...)`.
- **Timeouts:** `fulfill()` con timeout propio; al vencer ⇒ `provider_orders.status='unknown'` + `next_retry_at`, reintento con la **misma** clave lógica. Un timeout **nunca** es `failed` definitivo.
- La llamada HTTP vive en `adapters/http-<provider>-client.ts`, **fuera** de toda TX.

### 7.1 Reconciliación con ventana corta (A-3)

Caso ZonaMovie: `Idempotency-Key` válido **10 minutos**, **sin webhooks**. Reintentar después de la ventana con la misma cabecera crearía una **segunda línea**.

```
fulfill(req):
  0. preflight: provider_accounts.enabled AND saldo conocido y suficiente
     (ZonaMovie además exige el permiso "Ver credenciales" visto en GET /me)
  1. si provider_accounts.idempotency_window_seconds IS NULL → crear directo (comportamiento actual)
  2. si previousAttemptAt IS NULL                      → crear directo (primer intento)
  3. si now - previousAttemptAt < ventana              → reintentar con Idempotency-Key NUEVA
                                                          (la anterior ya no sirve; el proveedor deduplica)
  4. si now - previousAttemptAt >= ventana             → RECONCILIAR PRIMERO:
       GET /lines?per_page=200&page=N  (paginado, tope de páginas, backoff)
         · comparar notes == "playnex:<order_item_id>" del lado nuestro
         · existe → GET /lines/{id}?credentials=false, adoptar estado + external id, NO crear
         · no existe → crear con Idempotency-Key nueva y notes = externalRef
       · ambigüedad/429/error de lectura → `unknown`, reintentar la reconciliación;
         JAMÁS crear a ciegas.
```

- **`GET /lines` no filtra por `notes`**: la API expone `status`, `expiring_days`, `username`, `owner_id`, `page`, `per_page`. La correlación es un scan paginado del lado nuestro con tope explícito (cada página cuenta al rate limit).
- **`GET /lines/{id}?credentials=false`** para estado: sin permiso de credenciales y sin consumir el tope horario de contraseñas. La lectura con credenciales (`GET /lines/{id}`) se hace **una vez**, al entregar.
- El campo `notes` es la **clave de correlación** hacia el proveedor; se escribe al crear.
- `reconcile` **nunca crea**: sólo lee y adopta. Es la garantía de INV-15.
- Con reloj congelado se prueban los cuatro bordes de la ventana (AC-V39…AC-V41).


---

## 8. Ciclo de orden y anti-doble-compra

### 8.1 Estado y transiciones

```
pending (intent de Entrega) ──fulfill──► processing ──getOrder/webhook──► completed
   │                                          │
   │                                          ├──► failed   (400 / definitivo / máx reintentos)
   │                                          └──► unknown  (timeout / 5xx / respuesta ambigua)
   └──saldo bajo──► pending (next_retry_at)
```

- Un solo registro vivo por `order_item_id` (`uq_provider_orders_one_live` incluye `completed`): la BD impide una segunda orden viva.
- `unknown` **no** es `failed`: no habilita `attempt_no+1`.

### 8.2 Ejecutar el intent (`create-provider-order` / `fulfill-provider-order`)

**Dueño del intent:** Entrega (`0007`) inserta `provider_orders(status='pending', idempotency_key='<order_item_id>-<attempt_no>')` en su TX-Release. Vemper **no** crea el intent; lo ejecuta.

1. Leer el intent `provider_orders` del `order_item_id` con `status='pending'`.
2. Si existe otro en `processing|completed|unknown` → **no llamar**; devolver `pending`. Si el intent ya está `completed`, no se toca. `completed` no se reintenta.
3. `attempt_no` e `idempotency_key` **vienen del intent** (los fija Entrega); Vemper no los recalcula. Una segunda ejecución del mismo intent nunca crea otra orden (`UNIQUE(provider, idempotency_key)`).
4. Comprobar saldo conocido **del proveedor del intent** (`provider_accounts.balance_amount` vs `low_balance_threshold`). Si está bajo o desconocido → no llamar, dejar `pending` + `next_retry_at`, alerta admin (`PROVIDER_BALANCE_LOW`).
5. Llamada HTTP **fuera de TX**.
6. TX corta: `UPDATE provider_orders` (`status` según outcome, `request_payload`, `response_payload`, `correlation_id`, `cost_total_usd`, `next_retry_at`). Si el intent no existe (carrera/expiración), no se inventa: se sale y se alerta.
7. `delivered` → invoca `completeProviderDelivery(...)` de Entrega: ella escribe `deliveries` cifrada + `order_item.fulfillment_status='delivered'` + transición de `orders` + recálculo del pedido.
8. `failed` (400) → `provider_orders.status='failed'`, `order_items.fulfillment_status='failed'`, `failure_reason` interno (sin texto del proveedor), alerta, resolución por chat.
9. `pending`/timeout → `processing`/`unknown` + `next_retry_at`; reintento con la **misma** key.

### 8.3 Reintentos automáticos

- `retry-pending-orders` procesa `provider_orders` con `next_retry_at <= now()` en estados `pending|processing|unknown` y ítems `failed` con saldo ya recuperado.
- Backoff: 1 m, 2 m, 5 m, 10 m, 30 m, 60 m, 120 m (tope), jitter ±20 %.
- Estado desconocido > 24 h → alerta `PROVIDER_UNKNOWN_STATE`, se deja de sondear automáticamente y queda en cola admin. **No** se crea orden nueva.
- **Sin botón de reintento manual** (hecho cerrado).
- **Resiliencia (enmienda AC-RES, `spec.md` §3.9):** el backoff queda **persistido en `next_attempt_at`** y los fallos transitorios **no** consumen `attempt_no`; **interruptor por proveedor** (`provider_accounts.circuit_state`): abre tras `circuit_threshold` fallos consecutivos, el tick pausa sin llamar ni consumir intentos, sondea en `half_open` con **1** petición barata (`GET /balance` en Vemper, `GET /credits` en ZonaMovie) y cierra al recuperar; **tope de concurrencia y ritmo** (`max_concurrent_orders`, `min_interval_ms`) respetado por el tick al drenar la cola; **edad máxima** `max_order_age_hours` (24 h default) → `requires_action` + alerta dedup + **camino de reembolso** por el caso de uso de Pagos (nunca se pierde un pago); **ejecución inmediata tras el pago** con el tick de respaldo.

### 8.4 Resiliencia (enmienda nueva — AC-RES de `spec.md` §3.9/§4)

Base: 100 pedidos en ráfaga y proveedor caído horas, sin perder ni duplicar. Cola **en Postgres** (sin Redis/BullMQ/Python) sobre `provider_orders` + `jobs`; lotes `FOR UPDATE SKIP LOCKED` (§9.2).

| Pieza | Diseño |
|---|---|
| **Ritmo y concurrencia por proveedor** | `provider_accounts.max_concurrent_orders` (default 5) y `provider_accounts.min_interval_ms` (default 0; absorbe el throttle `ZONAMOVIE_MIN_INTERVAL_MS` como dato, no como env). El worker de tick reclama lote ≤ 50 con `SKIP LOCKED`, y por proveedor respeta: llamadas en vuelo ≤ `max_concurrent_orders` y separación ≥ `min_interval_ms` entre llamadas. |
| **Backoff persistido** | Exponencial 1m × 2^n (tope 120 m) + jitter ±20 % con reloj inyectable; **se escribe en `next_attempt_at` en la TX corta** tras cada fallo transitorio — un reinicio del proceso no reinicia la cola. Un transitorio no consume `attempt_no` (INV-5). |
| **Circuit breaker por proveedor** | Columnas `circuit_state ('closed'|'open'|'half_open')`, `consecutive_failures`, `circuit_opened_at`, `circuit_threshold` (default 5). Abre tras N fallos **consecutivos** transitorios; `open` ⇒ el tick no llama y los intents quedan pausados; `half_open` ⇒ **una sola** petición de sondeo (`GET /balance` en Vemper / `GET /credits` en ZonaMovie, ambas baratas y ya en el adapter); éxito ⇒ `closed` + reset del contador; fallo ⇒ vuelve a `open` y reprograma el sondeo. Transición en TX corta con guard (`WHERE circuit_state = 'open'`) para no duplicar sondeos. |
| **Edad máxima** | `provider_accounts.max_order_age_hours` (default 24). El tick marca intents `pending|processing|unknown` con `created_at < now() - interval` como `requires_action` + alerta dedup; la cola admin ofrece **solicitar reembolso** vía el caso de uso de Pagos (`PaymentRefundPort` / `approveRefundRequest` ya en `main`); el pedido pagado queda retenido y auditable, nunca borrado ni reintentado solo. |
| **Saldo insuficiente** | No es fallo del breaker: la vista fail-closed (§5.3) evita la venta; los pedidos ya pagados quedan `pending` con `next_retry_at` + alerta `PROVIDER_BALANCE_LOW` y drenan al recargar, respetando el ritmo. |
| **Disparo** | El release de Entrega ejecuta el primer `fulfill` **de inmediato** (§8.2); el tick con `SKIP LOCKED` es el respaldo para ráfagas/caídas/reinicios. |

**Prueba obligatoria** (integración, BD real): escenario A — 100 pedidos pagados, proveedor simulado caído (timeout/5xx sostenido) y luego recuperado ⇒ cero pérdidas, cero duplicados, drenaje respetando ritmo y backoff; escenario B — variante con saldo agotado ⇒ ítem retenido, sin llamada, drena al recargar. Detalle de ACs en `spec.md` §4 (AC-RES-1..AC-RES-10).

---

## 9. Webhook + sondeo

> **Solo para proveedores con `provider_accounts.has_webhooks = true`** (Vemper). ZonaMovie **no** tiene webhooks: su estado se resuelve **sólo** por sondeo/reconciliación (§9.4).

### 9.1 Ruta `POST /api/webhooks/<provider>`

1. Leer **body crudo** (`request.text()`; no JSON antes de verificar).
2. Verificar firma `timingSafeEqual` (longitudes distintas → `false` sin comparación parcial). Header/algoritmo: **NV-6**.
3. Inválida → **401** `PROVIDER_SIGNATURE_INVALID` (RFC 9457), log de seguridad (IP, timestamp), **sin** insert.
4. Válida → derivar `event_id = '<order_id>:<status>'` (**NV-7** para el shape) e `INSERT ... ON CONFLICT DO NOTHING` en `webhook_events` (`source='vemper'`, `raw_body`, `payload`, `provider_order_id` si se resuelve).
5. Responder **200** rápido; el procesamiento es asíncrono.
6. `handle-webhook`/`reconcile`: **siempre** `GET /orders/:id` antes de decidir; nunca confiar en el body. Actualiza `webhook_events.processed_at`/`processing_error`.

### 9.2 Sondeo

- `vemper-tick` selecciona `provider_orders` `processing|unknown` con `next_retry_at <= now()` `FOR UPDATE SKIP LOCKED` (lote ≤ 50).
- `GET /orders/:id` por orden; clasifica: `completed` → entrega; `failed` → fallo de negocio/alerta; ambiguo → `unknown` + backoff.
- Respetar `429` del proveedor (NV-3): backoff mayor + jitter; no martillar.

### 9.3 Entrega

- `completed` → Vemper invoca `completeProviderDelivery(...)` de Entrega, que en **una sola TX** escribe `deliveries` (`source='provider'`, `content_enc` cifrado, `delivered_at`), deja `order_items.fulfillment_status='delivered'` y hace la transición de `orders` (`fulfilling → completed`). `uq_deliveries_one_delivered` impide doble entrega.
- Vemper **no** escribe `deliveries` ni `orders`: entrega el ítem y delega la persistencia cifrada + transición al caso de uso de Entrega.

### 9.4 Proveedor sin webhooks (ZonaMovie)

- No hay evento entrante: la única fuente de verdad es la lectura (`GET /lines`).
- `provider-<provider>-tick` selecciona intents `pending|processing|unknown` con `next_retry_at <= now()` `FOR UPDATE SKIP LOCKED` y, **antes** de crear, aplica la reconciliación de §7.1.
- Estado: `GET /lines/{id}?credentials=false` (barato, sin permiso, sin tope horario). Entrega: `GET /lines/{id}` **una vez**, con permiso y consumiendo tope — sólo cuando la línea está activa y hay que entregar credenciales.
- `unknown` no se abandona a las 24 h como en Vemper: se sigue sondeando con backoff tope 120 min hasta resolver o hasta que el admin decida (cola admin). Un `unknown` huérfano es peor que un sondeo de más.
- **Eventos de negocio**: al no haber webhook, `webhook_events` no se alimenta con este proveedor; el historial queda en `provider_requests` + `provider_orders`.
- **Permiso**: si `GET /me` no trae *Ver credenciales de líneas*, el proveedor no se habilita (AC-V46): el `POST /lines` respondería 403 **antes** de cobrar.

---

## 10. Errores y contrato

- Superficies nuestras: RFC 9457 (`application/problem+json`) con `code` + `correlationId`; `detail` sin internos ni proveedor.
- Los `code` de §5 de `spec.md` son el contrato; el cliente hace `switch` por `code`.
- Los errores de negocio de Vemper (400) se mapean a `FULFILLMENT_FAILED`; **nunca** se reenvía el texto del proveedor.
- `401/403` del proveedor → `FULFILLMENT_NOT_CONFIGURED` + alerta (no reintento).
- Webhook inválido → `PROVIDER_SIGNATURE_INVALID` (401) y evento de seguridad.
- Rate limit propio en superficies admin y webhook.

---

## 11. Observabilidad y retención

- `provider_requests`: una fila por intento, con `correlation_id`; `error` redactado. Retención **90 días** vía `purge_provider_requests(max_rows)` en lote (≤ 5000 por llamada), ejecutada una vez al día desde el tick o el sync.
- `provider_sync_runs`: historial de corridas con saldo y error.
- Heartbeat del cron: si `vemper-sync` deja de correr, alerta por ausencia (job observable).
- Sin PII en `provider_requests`; sin secretos en logs.

---

## 12. Seguridad situacional

| Señal | Control |
|---|---|
| Linking admin | Authz `admin` + rate limit + allowlist + `audit_log` |
| Webhook | Firma sobre body crudo, `timingSafeEqual`, 401 sin insert, log de seguridad |
| Endpoints de jobs | `Authorization: Bearer CRON_SECRET` con `timingSafeEqual`; 404 si falta |
| SSRF imágenes | Solo HTTPS, host allowlist por env, `image/*`, ≤ 5 MB |
| Cloudinary | Solo `public_id` en BD; nunca URL firmada ni secreto |
| Proveedor invisible | DTOs y errores sin nombre/ids/texto del proveedor |
| Idempotencia | `UNIQUE(provider, idempotency_key)` + `uq_provider_orders_one_live` + `UNIQUE(source, event_id)` |
| Datos destructivos | `0008` no borra datos; `down` con `NOT VALID`; purga solo `provider_requests` > 90 d |

---

## 13. Testing y mutation

| Módulo | Nivel | Mutation |
|---|---|---|
| `domain/order-lifecycle.ts` (canCreateAttempt, attempt_no) | 3 | **Sí** — idempotencia/no doble compra |
| `domain/error-classification.ts` (400 vs 5xx/429/timeout) | 3 | **Sí** |
| `domain/signature.ts` (timing-safe, longitud) | 3 | **Sí** — firma de webhook |
| `create-provider-order` (ejecuta el intent de Entrega, concurrencia, unique) | 3 | Integración + mutación del lifecycle |
| `reconcile-provider-order` (unknown, webhook duplicado, GET antes de decidir) | 3 | **Sí** — estados desconocidos |
| `domain/reconcile-window.ts` (ventana corta: dentro/fuera, línea encontrada/no) | 3 | **Sí** — doble compra |
| `provider_accounts` + `v_variant_availability` (**fail-closed por proveedor**: sin fila, `enabled=false`, balance NULL, umbral NULL, saldo < umbral, sync viejo) | 3 | Integración (la vista es SQL) |
| `sync-catalog` (single-flight **por proveedor**, nunca publica, saldo, costo en créditos) | 3 | Invariante + concurrencia |
| `v_variant_availability` **fail-closed** (balance NULL, umbral NULL, sync `ok` > `intervalo × stale` → oculto) | 3 | Integración (la vista es SQL) |
| `link-provider-variant` (allowlist, no persistir precio) | 2 | No |
| `purge_provider_requests` | 2 | No |
| **Resiliencia: ráfaga de 100** (proveedor caído → recuperado; saldo agotado → recargado; circuit breaker, edad máxima, reembolso) | 3 | **Sí** (lifecycle + circuit breaker en `order-lifecycle.ts`/domino de resiliencia) |

Harness: `playnex_proveedores_test` en `playnex-pg-test` (`127.0.0.1:5433`), migraciones `0001`+`0002`+`0003`+`0007`+`0008`, transacción + rollback, pool ≤ 5. Reloj inyectable en toda la lógica de ventana/backoff (segundo eje §Tiempo). Stryker acotado a `src/features/vemper/domain/**` + `application/create-provider-order.ts` + `application/reconcile-provider-order.ts`.

**Segundo eje obligatorio**: concurrencia (dos workers, mismo intent → 1 efecto), tiempo (ventana de idempotencia, backoff, staleness del sync), invariantes (saldo ≥ 0 por proveedor, nunca segunda línea, visibilidad fail-closed).

---

## 14. Diferidos (3)

| # | Ítem | Dueño | Disparador |
|---|---|---|---|
| 1 | Entrada de cron **única** de ops (script que llama en secuencia a pagos, antifraude, entrega, `provider-sync`, `provider-tick`, checkout; cada endpoint conserva su advisory lock **por proveedor**) | ops/deploy | Go-live |
| 2 | Reembolso automático en `fulfillment_failed` | Pagos `0005` | Primer `400` real |
| 3 | Purga de imágenes huérfanas en Cloudinary | ops/Catálogo | Primer `missing_since` con imagen |

> **Spec futura (no diferido):** `specs/proveedores-renovaciones` — renovar suscripción y convertir plan. La v1 sólo **crea** líneas y demos.

---

## 15. Checkpoint

Diseño listo para revisión DEV. Gate **sin sellar**.

**RECONCILIAR antes del apply:** Catálogo `0003` (allowlist + vista) y resolver los NV-1…NV-7. El contrato del puerto con `0007` ya está alineado (idéntico).

📚 Referencias: [spec.md, explore.md, schema.sql, 0001_baseline, specs/catalogo, specs/pagos, specs/antifraude, specs/entrega-chat (solo explore), jobs-scheduling, error-contract, mutation-testing, database/notes, security]
