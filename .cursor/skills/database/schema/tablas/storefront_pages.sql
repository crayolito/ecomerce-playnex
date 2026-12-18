-- tabla: storefront_pages

-- generado de db/schema.sql (última migración 0037) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.storefront_pages (
    id uuid DEFAULT uuidv7() NOT NULL,
    slug text NOT NULL,
    title text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.storefront_pages
    ADD CONSTRAINT storefront_pages_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.storefront_pages
    ADD CONSTRAINT storefront_pages_slug_key UNIQUE (slug);

CREATE TRIGGER trg_storefront_pages_updated_at BEFORE UPDATE ON public.storefront_pages FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- funciones que usan sus triggers

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;
