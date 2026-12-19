-- tabla: payment_method_credentials

-- generado de db/schema.sql (última migración 0039) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.payment_method_credentials (
    id uuid DEFAULT uuidv7() NOT NULL,
    method_code text NOT NULL,
    field_key text NOT NULL,
    value_enc bytea NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT payment_method_credentials_field_key_check CHECK ((field_key ~ '^[a-z][a-z0-9_]{0,63}$'::text)),
    CONSTRAINT payment_method_credentials_version_check CHECK ((version >= 1))
);

ALTER TABLE ONLY public.payment_method_credentials
    ADD CONSTRAINT payment_method_credentials_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.payment_method_credentials
    ADD CONSTRAINT uq_payment_method_credentials UNIQUE (method_code, field_key);

ALTER TABLE ONLY public.payment_method_credentials
    ADD CONSTRAINT payment_method_credentials_method_code_fkey FOREIGN KEY (method_code) REFERENCES public.payment_methods(code);

ALTER TABLE ONLY public.payment_method_credentials
    ADD CONSTRAINT payment_method_credentials_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id) ON DELETE SET NULL;
