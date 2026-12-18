-- tabla: site_theme

-- generado de db/schema.sql (última migración 0038) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.site_theme (
    id boolean DEFAULT true NOT NULL,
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
    is_active boolean DEFAULT true NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT site_theme_color_action_check CHECK ((color_action ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_color_bg_check CHECK ((color_bg ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_color_brand_check CHECK ((color_brand ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_color_danger_check CHECK ((color_danger ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_color_muted_check CHECK ((color_muted ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_color_success_check CHECK ((color_success ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_color_surface_check CHECK ((color_surface ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_color_text_check CHECK ((color_text ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_color_warning_check CHECK ((color_warning ~ '^#[0-9a-f]{6}$'::text)),
    CONSTRAINT site_theme_font_key_check CHECK ((font_key = ANY (ARRAY['sora'::text, 'inter'::text, 'manrope'::text]))),
    CONSTRAINT site_theme_id_check CHECK (id),
    CONSTRAINT site_theme_version_check CHECK ((version >= 1))
);

ALTER TABLE ONLY public.site_theme
    ADD CONSTRAINT site_theme_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.site_theme
    ADD CONSTRAINT site_theme_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id) ON DELETE SET NULL;
