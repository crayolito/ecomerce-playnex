-- tabla: user_device_fingerprints

-- generado de db/schema.sql (última migración 0046) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.user_device_fingerprints (
    id uuid DEFAULT uuidv7() NOT NULL,
    user_id uuid NOT NULL,
    fingerprint_hash text NOT NULL,
    first_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT user_device_fingerprints_fingerprint_hash_check CHECK ((fingerprint_hash ~ '^[0-9a-f]{64}$'::text))
);

ALTER TABLE ONLY public.user_device_fingerprints
    ADD CONSTRAINT uq_user_device_fingerprints UNIQUE (user_id, fingerprint_hash);

ALTER TABLE ONLY public.user_device_fingerprints
    ADD CONSTRAINT user_device_fingerprints_pkey PRIMARY KEY (id);

CREATE INDEX ix_user_device_fingerprints_hash ON public.user_device_fingerprints USING btree (fingerprint_hash);

ALTER TABLE ONLY public.user_device_fingerprints
    ADD CONSTRAINT user_device_fingerprints_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);
