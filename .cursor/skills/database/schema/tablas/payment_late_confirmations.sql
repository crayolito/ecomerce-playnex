-- tabla: payment_late_confirmations

-- generado de db/schema.sql (última migración 0045) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.payment_late_confirmations (
    id uuid DEFAULT uuidv7() NOT NULL,
    payment_id uuid NOT NULL,
    order_id uuid NOT NULL,
    reason text NOT NULL,
    source text NOT NULL,
    correlation_id text NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    resolved_by uuid,
    resolved_at timestamp with time zone,
    resolution_note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_late_discard_note CHECK (((status <> 'resolved_discarded'::text) OR ((resolution_note IS NOT NULL) AND (btrim(resolution_note) <> ''::text)))),
    CONSTRAINT ck_late_note_len CHECK (((resolution_note IS NULL) OR (char_length(resolution_note) <= 300))),
    CONSTRAINT ck_late_resolution_consistent CHECK ((((status = 'open'::text) AND (resolved_by IS NULL) AND (resolved_at IS NULL) AND (resolution_note IS NULL)) OR ((status <> 'open'::text) AND (resolved_by IS NOT NULL) AND (resolved_at IS NOT NULL)))),
    CONSTRAINT payment_late_confirmations_correlation_id_check CHECK ((btrim(correlation_id) <> ''::text)),
    CONSTRAINT payment_late_confirmations_reason_check CHECK ((reason = ANY (ARRAY['effective_expired'::text, 'order_expired'::text, 'order_cancelled'::text, 'order_not_payable'::text]))),
    CONSTRAINT payment_late_confirmations_source_check CHECK ((source = ANY (ARRAY['webhook'::text, 'poll'::text, 'admin_manual'::text, 'wallet'::text, 'internal'::text]))),
    CONSTRAINT payment_late_confirmations_status_check CHECK ((status = ANY (ARRAY['open'::text, 'resolved_fulfilled_manually'::text, 'resolved_refunded_externally'::text, 'resolved_discarded'::text])))
);

ALTER TABLE ONLY public.payment_late_confirmations
    ADD CONSTRAINT payment_late_confirmations_payment_id_key UNIQUE (payment_id);

ALTER TABLE ONLY public.payment_late_confirmations
    ADD CONSTRAINT payment_late_confirmations_pkey PRIMARY KEY (id);

CREATE INDEX ix_payment_late_open ON public.payment_late_confirmations USING btree (created_at, id) WHERE (status = 'open'::text);

ALTER TABLE ONLY public.payment_late_confirmations
    ADD CONSTRAINT payment_late_confirmations_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);

ALTER TABLE ONLY public.payment_late_confirmations
    ADD CONSTRAINT payment_late_confirmations_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.payments(id);

ALTER TABLE ONLY public.payment_late_confirmations
    ADD CONSTRAINT payment_late_confirmations_resolved_by_fkey FOREIGN KEY (resolved_by) REFERENCES public.users(id);
