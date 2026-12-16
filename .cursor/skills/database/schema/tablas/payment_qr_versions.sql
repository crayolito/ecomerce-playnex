-- tabla: payment_qr_versions

-- generado de db/schema.sql (última migración 0033) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.payment_qr_versions (
    id uuid DEFAULT uuidv7() NOT NULL,
    method_code text NOT NULL,
    version integer NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    public_id text NOT NULL,
    format text NOT NULL,
    width integer NOT NULL,
    height integer NOT NULL,
    bytes integer NOT NULL,
    sha256 bytea NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    published_by uuid,
    published_at timestamp with time zone,
    archived_at timestamp with time zone,
    CONSTRAINT payment_qr_versions_bytes_check CHECK ((bytes > 0)),
    CONSTRAINT payment_qr_versions_format_check CHECK ((format = ANY (ARRAY['jpg'::text, 'jpeg'::text, 'png'::text]))),
    CONSTRAINT payment_qr_versions_height_check CHECK ((height > 0)),
    CONSTRAINT payment_qr_versions_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text, 'archived'::text]))),
    CONSTRAINT payment_qr_versions_version_check CHECK ((version >= 1)),
    CONSTRAINT payment_qr_versions_width_check CHECK ((width > 0))
);

ALTER TABLE ONLY public.payment_qr_versions
    ADD CONSTRAINT payment_qr_versions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.payment_qr_versions
    ADD CONSTRAINT uq_payment_qr_versions UNIQUE (method_code, version);

CREATE UNIQUE INDEX uq_payment_qr_one_published ON public.payment_qr_versions USING btree (method_code) WHERE (status = 'published'::text);

CREATE TRIGGER trg_payment_qr_versions_immutable BEFORE DELETE OR UPDATE ON public.payment_qr_versions FOR EACH ROW EXECUTE FUNCTION public.enforce_payment_qr_version_immutability();

ALTER TABLE ONLY public.payment_qr_versions
    ADD CONSTRAINT payment_qr_versions_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);

ALTER TABLE ONLY public.payment_qr_versions
    ADD CONSTRAINT payment_qr_versions_method_code_fkey FOREIGN KEY (method_code) REFERENCES public.payment_methods(code);

ALTER TABLE ONLY public.payment_qr_versions
    ADD CONSTRAINT payment_qr_versions_published_by_fkey FOREIGN KEY (published_by) REFERENCES public.users(id);

-- funciones que usan sus triggers

CREATE FUNCTION public.enforce_payment_qr_version_immutability() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payment_qr_versions es append-only: DELETE prohibido';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.method_code IS DISTINCT FROM OLD.method_code
     OR NEW.version IS DISTINCT FROM OLD.version
     OR NEW.public_id IS DISTINCT FROM OLD.public_id
     OR NEW.format IS DISTINCT FROM OLD.format
     OR NEW.width IS DISTINCT FROM OLD.width
     OR NEW.height IS DISTINCT FROM OLD.height
     OR NEW.bytes IS DISTINCT FROM OLD.bytes
     OR NEW.sha256 IS DISTINCT FROM OLD.sha256
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'payment_qr_versions: columnas del asset inmutables';
  END IF;
  RETURN NEW;
END;
$$;
