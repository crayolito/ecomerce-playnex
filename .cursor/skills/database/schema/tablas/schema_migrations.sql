-- tabla: schema_migrations

-- generado de db/schema.sql (última migración 0033) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.schema_migrations (
    version character varying NOT NULL
);

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (version);
