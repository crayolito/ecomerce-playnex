-- tabla: antifraud_events

-- generado de db/schema.sql (última migración 0039) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.antifraud_events (
    id bigint NOT NULL,
    kind text NOT NULL,
    signal_code text NOT NULL,
    actor_type text NOT NULL,
    actor_user_id uuid,
    meta jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT antifraud_events_actor_type_check CHECK ((actor_type = ANY (ARRAY['system'::text, 'user'::text])))
);

ALTER TABLE ONLY public.antifraud_events
    ADD CONSTRAINT antifraud_events_pkey PRIMARY KEY (id);

CREATE TRIGGER trg_antifraud_events_append_only BEFORE DELETE OR UPDATE ON public.antifraud_events FOR EACH ROW EXECUTE FUNCTION public.forbid_mutation();

ALTER TABLE ONLY public.antifraud_events
    ADD CONSTRAINT antifraud_events_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES public.users(id);

-- funciones que usan sus triggers

CREATE FUNCTION public.forbid_mutation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION '% es append-only', TG_TABLE_NAME;
END $$;
