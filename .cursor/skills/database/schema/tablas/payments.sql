-- tabla: payments

-- generado de db/schema.sql (última migración 0061) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.payments (
    id uuid DEFAULT uuidv7() NOT NULL,
    order_id uuid NOT NULL,
    method_code text NOT NULL,
    status text DEFAULT 'created'::text NOT NULL,
    currency text NOT NULL,
    amount_expected numeric(20,8) NOT NULL,
    amount_received numeric(20,8),
    amount_bob numeric(14,2) NOT NULL,
    rate_to_bob numeric(20,8),
    provider_ref text,
    checkout_url text,
    qr_payload text,
    expires_at timestamp with time zone,
    confirmed_at timestamp with time zone,
    raw_confirmation jsonb,
    failure_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    note_code text,
    CONSTRAINT ck_payment_confirmed CHECK (((status <> 'confirmed'::text) OR ((confirmed_at IS NOT NULL) AND (amount_received IS NOT NULL)))),
    CONSTRAINT ck_payment_late_confirmed CHECK (((status <> 'late_confirmed'::text) OR ((confirmed_at IS NOT NULL) AND (amount_received IS NOT NULL)))),
    CONSTRAINT ck_payments_note_code_format CHECK (((note_code IS NULL) OR (note_code ~ '^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{5}$'::text))),
    CONSTRAINT payments_amount_expected_check CHECK ((amount_expected > (0)::numeric)),
    CONSTRAINT payments_status_check CHECK ((status = ANY (ARRAY['created'::text, 'pending'::text, 'confirmed'::text, 'failed'::text, 'expired'::text, 'mismatch'::text, 'late_confirmed'::text])))
);

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_pkey PRIMARY KEY (id);

CREATE INDEX ix_payments_binance_sapi_match ON public.payments USING btree (amount_expected) WHERE ((method_code = 'binance_pay'::text) AND (note_code IS NOT NULL));

CREATE INDEX ix_payments_confirmed_method_time ON public.payments USING btree (method_code, confirmed_at DESC) WHERE (status = 'confirmed'::text);

CREATE INDEX ix_payments_open ON public.payments USING btree (expires_at) WHERE (status = ANY (ARRAY['created'::text, 'pending'::text]));

CREATE INDEX ix_payments_open_method_time ON public.payments USING btree (method_code, created_at, id) WHERE (status = ANY (ARRAY['created'::text, 'pending'::text]));

CREATE INDEX ix_payments_order ON public.payments USING btree (order_id);

CREATE UNIQUE INDEX uq_payments_one_confirmed ON public.payments USING btree (order_id) WHERE (status = 'confirmed'::text);

CREATE UNIQUE INDEX uq_payments_one_open ON public.payments USING btree (order_id) WHERE (status = ANY (ARRAY['created'::text, 'pending'::text]));

CREATE UNIQUE INDEX uq_payments_provider_ref ON public.payments USING btree (method_code, provider_ref) WHERE (provider_ref IS NOT NULL);

CREATE TRIGGER trg_payments_updated_at BEFORE UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_method_code_fkey FOREIGN KEY (method_code) REFERENCES public.payment_methods(code);

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);

-- funciones que usan sus triggers

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;
