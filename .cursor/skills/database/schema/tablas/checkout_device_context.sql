-- tabla: checkout_device_context

-- generado de db/schema.sql (última migración 0040) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.checkout_device_context (
    id uuid DEFAULT uuidv7() NOT NULL,
    order_id uuid NOT NULL,
    fingerprint_hash text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT checkout_device_context_fingerprint_hash_check CHECK ((fingerprint_hash ~ '^[0-9a-f]{64}$'::text))
);

ALTER TABLE ONLY public.checkout_device_context
    ADD CONSTRAINT checkout_device_context_order_id_key UNIQUE (order_id);

ALTER TABLE ONLY public.checkout_device_context
    ADD CONSTRAINT checkout_device_context_pkey PRIMARY KEY (id);

CREATE INDEX ix_checkout_device_context_created ON public.checkout_device_context USING btree (created_at);

CREATE INDEX ix_checkout_device_context_hash ON public.checkout_device_context USING btree (fingerprint_hash);

ALTER TABLE ONLY public.checkout_device_context
    ADD CONSTRAINT checkout_device_context_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);
