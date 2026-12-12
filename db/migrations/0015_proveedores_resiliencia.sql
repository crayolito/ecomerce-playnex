-- 0015_proveedores_resiliencia.sql — Resiliencia de la cola de fulfillment
-- (encargo del dev 2026-12-10): interruptor por proveedor (circuit breaker),
-- edad maxima configurable que pasa la orden a "requiere accion", ritmo de
-- drenaje y backoff con jitter persistido. Aditiva: no borra datos. El `down`
-- restaura el esquema sin borrar datos operativos.
--
-- Piso ya existente (0001/0008): lotes FOR UPDATE SKIP LOCKED
-- (ix_provider_orders_work), UNIQUE(provider,idempotency_key),
-- uq_provider_orders_one_live, backoff 1-120 min en next_retry_at.

-- migrate:up

-- 1) Circuit breaker + ritmo por proveedor: provider_accounts ya es el punto
--    unico de coordinacion (spec 3.1). El breaker abre tras N fallos
--    consecutivos de red (timeout/5xx/429), pausa la creacion y sondea con
--    UNA peticion barata; cierra al recuperar.
ALTER TABLE provider_accounts
  ADD COLUMN IF NOT EXISTS breaker_failure_threshold integer NOT NULL DEFAULT 5
    CHECK (breaker_failure_threshold > 0),
  ADD COLUMN IF NOT EXISTS breaker_consecutive_failures integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS breaker_opened_at timestamptz,
  ADD COLUMN IF NOT EXISTS breaker_probe_at timestamptz,
  ADD COLUMN IF NOT EXISTS breaker_probe_ok_at timestamptz,
  ADD COLUMN IF NOT EXISTS max_orders_per_minute integer
    CHECK (max_orders_per_minute IS NULL OR max_orders_per_minute > 0),
  ADD COLUMN IF NOT EXISTS max_order_age_minutes integer NOT NULL DEFAULT 1440
    CHECK (max_order_age_minutes > 0);

-- 2) Estado "requiere accion": dejo de sondearse tras superar la edad maxima
--    (o quedo retenido por saldo agotado). Tiene cola admin para resolverlo.
ALTER TABLE provider_orders DROP CONSTRAINT IF EXISTS provider_orders_status_check;
ALTER TABLE provider_orders ADD CONSTRAINT provider_orders_status_check
  CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'unknown', 'requires_action'));

-- El claim del tick NUNCA toma requires_action; el indice gana el filtro por
-- proveedor para el claim concurrente de dos proveedores a la vez.
DROP INDEX IF EXISTS ix_provider_orders_work;
CREATE INDEX ix_provider_orders_work
  ON provider_orders (provider, next_retry_at)
  WHERE status IN ('pending', 'processing', 'unknown');

-- 3) Escalabilidad (encargo 3): paginacion server-side del espejo admin con
--    el mismo orden que la pantalla (missing_since NULLS FIRST, titulo, id).
CREATE INDEX IF NOT EXISTS ix_provider_variants_admin
  ON provider_variants (provider, missing_since NULLS FIRST, external_title, external_price_id);

-- 4) Cola del webhook: el procesador consume eventos pendientes por proveedor
--    (UNIQUE(source,event_id) ya deduplica; este indice cubre el scan).
CREATE INDEX IF NOT EXISTS ix_webhook_events_source_pending
  ON webhook_events (source, received_at)
  WHERE processed_at IS NULL;

-- migrate:down

-- Sin DROP COLUMN ni reescritura de datos: el codigo anterior ignora las
-- columnas nuevas y las filas requires_action quedan como historial.
DROP INDEX IF EXISTS ix_webhook_events_source_pending;
DROP INDEX IF EXISTS ix_provider_variants_admin;

DROP INDEX IF EXISTS ix_provider_orders_work;
CREATE INDEX ix_provider_orders_work
  ON provider_orders (next_retry_at)
  WHERE status IN ('pending', 'processing', 'unknown');

ALTER TABLE provider_orders DROP CONSTRAINT IF EXISTS provider_orders_status_check;
ALTER TABLE provider_orders ADD CONSTRAINT provider_orders_status_check
  CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'unknown'));
