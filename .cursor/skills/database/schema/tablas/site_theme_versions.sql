-- tabla: site_theme_versions

-- generado de db/schema.sql (última migración 0048) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.site_theme_versions (
    id uuid DEFAULT uuidv7() NOT NULL,
    version integer NOT NULL,
    color_brand text NOT NULL,
    color_bg text NOT NULL,
    color_surface text NOT NULL,
    color_text text NOT NULL,
    color_muted text NOT NULL,
    color_action text NOT NULL,
    color_success text NOT NULL,
    color_warning text NOT NULL,
    color_danger text NOT NULL,
    font_key text NOT NULL,
    change_kind text NOT NULL,
    restored_from_version integer,
    changed_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_site_theme_versions_restore CHECK (((change_kind = 'restore'::text) = (restored_from_version IS NOT NULL))),
    CONSTRAINT ck_site_theme_versions_restore_prev CHECK (((restored_from_version IS NULL) OR (restored_from_version < version))),
    CONSTRAINT site_theme_versions_change_kind_check CHECK ((change_kind = ANY (ARRAY['publish'::text, 'restore'::text, 'reset'::text]))),
    CONSTRAINT site_theme_versions_color_action_check CHECK ((color_action ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_versions_color_bg_check CHECK ((color_bg ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_versions_color_brand_check CHECK ((color_brand ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_versions_color_danger_check CHECK ((color_danger ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_versions_color_muted_check CHECK ((color_muted ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_versions_color_success_check CHECK ((color_success ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_versions_color_surface_check CHECK ((color_surface ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_versions_color_text_check CHECK ((color_text ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_versions_color_warning_check CHECK ((color_warning ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_versions_font_key_check CHECK ((font_key = ANY (ARRAY['sora'::text, 'inter'::text, 'manrope'::text]))),
    CONSTRAINT site_theme_versions_version_check CHECK ((version >= 1))
);

ALTER TABLE ONLY public.site_theme_versions
    ADD CONSTRAINT site_theme_versions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.site_theme_versions
    ADD CONSTRAINT uq_site_theme_versions_version UNIQUE (version);

CREATE TRIGGER trg_site_theme_versions_append_only BEFORE DELETE OR UPDATE ON public.site_theme_versions FOR EACH ROW EXECUTE FUNCTION public.forbid_mutation();

ALTER TABLE ONLY public.site_theme_versions
    ADD CONSTRAINT site_theme_versions_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES public.users(id) ON DELETE SET NULL;

-- funciones que usan sus triggers

CREATE FUNCTION public.forbid_mutation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION '% es append-only', TG_TABLE_NAME;
END $$;
