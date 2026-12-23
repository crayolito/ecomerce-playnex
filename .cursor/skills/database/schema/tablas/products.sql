-- tabla: products

-- generado de db/schema.sql (última migración 0050) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.products (
    id uuid DEFAULT uuidv7() NOT NULL,
    category_id uuid,
    title text NOT NULL,
    slug text NOT NULL,
    description text,
    requirements text,
    instructions text,
    is_featured boolean DEFAULT false NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    status text DEFAULT 'hidden'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    is_new boolean DEFAULT false NOT NULL,
    description_html text,
    requirements_html text,
    requirements_title text,
    instructions_html text,
    instructions_title text,
    manual_fulfillment_type text,
    cover_category_id uuid,
    input_schema jsonb DEFAULT '[]'::jsonb NOT NULL,
    CONSTRAINT ck_products_input_schema_array CHECK ((jsonb_typeof(input_schema) = 'array'::text)),
    CONSTRAINT ck_products_manual_fulfillment_type CHECK (((manual_fulfillment_type IS NULL) OR (manual_fulfillment_type = ANY (ARRAY['account_pool'::text, 'code_pool'::text, 'manual_topup'::text])))),
    CONSTRAINT products_description_html_check CHECK ((octet_length(description_html) <= 20480)),
    CONSTRAINT products_instructions_html_check CHECK (((instructions_html IS NULL) OR (octet_length(instructions_html) <= 20480))),
    CONSTRAINT products_instructions_title_check CHECK (((instructions_title IS NULL) OR ((char_length(btrim(instructions_title)) >= 1) AND (char_length(btrim(instructions_title)) <= 120)))),
    CONSTRAINT products_requirements_html_check CHECK (((requirements_html IS NULL) OR (octet_length(requirements_html) <= 20480))),
    CONSTRAINT products_requirements_title_check CHECK (((requirements_title IS NULL) OR ((char_length(btrim(requirements_title)) >= 1) AND (char_length(btrim(requirements_title)) <= 120)))),
    CONSTRAINT products_status_check CHECK ((status = ANY (ARRAY['active'::text, 'hidden'::text])))
);

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_pkey PRIMARY KEY (id);

CREATE INDEX ix_products_category ON public.products USING btree (category_id) WHERE (deleted_at IS NULL);

CREATE INDEX ix_products_is_new ON public.products USING btree (is_new) WHERE is_new;

CREATE UNIQUE INDEX uq_products_slug_active ON public.products USING btree (slug) WHERE (deleted_at IS NULL);

CREATE UNIQUE INDEX uq_products_title_active ON public.products USING btree (lower(title)) WHERE (deleted_at IS NULL);

CREATE TRIGGER trg_products_updated_at BEFORE UPDATE ON public.products FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id);

ALTER TABLE ONLY public.products
    ADD CONSTRAINT products_cover_category_id_fkey FOREIGN KEY (cover_category_id) REFERENCES public.categories(id);

-- funciones que usan sus triggers

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;
