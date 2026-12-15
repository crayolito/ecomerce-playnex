-- migrate:up

-- Tema del sitio editable por el admin (specs/tema-sitio).
-- `site_theme` = tema publicado vigente (singleton, id=true). Sin fila o
-- is_active=false => tema por defecto de código.
-- `site_theme_versions` = historial append-only (snapshot exacto al publicar,
-- restaurar o resetear). `action-text` es derivado en app: no hay columna.
CREATE TABLE site_theme (
  id            boolean PRIMARY KEY DEFAULT true CHECK (id),
  color_brand   text NOT NULL CHECK (color_brand   ~ '^#[0-9a-f]{6}$'),
  color_bg      text NOT NULL CHECK (color_bg      ~ '^#[0-9a-f]{6}$'),
  color_surface text NOT NULL CHECK (color_surface ~ '^#[0-9a-f]{6}$'),
  color_text    text NOT NULL CHECK (color_text    ~ '^#[0-9a-f]{6}$'),
  color_muted   text NOT NULL CHECK (color_muted   ~ '^#[0-9a-f]{6}$'),
  color_action  text NOT NULL CHECK (color_action  ~ '^#[0-9a-f]{6}$'),
  color_success text NOT NULL CHECK (color_success ~ '^#[0-9a-f]{6}$'),
  color_warning text NOT NULL CHECK (color_warning ~ '^#[0-9a-f]{6}$'),
  color_danger  text NOT NULL CHECK (color_danger  ~ '^#[0-9a-f]{6}$'),
  font_key      text NOT NULL CHECK (font_key IN ('sora','inter','manrope')),
  is_active     boolean NOT NULL DEFAULT true,
  version       integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE site_theme_versions (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  version               integer NOT NULL CHECK (version >= 1),
  color_brand           text NOT NULL CHECK (color_brand   ~ '^#[0-9a-f]{6}$'),
  color_bg              text NOT NULL CHECK (color_bg      ~ '^#[0-9a-f]{6}$'),
  color_surface         text NOT NULL CHECK (color_surface ~ '^#[0-9a-f]{6}$'),
  color_text            text NOT NULL CHECK (color_text    ~ '^#[0-9a-f]{6}$'),
  color_muted           text NOT NULL CHECK (color_muted   ~ '^#[0-9a-f]{6}$'),
  color_action          text NOT NULL CHECK (color_action  ~ '^#[0-9a-f]{6}$'),
  color_success         text NOT NULL CHECK (color_success ~ '^#[0-9a-f]{6}$'),
  color_warning         text NOT NULL CHECK (color_warning ~ '^#[0-9a-f]{6}$'),
  color_danger          text NOT NULL CHECK (color_danger  ~ '^#[0-9a-f]{6}$'),
  font_key              text NOT NULL CHECK (font_key IN ('sora','inter','manrope')),
  change_kind           text NOT NULL CHECK (change_kind IN ('publish','restore','reset')),
  restored_from_version integer NULL,
  changed_by            uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_site_theme_versions_version UNIQUE (version),
  CONSTRAINT ck_site_theme_versions_restore
    CHECK ((change_kind = 'restore') = (restored_from_version IS NOT NULL)),
  CONSTRAINT ck_site_theme_versions_restore_prev
    CHECK (restored_from_version IS NULL OR restored_from_version < version)
);

DROP TRIGGER IF EXISTS trg_site_theme_versions_append_only ON site_theme_versions;
CREATE TRIGGER trg_site_theme_versions_append_only
  BEFORE UPDATE OR DELETE ON site_theme_versions
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE site_theme           TO playnex_app_prod;
    GRANT SELECT, INSERT         ON TABLE site_theme_versions  TO playnex_app_prod; -- append-only
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE site_theme           TO playnex_app_qa;
    GRANT SELECT, INSERT         ON TABLE site_theme_versions  TO playnex_app_qa; -- append-only
  END IF;
END $$;

-- migrate:down

-- ROLLBACK DESTRUCTIVO (documentado, NO ejecutar sin dump previo de site_theme
-- y site_theme_versions y OK explícito del dev en producción): elimina el tema
-- publicado y todo su historial. NO hay cascade a datos de negocio.
-- Antes de correr `down` en prod:
--   pg_dump --data-only --table=site_theme --table=site_theme_versions <db> > site_theme_<ts>.sql
DROP TABLE IF EXISTS site_theme_versions;
DROP TABLE IF EXISTS site_theme;
