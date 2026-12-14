-- migrate:up

-- Configuración de pagos desde el admin (specs/pagos-config-admin):
-- credenciales cifradas, versiones de QR estático y pruebas de re-autenticación.
CREATE TABLE IF NOT EXISTS payment_method_credentials (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  method_code text NOT NULL REFERENCES payment_methods(code),
  field_key   text NOT NULL CHECK (field_key ~ '^[a-z][a-z0-9_]{0,63}$'),
  value_enc   bytea NOT NULL,
  version     integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_payment_method_credentials UNIQUE (method_code, field_key)
);

CREATE TABLE IF NOT EXISTS payment_qr_versions (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  method_code  text NOT NULL REFERENCES payment_methods(code),
  version      integer NOT NULL CHECK (version >= 1),
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  public_id    text NOT NULL,
  format       text NOT NULL CHECK (format IN ('jpg', 'jpeg', 'png')),
  width        integer NOT NULL CHECK (width > 0),
  height       integer NOT NULL CHECK (height > 0),
  bytes        integer NOT NULL CHECK (bytes > 0),
  sha256       bytea NOT NULL,
  created_by   uuid NOT NULL REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  published_by uuid REFERENCES users(id),
  published_at timestamptz,
  archived_at  timestamptz,
  CONSTRAINT uq_payment_qr_versions UNIQUE (method_code, version)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_qr_one_published
  ON payment_qr_versions (method_code) WHERE status = 'published';

CREATE TABLE IF NOT EXISTS admin_reauth_proofs (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id     uuid NOT NULL REFERENCES users(id),
  session_id  uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  scope       text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  consumed_at timestamptz,
  CONSTRAINT ck_admin_reauth_proofs_expiry CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_admin_reauth_proofs_session
  ON admin_reauth_proofs (session_id);
CREATE INDEX IF NOT EXISTS idx_admin_reauth_proofs_user_session
  ON admin_reauth_proofs (user_id, session_id, expires_at);

-- Inmutabilidad del asset del QR: solo se permite avanzar status y sus marcas de
-- publicación/archivo. No se permite UPDATE de columnas del asset ni DELETE.
CREATE OR REPLACE FUNCTION enforce_payment_qr_version_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payment_qr_versions es append-only: DELETE prohibido';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.method_code IS DISTINCT FROM OLD.method_code
     OR NEW.version IS DISTINCT FROM OLD.version
     OR NEW.public_id IS DISTINCT FROM OLD.public_id
     OR NEW.format IS DISTINCT FROM OLD.format
     OR NEW.width IS DISTINCT FROM OLD.width
     OR NEW.height IS DISTINCT FROM OLD.height
     OR NEW.bytes IS DISTINCT FROM OLD.bytes
     OR NEW.sha256 IS DISTINCT FROM OLD.sha256
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'payment_qr_versions: columnas del asset inmutables';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_payment_qr_versions_immutable ON payment_qr_versions;
CREATE TRIGGER trg_payment_qr_versions_immutable
  BEFORE UPDATE OR DELETE ON payment_qr_versions
  FOR EACH ROW EXECUTE FUNCTION enforce_payment_qr_version_immutability();

-- Grants de app: SELECT/INSERT/UPDATE acotado; sin DELETE/TRUNCATE.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE payment_method_credentials TO playnex_app_prod;
    GRANT SELECT, INSERT, UPDATE ON TABLE payment_qr_versions          TO playnex_app_prod;
    GRANT SELECT, INSERT, UPDATE ON TABLE admin_reauth_proofs          TO playnex_app_prod;
    REVOKE DELETE, TRUNCATE ON TABLE payment_method_credentials, payment_qr_versions, admin_reauth_proofs FROM playnex_app_prod;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE payment_method_credentials TO playnex_app_qa;
    GRANT SELECT, INSERT, UPDATE ON TABLE payment_qr_versions          TO playnex_app_qa;
    GRANT SELECT, INSERT, UPDATE ON TABLE admin_reauth_proofs          TO playnex_app_qa;
    REVOKE DELETE, TRUNCATE ON TABLE payment_method_credentials, payment_qr_versions, admin_reauth_proofs FROM playnex_app_qa;
  END IF;
END $$;

-- Nuevo evento de correo `seguridad.payment_config_changed` en el CHECK de
-- email_templates.event_type. Pre-check de datos desconocidos + idempotencia.
DO $$
DECLARE
  current_def text;
  unknown_count integer;
BEGIN
  SELECT count(*) INTO unknown_count
    FROM email_templates
   WHERE event_type NOT IN (
     'cuenta.email_verify', 'cuenta.password_reset', 'cuenta.google_only',
     'cuenta.account_exists', 'pagos.refund_state',
     'pedido.manual_pendiente', 'pedido.automatico_listo',
     'seguridad.payment_config_changed'
   );
  IF unknown_count > 0 THEN
    RAISE EXCEPTION 'email_templates contiene % event_type desconocidos', unknown_count;
  END IF;

  SELECT pg_get_constraintdef(oid) INTO current_def
    FROM pg_constraint
   WHERE conname = 'email_templates_event_type_check'
     AND conrelid = 'email_templates'::regclass;

  IF current_def IS NULL OR current_def NOT LIKE '%seguridad.payment_config_changed%' THEN
    ALTER TABLE email_templates DROP CONSTRAINT IF EXISTS email_templates_event_type_check;
    ALTER TABLE email_templates ADD CONSTRAINT email_templates_event_type_check
      CHECK (event_type IN (
        'cuenta.email_verify', 'cuenta.password_reset', 'cuenta.google_only',
        'cuenta.account_exists', 'pagos.refund_state',
        'pedido.manual_pendiente', 'pedido.automatico_listo',
        'seguridad.payment_config_changed'
      ));
  END IF;
END $$;

-- migrate:down

-- DESTRUCTIVO: dump previo de payment_method_credentials, payment_qr_versions y
-- admin_reauth_proofs y OK explícito del dev antes de correr `down`.
DO $$
DECLARE
  current_def text;
BEGIN
  IF EXISTS (SELECT 1 FROM email_templates WHERE event_type = 'seguridad.payment_config_changed') THEN
    RAISE EXCEPTION 'no se puede revertir: existen filas con seguridad.payment_config_changed';
  END IF;
  SELECT pg_get_constraintdef(oid) INTO current_def
    FROM pg_constraint
   WHERE conname = 'email_templates_event_type_check'
     AND conrelid = 'email_templates'::regclass;
  IF current_def IS NOT NULL AND current_def LIKE '%seguridad.payment_config_changed%' THEN
    ALTER TABLE email_templates DROP CONSTRAINT IF EXISTS email_templates_event_type_check;
    ALTER TABLE email_templates ADD CONSTRAINT email_templates_event_type_check
      CHECK (event_type IN (
        'cuenta.email_verify', 'cuenta.password_reset', 'cuenta.google_only',
        'cuenta.account_exists', 'pagos.refund_state',
        'pedido.manual_pendiente', 'pedido.automatico_listo'
      ));
  END IF;
END $$;

DROP TRIGGER IF EXISTS trg_payment_qr_versions_immutable ON payment_qr_versions;
DROP FUNCTION IF EXISTS enforce_payment_qr_version_immutability();
DROP TABLE IF EXISTS admin_reauth_proofs;
DROP TABLE IF EXISTS payment_qr_versions;
DROP TABLE IF EXISTS payment_method_credentials;
