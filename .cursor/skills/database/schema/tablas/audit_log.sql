-- tabla: audit_log

-- generado de db/schema.sql (última migración 0046) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.audit_log (
    id bigint NOT NULL,
    actor_type text NOT NULL,
    actor_user_id uuid,
    action text NOT NULL,
    entity_type text NOT NULL,
    entity_id text,
    before jsonb,
    after jsonb,
    ip inet,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    correlation_id text,
    CONSTRAINT audit_log_actor_type_check CHECK ((actor_type = ANY (ARRAY['user'::text, 'system'::text, 'webhook'::text])))
);

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);

CREATE INDEX ix_audit_correlation ON public.audit_log USING btree (correlation_id) WHERE (correlation_id IS NOT NULL);

CREATE INDEX ix_audit_entity ON public.audit_log USING btree (entity_type, entity_id, created_at DESC);

CREATE INDEX ix_audit_time ON public.audit_log USING btree (created_at DESC);

CREATE TRIGGER trg_audit_log_append_only BEFORE DELETE OR UPDATE ON public.audit_log FOR EACH ROW EXECUTE FUNCTION public.forbid_mutation();

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES public.users(id);

-- funciones que usan sus triggers

CREATE FUNCTION public.forbid_mutation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION '% es append-only', TG_TABLE_NAME;
END $$;
