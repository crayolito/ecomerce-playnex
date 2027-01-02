-- tabla: wallet_topups

-- generado de db/schema.sql (última migración 0061) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.wallet_topups (
    id uuid DEFAULT uuidv7() NOT NULL,
    user_id uuid NOT NULL,
    amount_bob numeric(14,2) NOT NULL,
    base_usdt numeric(14,2) NOT NULL,
    amount_usdt_expected numeric(20,8) NOT NULL,
    fx_rate_to_bob numeric(20,8) NOT NULL,
    note_code text NOT NULL,
    status text DEFAULT 'created'::text NOT NULL,
    provider_ref text,
    token_hash text NOT NULL,
    raw_confirmation jsonb,
    failure_reason text,
    review_reason text,
    reviewed_by uuid,
    reviewed_at timestamp with time zone,
    created_ip inet,
    expires_at timestamp with time zone NOT NULL,
    confirmed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_wallet_topups_confirmed CHECK (((status <> ALL (ARRAY['confirmed'::text, 'late_confirmed'::text])) OR ((confirmed_at IS NOT NULL) AND (provider_ref IS NOT NULL)))),
    CONSTRAINT ck_wallet_topups_mismatch CHECK (((status <> 'mismatch'::text) OR ((failure_reason IS NOT NULL) AND (btrim(failure_reason) <> ''::text)))),
    CONSTRAINT ck_wallet_topups_note_code_format CHECK ((note_code ~ '^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{5}$'::text)),
    CONSTRAINT ck_wallet_topups_rejected CHECK (((status <> 'rejected'::text) OR ((failure_reason IS NOT NULL) AND (btrim(failure_reason) <> ''::text)))),
    CONSTRAINT ck_wallet_topups_review CHECK (((status <> 'review'::text) OR ((review_reason IS NOT NULL) AND (btrim(review_reason) <> ''::text)))),
    CONSTRAINT ck_wallet_topups_reviewed CHECK (((reviewed_by IS NULL) OR (status = ANY (ARRAY['confirmed'::text, 'late_confirmed'::text, 'rejected'::text])))),
    CONSTRAINT ck_wallet_topups_status CHECK ((status = ANY (ARRAY['created'::text, 'pending'::text, 'confirmed'::text, 'late_confirmed'::text, 'expired'::text, 'mismatch'::text, 'review'::text, 'rejected'::text]))),
    CONSTRAINT wallet_topups_amount_bob_check CHECK ((amount_bob > (0)::numeric)),
    CONSTRAINT wallet_topups_amount_usdt_expected_check CHECK ((amount_usdt_expected > (0)::numeric)),
    CONSTRAINT wallet_topups_base_usdt_check CHECK ((base_usdt > (0)::numeric)),
    CONSTRAINT wallet_topups_fx_rate_to_bob_check CHECK ((fx_rate_to_bob > (0)::numeric))
);

ALTER TABLE ONLY public.wallet_topups
    ADD CONSTRAINT wallet_topups_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.wallet_topups
    ADD CONSTRAINT wallet_topups_token_hash_key UNIQUE (token_hash);

CREATE INDEX ix_wallet_topups_binance_match ON public.wallet_topups USING btree (amount_usdt_expected) WHERE (status = ANY (ARRAY['created'::text, 'pending'::text, 'expired'::text]));

CREATE INDEX ix_wallet_topups_review_queue ON public.wallet_topups USING btree (created_at, id) WHERE (status = 'review'::text);

CREATE INDEX ix_wallet_topups_user_created ON public.wallet_topups USING btree (user_id, created_at DESC);

CREATE UNIQUE INDEX uq_wallet_topups_one_open ON public.wallet_topups USING btree (user_id) WHERE (status = ANY (ARRAY['created'::text, 'pending'::text, 'review'::text]));

CREATE UNIQUE INDEX uq_wallet_topups_provider_ref ON public.wallet_topups USING btree (provider_ref) WHERE (provider_ref IS NOT NULL);

CREATE TRIGGER trg_wallet_topups_updated_at BEFORE UPDATE ON public.wallet_topups FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE ONLY public.wallet_topups
    ADD CONSTRAINT wallet_topups_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES public.users(id);

ALTER TABLE ONLY public.wallet_topups
    ADD CONSTRAINT wallet_topups_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);

-- funciones que usan sus triggers

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;
