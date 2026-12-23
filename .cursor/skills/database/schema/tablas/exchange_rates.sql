-- tabla: exchange_rates

-- generado de db/schema.sql (última migración 0050) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.exchange_rates (
    id uuid DEFAULT uuidv7() NOT NULL,
    base_currency character(3) DEFAULT 'USD'::bpchar NOT NULL,
    quote_currency character(3) DEFAULT 'BOB'::bpchar NOT NULL,
    rate numeric(14,6) NOT NULL,
    note text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT exchange_rates_rate_check CHECK ((rate > (0)::numeric))
);

ALTER TABLE ONLY public.exchange_rates
    ADD CONSTRAINT exchange_rates_pkey PRIMARY KEY (id);

CREATE INDEX ix_exchange_rates_pair_time ON public.exchange_rates USING btree (base_currency, quote_currency, created_at DESC);

CREATE TRIGGER trg_exchange_rates_append_only BEFORE DELETE OR UPDATE ON public.exchange_rates FOR EACH ROW EXECUTE FUNCTION public.forbid_mutation();

ALTER TABLE ONLY public.exchange_rates
    ADD CONSTRAINT exchange_rates_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);

-- funciones que usan sus triggers

CREATE FUNCTION public.forbid_mutation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION '% es append-only', TG_TABLE_NAME;
END $$;
