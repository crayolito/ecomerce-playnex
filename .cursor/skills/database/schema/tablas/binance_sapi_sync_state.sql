-- tabla: binance_sapi_sync_state

-- generado de db/schema.sql (última migración 0051) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.binance_sapi_sync_state (
    id boolean DEFAULT true NOT NULL,
    last_success_at timestamp with time zone,
    last_attempt_at timestamp with time zone,
    window_started_at timestamp with time zone,
    calls_in_window integer DEFAULT 0 NOT NULL,
    retry_after_until timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT binance_sapi_sync_state_calls_in_window_check CHECK ((calls_in_window >= 0)),
    CONSTRAINT binance_sapi_sync_state_id_check CHECK (id),
    CONSTRAINT ck_binance_sapi_sync_window CHECK ((((window_started_at IS NULL) AND (calls_in_window = 0)) OR (window_started_at IS NOT NULL)))
);

ALTER TABLE ONLY public.binance_sapi_sync_state
    ADD CONSTRAINT binance_sapi_sync_state_pkey PRIMARY KEY (id);

CREATE TRIGGER trg_binance_sapi_sync_state_updated_at BEFORE UPDATE ON public.binance_sapi_sync_state FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- funciones que usan sus triggers

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;
