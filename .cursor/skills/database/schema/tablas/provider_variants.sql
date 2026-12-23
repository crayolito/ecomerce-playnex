-- tabla: provider_variants

-- generado de db/schema.sql (última migración 0052) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.provider_variants (
    id uuid DEFAULT uuidv7() NOT NULL,
    provider text NOT NULL,
    external_price_id text NOT NULL,
    external_product_id text,
    external_title text,
    external_name text,
    currency character(3) DEFAULT 'USD'::bpchar NOT NULL,
    cost numeric(14,4) NOT NULL,
    stock integer,
    is_active boolean DEFAULT true NOT NULL,
    additional_fields jsonb,
    raw jsonb,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    missing_since timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    image_public_id text,
    image_hash text,
    cost_source_amount numeric(14,4),
    cost_source_currency text,
    category_external_ids text[] DEFAULT '{}'::text[] NOT NULL,
    validation_status text DEFAULT 'pending'::text NOT NULL,
    validation_reasons jsonb DEFAULT '[]'::jsonb NOT NULL,
    validated_at timestamp with time zone,
    CONSTRAINT provider_variants_cost_check CHECK ((cost >= (0)::numeric)),
    CONSTRAINT provider_variants_stock_check CHECK ((stock >= 0)),
    CONSTRAINT provider_variants_validation_status_check CHECK ((validation_status = ANY (ARRAY['valid'::text, 'invalid'::text, 'pending'::text])))
);

ALTER TABLE ONLY public.provider_variants
    ADD CONSTRAINT provider_variants_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.provider_variants
    ADD CONSTRAINT provider_variants_provider_external_price_id_key UNIQUE (provider, external_price_id);

CREATE INDEX ix_provider_variants_admin ON public.provider_variants USING btree (provider, missing_since NULLS FIRST, external_title, external_price_id);

CREATE INDEX ix_provider_variants_catalog_order ON public.provider_variants USING btree (provider, COALESCE(external_title, ''::text), external_price_id);

CREATE INDEX ix_provider_variants_categories ON public.provider_variants USING gin (category_external_ids);

CREATE INDEX ix_provider_variants_validation ON public.provider_variants USING btree (provider, validation_status);

CREATE TRIGGER trg_provider_variants_updated_at BEFORE UPDATE ON public.provider_variants FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- funciones que usan sus triggers

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;
