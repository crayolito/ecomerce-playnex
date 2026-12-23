-- tabla: provider_categories

-- generado de db/schema.sql (última migración 0051) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.provider_categories (
    provider text NOT NULL,
    external_id text NOT NULL,
    name text NOT NULL,
    slug text,
    state boolean,
    product_count integer,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT provider_categories_product_count_check CHECK (((product_count IS NULL) OR (product_count >= 0)))
);

ALTER TABLE ONLY public.provider_categories
    ADD CONSTRAINT provider_categories_pkey PRIMARY KEY (provider, external_id);

CREATE INDEX ix_provider_categories_provider_name ON public.provider_categories USING btree (provider, name);
