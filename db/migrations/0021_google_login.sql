-- migrate:up

-- AC-ID-2: la contraseña deja de ser obligatoria. Una cuenta puede entrar
-- solo con una identidad externa (Google). No se backfillea ni se pone default.
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;

-- AC-ID-1: identidades externas. Una identidad (provider, subject) pertenece a
-- un único usuario y un usuario tiene como máximo una identidad por proveedor.
CREATE TABLE user_identities (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id          uuid NOT NULL REFERENCES users(id),
  provider         text NOT NULL CHECK (provider IN ('google')),
  provider_subject text NOT NULL,
  email_at_provider citext NOT NULL,
  email_verified   boolean NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_user_identities_provider_subject UNIQUE (provider, provider_subject),
  CONSTRAINT uq_user_identities_user_provider UNIQUE (user_id, provider)
);
CREATE INDEX ix_user_identities_user ON user_identities (user_id);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE user_identities TO playnex_app_prod;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE user_identities TO playnex_app_qa;
  END IF;
END $$;

-- migrate:down

DROP TABLE IF EXISTS user_identities;

-- AC-ID-3: el rollback no borra usuarios. Si hay cuentas solo-Google (hash NULL)
-- el SET NOT NULL fallaría a mitad de camino; un guard explícito aborta con un
-- mensaje accionable. dbmate envuelve la migración en una TX: el DROP de arriba
-- también se revierte si este bloque aborta.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM users WHERE password_hash IS NULL) THEN
    RAISE EXCEPTION 'rollback_blocked: existen cuentas sin contraseña (solo Google). Asignales una contraseña o desvinculá Google antes de revertir 0021.';
  END IF;
END $$;

ALTER TABLE users ALTER COLUMN password_hash SET NOT NULL;
