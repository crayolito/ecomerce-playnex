-- tabla: content_page_versions

-- generado de db/schema.sql (última migración 0030) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.content_page_versions (
    id uuid DEFAULT uuidv7() NOT NULL,
    page_id uuid NOT NULL,
    version integer NOT NULL,
    title text NOT NULL,
    html text NOT NULL,
    restored_from_version integer,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT content_page_versions_html_check CHECK ((octet_length(html) <= 131072)),
    CONSTRAINT content_page_versions_restored_from_version_check CHECK (((restored_from_version IS NULL) OR (restored_from_version >= 1))),
    CONSTRAINT content_page_versions_title_check CHECK (((char_length(btrim(title)) >= 1) AND (char_length(btrim(title)) <= 200))),
    CONSTRAINT content_page_versions_version_check CHECK ((version >= 1))
);

ALTER TABLE ONLY public.content_page_versions
    ADD CONSTRAINT content_page_versions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.content_page_versions
    ADD CONSTRAINT uq_content_page_versions UNIQUE (page_id, version);

CREATE INDEX ix_content_page_versions_history ON public.content_page_versions USING btree (page_id, version DESC, created_at DESC);

CREATE TRIGGER trg_content_page_versions_append_only BEFORE DELETE OR UPDATE ON public.content_page_versions FOR EACH ROW EXECUTE FUNCTION public.forbid_mutation();

ALTER TABLE ONLY public.content_page_versions
    ADD CONSTRAINT content_page_versions_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.content_page_versions
    ADD CONSTRAINT content_page_versions_page_id_fkey FOREIGN KEY (page_id) REFERENCES public.content_pages(id) ON DELETE RESTRICT;

-- funciones que usan sus triggers

CREATE FUNCTION public.forbid_mutation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION '% es append-only', TG_TABLE_NAME;
END $$;
