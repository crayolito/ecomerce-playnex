-- tabla: provider_requests

-- generado de db/schema.sql (última migración 0061) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.provider_requests (
    id bigint NOT NULL,
    provider_order_id uuid,
    provider text NOT NULL,
    method text NOT NULL,
    endpoint text NOT NULL,
    status_code integer,
    duration_ms integer,
    correlation_id text,
    error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.provider_requests
    ADD CONSTRAINT provider_requests_pkey PRIMARY KEY (id);

CREATE INDEX ix_provider_requests_provider_time ON public.provider_requests USING btree (provider, created_at DESC);

CREATE INDEX ix_provider_requests_time ON public.provider_requests USING btree (created_at);

ALTER TABLE ONLY public.provider_requests
    ADD CONSTRAINT provider_requests_provider_order_id_fkey FOREIGN KEY (provider_order_id) REFERENCES public.provider_orders(id);
