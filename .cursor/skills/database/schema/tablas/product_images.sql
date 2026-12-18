-- tabla: product_images

-- generado de db/schema.sql (última migración 0038) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.product_images (
    id uuid DEFAULT uuidv7() NOT NULL,
    product_id uuid NOT NULL,
    public_id text NOT NULL,
    version integer,
    width integer,
    height integer,
    format text,
    is_cover boolean DEFAULT false NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.product_images
    ADD CONSTRAINT product_images_pkey PRIMARY KEY (id);

CREATE INDEX ix_product_images_product ON public.product_images USING btree (product_id, "position");

CREATE UNIQUE INDEX uq_product_images_one_cover ON public.product_images USING btree (product_id) WHERE is_cover;

ALTER TABLE ONLY public.product_images
    ADD CONSTRAINT product_images_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products(id);
