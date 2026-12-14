-- migrate:up

-- Páginas HTML administrables (specs/paginas-html):
-- `content_pages` = borrador activo + puntero al snapshot publicado vigente.
-- `content_page_versions` = snapshots publicados inmutables (append-only).
-- No toca `storefront_pages`/`page_versions` (reservadas para `home-editable`).
CREATE TABLE content_pages (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  slug                 text NOT NULL CHECK (
                         slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
                         AND char_length(slug) BETWEEN 1 AND 80),
  title                text NOT NULL CHECK (
                         char_length(btrim(title)) BETWEEN 1 AND 200),
  html                 text NOT NULL DEFAULT '' CHECK (
                         octet_length(html) <= 131072),
  status               text NOT NULL DEFAULT 'draft' CHECK (
                         status IN ('draft', 'published')),
  version              integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  published_version_id uuid,
  created_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_content_pages_slug UNIQUE (slug),
  CONSTRAINT ck_content_pages_published_pointer
    CHECK (status <> 'published' OR published_version_id IS NOT NULL)
);

CREATE INDEX ix_content_pages_status ON content_pages(status);

CREATE TABLE content_page_versions (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  page_id               uuid NOT NULL REFERENCES content_pages(id) ON DELETE RESTRICT,
  version               integer NOT NULL CHECK (version >= 1),
  title                 text NOT NULL CHECK (
                          char_length(btrim(title)) BETWEEN 1 AND 200),
  html                  text NOT NULL CHECK (octet_length(html) <= 131072),
  restored_from_version integer CHECK (
                          restored_from_version IS NULL OR restored_from_version >= 1),
  created_by            uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_content_page_versions UNIQUE (page_id, version)
);

CREATE INDEX ix_content_page_versions_history
  ON content_page_versions(page_id, version DESC, created_at DESC);

DROP TRIGGER IF EXISTS trg_content_pages_updated_at ON content_pages;
CREATE TRIGGER trg_content_pages_updated_at
  BEFORE UPDATE ON content_pages
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_content_page_versions_append_only ON content_page_versions;
CREATE TRIGGER trg_content_page_versions_append_only
  BEFORE UPDATE OR DELETE ON content_page_versions
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- FK circular: las versiones ya existen; el publish inserta la versión y
-- actualiza el puntero en la misma transacción.
ALTER TABLE content_pages
  ADD CONSTRAINT fk_content_pages_published_version
  FOREIGN KEY (published_version_id) REFERENCES content_page_versions(id)
  ON DELETE RESTRICT;

-- Descripción HTML del producto (aditivo, sin backfill; `description` sigue plano).
ALTER TABLE products
  ADD COLUMN description_html text NULL
  CHECK (octet_length(description_html) <= 20480);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_prod') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE content_pages          TO playnex_app_prod;
    GRANT SELECT, INSERT         ON TABLE content_page_versions TO playnex_app_prod; -- append-only
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'playnex_app_qa') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE content_pages          TO playnex_app_qa;
    GRANT SELECT, INSERT         ON TABLE content_page_versions TO playnex_app_qa; -- append-only
  END IF;
END $$;

-- migrate:down

-- DESTRUCTIVO: dump previo de content_pages, content_page_versions y products,
-- y OK explícito del dev antes de correr `down`. No toca storefront_pages/page_versions.
ALTER TABLE content_pages DROP CONSTRAINT IF EXISTS fk_content_pages_published_version;
DROP TABLE IF EXISTS content_page_versions;
DROP TABLE IF EXISTS content_pages;
ALTER TABLE products DROP COLUMN IF EXISTS description_html;
