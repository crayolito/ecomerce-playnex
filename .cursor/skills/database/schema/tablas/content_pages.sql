-- tabla: content_pages

-- generado de db/schema.sql (última migración 0043) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.content_pages (
    id uuid DEFAULT uuidv7() NOT NULL,
    slug text NOT NULL,
    title text NOT NULL,
    html text DEFAULT ''::text NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    published_version_id uuid,
    created_by uuid,
    updated_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_content_pages_published_pointer CHECK (((status <> 'published'::text) OR (published_version_id IS NOT NULL))),
    CONSTRAINT content_pages_html_check CHECK ((octet_length(html) <= 131072)),
    CONSTRAINT content_pages_slug_check CHECK (((slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'::text) AND ((char_length(slug) >= 1) AND (char_length(slug) <= 80)))),
    CONSTRAINT content_pages_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text]))),
    CONSTRAINT content_pages_title_check CHECK (((char_length(btrim(title)) >= 1) AND (char_length(btrim(title)) <= 200))),
    CONSTRAINT content_pages_version_check CHECK ((version >= 1))
);

ALTER TABLE ONLY public.content_pages
    ADD CONSTRAINT content_pages_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.content_pages
    ADD CONSTRAINT uq_content_pages_slug UNIQUE (slug);

CREATE INDEX ix_content_pages_status ON public.content_pages USING btree (status);

CREATE TRIGGER trg_content_pages_updated_at BEFORE UPDATE ON public.content_pages FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE ONLY public.content_pages
    ADD CONSTRAINT content_pages_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.content_pages
    ADD CONSTRAINT content_pages_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.content_pages
    ADD CONSTRAINT fk_content_pages_published_version FOREIGN KEY (published_version_id) REFERENCES public.content_page_versions(id) ON DELETE RESTRICT;

-- funciones que usan sus triggers

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;
