-- tabla: product_variants

-- generado de db/schema.sql (última migración 0040) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.product_variants (
    id uuid DEFAULT uuidv7() NOT NULL,
    product_id uuid NOT NULL,
    name text NOT NULL,
    sku text,
    fulfillment_type text NOT NULL,
    provider_variant_id uuid,
    price_mode text NOT NULL,
    list_price numeric(14,2) NOT NULL,
    commission_pct numeric(7,2),
    cost_amount numeric(14,4),
    cost_currency character(3),
    discount_pct numeric(5,2),
    discount_starts_at timestamp with time zone,
    discount_ends_at timestamp with time zone,
    reseller_price_override numeric(14,2),
    input_schema jsonb DEFAULT '[]'::jsonb NOT NULL,
    is_enabled boolean DEFAULT false NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    price_client_bob_mode text DEFAULT 'manual'::text NOT NULL,
    price_client_bob_amount numeric(14,2),
    price_client_bob_margin_pct numeric(8,4),
    price_client_usd_mode text DEFAULT 'manual'::text NOT NULL,
    price_client_usd_amount numeric(14,2),
    price_client_usd_margin_pct numeric(8,4),
    price_reseller_bob_mode text DEFAULT 'manual'::text NOT NULL,
    price_reseller_bob_amount numeric(14,2),
    price_reseller_bob_margin_pct numeric(8,4),
    price_reseller_usd_mode text DEFAULT 'manual'::text NOT NULL,
    price_reseller_usd_amount numeric(14,2),
    price_reseller_usd_margin_pct numeric(8,4),
    stock_quantity integer,
    CONSTRAINT ck_price_client_bob_amount CHECK (((price_client_bob_amount IS NULL) OR (price_client_bob_amount >= (0)::numeric))),
    CONSTRAINT ck_price_client_bob_margin CHECK (((price_client_bob_margin_pct IS NULL) OR (price_client_bob_margin_pct >= (0)::numeric))),
    CONSTRAINT ck_price_client_bob_mode CHECK ((price_client_bob_mode = ANY (ARRAY['manual'::text, 'derived'::text]))),
    CONSTRAINT ck_price_client_usd_amount CHECK (((price_client_usd_amount IS NULL) OR (price_client_usd_amount >= (0)::numeric))),
    CONSTRAINT ck_price_client_usd_margin CHECK (((price_client_usd_margin_pct IS NULL) OR (price_client_usd_margin_pct >= (0)::numeric))),
    CONSTRAINT ck_price_client_usd_mode CHECK ((price_client_usd_mode = ANY (ARRAY['manual'::text, 'derived'::text]))),
    CONSTRAINT ck_price_reseller_bob_amount CHECK (((price_reseller_bob_amount IS NULL) OR (price_reseller_bob_amount >= (0)::numeric))),
    CONSTRAINT ck_price_reseller_bob_margin CHECK (((price_reseller_bob_margin_pct IS NULL) OR (price_reseller_bob_margin_pct >= (0)::numeric))),
    CONSTRAINT ck_price_reseller_bob_mode CHECK ((price_reseller_bob_mode = ANY (ARRAY['manual'::text, 'derived'::text]))),
    CONSTRAINT ck_price_reseller_usd_amount CHECK (((price_reseller_usd_amount IS NULL) OR (price_reseller_usd_amount >= (0)::numeric))),
    CONSTRAINT ck_price_reseller_usd_margin CHECK (((price_reseller_usd_margin_pct IS NULL) OR (price_reseller_usd_margin_pct >= (0)::numeric))),
    CONSTRAINT ck_price_reseller_usd_mode CHECK ((price_reseller_usd_mode = ANY (ARRAY['manual'::text, 'derived'::text]))),
    CONSTRAINT ck_variant_cost_pair CHECK (((cost_amount IS NULL) = (cost_currency IS NULL))),
    CONSTRAINT ck_variant_discount_window CHECK (((discount_starts_at IS NULL) OR (discount_ends_at IS NULL) OR (discount_ends_at > discount_starts_at))),
    CONSTRAINT ck_variant_provider_link CHECK ((((fulfillment_type = ANY (ARRAY['provider_code'::text, 'provider_topup'::text])) AND (provider_variant_id IS NOT NULL)) OR ((fulfillment_type = ANY (ARRAY['own_stock'::text, 'manual_chat'::text])) AND (provider_variant_id IS NULL)))),
    CONSTRAINT product_variants_commission_pct_check CHECK ((commission_pct >= (0)::numeric)),
    CONSTRAINT product_variants_cost_amount_check CHECK ((cost_amount >= (0)::numeric)),
    CONSTRAINT product_variants_cost_currency_check CHECK ((cost_currency = ANY (ARRAY['USD'::bpchar, 'BOB'::bpchar]))),
    CONSTRAINT product_variants_discount_pct_check CHECK (((discount_pct > (0)::numeric) AND (discount_pct < (100)::numeric))),
    CONSTRAINT product_variants_fulfillment_type_check CHECK ((fulfillment_type = ANY (ARRAY['own_stock'::text, 'manual_chat'::text, 'provider_code'::text, 'provider_topup'::text]))),
    CONSTRAINT product_variants_list_price_check CHECK ((list_price >= (0)::numeric)),
    CONSTRAINT product_variants_price_mode_check CHECK ((price_mode = ANY (ARRAY['fixed'::text, 'commission'::text]))),
    CONSTRAINT product_variants_reseller_price_override_check CHECK ((reseller_price_override >= (0)::numeric)),
    CONSTRAINT product_variants_stock_quantity_check CHECK (((stock_quantity IS NULL) OR (stock_quantity >= 0)))
);

ALTER TABLE ONLY public.product_variants
    ADD CONSTRAINT product_variants_pkey PRIMARY KEY (id);

CREATE INDEX ix_variants_product ON public.product_variants USING btree (product_id) WHERE (deleted_at IS NULL);

CREATE UNIQUE INDEX uq_variants_name_active ON public.product_variants USING btree (product_id, lower(name)) WHERE (deleted_at IS NULL);

CREATE UNIQUE INDEX uq_variants_provider_active ON public.product_variants USING btree (provider_variant_id) WHERE ((deleted_at IS NULL) AND (provider_variant_id IS NOT NULL));

CREATE TRIGGER trg_product_variants_updated_at BEFORE UPDATE ON public.product_variants FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE ONLY public.product_variants
    ADD CONSTRAINT product_variants_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id);

ALTER TABLE ONLY public.product_variants
    ADD CONSTRAINT product_variants_provider_variant_id_fkey FOREIGN KEY (provider_variant_id) REFERENCES public.provider_variants(id);

-- funciones que usan sus triggers

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;
