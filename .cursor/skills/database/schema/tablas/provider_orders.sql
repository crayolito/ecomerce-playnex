-- tabla: provider_orders

-- generado de db/schema.sql (última migración 0061) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.provider_orders (
    id uuid DEFAULT uuidv7() NOT NULL,
    order_item_id uuid NOT NULL,
    provider text NOT NULL,
    attempt_no integer DEFAULT 1 NOT NULL,
    idempotency_key text NOT NULL,
    external_order_id text,
    status text DEFAULT 'pending'::text NOT NULL,
    cost_total_usd numeric(14,4),
    request_payload jsonb,
    response_payload jsonb,
    correlation_id text,
    last_error text,
    retry_count integer DEFAULT 0 NOT NULL,
    next_retry_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT provider_orders_attempt_no_check CHECK ((attempt_no > 0)),
    CONSTRAINT provider_orders_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'processing'::text, 'completed'::text, 'failed'::text, 'unknown'::text, 'requires_action'::text])))
);

ALTER TABLE ONLY public.provider_orders
    ADD CONSTRAINT provider_orders_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.provider_orders
    ADD CONSTRAINT provider_orders_provider_idempotency_key_key UNIQUE (provider, idempotency_key);

CREATE INDEX ix_provider_orders_failures ON public.provider_orders USING btree (provider, updated_at DESC) WHERE (status = ANY (ARRAY['failed'::text, 'requires_action'::text]));

CREATE INDEX ix_provider_orders_failures_time ON public.provider_orders USING btree (updated_at DESC) WHERE (status = ANY (ARRAY['failed'::text, 'requires_action'::text]));

CREATE INDEX ix_provider_orders_provider_created ON public.provider_orders USING btree (provider, created_at DESC, id DESC);

CREATE INDEX ix_provider_orders_provider_item_created ON public.provider_orders USING btree (provider, order_item_id, created_at DESC);

CREATE INDEX ix_provider_orders_work ON public.provider_orders USING btree (provider, next_retry_at) WHERE (status = ANY (ARRAY['pending'::text, 'processing'::text, 'unknown'::text]));

CREATE UNIQUE INDEX uq_provider_orders_external ON public.provider_orders USING btree (provider, external_order_id) WHERE (external_order_id IS NOT NULL);

CREATE UNIQUE INDEX uq_provider_orders_one_live ON public.provider_orders USING btree (order_item_id) WHERE (status = ANY (ARRAY['pending'::text, 'processing'::text, 'completed'::text, 'unknown'::text]));

CREATE TRIGGER trg_provider_orders_updated_at BEFORE UPDATE ON public.provider_orders FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE ONLY public.provider_orders
    ADD CONSTRAINT provider_orders_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES public.order_items(id);

-- funciones que usan sus triggers

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;
