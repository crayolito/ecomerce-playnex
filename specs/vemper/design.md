# Design — Vemper (proveedor de fulfillment)

> Feature: `vemper` · Fecha: 2026-12-03 · Migración **`0008_vemper.sql`** (aditiva)
> Fuentes: `specs/vemper/explore.md` + `specs/vemper/spec.md`
> **Aprobación DEV: PENDIENTE** · **Gate: sin sellar**

Lectura: .cursor/rules/constitution-codigo.mdc 2c261a0a
Lectura: .cursor/rules/constitution-fases.mdc e3160314

---

## 1. Capas y ubicación

```
app/api/webhooks/vemper/route.ts            # HTTP: firma + insert idempotente
app/api/internal/jobs/vemper-sync/route.ts  # HTTP: Bearer CRON_SECRET
app/api/internal/jobs/vemper-tick/route.ts  # HTTP: Bearer CRON_SECRET
  ↓
features/vemper/application/*               # casos de uso (orquestación)
  ↓                                          (sin next/*, sin pg directo)
features/vemper/domain/*                    # puro: lifecycle, clasificación, firma
features/vemper/ports/*                     # interfaces (cliente, fulfillment, cloudinary, alertas)
  ↓
features/vemper/data/*                      # SQL (pool de Acceso)
features/vemper/adapters/*                  # HTTP Vemper, Cloudinary
  ↓
PostgreSQL (rol app) · Vemper API v2 · Cloudinary
```

| Pieza | Path previsto | Rol |
|---|---|---|
| Cliente Vemper (interfaz) | `src/features/vemper/ports/vemper-client.ts` | Puerto |
| Cliente HTTP real | `src/features/vemper/adapters/http-vemper-client.ts` | Adapter · `server-only` |
| Puerto de fulfillment | `src/features/vemper/ports/provider-fulfillment-port.ts` | Implementa el contrato canónico de `0007` |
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

-- 4) Estado de alerta de saldo (dedup por transición) en el singleton de settings.
ALTER TABLE store_settings
  ADD COLUMN IF NOT EXISTS provider_balance_last_usd numeric(14,2),
  ADD COLUMN IF NOT EXISTS provider_low_balance_alerted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS provider_low_balance_alerted_at timestamptz;

-- 5) Disponibilidad: FAIL-CLOSED para proveedor (Q-V1 resuelta).
--    Se oculta si: balance NULL, umbral NULL, saldo bajo, o último sync 'ok'
--    más viejo que 3 intervalos del sync (3 × 15 min = 45 min).
--    Constante derivada: PROVIDER_SYNC_STALE_INTERVALS = 3; si el sync pasa a
--    10 min, el tope baja a 30 min sin cambiar la regla.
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
              ELSE (
                COALESCE(pv.is_active AND pv.missing_since IS NULL
                         AND (pv.stock IS NULL OR pv.stock > 0), false)
                AND ss.provider_low_balance_usd IS NOT NULL
                AND ss.provider_balance_last_usd IS NOT NULL
                AND ss.provider_balance_last_usd >= ss.provider_low_balance_usd
                AND EXISTS (
                  SELECT 1 FROM provider_sync_runs r
                  WHERE r.provider = 'vemper'
                    AND r.status = 'ok'
                    AND r.finished_at >= now() - interval '45 minutes')
              )
            END) AS is_available
FROM product_variants v
JOIN products p ON p.id = v.product_id
LEFT JOIN provider_variants pv ON pv.id = v.provider_variant_id
CROSS JOIN store_settings ss;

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

ALTER TABLE store_settings
  DROP COLUMN IF EXISTS provider_low_balance_alerted_at,
  DROP COLUMN IF EXISTS provider_low_balance_alerted,
  DROP COLUMN IF EXISTS provider_balance_last_usd;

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

### 5.3 Saldo bajo y alerta (dedup)

- `low = provider_low_balance_usd IS NOT NULL AND balance < provider_low_balance_usd`.
- Actualizar `provider_balance_last_usd = balance` siempre.
- Si `low` y `provider_low_balance_alerted = false` → emitir **una** alerta admin, `provider_low_balance_alerted = true`, `provider_low_balance_alerted_at = now()`.
- Si deja de estar bajo → `alerted = false` (permite la próxima alerta futura).
- `balance IS NULL`, umbral NULL o último sync `status='ok'` más viejo que 45 min (3 intervalos) → **ocultar** (fail-closed, decisión DEV). La vista `v_variant_availability` es la fuente de verdad; no existe rama "fail-open".
- La alerta de saldo (`provider_low_balance_alerted`) solo cubre el caso "bajo"; los casos NULL/stale se reflejan en el estado de la corrida (`provider_sync_runs`) y en la vista, sin inventar una alerta distinta.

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

## 7. `ProviderFulfillmentPort` — contrato canónico (IDÉNTICO a `0007`)

> `specs/entrega-chat` (`0007`) es la fase **dueña** del contrato. Vemper lo implementa tal cual; **no** se crea un segundo puerto ni se renombran firmas.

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

- `content` es el dato entregable (código o mensaje de recarga). Vemper **no** lo cifra ni lo persiste: lo devuelve y **Entrega** cifra y escribe `deliveries.content_enc` dentro de `completeProviderDelivery(...)`. La clave **no** vive en la BD.
- **Timeouts:** `fulfill()` con timeout propio; al vencer ⇒ `provider_orders.status='unknown'` + `next_retry_at` y reintento con la **misma** `idempotency_key`. Un timeout **nunca** es `failed` definitivo.
- **Reconciliación:** no es un método del puerto; Vemper la hace por sondeo (`vemper-tick`) y webhook sobre `provider_orders`.
- La llamada HTTP vive en `adapters/http-vemper-client.ts`, **fuera** de toda TX.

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
4. Comprobar saldo conocido: `provider_balance_last_usd` vs umbral. Si está bajo → no llamar, dejar `pending` + `next_retry_at`, alerta admin (`PROVIDER_BALANCE_LOW`).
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

---

## 9. Webhook + sondeo

### 9.1 Ruta `POST /api/webhooks/vemper`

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
| `sync-catalog` (single-flight, nunca publica, saldo) | 3 | Invariante + concurrencia |
| `v_variant_availability` **fail-closed** (balance NULL, umbral NULL, sync `ok` > 45 min → oculto) | 3 | Integración (la vista es SQL) |
| `link-provider-variant` (allowlist, no persistir precio) | 2 | No |
| `purge_provider_requests` | 2 | No |

Harness: `playnex_test`, migraciones `0001`+`0002`+`0003`+`0008`, transacción + rollback, pool ≤ 5. Stryker acotado a `src/features/vemper/domain/**` + `application/create-provider-order.ts` + `application/reconcile-provider-order.ts`.

---

## 14. Diferidos (3)

| # | Ítem | Dueño | Disparador |
|---|---|---|---|
| 1 | Entrada de cron **única** de ops (script que llama en secuencia a pagos, antifraude, entrega, `vemper-sync`, `vemper-tick`, checkout; cada endpoint conserva su advisory lock) | ops/deploy | Go-live |
| 2 | Reembolso automático en `fulfillment_failed` | Pagos `0005` | Primer `400` real |
| 3 | Purga de imágenes huérfanas en Cloudinary | Vemper ops/Catálogo | Primer `missing_since` con imagen |

---

## 15. Checkpoint

Diseño listo para revisión DEV. Gate **sin sellar**.

**RECONCILIAR antes del apply:** Catálogo `0003` (allowlist + vista) y resolver los NV-1…NV-7. El contrato del puerto con `0007` ya está alineado (idéntico).

📚 Referencias: [spec.md, explore.md, schema.sql, 0001_baseline, specs/catalogo, specs/pagos, specs/antifraude, specs/entrega-chat (solo explore), jobs-scheduling, error-contract, mutation-testing, database/notes, security]
