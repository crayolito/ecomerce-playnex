-- tabla: provider_sync_runs

-- generado de db/schema.sql (última migración 0061) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.provider_sync_runs (
    id uuid DEFAULT uuidv7() NOT NULL,
    provider text NOT NULL,
    status text DEFAULT 'running'::text NOT NULL,
    items_seen integer,
    items_changed integer,
    balance numeric(14,2),
    error text,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    trigger text DEFAULT 'cron'::text NOT NULL,
    requested_by uuid,
    CONSTRAINT provider_sync_runs_status_check CHECK ((status = ANY (ARRAY['running'::text, 'ok'::text, 'failed'::text]))),
    CONSTRAINT provider_sync_runs_trigger_check CHECK ((trigger = ANY (ARRAY['cron'::text, 'manual'::text])))
);

ALTER TABLE ONLY public.provider_sync_runs
    ADD CONSTRAINT provider_sync_runs_pkey PRIMARY KEY (id);

CREATE INDEX ix_provider_sync_runs_failed_started ON public.provider_sync_runs USING btree (provider, started_at DESC) WHERE (status = 'failed'::text);

CREATE INDEX ix_provider_sync_runs_ok_finished ON public.provider_sync_runs USING btree (provider, finished_at DESC) WHERE (status = 'ok'::text);

CREATE INDEX ix_provider_sync_runs_provider_trigger_started ON public.provider_sync_runs USING btree (provider, trigger, started_at DESC);

CREATE INDEX ix_provider_sync_runs_running ON public.provider_sync_runs USING btree (provider) WHERE (status = 'running'::text);

CREATE INDEX ix_provider_sync_runs_time ON public.provider_sync_runs USING btree (provider, started_at DESC);

ALTER TABLE ONLY public.provider_sync_runs
    ADD CONSTRAINT provider_sync_runs_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.users(id);
