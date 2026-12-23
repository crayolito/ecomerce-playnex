-- tabla: fraud_decisions

-- generado de db/schema.sql (última migración 0051) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.fraud_decisions (
    id uuid DEFAULT uuidv7() NOT NULL,
    order_id uuid NOT NULL,
    payment_id uuid,
    kind text NOT NULL,
    outcome text,
    score integer,
    signal_codes text[] DEFAULT '{}'::text[] NOT NULL,
    amount_bob numeric(14,2),
    currency character(3),
    amount_original numeric(14,2),
    fx_rate_to_bob numeric(14,6),
    settings_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
    actor_type text DEFAULT 'system'::text NOT NULL,
    actor_user_id uuid,
    reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_fraud_decisions_actor CHECK ((((actor_type = 'system'::text) AND (actor_user_id IS NULL)) OR ((actor_type = 'user'::text) AND (actor_user_id IS NOT NULL)))),
    CONSTRAINT ck_fraud_decisions_outcome CHECK ((((kind = 'assessment'::text) AND (outcome IS NOT NULL)) OR ((kind = 'skipped'::text) AND (outcome = 'normal'::text)) OR ((kind = 'assessment_failed'::text) AND (outcome = 'retencion'::text)) OR (kind = ANY (ARRAY['delay_released'::text, 'approved'::text, 'rejected'::text])))),
    CONSTRAINT ck_fraud_decisions_reject_reason CHECK (((kind <> 'rejected'::text) OR ((reason IS NOT NULL) AND (length(btrim(reason)) > 0)))),
    CONSTRAINT fraud_decisions_actor_type_check CHECK ((actor_type = ANY (ARRAY['system'::text, 'user'::text]))),
    CONSTRAINT fraud_decisions_amount_bob_check CHECK ((amount_bob >= (0)::numeric)),
    CONSTRAINT fraud_decisions_amount_original_check CHECK ((amount_original >= (0)::numeric)),
    CONSTRAINT fraud_decisions_currency_check CHECK ((currency = ANY (ARRAY['BOB'::bpchar, 'USD'::bpchar]))),
    CONSTRAINT fraud_decisions_fx_rate_to_bob_check CHECK ((fx_rate_to_bob > (0)::numeric)),
    CONSTRAINT fraud_decisions_kind_check CHECK ((kind = ANY (ARRAY['assessment'::text, 'skipped'::text, 'delay_released'::text, 'approved'::text, 'rejected'::text, 'assessment_failed'::text]))),
    CONSTRAINT fraud_decisions_outcome_check CHECK ((outcome = ANY (ARRAY['normal'::text, 'demora'::text, 'retencion'::text]))),
    CONSTRAINT fraud_decisions_score_check CHECK ((score >= 0))
);

ALTER TABLE ONLY public.fraud_decisions
    ADD CONSTRAINT fraud_decisions_pkey PRIMARY KEY (id);

CREATE INDEX ix_fraud_decisions_open_queue ON public.fraud_decisions USING btree (created_at) WHERE ((kind = ANY (ARRAY['assessment'::text, 'assessment_failed'::text])) AND (outcome = ANY (ARRAY['demora'::text, 'retencion'::text])));

CREATE INDEX ix_fraud_decisions_order ON public.fraud_decisions USING btree (order_id, created_at DESC);

CREATE UNIQUE INDEX uq_fraud_decisions_assessment_per_order ON public.fraud_decisions USING btree (order_id) WHERE (kind = ANY (ARRAY['assessment'::text, 'skipped'::text, 'assessment_failed'::text]));

CREATE UNIQUE INDEX uq_fraud_decisions_resolution_per_order ON public.fraud_decisions USING btree (order_id) WHERE (kind = ANY (ARRAY['approved'::text, 'rejected'::text, 'delay_released'::text]));

CREATE TRIGGER trg_fraud_decisions_append_only BEFORE DELETE OR UPDATE ON public.fraud_decisions FOR EACH ROW EXECUTE FUNCTION public.forbid_mutation();

ALTER TABLE ONLY public.fraud_decisions
    ADD CONSTRAINT fraud_decisions_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES public.users(id);

ALTER TABLE ONLY public.fraud_decisions
    ADD CONSTRAINT fraud_decisions_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);

ALTER TABLE ONLY public.fraud_decisions
    ADD CONSTRAINT fraud_decisions_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.payments(id);

-- funciones que usan sus triggers

CREATE FUNCTION public.forbid_mutation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION '% es append-only', TG_TABLE_NAME;
END $$;
