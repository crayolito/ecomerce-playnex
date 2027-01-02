-- tabla: auth_attempt_failures

-- generado de db/schema.sql (última migración 0061) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.auth_attempt_failures (
    id bigint NOT NULL,
    scope text NOT NULL,
    key_hash bytea NOT NULL,
    failed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_auth_attempt_failures_key_hash CHECK ((octet_length(key_hash) = 32)),
    CONSTRAINT ck_auth_attempt_failures_scope CHECK (((char_length(scope) >= 1) AND (char_length(scope) <= 64)))
);

ALTER SEQUENCE public.auth_attempt_failures_id_seq OWNED BY public.auth_attempt_failures.id;

ALTER TABLE ONLY public.auth_attempt_failures ALTER COLUMN id SET DEFAULT nextval('public.auth_attempt_failures_id_seq'::regclass);

ALTER TABLE ONLY public.auth_attempt_failures
    ADD CONSTRAINT auth_attempt_failures_pkey PRIMARY KEY (id);

CREATE INDEX ix_auth_attempt_failures_failed_at ON public.auth_attempt_failures USING btree (failed_at);

CREATE INDEX ix_auth_attempt_failures_scope_key_failed_at ON public.auth_attempt_failures USING btree (scope, key_hash, failed_at DESC);
