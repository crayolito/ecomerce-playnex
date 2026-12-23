-- tabla: fraud_settings

-- generado de db/schema.sql (última migración 0052) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.fraud_settings (
    id boolean DEFAULT true NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    high_value_threshold_bob numeric(14,2),
    manual_review_threshold_bob numeric(14,2),
    delay_minutes integer DEFAULT 30 NOT NULL,
    score_delay_at integer DEFAULT 31 NOT NULL,
    score_hold_at integer DEFAULT 51 NOT NULL,
    points_high_value integer DEFAULT 30 NOT NULL,
    points_manual_review integer DEFAULT 20 NOT NULL,
    points_new_account integer DEFAULT 20 NOT NULL,
    points_first_purchase integer DEFAULT 10 NOT NULL,
    points_burst integer DEFAULT 15 NOT NULL,
    points_crypto integer DEFAULT 5 NOT NULL,
    points_ip_blocked integer DEFAULT 0 NOT NULL,
    points_disposable_email integer DEFAULT 0 NOT NULL,
    points_multi_account integer DEFAULT 0 NOT NULL,
    new_account_max_hours integer DEFAULT 24 NOT NULL,
    burst_window_minutes integer DEFAULT 60 NOT NULL,
    burst_count integer DEFAULT 3 NOT NULL,
    block_ip_enabled boolean DEFAULT false NOT NULL,
    block_disposable_email_enabled boolean DEFAULT false NOT NULL,
    multi_account_enabled boolean DEFAULT false NOT NULL,
    fingerprint_enabled boolean DEFAULT false NOT NULL,
    max_accounts_per_ip_24h integer DEFAULT 3 NOT NULL,
    max_accounts_per_fingerprint integer DEFAULT 1 NOT NULL,
    multi_account_window_hours integer DEFAULT 24 NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    high_value_threshold_usd numeric(14,2),
    manual_review_threshold_usd numeric(14,2),
    CONSTRAINT ck_fraud_bands CHECK ((score_hold_at >= score_delay_at)),
    CONSTRAINT ck_fraud_enable_thresholds CHECK (((enabled = false) OR ((high_value_threshold_usd IS NOT NULL) AND (manual_review_threshold_usd IS NOT NULL) AND (manual_review_threshold_usd >= high_value_threshold_usd)))),
    CONSTRAINT fraud_settings_burst_count_check CHECK ((burst_count > 0)),
    CONSTRAINT fraud_settings_burst_window_minutes_check CHECK ((burst_window_minutes > 0)),
    CONSTRAINT fraud_settings_delay_minutes_check CHECK (((delay_minutes >= 0) AND (delay_minutes <= 1440))),
    CONSTRAINT fraud_settings_high_value_threshold_bob_check CHECK (((high_value_threshold_bob IS NULL) OR (high_value_threshold_bob >= (0)::numeric))),
    CONSTRAINT fraud_settings_high_value_threshold_usd_check CHECK (((high_value_threshold_usd IS NULL) OR (high_value_threshold_usd >= (0)::numeric))),
    CONSTRAINT fraud_settings_id_check CHECK (id),
    CONSTRAINT fraud_settings_manual_review_threshold_bob_check CHECK (((manual_review_threshold_bob IS NULL) OR (manual_review_threshold_bob >= (0)::numeric))),
    CONSTRAINT fraud_settings_manual_review_threshold_usd_check CHECK (((manual_review_threshold_usd IS NULL) OR (manual_review_threshold_usd >= (0)::numeric))),
    CONSTRAINT fraud_settings_max_accounts_per_fingerprint_check CHECK ((max_accounts_per_fingerprint > 0)),
    CONSTRAINT fraud_settings_max_accounts_per_ip_24h_check CHECK ((max_accounts_per_ip_24h > 0)),
    CONSTRAINT fraud_settings_multi_account_window_hours_check CHECK ((multi_account_window_hours > 0)),
    CONSTRAINT fraud_settings_new_account_max_hours_check CHECK ((new_account_max_hours > 0)),
    CONSTRAINT fraud_settings_points_burst_check CHECK ((points_burst >= 0)),
    CONSTRAINT fraud_settings_points_crypto_check CHECK ((points_crypto >= 0)),
    CONSTRAINT fraud_settings_points_disposable_email_check CHECK ((points_disposable_email >= 0)),
    CONSTRAINT fraud_settings_points_first_purchase_check CHECK ((points_first_purchase >= 0)),
    CONSTRAINT fraud_settings_points_high_value_check CHECK ((points_high_value >= 0)),
    CONSTRAINT fraud_settings_points_ip_blocked_check CHECK ((points_ip_blocked >= 0)),
    CONSTRAINT fraud_settings_points_manual_review_check CHECK ((points_manual_review >= 0)),
    CONSTRAINT fraud_settings_points_multi_account_check CHECK ((points_multi_account >= 0)),
    CONSTRAINT fraud_settings_points_new_account_check CHECK ((points_new_account >= 0)),
    CONSTRAINT fraud_settings_score_delay_at_check CHECK ((score_delay_at >= 0)),
    CONSTRAINT fraud_settings_score_hold_at_check CHECK ((score_hold_at >= 0))
);

ALTER TABLE ONLY public.fraud_settings
    ADD CONSTRAINT fraud_settings_pkey PRIMARY KEY (id);

CREATE TRIGGER trg_fraud_settings_updated_at BEFORE UPDATE ON public.fraud_settings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE ONLY public.fraud_settings
    ADD CONSTRAINT fraud_settings_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id);

-- funciones que usan sus triggers

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;
