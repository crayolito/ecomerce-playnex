-- tabla: orders

-- generado de db/schema.sql (última migración 0061) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.orders (
    id uuid DEFAULT uuidv7() NOT NULL,
    public_code text DEFAULT ('PX-'::text || lpad((nextval('public.order_code_seq'::regclass))::text, 6, '0'::text)) NOT NULL,
    user_id uuid,
    guest_email public.citext,
    guest_phone text,
    buyer_type text NOT NULL,
    access_token_hash bytea,
    status text DEFAULT 'pending_payment'::text NOT NULL,
    needs_attention boolean DEFAULT false NOT NULL,
    currency character(3) DEFAULT 'BOB'::bpchar NOT NULL,
    subtotal numeric(14,2) NOT NULL,
    discount_total numeric(14,2) DEFAULT 0 NOT NULL,
    total numeric(14,2) NOT NULL,
    expires_at timestamp with time zone,
    paid_at timestamp with time zone,
    completed_at timestamp with time zone,
    created_ip inet,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    price_audience text NOT NULL,
    fx_rate_to_bob numeric(14,6) NOT NULL,
    origin text DEFAULT 'storefront'::text NOT NULL,
    created_by_admin_id uuid,
    price_region text,
    CONSTRAINT ck_order_buyer CHECK ((((buyer_type = 'guest'::text) AND (user_id IS NULL) AND (guest_email IS NOT NULL)) OR ((buyer_type <> 'guest'::text) AND (user_id IS NOT NULL)))),
    CONSTRAINT ck_order_total CHECK ((total = (subtotal - discount_total))),
    CONSTRAINT ck_orders_currency CHECK ((currency = ANY (ARRAY['BOB'::bpchar, 'USD'::bpchar]))),
    CONSTRAINT ck_orders_fx_rate_to_bob CHECK ((fx_rate_to_bob > (0)::numeric)),
    CONSTRAINT ck_orders_price_audience CHECK ((price_audience = ANY (ARRAY['client'::text, 'reseller'::text]))),
    CONSTRAINT ck_orders_price_region CHECK (((price_region IS NULL) OR (price_region = ANY (ARRAY['bolivia'::text, 'foreign'::text])))),
    CONSTRAINT orders_buyer_type_check CHECK ((buyer_type = ANY (ARRAY['guest'::text, 'customer'::text, 'reseller'::text]))),
    CONSTRAINT orders_discount_total_check CHECK ((discount_total >= (0)::numeric)),
    CONSTRAINT orders_origin_check CHECK ((origin = ANY (ARRAY['storefront'::text, 'admin'::text]))),
    CONSTRAINT orders_status_check CHECK ((status = ANY (ARRAY['pending_payment'::text, 'paid'::text, 'fulfilling'::text, 'completed'::text, 'expired'::text, 'cancelled'::text]))),
    CONSTRAINT orders_subtotal_check CHECK ((subtotal >= (0)::numeric)),
    CONSTRAINT orders_total_check CHECK ((total >= (0)::numeric))
);

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_access_token_hash_key UNIQUE (access_token_hash);

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_public_code_key UNIQUE (public_code);

CREATE INDEX ix_orders_attention ON public.orders USING btree (created_at) WHERE needs_attention;

CREATE INDEX ix_orders_created_by_admin ON public.orders USING btree (created_by_admin_id) WHERE (created_by_admin_id IS NOT NULL);

CREATE INDEX ix_orders_created_id ON public.orders USING btree (created_at DESC, id DESC);

CREATE INDEX ix_orders_guest_email ON public.orders USING btree (guest_email) WHERE (guest_email IS NOT NULL);

CREATE INDEX ix_orders_origin ON public.orders USING btree (origin);

CREATE INDEX ix_orders_paid_effective_time ON public.orders USING btree (COALESCE(paid_at, created_at) DESC) WHERE (status = ANY (ARRAY['paid'::text, 'fulfilling'::text, 'completed'::text]));

CREATE INDEX ix_orders_pending_expiry ON public.orders USING btree (expires_at) WHERE (status = 'pending_payment'::text);

CREATE INDEX ix_orders_status_created_id ON public.orders USING btree (status, created_at DESC, id DESC);

CREATE INDEX ix_orders_user ON public.orders USING btree (user_id, created_at DESC);

CREATE TRIGGER trg_orders_updated_at BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_created_by_admin_id_fkey FOREIGN KEY (created_by_admin_id) REFERENCES public.users(id);

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);

-- funciones que usan sus triggers

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;
