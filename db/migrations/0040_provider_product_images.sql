-- migrate:up
-- Track Vemper product image sources and uploaded Cloudinary assets separately
-- from the price-level mirror; the sync processes a bounded batch after commit.
CREATE TABLE IF NOT EXISTS provider_product_images (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  provider text NOT NULL,
  external_product_id text NOT NULL,
  image_key text NOT NULL CHECK (image_key IN ('square', 'rectangular', 'smallSquare')),
  source_url text NOT NULL,
  image_hash text,
  image_public_id text,
  version integer,
  width integer,
  height integer,
  format text,
  last_attempt_at timestamptz,
  retry_after timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT provider_product_images_provider_product_key
    UNIQUE (provider, external_product_id, image_key),
  CONSTRAINT provider_product_images_public_id_requires_hash
    CHECK (image_public_id IS NULL OR image_hash IS NOT NULL),
  CONSTRAINT provider_product_images_hash_format
    CHECK (image_hash IS NULL OR image_hash ~ '^[0-9a-f]{64}$')
);

CREATE INDEX IF NOT EXISTS ix_provider_product_images_pending
  ON provider_product_images (provider, retry_after, last_attempt_at)
  WHERE image_public_id IS NULL;

CREATE INDEX IF NOT EXISTS ix_provider_product_images_hash
  ON provider_product_images (provider, image_hash)
  WHERE image_hash IS NOT NULL AND image_public_id IS NOT NULL;

ALTER TABLE product_images
  ADD COLUMN IF NOT EXISTS provider_product_image_id uuid NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'product_images_provider_product_image_fkey'
       AND conrelid = 'public.product_images'::regclass
  ) THEN
    ALTER TABLE product_images
      ADD CONSTRAINT product_images_provider_product_image_fkey
      FOREIGN KEY (provider_product_image_id)
      REFERENCES provider_product_images (id);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_product_images_provider_source
  ON product_images (product_id, provider_product_image_id)
  WHERE provider_product_image_id IS NOT NULL;

-- migrate:down
-- DESTRUCTIVO: provider_product_images contains Cloudinary/source state.
-- Dump affected tables and obtain explicit developer approval before running down.
DROP INDEX IF EXISTS uq_product_images_provider_source;
ALTER TABLE product_images
  DROP CONSTRAINT IF EXISTS product_images_provider_product_image_fkey;
ALTER TABLE product_images
  DROP COLUMN IF EXISTS provider_product_image_id;
DROP TABLE IF EXISTS provider_product_images;
