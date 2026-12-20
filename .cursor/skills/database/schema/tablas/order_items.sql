-- tabla: order_items

-- generado de db/schema.sql (última migración 0046) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.order_items (
    id uuid DEFAULT uuidv7() NOT NULL,
    order_id uuid NOT NULL,
    variant_id uuid NOT NULL,
    product_title text NOT NULL,
    variant_name text NOT NULL,
    fulfillment_type text NOT NULL,
    quantity integer NOT NULL,
    list_price numeric(14,2) NOT NULL,
    promo_discount_pct numeric(5,2) DEFAULT 0 NOT NULL,
    reseller_discount_pct numeric(5,2) DEFAULT 0 NOT NULL,
    unit_price numeric(14,2) NOT NULL,
    line_total numeric(14,2) NOT NULL,
    cost_amount numeric(14,4),
    cost_currency character(3),
    cost_fx_rate numeric(14,6),
    cost_bob numeric(14,2),
    input_data jsonb DEFAULT '{}'::jsonb NOT NULL,
    fulfillment_status text DEFAULT 'pending'::text NOT NULL,
    failure_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_item_line_total CHECK ((line_total = (unit_price * (quantity)::numeric))),
    CONSTRAINT order_items_fulfillment_status_check CHECK ((fulfillment_status = ANY (ARRAY['pending'::text, 'reserved'::text, 'processing'::text, 'awaiting_manual'::text, 'delivered'::text, 'failed'::text, 'cancelled'::text]))),
    CONSTRAINT order_items_fulfillment_type_check CHECK ((fulfillment_type = ANY (ARRAY['own_stock'::text, 'manual_chat'::text, 'provider_code'::text, 'provider_topup'::text]))),
    CONSTRAINT order_items_line_total_check CHECK ((line_total >= (0)::numeric)),
    CONSTRAINT order_items_list_price_check CHECK ((list_price >= (0)::numeric)),
    CONSTRAINT order_items_quantity_check CHECK ((quantity > 0)),
    CONSTRAINT order_items_unit_price_check CHECK ((unit_price >= (0)::numeric))
);

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_pkey PRIMARY KEY (id);

CREATE INDEX ix_order_items_awaiting_manual ON public.order_items USING btree (updated_at) WHERE (fulfillment_status = 'awaiting_manual'::text);

CREATE INDEX ix_order_items_failed ON public.order_items USING btree (updated_at) WHERE (fulfillment_status = 'failed'::text);

CREATE INDEX ix_order_items_open ON public.order_items USING btree (fulfillment_status) WHERE (fulfillment_status = ANY (ARRAY['processing'::text, 'awaiting_manual'::text, 'failed'::text]));

CREATE INDEX ix_order_items_order ON public.order_items USING btree (order_id);

CREATE INDEX ix_order_items_variant ON public.order_items USING btree (variant_id);

CREATE TRIGGER trg_order_items_updated_at BEFORE UPDATE ON public.order_items FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);

ALTER TABLE ONLY public.order_items
    ADD CONSTRAINT order_items_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants(id);

-- funciones que usan sus triggers

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;
