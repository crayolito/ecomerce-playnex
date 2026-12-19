-- tabla: email_template_versions

-- generado de db/schema.sql (última migración 0041) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.email_template_versions (
    id uuid DEFAULT uuidv7() NOT NULL,
    template_key text NOT NULL,
    version integer NOT NULL,
    subject text NOT NULL,
    body_text text NOT NULL,
    body_html text NOT NULL,
    variables_schema jsonb NOT NULL,
    change_kind text NOT NULL,
    restored_from_version integer,
    changed_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_email_template_versions_reset_shape CHECK (((change_kind <> 'reset'::text) OR (restored_from_version IS NULL))),
    CONSTRAINT email_template_versions_body_html_check CHECK ((char_length(btrim(body_html)) > 0)),
    CONSTRAINT email_template_versions_body_text_check CHECK (((char_length(btrim(body_text)) >= 1) AND (char_length(btrim(body_text)) <= 20000))),
    CONSTRAINT email_template_versions_change_kind_check CHECK ((change_kind = ANY (ARRAY['publish'::text, 'reset'::text]))),
    CONSTRAINT email_template_versions_restored_from_version_check CHECK (((restored_from_version IS NULL) OR (restored_from_version >= 1))),
    CONSTRAINT email_template_versions_subject_check CHECK ((((char_length(btrim(subject)) >= 1) AND (char_length(btrim(subject)) <= 200)) AND (subject !~ '[\r\n]'::text))),
    CONSTRAINT email_template_versions_version_check CHECK ((version >= 1))
);

ALTER TABLE ONLY public.email_template_versions
    ADD CONSTRAINT email_template_versions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.email_template_versions
    ADD CONSTRAINT uq_email_template_versions UNIQUE (template_key, version);

CREATE TRIGGER trg_email_template_versions_append_only BEFORE DELETE OR UPDATE ON public.email_template_versions FOR EACH ROW EXECUTE FUNCTION public.forbid_mutation();

ALTER TABLE ONLY public.email_template_versions
    ADD CONSTRAINT email_template_versions_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.email_template_versions
    ADD CONSTRAINT email_template_versions_template_key_fkey FOREIGN KEY (template_key) REFERENCES public.email_templates(key) ON DELETE RESTRICT;

-- funciones que usan sus triggers

CREATE FUNCTION public.forbid_mutation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION '% es append-only', TG_TABLE_NAME;
END $$;
