-- migrate:up
-- Auditoría de BD (2027-01-01): índices aditivos para consultas calientes del
-- admin, pagos, proveedores y colas. Sin cambios de datos ni de contrato.

-- Pedidos: listado keyset y filtros por estado; pagos pagados por fecha efectiva.
CREATE INDEX IF NOT EXISTS ix_orders_created_id
  ON orders (created_at DESC, id DESC);
DROP INDEX IF EXISTS ix_orders_status_time;
CREATE INDEX IF NOT EXISTS ix_orders_status_created_id
  ON orders (status, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS ix_orders_paid_effective_time
  ON orders ((COALESCE(paid_at, created_at)) DESC)
  WHERE status IN ('paid', 'fulfilling', 'completed');

-- Pagos: resumen y productos por método en ventana; pagos abiertos por método.
CREATE INDEX IF NOT EXISTS ix_payments_confirmed_method_time
  ON payments (method_code, confirmed_at DESC)
  WHERE status = 'confirmed';
CREATE INDEX IF NOT EXISTS ix_payments_open_method_time
  ON payments (method_code, created_at, id)
  WHERE status IN ('created', 'pending');

-- Proveedores: historial de compras por proveedor, fallos y búsqueda por ítem.
CREATE INDEX IF NOT EXISTS ix_provider_orders_provider_created
  ON provider_orders (provider, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS ix_provider_orders_failures
  ON provider_orders (provider, updated_at DESC)
  WHERE status IN ('failed', 'requires_action');
CREATE INDEX IF NOT EXISTS ix_provider_orders_failures_time
  ON provider_orders (updated_at DESC)
  WHERE status IN ('failed', 'requires_action');
CREATE INDEX IF NOT EXISTS ix_provider_orders_provider_item_created
  ON provider_orders (provider, order_item_id, created_at DESC);

-- Sync runs: última corrida ok, corrida en curso y fallos por proveedor.
CREATE INDEX IF NOT EXISTS ix_provider_sync_runs_ok_finished
  ON provider_sync_runs (provider, finished_at DESC)
  WHERE status = 'ok';
CREATE INDEX IF NOT EXISTS ix_provider_sync_runs_running
  ON provider_sync_runs (provider)
  WHERE status = 'running';
CREATE INDEX IF NOT EXISTS ix_provider_sync_runs_failed_started
  ON provider_sync_runs (provider, started_at DESC)
  WHERE status = 'failed';

-- Log de requests del proveedor por proveedor y fecha.
CREATE INDEX IF NOT EXISTS ix_provider_requests_provider_time
  ON provider_requests (provider, created_at DESC);

-- Reembolsos: último reembolso por ítem y cola de pendientes.
CREATE INDEX IF NOT EXISTS ix_refunds_item_created
  ON refunds (order_item_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS ix_refunds_pending_queue
  ON refunds (status, created_at, id)
  WHERE status IN ('requested', 'approved');

-- Cola de revisión de recargas.
CREATE INDEX IF NOT EXISTS ix_wallet_topups_review_queue
  ON wallet_topups (created_at, id)
  WHERE status = 'review';

-- Jobs: dedup de cualquier estado (el índice único solo cubre pending/processing).
CREATE INDEX IF NOT EXISTS ix_jobs_dedup_key
  ON jobs (dedup_key)
  WHERE dedup_key IS NOT NULL;

-- Retención: soporte de purga de webhooks procesados y fallos de auth viejos.
CREATE INDEX IF NOT EXISTS ix_webhook_events_purgeable
  ON webhook_events (received_at)
  WHERE processed_at IS NOT NULL OR processing_error IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_auth_attempt_failures_failed_at
  ON auth_attempt_failures (failed_at);

-- migrate:down
DROP INDEX IF EXISTS ix_auth_attempt_failures_failed_at;
DROP INDEX IF EXISTS ix_webhook_events_purgeable;
DROP INDEX IF EXISTS ix_jobs_dedup_key;
DROP INDEX IF EXISTS ix_wallet_topups_review_queue;
DROP INDEX IF EXISTS ix_refunds_pending_queue;
DROP INDEX IF EXISTS ix_refunds_item_created;
DROP INDEX IF EXISTS ix_provider_requests_provider_time;
DROP INDEX IF EXISTS ix_provider_sync_runs_failed_started;
DROP INDEX IF EXISTS ix_provider_sync_runs_running;
DROP INDEX IF EXISTS ix_provider_sync_runs_ok_finished;
DROP INDEX IF EXISTS ix_provider_orders_provider_item_created;
DROP INDEX IF EXISTS ix_provider_orders_failures_time;
DROP INDEX IF EXISTS ix_provider_orders_failures;
DROP INDEX IF EXISTS ix_provider_orders_provider_created;
DROP INDEX IF EXISTS ix_payments_open_method_time;
DROP INDEX IF EXISTS ix_payments_confirmed_method_time;
DROP INDEX IF EXISTS ix_orders_paid_effective_time;
DROP INDEX IF EXISTS ix_orders_status_created_id;
CREATE INDEX IF NOT EXISTS ix_orders_status_time
  ON orders (status, created_at DESC);
DROP INDEX IF EXISTS ix_orders_created_id;
