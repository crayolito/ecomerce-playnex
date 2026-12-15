-- tabla: email_templates

-- generado de db/schema.sql (última migración 0031) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.email_templates (
    key text NOT NULL,
    event_type text NOT NULL,
    subject text NOT NULL,
    body_text text NOT NULL,
    body_html text NOT NULL,
    variables_schema jsonb NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_email_templates_key_is_event CHECK ((key = event_type)),
    CONSTRAINT email_templates_body_html_check CHECK ((char_length(btrim(body_html)) > 0)),
    CONSTRAINT email_templates_body_text_check CHECK (((char_length(btrim(body_text)) >= 1) AND (char_length(btrim(body_text)) <= 20000))),
    CONSTRAINT email_templates_event_type_check CHECK ((event_type = ANY (ARRAY['cuenta.email_verify'::text, 'cuenta.password_reset'::text, 'cuenta.google_only'::text, 'cuenta.account_exists'::text, 'pagos.refund_state'::text, 'pedido.manual_pendiente'::text, 'pedido.automatico_listo'::text, 'seguridad.payment_config_changed'::text]))),
    CONSTRAINT email_templates_subject_check CHECK ((((char_length(btrim(subject)) >= 1) AND (char_length(btrim(subject)) <= 200)) AND (subject !~ '[\r\n]'::text))),
    CONSTRAINT email_templates_version_check CHECK ((version >= 1))
);

ALTER TABLE ONLY public.email_templates
    ADD CONSTRAINT email_templates_event_type_key UNIQUE (event_type);

ALTER TABLE ONLY public.email_templates
    ADD CONSTRAINT email_templates_pkey PRIMARY KEY (key);

ALTER TABLE ONLY public.email_templates
    ADD CONSTRAINT email_templates_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id) ON DELETE SET NULL;
