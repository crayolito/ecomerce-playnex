-- migrate:up
-- Ícono SVG de categoría (S7): el admin elige uno obligatoriamente al crear/editar.
-- Aditivo e idempotente: default 'gift' para filas existentes y backfill por slug conocido.
ALTER TABLE categories
  ADD COLUMN IF NOT EXISTS icon text NOT NULL DEFAULT 'gift';

UPDATE categories
SET icon = CASE
  WHEN slug IN ('gift-cards', 'gif-card', 'giftcard', 'tarjetas') THEN 'gift'
  WHEN slug IN ('streaming', 'zonamovie', 'entretenimiento', 'peliculas', 'series') THEN 'stream'
  WHEN slug IN ('recargas', 'direct-top-up', 'top-up', 'mobile') THEN 'phone'
  WHEN slug = 'gaming' THEN 'game'
  WHEN slug IN ('billeteras', 'wallet') THEN 'wallet'
  WHEN slug IN ('software', 'software-apps', 'apps') THEN 'wallet'
  WHEN slug IN ('musica', 'music') THEN 'music'
  ELSE 'gift'
END
WHERE icon = 'gift';

-- migrate:down
ALTER TABLE categories DROP COLUMN IF EXISTS icon;
