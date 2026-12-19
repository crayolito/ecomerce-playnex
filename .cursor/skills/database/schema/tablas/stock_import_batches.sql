-- tabla: stock_import_batches

-- generado de db/schema.sql (última migración 0039) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.stock_import_batches (
    id uuid DEFAULT uuidv7() NOT NULL,
    variant_id uuid NOT NULL,
    filename text,
    total_rows integer DEFAULT 0 NOT NULL,
    valid_rows integer DEFAULT 0 NOT NULL,
    rejected_rows integer DEFAULT 0 NOT NULL,
    errors jsonb,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.stock_import_batches
    ADD CONSTRAINT stock_import_batches_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.stock_import_batches
    ADD CONSTRAINT stock_import_batches_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);

ALTER TABLE ONLY public.stock_import_batches
    ADD CONSTRAINT stock_import_batches_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants(id);
