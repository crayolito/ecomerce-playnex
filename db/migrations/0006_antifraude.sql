-- migrate:up
-- Antifraude (APPLY-A núcleo A + APPLY-B capa B): settings singleton, decisiones
-- y eventos append-only + listas y datos operativos de borde.
-- Aditiva: sin columnas en orders, sin nuevos valores en CHECK orders.status.
-- fraud_settings ya incluye los knobs B como columnas (default apagado).

-- ---------------------------------------------------------------------
-- fraud_settings (singleton). Seed: enabled=false, montos NULL (no inventar umbrales).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fraud_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT false,
  high_value_threshold_bob numeric(14,2)
    CHECK (high_value_threshold_bob IS NULL OR high_value_threshold_bob >= 0),
  manual_review_threshold_bob numeric(14,2)
    CHECK (manual_review_threshold_bob IS NULL OR manual_review_threshold_bob >= 0),
  delay_minutes integer NOT NULL DEFAULT 30
    CHECK (delay_minutes >= 0 AND delay_minutes <= 1440),
  score_delay_at integer NOT NULL DEFAULT 31 CHECK (score_delay_at >= 0),
  score_hold_at integer NOT NULL DEFAULT 51 CHECK (score_hold_at >= 0),
  points_high_value integer NOT NULL DEFAULT 30 CHECK (points_high_value >= 0),
  points_manual_review integer NOT NULL DEFAULT 20 CHECK (points_manual_review >= 0),
  points_new_account integer NOT NULL DEFAULT 20 CHECK (points_new_account >= 0),
  points_first_purchase integer NOT NULL DEFAULT 10 CHECK (points_first_purchase >= 0),
  points_burst integer NOT NULL DEFAULT 15 CHECK (points_burst >= 0),
  points_crypto integer NOT NULL DEFAULT 5 CHECK (points_crypto >= 0),
  points_ip_blocked integer NOT NULL DEFAULT 0 CHECK (points_ip_blocked >= 0),
  points_disposable_email integer NOT NULL DEFAULT 0 CHECK (points_disposable_email >= 0),
  points_multi_account integer NOT NULL DEFAULT 0 CHECK (points_multi_account >= 0),
  new_account_max_hours integer NOT NULL DEFAULT 24 CHECK (new_account_max_hours > 0),
  burst_window_minutes integer NOT NULL DEFAULT 60 CHECK (burst_window_minutes > 0),
  burst_count integer NOT NULL DEFAULT 3 CHECK (burst_count > 0),
  block_ip_enabled boolean NOT NULL DEFAULT false,
  block_disposable_email_enabled boolean NOT NULL DEFAULT false,
  multi_account_enabled boolean NOT NULL DEFAULT false,
  fingerprint_enabled boolean NOT NULL DEFAULT false,
  max_accounts_per_ip_24h integer NOT NULL DEFAULT 3 CHECK (max_accounts_per_ip_24h > 0),
  max_accounts_per_fingerprint integer NOT NULL DEFAULT 1 CHECK (max_accounts_per_fingerprint > 0),
  multi_account_window_hours integer NOT NULL DEFAULT 24 CHECK (multi_account_window_hours > 0),
  updated_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_fraud_bands CHECK (score_hold_at >= score_delay_at),
  CONSTRAINT ck_fraud_enable_thresholds CHECK (
    enabled = false OR (
      high_value_threshold_bob IS NOT NULL
      AND manual_review_threshold_bob IS NOT NULL
      AND manual_review_threshold_bob >= high_value_threshold_bob
    )
  )
);

INSERT INTO fraud_settings DEFAULT VALUES ON CONFLICT (id) DO NOTHING;

DROP TRIGGER IF EXISTS trg_fraud_settings_updated_at ON fraud_settings;
CREATE TRIGGER trg_fraud_settings_updated_at BEFORE UPDATE ON fraud_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------
-- fraud_decisions (append-only). Sin email/IP/fingerprint del comprador.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fraud_decisions (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  order_id uuid NOT NULL REFERENCES orders(id),
  payment_id uuid REFERENCES payments(id),
  kind text NOT NULL CHECK (kind IN (
    'assessment', 'skipped', 'delay_released', 'approved', 'rejected', 'assessment_failed'
  )),
  outcome text CHECK (outcome IN ('normal', 'demora', 'retencion')),
  score integer CHECK (score >= 0),
  signal_codes text[] NOT NULL DEFAULT '{}',
  amount_bob numeric(14,2) CHECK (amount_bob >= 0),
  currency char(3) CHECK (currency IN ('BOB', 'USD')),
  amount_original numeric(14,2) CHECK (amount_original >= 0),
  fx_rate_to_bob numeric(14,6) CHECK (fx_rate_to_bob > 0),
  settings_snapshot jsonb NOT NULL DEFAULT '{}',
  actor_type text NOT NULL DEFAULT 'system' CHECK (actor_type IN ('system', 'user')),
  actor_user_id uuid REFERENCES users(id),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_fraud_decisions_actor CHECK (
    (actor_type = 'system' AND actor_user_id IS NULL)
    OR (actor_type = 'user' AND actor_user_id IS NOT NULL)
  ),
  CONSTRAINT ck_fraud_decisions_outcome CHECK (
    (kind = 'assessment' AND outcome IS NOT NULL)
    OR (kind = 'skipped' AND outcome = 'normal')
    OR (kind = 'assessment_failed' AND outcome = 'retencion')
    OR kind IN ('delay_released', 'approved', 'rejected')
  ),
  CONSTRAINT ck_fraud_decisions_reject_reason CHECK (
    kind <> 'rejected' OR (reason IS NOT NULL AND length(btrim(reason)) > 0)
  )
);

DROP TRIGGER IF EXISTS trg_fraud_decisions_append_only ON fraud_decisions;
CREATE TRIGGER trg_fraud_decisions_append_only
  BEFORE UPDATE OR DELETE ON fraud_decisions
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

CREATE INDEX IF NOT EXISTS ix_fraud_decisions_order
  ON fraud_decisions (order_id, created_at DESC);

-- Cola admin: demoras/retenciones abiertas.
CREATE INDEX IF NOT EXISTS ix_fraud_decisions_open_queue
  ON fraud_decisions (created_at)
  WHERE kind IN ('assessment', 'assessment_failed')
    AND outcome IN ('demora', 'retencion');

-- AC-G4: idempotencia en base (no depende de uq_jobs_dedup).
-- Dos etapas, una fila viva por etapa y pedido:
--   evaluación: assessment | skipped | assessment_failed
--   resolución: approved | rejected | delay_released
-- Un único índice sobre todos los terminales impediría approve/reject tras una
-- retención (assessment ya es terminal), por eso se parte por etapa.
CREATE UNIQUE INDEX IF NOT EXISTS uq_fraud_decisions_assessment_per_order
  ON fraud_decisions (order_id)
  WHERE kind IN ('assessment', 'skipped', 'assessment_failed');

CREATE UNIQUE INDEX IF NOT EXISTS uq_fraud_decisions_resolution_per_order
  ON fraud_decisions (order_id)
  WHERE kind IN ('approved', 'rejected', 'delay_released');

-- ---------------------------------------------------------------------
-- antifraud_events (append-only). meta sin email/IP/hash crudos.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS antifraud_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL,
  signal_code text NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('system', 'user')),
  actor_user_id uuid REFERENCES users(id),
  meta jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_antifraud_events_append_only ON antifraud_events;
CREATE TRIGGER trg_antifraud_events_append_only
  BEFORE UPDATE OR DELETE ON antifraud_events
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------
-- Nivel B — listas de bloqueo (admin CRUD + audit_log; sin PII del comprador).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS antifraud_blocked_ips (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  ip inet NOT NULL UNIQUE,
  reason text,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS antifraud_blocked_domains (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  domain citext NOT NULL UNIQUE,
  reason text,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Nivel B — datos operativos (purga vía fraud-tick; grants DELETE explícitos).
-- ---------------------------------------------------------------------
-- Observación por IP al registrar (base del tope multi-cuenta por ventana).
CREATE TABLE IF NOT EXISTS registration_ip_observations (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id uuid NOT NULL REFERENCES users(id),
  ip inet NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_registration_ip_observations_ip_created
  ON registration_ip_observations (ip, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_registration_ip_observations_created
  ON registration_ip_observations (created_at);

-- Fingerprints de dispositivo por cuenta: solo hash SHA-256, sin UA ni país.
CREATE TABLE IF NOT EXISTS user_device_fingerprints (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id uuid NOT NULL REFERENCES users(id),
  fingerprint_hash text NOT NULL
    CHECK (fingerprint_hash ~ '^[0-9a-f]{64}$'),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_user_device_fingerprints UNIQUE (user_id, fingerprint_hash)
);

CREATE INDEX IF NOT EXISTS ix_user_device_fingerprints_hash
  ON user_device_fingerprints (fingerprint_hash);

-- Contexto de dispositivo del checkout (guest y cuenta); se purga post-terminal.
CREATE TABLE IF NOT EXISTS checkout_device_context (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  order_id uuid NOT NULL UNIQUE REFERENCES orders(id),
  fingerprint_hash text NOT NULL
    CHECK (fingerprint_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_checkout_device_context_hash
  ON checkout_device_context (fingerprint_hash);
CREATE INDEX IF NOT EXISTS ix_checkout_device_context_created
  ON checkout_device_context (created_at);

-- ---------------------------------------------------------------------
-- Grants (roles app solo si existen; patrón 0002/0004).
-- ---------------------------------------------------------------------
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['playnex_app_prod', 'playnex_app_qa'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT ON fraud_decisions, antifraud_events TO %I', r);
      EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON fraud_decisions, antifraud_events FROM %I', r);
      EXECUTE format('GRANT SELECT, UPDATE ON fraud_settings TO %I', r);
      EXECUTE format('REVOKE INSERT, DELETE, TRUNCATE ON fraud_settings FROM %I', r);
      -- Listas: CRUD admin; DELETE explícito (quitar un bloqueo), sin UPDATE.
      EXECUTE format('GRANT SELECT, INSERT, DELETE ON antifraud_blocked_ips, antifraud_blocked_domains TO %I', r);
      EXECUTE format('REVOKE UPDATE, TRUNCATE ON antifraud_blocked_ips, antifraud_blocked_domains FROM %I', r);
      -- Operativas: INSERT/SELECT y DELETE para la purga; UPDATE solo donde hay upsert.
      EXECUTE format('GRANT SELECT, INSERT, DELETE ON registration_ip_observations TO %I', r);
      EXECUTE format('REVOKE UPDATE, TRUNCATE ON registration_ip_observations FROM %I', r);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON user_device_fingerprints, checkout_device_context TO %I', r);
      EXECUTE format('REVOKE TRUNCATE ON user_device_fingerprints, checkout_device_context FROM %I', r);
    END IF;
  END LOOP;
END $$;

-- migrate:down
-- DESTRUCTIVO: borra historial de decisiones/eventos y datos operativos B.
-- Dump local previo obligatorio (constitución → datos destructivos). Sin CASCADE:
-- nada más depende de estas tablas después de borrar las de borde.

DROP TABLE IF EXISTS checkout_device_context;
DROP TABLE IF EXISTS user_device_fingerprints;
DROP TABLE IF EXISTS registration_ip_observations;
DROP TABLE IF EXISTS antifraud_blocked_domains;
DROP TABLE IF EXISTS antifraud_blocked_ips;
DROP TABLE IF EXISTS antifraud_events;
DROP TABLE IF EXISTS fraud_decisions;
DROP TABLE IF EXISTS fraud_settings;
