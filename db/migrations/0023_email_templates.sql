-- migrate:up

-- Plantillas de correo por evento (specs/plantillas-correo D4).
-- `email_templates` = personalización ACTIVA; sin fila activa ⇒ default de código.
-- `email_template_versions` = historial append-only (snapshot exacto al publicar/resetear).
CREATE TABLE email_templates (
  key              text PRIMARY KEY,
  event_type       text NOT NULL UNIQUE CHECK (event_type IN (
                     'cuenta.email_verify', 'cuenta.password_reset', 'cuenta.google_only',
                     'cuenta.account_exists', 'pagos.refund_state',
                     'pedido.manual_pendiente', 'pedido.automatico_listo')),
  subject          text NOT NULL CHECK (
                     char_length(btrim(subject)) BETWEEN 1 AND 200
                     AND subject !~ '[\r\n]'),
  -- PostgreSQL no permite NUL en `text` (lo rechaza el protocolo), así que el
  -- CHECK de NUL del design no se puede expresar con `chr(0)`: `chr(0)` levanta
  -- "null character not permitted" en cada INSERT. La longitud sí se valida acá.
  body_text        text NOT NULL CHECK (
                     char_length(btrim(body_text)) BETWEEN 1 AND 20000),
  body_html        text NOT NULL CHECK (char_length(btrim(body_html)) > 0),
  variables_schema jsonb NOT NULL,
  is_active        boolean NOT NULL DEFAULT true,
  version          integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_by       uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_email_templates_key_is_event CHECK (key = event_type)
);

CREATE TABLE email_template_versions (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  template_key          text NOT NULL REFERENCES email_templates(key) ON DELETE RESTRICT,
  version               integer NOT NULL CHECK (version >= 1),
  subject               text NOT NULL CHECK (
                          char_length(btrim(subject)) BETWEEN 1 AND 200
                          AND subject !~ '[\r\n]'),
  body_text             text NOT NULL CHECK (
                          char_length(btrim(body_text)) BETWEEN 1 AND 20000),
  body_html             text NOT NULL CHECK (char_length(btrim(body_html)) > 0),
  variables_schema      jsonb NOT NULL,
  change_kind           text NOT NULL CHECK (change_kind IN ('publish', 'reset')),
  restored_from_version integer CHECK (restored_from_version IS NULL OR restored_from_version >= 1),
  changed_by            uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_email_template_versions UNIQUE (template_key, version),
  CONSTRAINT ck_email_template_versions_reset_shape
    CHECK (change_kind <> 'reset' OR restored_from_version IS NULL)
);

DROP TRIGGER IF EXISTS trg_email_template_versions_append_only ON email_template_versions;
CREATE TRIGGER trg_email_template_versions_append_only
  BEFORE UPDATE OR DELETE ON email_template_versions
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Enlace de pedido para invitados (D3): solo el hash. El plaintext vive únicamente
-- en el correo enviado; nunca en jobs.payload, logs ni audit_log.
CREATE TABLE order_access_tokens (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  order_id   uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  purpose    text NOT NULL DEFAULT 'email_delivery' CHECK (purpose IN ('email_delivery')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CONSTRAINT ck_order_access_tokens_expiry CHECK (expires_at > created_at)
);

CREATE INDEX ix_order_access_tokens_order  ON order_access_tokens (order_id);
CREATE INDEX ix_order_access_tokens_expiry ON order_access_tokens (expires_at);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT SELECT, INSERT, UPDATE         ON TABLE email_templates          TO playnex_app_prod;
    GRANT SELECT, INSERT                 ON TABLE email_template_versions TO playnex_app_prod; -- append-only
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE order_access_tokens      TO playnex_app_prod;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT SELECT, INSERT, UPDATE         ON TABLE email_templates          TO playnex_app_qa;
    GRANT SELECT, INSERT                 ON TABLE email_template_versions TO playnex_app_qa;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE order_access_tokens      TO playnex_app_qa;
  END IF;
END $$;

-- migrate:down

-- El rollback borra las personalizaciones publicadas y los tokens vivos.
-- En producción: dump de las 3 tablas ANTES de correr `down` (constitución → datos destructivos).
DROP TABLE IF EXISTS order_access_tokens;
DROP TABLE IF EXISTS email_template_versions;
DROP TABLE IF EXISTS email_templates;
