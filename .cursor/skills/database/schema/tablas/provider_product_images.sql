-- tabla: provider_product_images

-- generado de db/schema.sql (última migración 0050) — no editar a mano: node .cursor/scripts/db/schema-index.mjs

CREATE TABLE public.provider_product_images (
    id uuid DEFAULT uuidv7() NOT NULL,
    provider text NOT NULL,
    external_product_id text NOT NULL,
    image_key text NOT NULL,
    source_url text NOT NULL,
    image_hash text,
    image_public_id text,
    version integer,
    width integer,
    height integer,
    format text,
    last_attempt_at timestamp with time zone,
    retry_after timestamp with time zone,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT provider_product_images_hash_format CHECK (((image_hash IS NULL) OR (image_hash ~ '^[0-9a-f]{64}$'::text))),
    CONSTRAINT provider_product_images_image_key_check CHECK ((image_key = ANY (ARRAY['square'::text, 'rectangular'::text, 'smallSquare'::text]))),
    CONSTRAINT provider_product_images_public_id_requires_hash CHECK (((image_public_id IS NULL) OR (image_hash IS NOT NULL)))
);

ALTER TABLE ONLY public.provider_product_images
    ADD CONSTRAINT provider_product_images_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.provider_product_images
    ADD CONSTRAINT provider_product_images_provider_product_key UNIQUE (provider, external_product_id, image_key);

CREATE INDEX ix_provider_product_images_hash ON public.provider_product_images USING btree (provider, image_hash) WHERE ((image_hash IS NOT NULL) AND (image_public_id IS NOT NULL));

CREATE INDEX ix_provider_product_images_pending ON public.provider_product_images USING btree (provider, retry_after, last_attempt_at) WHERE (image_public_id IS NULL);
