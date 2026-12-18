-- tabla: admin_reauth_proofs

-- generado de db/schema.sql (última migración 0037) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.admin_reauth_proofs (
    id uuid DEFAULT uuidv7() NOT NULL,
    user_id uuid NOT NULL,
    session_id uuid NOT NULL,
    scope text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    CONSTRAINT ck_admin_reauth_proofs_expiry CHECK ((expires_at > created_at))
);

ALTER TABLE ONLY public.admin_reauth_proofs
    ADD CONSTRAINT admin_reauth_proofs_pkey PRIMARY KEY (id);

CREATE INDEX idx_admin_reauth_proofs_session ON public.admin_reauth_proofs USING btree (session_id);

CREATE INDEX idx_admin_reauth_proofs_user_session ON public.admin_reauth_proofs USING btree (user_id, session_id, expires_at);

ALTER TABLE ONLY public.admin_reauth_proofs
    ADD CONSTRAINT admin_reauth_proofs_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.sessions(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.admin_reauth_proofs
    ADD CONSTRAINT admin_reauth_proofs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);
