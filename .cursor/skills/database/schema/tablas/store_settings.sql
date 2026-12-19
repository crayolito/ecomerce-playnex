-- tabla: store_settings

-- generado de db/schema.sql (última migración 0043) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.store_settings (
    id boolean DEFAULT true NOT NULL,
    reseller_discount_pct numeric(5,2) DEFAULT 0 NOT NULL,
    default_commission_pct numeric(7,2) DEFAULT 0 NOT NULL,
    min_margin_pct numeric(7,2) DEFAULT 0 NOT NULL,
    price_rounding_step numeric(6,2) DEFAULT 0.50 NOT NULL,
    provider_low_balance_usd numeric(14,2),
    low_stock_threshold integer DEFAULT 3 NOT NULL,
    reservation_ttl_minutes integer DEFAULT 15 NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    manual_fulfillment_alert_minutes integer DEFAULT 20 NOT NULL,
    support_email public.citext,
    support_whatsapp text,
    default_currency character(3) DEFAULT 'BOB'::bpchar NOT NULL,
    CONSTRAINT ck_settings_manual_alert_minutes CHECK (((manual_fulfillment_alert_minutes >= 15) AND (manual_fulfillment_alert_minutes <= 30))),
    CONSTRAINT ck_settings_support_whatsapp_e164 CHECK (((support_whatsapp IS NULL) OR (support_whatsapp ~ '^\+[1-9][0-9]{7,14}$'::text))),
    CONSTRAINT store_settings_default_commission_pct_check CHECK ((default_commission_pct >= (0)::numeric)),
    CONSTRAINT store_settings_default_currency_check CHECK ((default_currency = ANY (ARRAY['BOB'::bpchar, 'USD'::bpchar]))),
    CONSTRAINT store_settings_id_check CHECK (id),
    CONSTRAINT store_settings_low_stock_threshold_check CHECK ((low_stock_threshold >= 0)),
    CONSTRAINT store_settings_min_margin_pct_check CHECK ((min_margin_pct >= (0)::numeric)),
    CONSTRAINT store_settings_price_rounding_step_check CHECK ((price_rounding_step > (0)::numeric)),
    CONSTRAINT store_settings_reseller_discount_pct_check CHECK (((reseller_discount_pct >= (0)::numeric) AND (reseller_discount_pct < (100)::numeric))),
    CONSTRAINT store_settings_reservation_ttl_minutes_check CHECK ((reservation_ttl_minutes > 0))
);

ALTER TABLE ONLY public.store_settings
    ADD CONSTRAINT store_settings_pkey PRIMARY KEY (id);

CREATE TRIGGER trg_store_settings_updated_at BEFORE UPDATE ON public.store_settings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE ONLY public.store_settings
    ADD CONSTRAINT store_settings_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id);

-- funciones que usan sus triggers

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;
