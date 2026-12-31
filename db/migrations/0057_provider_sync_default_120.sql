-- migrate:up

-- proveedores-sync-2h (S1): default de sync por proveedor a 120 min (2 h).
-- El piso de 30 min y el techo de 480 min del CHECK se mantienen (S2).
UPDATE provider_accounts SET sync_interval_minutes = 120 WHERE sync_interval_minutes = 30;
ALTER TABLE provider_accounts ALTER COLUMN sync_interval_minutes SET DEFAULT 120;

-- migrate:down

ALTER TABLE provider_accounts ALTER COLUMN sync_interval_minutes SET DEFAULT 30;
