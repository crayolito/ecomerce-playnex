-- tabla: user_tokens

-- generado de db/schema.sql (última migración 0048) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.user_tokens (
    id uuid DEFAULT uuidv7() NOT NULL,
    user_id uuid NOT NULL,
    purpose text NOT NULL,
    token_hash bytea NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    invalidated_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_user_tokens_consumed_after_created CHECK (((consumed_at IS NULL) OR (consumed_at >= created_at))),
    CONSTRAINT ck_user_tokens_invalidated_after_created CHECK (((invalidated_at IS NULL) OR (invalidated_at >= created_at))),
    CONSTRAINT ck_user_tokens_terminal_exclusive CHECK (((consumed_at IS NULL) OR (invalidated_at IS NULL))),
    CONSTRAINT user_tokens_purpose_check CHECK ((purpose = ANY (ARRAY['email_verify'::text, 'password_reset'::text])))
);

ALTER TABLE ONLY public.user_tokens
    ADD CONSTRAINT user_tokens_pkey PRIMARY KEY (id);

CREATE INDEX ix_user_tokens_expires_at ON public.user_tokens USING btree (expires_at) WHERE (consumed_at IS NULL);

CREATE INDEX ix_user_tokens_user_purpose ON public.user_tokens USING btree (user_id, purpose, created_at DESC);

CREATE UNIQUE INDEX uq_user_tokens_one_pending ON public.user_tokens USING btree (user_id, purpose) WHERE ((consumed_at IS NULL) AND (invalidated_at IS NULL));

CREATE UNIQUE INDEX uq_user_tokens_token_hash ON public.user_tokens USING btree (token_hash);

ALTER TABLE ONLY public.user_tokens
    ADD CONSTRAINT user_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);
