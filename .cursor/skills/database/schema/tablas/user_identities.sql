-- tabla: user_identities

-- generado de db/schema.sql (última migración 0029) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.user_identities (
    id uuid DEFAULT uuidv7() NOT NULL,
    user_id uuid NOT NULL,
    provider text NOT NULL,
    provider_subject text NOT NULL,
    email_at_provider public.citext NOT NULL,
    email_verified boolean NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT user_identities_provider_check CHECK ((provider = 'google'::text))
);

ALTER TABLE ONLY public.user_identities
    ADD CONSTRAINT uq_user_identities_provider_subject UNIQUE (provider, provider_subject);

ALTER TABLE ONLY public.user_identities
    ADD CONSTRAINT uq_user_identities_user_provider UNIQUE (user_id, provider);

ALTER TABLE ONLY public.user_identities
    ADD CONSTRAINT user_identities_pkey PRIMARY KEY (id);

CREATE INDEX ix_user_identities_user ON public.user_identities USING btree (user_id);

ALTER TABLE ONLY public.user_identities
    ADD CONSTRAINT user_identities_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);
