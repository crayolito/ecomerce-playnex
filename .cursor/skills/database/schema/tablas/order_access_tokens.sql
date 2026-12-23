-- tabla: order_access_tokens

-- generado de db/schema.sql (última migración 0050) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.order_access_tokens (
    id uuid DEFAULT uuidv7() NOT NULL,
    order_id uuid NOT NULL,
    token_hash bytea NOT NULL,
    purpose text DEFAULT 'email_delivery'::text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone,
    CONSTRAINT ck_order_access_tokens_expiry CHECK ((expires_at > created_at)),
    CONSTRAINT order_access_tokens_purpose_check CHECK ((purpose = 'email_delivery'::text)),
    CONSTRAINT order_access_tokens_token_hash_check CHECK ((octet_length(token_hash) = 32))
);

ALTER TABLE ONLY public.order_access_tokens
    ADD CONSTRAINT order_access_tokens_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.order_access_tokens
    ADD CONSTRAINT order_access_tokens_token_hash_key UNIQUE (token_hash);

CREATE INDEX ix_order_access_tokens_expiry ON public.order_access_tokens USING btree (expires_at);

CREATE INDEX ix_order_access_tokens_order ON public.order_access_tokens USING btree (order_id);

ALTER TABLE ONLY public.order_access_tokens
    ADD CONSTRAINT order_access_tokens_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE CASCADE;
