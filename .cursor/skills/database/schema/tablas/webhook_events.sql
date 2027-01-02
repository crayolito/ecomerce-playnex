-- tabla: webhook_events

-- generado de db/schema.sql (última migración 0061) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.webhook_events (
    id bigint NOT NULL,
    source text NOT NULL,
    event_id text NOT NULL,
    event_type text,
    payment_id uuid,
    provider_order_id uuid,
    received_at timestamp with time zone DEFAULT now() NOT NULL,
    processed_at timestamp with time zone,
    processing_error text,
    body_sha256 bytea NOT NULL,
    body_bytes integer,
    body_redacted jsonb
);

ALTER TABLE ONLY public.webhook_events
    ADD CONSTRAINT webhook_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.webhook_events
    ADD CONSTRAINT webhook_events_source_event_id_key UNIQUE (source, event_id);

CREATE INDEX ix_webhook_events_pending ON public.webhook_events USING btree (received_at) WHERE (processed_at IS NULL);

CREATE INDEX ix_webhook_events_purgeable ON public.webhook_events USING btree (received_at) WHERE ((processed_at IS NOT NULL) OR (processing_error IS NOT NULL));

CREATE INDEX ix_webhook_events_source_pending ON public.webhook_events USING btree (source, received_at) WHERE (processed_at IS NULL);

ALTER TABLE ONLY public.webhook_events
    ADD CONSTRAINT webhook_events_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.payments(id);

ALTER TABLE ONLY public.webhook_events
    ADD CONSTRAINT webhook_events_provider_order_id_fkey FOREIGN KEY (provider_order_id) REFERENCES public.provider_orders(id);

--
-- PostgreSQL database dump complete
--

\unrestrict dbmate
