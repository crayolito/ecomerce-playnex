-- tabla: users

-- generado de db/schema.sql (última migración 0052) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.users (
    id uuid DEFAULT uuidv7() NOT NULL,
    email public.citext NOT NULL,
    password_hash text,
    full_name text,
    phone text,
    role text DEFAULT 'customer'::text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    reseller_authorized_by uuid,
    reseller_authorized_at timestamp with time zone,
    email_verified_at timestamp with time zone,
    last_login_at timestamp with time zone,
    anonymized_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    avatar text,
    CONSTRAINT ck_reseller_authorized CHECK (((role <> 'reseller'::text) OR ((reseller_authorized_by IS NOT NULL) AND (reseller_authorized_at IS NOT NULL)))),
    CONSTRAINT ck_reseller_not_self CHECK ((reseller_authorized_by IS DISTINCT FROM id)),
    CONSTRAINT users_avatar_check CHECK (((avatar IS NULL) OR (((char_length(avatar) >= 1) AND (char_length(avatar) <= 500)) AND (avatar ~~ '/michis/michi%'::text)))),
    CONSTRAINT users_role_check CHECK ((role = ANY (ARRAY['customer'::text, 'reseller'::text, 'admin'::text]))),
    CONSTRAINT users_status_check CHECK ((status = ANY (ARRAY['active'::text, 'suspended'::text])))
);

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

CREATE INDEX ix_users_created_at_id ON public.users USING btree (created_at DESC, id);

CREATE UNIQUE INDEX uq_users_email_active ON public.users USING btree (email) WHERE (deleted_at IS NULL);

CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_reseller_authorized_by_fkey FOREIGN KEY (reseller_authorized_by) REFERENCES public.users(id);

-- funciones que usan sus triggers

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;
