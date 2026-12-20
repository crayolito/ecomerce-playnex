-- tabla: registration_ip_observations

-- generado de db/schema.sql (última migración 0046) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.registration_ip_observations (
    id uuid DEFAULT uuidv7() NOT NULL,
    user_id uuid NOT NULL,
    ip inet NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.registration_ip_observations
    ADD CONSTRAINT registration_ip_observations_pkey PRIMARY KEY (id);

CREATE INDEX ix_registration_ip_observations_created ON public.registration_ip_observations USING btree (created_at);

CREATE INDEX ix_registration_ip_observations_ip_created ON public.registration_ip_observations USING btree (ip, created_at DESC);

ALTER TABLE ONLY public.registration_ip_observations
    ADD CONSTRAINT registration_ip_observations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);
