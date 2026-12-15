-- tabla: stock_units

-- generado de db/schema.sql (última migración 0030) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.stock_units (
    id uuid DEFAULT uuidv7() NOT NULL,
    variant_id uuid NOT NULL,
    batch_id uuid,
    payload_enc bytea NOT NULL,
    content_hash bytea NOT NULL,
    status text DEFAULT 'available'::text NOT NULL,
    order_item_id uuid,
    reserved_until timestamp with time zone,
    delivered_at timestamp with time zone,
    void_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_stock_reserved_ttl CHECK (((status <> 'reserved'::text) OR (reserved_until IS NOT NULL))),
    CONSTRAINT ck_stock_status_link CHECK ((((status = ANY (ARRAY['available'::text, 'void'::text])) AND (order_item_id IS NULL)) OR ((status = ANY (ARRAY['reserved'::text, 'delivered'::text])) AND (order_item_id IS NOT NULL)))),
    CONSTRAINT stock_units_status_check CHECK ((status = ANY (ARRAY['available'::text, 'reserved'::text, 'delivered'::text, 'void'::text])))
);

ALTER TABLE ONLY public.stock_units
    ADD CONSTRAINT stock_units_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.stock_units
    ADD CONSTRAINT stock_units_variant_id_content_hash_key UNIQUE (variant_id, content_hash);

CREATE INDEX ix_stock_available ON public.stock_units USING btree (variant_id, created_at) WHERE (status = 'available'::text);

CREATE INDEX ix_stock_order_item ON public.stock_units USING btree (order_item_id) WHERE (order_item_id IS NOT NULL);

CREATE INDEX ix_stock_reserved_expiry ON public.stock_units USING btree (reserved_until) WHERE (status = 'reserved'::text);

CREATE TRIGGER trg_stock_units_updated_at BEFORE UPDATE ON public.stock_units FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE ONLY public.stock_units
    ADD CONSTRAINT stock_units_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.stock_import_batches(id);

ALTER TABLE ONLY public.stock_units
    ADD CONSTRAINT stock_units_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES public.order_items(id);

ALTER TABLE ONLY public.stock_units
    ADD CONSTRAINT stock_units_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants(id);

-- funciones que usan sus triggers

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;
