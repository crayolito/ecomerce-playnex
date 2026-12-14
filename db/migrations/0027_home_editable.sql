-- migrate:up

-- Home editable (specs/home-editable): columnas aditivas de versionado y
-- concurrencia optimista sobre page_versions. Sin datos, sin DROP/TRUNCATE.
-- Las filas existentes toman los defaults.
ALTER TABLE page_versions
  ADD COLUMN revision integer NOT NULL DEFAULT 1,
  ADD COLUMN change_kind text NOT NULL DEFAULT 'save',
  ADD COLUMN restored_from_version integer NULL;

ALTER TABLE page_versions
  ADD CONSTRAINT page_versions_revision_check CHECK (revision > 0),
  ADD CONSTRAINT page_versions_change_kind_check
    CHECK (change_kind IN ('seed', 'save', 'publish', 'restore')),
  ADD CONSTRAINT page_versions_restored_from_check
    CHECK (restored_from_version IS NULL OR restored_from_version > 0);

-- migrate:down

-- ROLLBACK DESTRUCTIVO (documentado, NO ejecutar sin dump previo de
-- page_versions y OK explícito del dev): elimina revision, change_kind y
-- restored_from_version de TODAS las filas históricas. Un `down` parcial no
-- existe; si se corre, primero:
--   pg_dump --data-only --table=page_versions <db> > page_versions_<ts>.sql
-- y luego confirmar con el dev. El `down` repone el esquema previo (0001).
ALTER TABLE page_versions
  DROP CONSTRAINT IF EXISTS page_versions_restored_from_check,
  DROP CONSTRAINT IF EXISTS page_versions_change_kind_check,
  DROP CONSTRAINT IF EXISTS page_versions_revision_check;

ALTER TABLE page_versions
  DROP COLUMN IF EXISTS restored_from_version,
  DROP COLUMN IF EXISTS change_kind,
  DROP COLUMN IF EXISTS revision;
