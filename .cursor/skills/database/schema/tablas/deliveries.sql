-- tabla: deliveries

-- generado de db/schema.sql (última migración 0045) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.deliveries (
    id uuid DEFAULT uuidv7() NOT NULL,
    order_item_id uuid NOT NULL,
    source text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    content_enc bytea,
    delivered_by uuid,
    delivered_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_delivery_done CHECK (((status <> 'delivered'::text) OR ((content_enc IS NOT NULL) AND (delivered_at IS NOT NULL)))),
    CONSTRAINT ck_delivery_manual_actor CHECK (((source <> 'admin_manual'::text) OR (status <> 'delivered'::text) OR (delivered_by IS NOT NULL))),
    CONSTRAINT deliveries_source_check CHECK ((source = ANY (ARRAY['own_stock'::text, 'provider'::text, 'admin_manual'::text]))),
    CONSTRAINT deliveries_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'delivered'::text, 'failed'::text])))
);

ALTER TABLE ONLY public.deliveries
    ADD CONSTRAINT deliveries_pkey PRIMARY KEY (id);

CREATE INDEX ix_deliveries_item ON public.deliveries USING btree (order_item_id);

CREATE UNIQUE INDEX uq_deliveries_one_delivered ON public.deliveries USING btree (order_item_id) WHERE (status = 'delivered'::text);

CREATE TRIGGER trg_deliveries_updated_at BEFORE UPDATE ON public.deliveries FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE ONLY public.deliveries
    ADD CONSTRAINT deliveries_delivered_by_fkey FOREIGN KEY (delivered_by) REFERENCES public.users(id);

ALTER TABLE ONLY public.deliveries
    ADD CONSTRAINT deliveries_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES public.order_items(id);

-- funciones que usan sus triggers

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;
