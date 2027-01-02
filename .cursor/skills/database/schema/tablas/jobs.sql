-- tabla: jobs

-- generado de db/schema.sql (última migración 0061) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.jobs (
    id bigint NOT NULL,
    queue text NOT NULL,
    type text NOT NULL,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    run_at timestamp with time zone DEFAULT now() NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    max_attempts integer DEFAULT 8 NOT NULL,
    locked_at timestamp with time zone,
    locked_by text,
    dedup_key text,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    CONSTRAINT jobs_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'processing'::text, 'done'::text, 'dead'::text])))
);

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT jobs_pkey PRIMARY KEY (id);

CREATE INDEX ix_jobs_dedup_key ON public.jobs USING btree (dedup_key) WHERE (dedup_key IS NOT NULL);

CREATE INDEX ix_jobs_ready ON public.jobs USING btree (queue, run_at) WHERE (status = 'pending'::text);

CREATE INDEX ix_jobs_stuck ON public.jobs USING btree (locked_at) WHERE (status = 'processing'::text);

CREATE UNIQUE INDEX uq_jobs_dedup ON public.jobs USING btree (dedup_key) WHERE ((dedup_key IS NOT NULL) AND (status = ANY (ARRAY['pending'::text, 'processing'::text])));
