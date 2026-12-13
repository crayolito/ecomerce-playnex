-- migrate:up

-- AC-MR-43/D10: el default de moneda deja de ser una constante del código y
-- pasa a ser un ajuste del Admin. Nace en BOB (primer release: solo BOB tiene
-- riel). El valor puede ser USD, pero el default efectivo cae a la otra moneda
-- vendible mientras USD no tenga riel habilitado (spec moneda-region).
ALTER TABLE store_settings
  ADD COLUMN default_currency char(3) NOT NULL DEFAULT 'BOB'
  CHECK (default_currency IN ('BOB', 'USD'));

-- migrate:down

ALTER TABLE store_settings DROP COLUMN default_currency;
