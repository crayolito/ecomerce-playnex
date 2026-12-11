-- migrate:up
-- AC-V36: el origen del costo en créditos se audita como 'CREDITS' (7 chars).
-- El DDL de 0008 declaró `character(3)` (solo alcanzaba a 'USD'), así que el
-- sync no podía guardar el origen sin recortar el valor. Se alinea con la spec.
ALTER TABLE provider_variants
  ALTER COLUMN cost_source_currency TYPE text;

-- migrate:down
ALTER TABLE provider_variants
  ALTER COLUMN cost_source_currency TYPE character(3);
