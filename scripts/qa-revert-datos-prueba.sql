-- Reversión de los datos de prueba QA (solo playnexstore_qa).
-- Deja el catálogo como estaba antes de T3 (2026-12-20): 2 productos activos
-- (Apex Legends Coins Xbox Global y App Store & iTunes Brazil, sin featured),
-- las 5 categorías en 'hidden' y los 3 métodos de pago con is_enabled = false.
-- No borra filas ni toca variantes. Idempotente.

-- 1) Todos los productos que T3 activó vuelven a 'hidden' y sin featured.
UPDATE products
SET status = 'hidden', is_featured = false, updated_at = now()
WHERE deleted_at IS NULL
  AND id IN (
    '01a289ed-9cab-7bb8-ad10-279d4c15bfeb', -- Apex Legends Coins Xbox Global
    '01a289ed-9cb9-7b42-b4e7-f8632cad85cb', -- App Store & iTunes Brazil
    '01a289ed-9d2f-7a4d-b285-be86ce40fd2c', -- Battlefield 6 XBOX Games Global
    '01a289ed-9d32-79e4-b27f-3257c5809517', -- Bigo Live Global
    '01a289ed-9d69-7510-90af-f04e6362f7ff', -- Call of Duty Games Xbox Global
    '01a289ed-9d86-7aa4-a476-e6dce7e9e45b', -- Discord Nitro Global
    '01a289ed-9d8e-712b-bdb3-ac510b4aa6b4', -- Dragon Ball Z (XBOX) Global
    '01a289ed-9db9-77ef-802e-ff49504a451e', -- EA SPORTS FC 26 EA - PC Global
    '01a289ed-9e21-7dbe-b018-11b8c291c207', -- Free Fire (LATAM) Membresias
    '01a289ed-9e35-78e4-810e-a0e7d8bdbafa', -- Garena Free Fire Global
    '01a289ed-9e4c-7fdc-b3a6-597dc4ff706a', -- Genshin Impact (Global)
    '01a289ed-9f53-709b-97b5-a521641c954d', -- Google Play USA
    '01a289ed-9f64-768b-911a-64bf9f0b0714', -- Grand Theft Auto VI (GTA 6) XBOX
    '01a289ed-a08b-7117-9459-f0ef37f45b25', -- Minecraft Java Global
    '01a289ed-a0b3-7a4d-938e-16b853d41a1e', -- Mobile Legends Diamantes Global
    '01a289ed-a1b1-7507-91ae-b12c3c8e322e', -- Netflix USA
    '01a289ed-a2c1-7b87-ac58-a8abe8be02d5', -- Nintendo Japan
    '01a289ed-a4d9-7722-ae2f-64f1a05429ce', -- PlayStation USA
    '01a289ed-a50a-7e69-8700-3fca595f8a67', -- PUBG Mobile UC Global
    '01a289ed-a54b-7de5-9e90-1fd215a402e0', -- Razer Gold Brazil
    '01a289ed-a839-76e1-b4b0-063f8e2892d5', -- ROBLOX Brazil
    '01a289ed-a901-7ac0-8270-17f9e1a27e7b', -- Roblox USA
    '01a289ed-a989-7d28-8fa2-371caf967a35', -- Steam Games Global
    '01a289ed-afad-794f-9b46-4e52e2f636dd', -- LT - 1 Mes 4 Dispositivo (1 Creditos)
    '01a289ed-afd5-7522-a69a-441790dcebc9'  -- ZM - 1 MES 1 PANTALLA SIN XXX
  );

-- 2) Los 2 productos que ya estaban activos antes de T3 vuelven a 'active' sin featured.
UPDATE products
SET status = 'active', is_featured = false, updated_at = now()
WHERE deleted_at IS NULL
  AND id IN (
    '01a289ed-9cab-7bb8-ad10-279d4c15bfeb',
    '01a289ed-9cb9-7b42-b4e7-f8632cad85cb'
  );

-- 3) Categorías y métodos de pago como estaban antes de T3.
UPDATE categories
SET status = 'hidden', updated_at = now()
WHERE deleted_at IS NULL
  AND slug IN ('gaming', 'gif-card', 'direct-top-up', 'software-apps', 'zonamovie');

UPDATE payment_methods
SET is_enabled = false, updated_at = now()
WHERE code IN ('binance_pay', 'qr_bob', 'wallet');

