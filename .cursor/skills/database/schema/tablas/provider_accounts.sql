-- tabla: provider_accounts

-- generado de db/schema.sql (última migración 0061) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.provider_accounts (
    provider text NOT NULL,
    display_name text NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    cost_currency text DEFAULT 'USD'::text NOT NULL,
    credits_usd_rate numeric(14,6),
    balance_amount numeric(14,4),
    low_balance_threshold numeric(14,4),
    balance_checked_at timestamp with time zone,
    low_balance_alerted_at timestamp with time zone,
    sync_interval_minutes integer DEFAULT 120 NOT NULL,
    stale_after_intervals integer DEFAULT 3 NOT NULL,
    has_webhooks boolean DEFAULT false NOT NULL,
    idempotency_window_seconds integer,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    breaker_failure_threshold integer DEFAULT 5 NOT NULL,
    breaker_consecutive_failures integer DEFAULT 0 NOT NULL,
    breaker_opened_at timestamp with time zone,
    breaker_probe_at timestamp with time zone,
    breaker_probe_ok_at timestamp with time zone,
    max_orders_per_minute integer,
    max_order_age_minutes integer DEFAULT 1440 NOT NULL,
    CONSTRAINT ck_provider_accounts_rate CHECK (((cost_currency <> 'CREDITS'::text) OR (credits_usd_rate IS NOT NULL))),
    CONSTRAINT provider_accounts_breaker_failure_threshold_check CHECK ((breaker_failure_threshold > 0)),
    CONSTRAINT provider_accounts_cost_currency_check CHECK ((cost_currency = ANY (ARRAY['USD'::text, 'CREDITS'::text]))),
    CONSTRAINT provider_accounts_credits_usd_rate_check CHECK (((credits_usd_rate IS NULL) OR (credits_usd_rate > (0)::numeric))),
    CONSTRAINT provider_accounts_idempotency_window_seconds_check CHECK (((idempotency_window_seconds IS NULL) OR (idempotency_window_seconds > 0))),
    CONSTRAINT provider_accounts_max_order_age_minutes_check CHECK ((max_order_age_minutes > 0)),
    CONSTRAINT provider_accounts_max_orders_per_minute_check CHECK (((max_orders_per_minute IS NULL) OR (max_orders_per_minute > 0))),
    CONSTRAINT provider_accounts_provider_check CHECK ((provider ~ '^[a-z][a-z0-9_]{1,31}$'::text)),
    CONSTRAINT provider_accounts_stale_after_intervals_check CHECK (((stale_after_intervals >= 1) AND (stale_after_intervals <= 24))),
    CONSTRAINT provider_accounts_sync_interval_minutes_check CHECK (((sync_interval_minutes >= 30) AND (sync_interval_minutes <= 480)))
);

ALTER TABLE ONLY public.provider_accounts
    ADD CONSTRAINT provider_accounts_pkey PRIMARY KEY (provider);
