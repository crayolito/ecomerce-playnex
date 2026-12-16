-- migrate:up

-- page_versions: append-only con transiciones controladas (hardening-datos S1).
-- Los drafts se editan por diseño (home-write.ts), pero las columnas de
-- identidad nunca cambian, una versión `published` solo puede archivarse sin
-- tocar el resto de sus columnas y una `archived` es inmutable.
CREATE OR REPLACE FUNCTION forbid_page_version_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'page_versions es append-only: DELETE no permitido';
  END IF;

  IF OLD.id IS DISTINCT FROM NEW.id
     OR OLD.page_id IS DISTINCT FROM NEW.page_id
     OR OLD.version IS DISTINCT FROM NEW.version
     OR OLD.created_by IS DISTINCT FROM NEW.created_by
     OR OLD.created_at IS DISTINCT FROM NEW.created_at
     OR OLD.schema_version IS DISTINCT FROM NEW.schema_version
     OR OLD.restored_from_version IS DISTINCT FROM NEW.restored_from_version THEN
    RAISE EXCEPTION 'page_versions es append-only: columnas de identidad inmutables';
  END IF;

  IF OLD.status = 'archived' THEN
    RAISE EXCEPTION 'page_versions es append-only: una versión archivada es inmutable';
  END IF;

  IF OLD.status = 'draft' THEN
    IF NEW.status = 'draft' THEN
      RETURN NEW;
    END IF;
    IF NEW.status = 'published' THEN
      IF NEW.published_at IS NULL OR NEW.change_kind <> 'publish' THEN
        RAISE EXCEPTION 'page_versions es append-only: draft->published requiere published_at y change_kind=publish';
      END IF;
      RETURN NEW;
    END IF;
    IF NEW.status = 'archived' THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'page_versions es append-only: transición inválida desde draft';
  END IF;

  IF OLD.status = 'published' THEN
    IF NEW.status <> 'archived'
       OR (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status') THEN
      RAISE EXCEPTION 'page_versions es append-only: published solo puede pasar a archived sin otros cambios';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'page_versions es append-only: estado % no soportado', OLD.status;
END $$;

DROP TRIGGER IF EXISTS trg_page_versions_append_only ON public.page_versions;
CREATE TRIGGER trg_page_versions_append_only
  BEFORE UPDATE OR DELETE ON public.page_versions
  FOR EACH ROW EXECUTE FUNCTION forbid_page_version_mutation();

-- migrate:down

-- Reversible sin datos: quita solo el trigger y su función.
DROP TRIGGER IF EXISTS trg_page_versions_append_only ON public.page_versions;
DROP FUNCTION IF EXISTS forbid_page_version_mutation();
