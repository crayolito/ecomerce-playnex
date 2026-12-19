-- tabla: page_versions

-- generado de db/schema.sql (última migración 0039) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.page_versions (
    id uuid DEFAULT uuidv7() NOT NULL,
    page_id uuid NOT NULL,
    version integer NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    schema_version integer DEFAULT 1 NOT NULL,
    content jsonb NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    published_at timestamp with time zone,
    revision integer DEFAULT 1 NOT NULL,
    change_kind text DEFAULT 'save'::text NOT NULL,
    restored_from_version integer,
    CONSTRAINT ck_page_published CHECK (((status <> 'published'::text) OR (published_at IS NOT NULL))),
    CONSTRAINT page_versions_change_kind_check CHECK ((change_kind = ANY (ARRAY['seed'::text, 'save'::text, 'publish'::text, 'restore'::text]))),
    CONSTRAINT page_versions_restored_from_check CHECK (((restored_from_version IS NULL) OR (restored_from_version > 0))),
    CONSTRAINT page_versions_revision_check CHECK ((revision > 0)),
    CONSTRAINT page_versions_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text, 'archived'::text]))),
    CONSTRAINT page_versions_version_check CHECK ((version > 0))
);

ALTER TABLE ONLY public.page_versions
    ADD CONSTRAINT page_versions_page_id_version_key UNIQUE (page_id, version);

ALTER TABLE ONLY public.page_versions
    ADD CONSTRAINT page_versions_pkey PRIMARY KEY (id);

CREATE UNIQUE INDEX uq_page_one_draft ON public.page_versions USING btree (page_id) WHERE (status = 'draft'::text);

CREATE UNIQUE INDEX uq_page_one_published ON public.page_versions USING btree (page_id) WHERE (status = 'published'::text);

CREATE TRIGGER trg_page_versions_append_only BEFORE DELETE OR UPDATE ON public.page_versions FOR EACH ROW EXECUTE FUNCTION public.forbid_page_version_mutation();

ALTER TABLE ONLY public.page_versions
    ADD CONSTRAINT page_versions_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);

ALTER TABLE ONLY public.page_versions
    ADD CONSTRAINT page_versions_page_id_fkey FOREIGN KEY (page_id) REFERENCES public.storefront_pages(id);

-- funciones que usan sus triggers

CREATE FUNCTION public.forbid_page_version_mutation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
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
