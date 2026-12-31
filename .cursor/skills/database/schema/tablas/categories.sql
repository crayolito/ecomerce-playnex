-- tabla: categories

-- generado de db/schema.sql (última migración 0060) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.categories (
    id uuid DEFAULT uuidv7() NOT NULL,
    name text NOT NULL,
    slug text NOT NULL,
    image_public_id text,
    "position" integer DEFAULT 0 NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    description text,
    image_url text,
    icon text DEFAULT 'gift'::text NOT NULL,
    is_home_featured boolean DEFAULT false NOT NULL,
    origin_source text DEFAULT 'unknown'::text NOT NULL,
    origin_provider text,
    CONSTRAINT categories_origin_source_check CHECK ((origin_source = ANY (ARRAY['admin'::text, 'provider'::text, 'unknown'::text]))),
    CONSTRAINT categories_status_check CHECK ((status = ANY (ARRAY['active'::text, 'hidden'::text])))
);

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_pkey PRIMARY KEY (id);

CREATE UNIQUE INDEX uq_categories_name_active ON public.categories USING btree (lower(name)) WHERE (deleted_at IS NULL);

CREATE UNIQUE INDEX uq_categories_slug_active ON public.categories USING btree (slug) WHERE (deleted_at IS NULL);

CREATE TRIGGER trg_categories_updated_at BEFORE UPDATE ON public.categories FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- funciones que usan sus triggers

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;
