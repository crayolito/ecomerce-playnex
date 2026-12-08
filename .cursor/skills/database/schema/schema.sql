-- =====================================================================
-- PLAYNEX STORE - esquema PostgreSQL v1.1 (v1.1: billetera / saldo propio)
-- Requiere PostgreSQL 18 (uuidv7()). En versiones anteriores reemplaza
-- DEFAULT uuidv7() por gen_random_uuid() o genera UUIDv7 en la app.
--
-- Decisiones que este esquema da por cerradas:
--  * 3 roles fijos (customer, reseller, admin). Un solo admin.
--  * Precio y stock viven en la VARIANTE (denominacion), no en el producto.
--  * Automaticos (Vemper): precio = costo USD x tipo de cambio x (1+comision).
--    Manuales: precio fijo en Bs puesto por el admin.
--  * Revendedor: un descuento global de la tienda (store_settings).
--  * Descuento por variante opcional; SE ACUMULA con el del revendedor.
--    Piso de margen: el precio final nunca baja de costo x (1+margen minimo).
--  * Nada se borra: deleted_at + indices unicos parciales.
--  * Credenciales del chat en texto plano (decision aceptada por ahora);
--    messages.kind permite cifrar/purgar despues sin adivinar.
--  * Billetera: los reembolsos se abonan al saldo propio del usuario en Bs
--    (wallets + wallet_ledger append-only; el saldo nunca baja de 0). Tambien
--    se puede pagar con ese saldo (payment_methods.code = 'wallet'). Los
--    invitados no tienen billetera: su reembolso es 'original_method' (manual).
--  * La orquestacion (maquina de estados, reintentos, webhooks) vive en tu
--    backend; aqui estan las restricciones que la protegen.
--
-- NO incluye: sesiones/refresh tokens (depende de tu libreria de auth),
-- ni log de correos (usa jobs).
-- =====================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS citext;

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;

CREATE FUNCTION forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% es append-only', TG_TABLE_NAME;
END $$;

-- Redondea HACIA ARRIBA al multiplo de step (ej. 47.38 -> 47.50 con step 0.50)
CREATE FUNCTION round_up_to_step(amount numeric, step numeric)
RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
  SELECT ceil(amount / step) * step
$$;

-- Precio de lista de un producto automatico (Vemper)
CREATE FUNCTION list_price_from_cost(cost_usd numeric, usd_to_bob numeric,
                                     commission_pct numeric, step numeric)
RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
  SELECT round_up_to_step(cost_usd * usd_to_bob * (1 + commission_pct / 100), step)
$$;

-- Precio final unitario: descuentos acumulados + piso de margen.
-- Pasa promo_pct = 0 si la promo no esta vigente y reseller_pct = 0 si no es revendedor.
-- cost_bob NULL => sin piso (producto manual sin costo cargado).
CREATE FUNCTION unit_price(list_price numeric, promo_pct numeric, reseller_pct numeric,
                           cost_bob numeric, min_margin_pct numeric, step numeric)
RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
  SELECT greatest(
    round_up_to_step(list_price * (1 - coalesce(promo_pct, 0) / 100)
                               * (1 - coalesce(reseller_pct, 0) / 100), step),
    CASE WHEN cost_bob IS NULL THEN 0
         ELSE round_up_to_step(cost_bob * (1 + min_margin_pct / 100), step) END
  )
$$;

-- ---------------------------------------------------------------------
-- Usuarios
-- ---------------------------------------------------------------------
CREATE TABLE users (
  id                     uuid PRIMARY KEY DEFAULT uuidv7(),
  email                  citext NOT NULL,
  password_hash          text NOT NULL,
  full_name              text,
  phone                  text,
  role                   text NOT NULL DEFAULT 'customer'
                           CHECK (role IN ('customer', 'reseller', 'admin')),
  status                 text NOT NULL DEFAULT 'active'
                           CHECK (status IN ('active', 'suspended')),
  reseller_authorized_by uuid REFERENCES users(id),
  reseller_authorized_at timestamptz,
  email_verified_at      timestamptz,
  last_login_at          timestamptz,
  anonymized_at          timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  deleted_at             timestamptz,
  -- Solo el admin otorga revendedor, y nadie se lo otorga a si mismo
  CONSTRAINT ck_reseller_authorized CHECK (
    role <> 'reseller' OR (reseller_authorized_by IS NOT NULL AND reseller_authorized_at IS NOT NULL)),
  CONSTRAINT ck_reseller_not_self CHECK (reseller_authorized_by IS DISTINCT FROM id)
);
CREATE UNIQUE INDEX uq_users_email_active ON users (email) WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------
-- Configuracion global (una sola fila)
-- ---------------------------------------------------------------------
CREATE TABLE store_settings (
  id                       boolean PRIMARY KEY DEFAULT true CHECK (id),
  reseller_discount_pct    numeric(5,2) NOT NULL DEFAULT 0
                             CHECK (reseller_discount_pct >= 0 AND reseller_discount_pct < 100),
  default_commission_pct   numeric(7,2) NOT NULL DEFAULT 0 CHECK (default_commission_pct >= 0),
  min_margin_pct           numeric(7,2) NOT NULL DEFAULT 0 CHECK (min_margin_pct >= 0),
  price_rounding_step      numeric(6,2) NOT NULL DEFAULT 0.50 CHECK (price_rounding_step > 0),
  provider_low_balance_usd numeric(14,2),
  low_stock_threshold      integer NOT NULL DEFAULT 3 CHECK (low_stock_threshold >= 0),
  reservation_ttl_minutes  integer NOT NULL DEFAULT 15 CHECK (reservation_ttl_minutes > 0),
  updated_by               uuid REFERENCES users(id),
  updated_at               timestamptz NOT NULL DEFAULT now()
);
INSERT INTO store_settings DEFAULT VALUES;

-- Tipo de cambio fijado por el admin (append-only; el vigente es el ultimo)
CREATE TABLE exchange_rates (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  base_currency  char(3) NOT NULL DEFAULT 'USD',
  quote_currency char(3) NOT NULL DEFAULT 'BOB',
  rate           numeric(14,6) NOT NULL CHECK (rate > 0),
  note           text,
  created_by     uuid REFERENCES users(id),
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_exchange_rates_pair_time
  ON exchange_rates (base_currency, quote_currency, created_at DESC);
CREATE TRIGGER trg_exchange_rates_append_only
  BEFORE UPDATE OR DELETE ON exchange_rates
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------
-- Catalogo
-- ---------------------------------------------------------------------
CREATE TABLE categories (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  name             text NOT NULL,
  slug             text NOT NULL,
  image_public_id  text,                      -- Cloudinary public_id
  position         integer NOT NULL DEFAULT 0,
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'hidden')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz
);
CREATE UNIQUE INDEX uq_categories_slug_active ON categories (slug) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX uq_categories_name_active ON categories (lower(name)) WHERE deleted_at IS NULL;

CREATE TABLE products (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  category_id  uuid REFERENCES categories(id),
  title        text NOT NULL,
  slug         text NOT NULL,
  description  text,
  requirements text,
  instructions text,                          -- instrucciones de uso/canje
  is_featured  boolean NOT NULL DEFAULT false,
  position     integer NOT NULL DEFAULT 0,
  -- 'agotado' NO es un estado guardado: se deriva (ver v_variant_availability)
  status       text NOT NULL DEFAULT 'hidden' CHECK (status IN ('active', 'hidden')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  deleted_at   timestamptz
);
CREATE UNIQUE INDEX uq_products_slug_active  ON products (slug) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX uq_products_title_active ON products (lower(title)) WHERE deleted_at IS NULL;
CREATE INDEX ix_products_category ON products (category_id) WHERE deleted_at IS NULL;

CREATE TABLE product_images (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  product_id uuid NOT NULL REFERENCES products(id),
  public_id  text NOT NULL,                   -- Cloudinary public_id (NO la URL)
  version    integer,
  width      integer,
  height     integer,
  format     text,
  is_cover   boolean NOT NULL DEFAULT false,
  position   integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_product_images_product ON product_images (product_id, position);
CREATE UNIQUE INDEX uq_product_images_one_cover ON product_images (product_id) WHERE is_cover;

-- ---------------------------------------------------------------------
-- Proveedor (Vemper): espejo interno. NUNCA se expone al cliente.
-- ---------------------------------------------------------------------
CREATE TABLE provider_variants (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  provider            text NOT NULL DEFAULT 'vemper',
  external_price_id   text NOT NULL,          -- price_id de GET /products
  external_product_id text,
  external_title      text,
  external_name       text,                   -- ej. "10 USD"
  currency            char(3) NOT NULL DEFAULT 'USD',
  cost                numeric(14,4) NOT NULL CHECK (cost >= 0),
  stock               integer CHECK (stock >= 0),   -- NULL = ilimitado
  is_active           boolean NOT NULL DEFAULT true,
  additional_fields   jsonb,                  -- additional_fields_required del proveedor
  raw                 jsonb,
  last_seen_at        timestamptz NOT NULL DEFAULT now(),
  missing_since       timestamptz,            -- dejo de aparecer en el catalogo
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, external_price_id)
);

CREATE TABLE provider_sync_runs (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  provider      text NOT NULL DEFAULT 'vemper',
  status        text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'ok', 'failed')),
  items_seen    integer,
  items_changed integer,
  balance       numeric(14,2),                -- GET /balance en la misma corrida
  error         text,
  started_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz
);
CREATE INDEX ix_provider_sync_runs_time ON provider_sync_runs (provider, started_at DESC);

-- ---------------------------------------------------------------------
-- Variantes (lo que se vende)
-- ---------------------------------------------------------------------
CREATE TABLE product_variants (
  id                      uuid PRIMARY KEY DEFAULT uuidv7(),
  product_id              uuid NOT NULL REFERENCES products(id),
  name                    text NOT NULL,       -- "10 USD", "1 mes"
  sku                     text,
  fulfillment_type        text NOT NULL CHECK (fulfillment_type IN
                            ('own_stock', 'manual_chat', 'provider_code', 'provider_topup')),
  provider_variant_id     uuid REFERENCES provider_variants(id),
  price_mode              text NOT NULL CHECK (price_mode IN ('fixed', 'commission')),
  list_price              numeric(14,2) NOT NULL CHECK (list_price >= 0),  -- LEGADO; backfill BOB slots
  -- 0003_catalogo_precios: 4 slots (client/reseller × BOB/USD), manual|derived
  price_client_bob_mode         text NOT NULL DEFAULT 'manual'
                                  CHECK (price_client_bob_mode IN ('manual', 'derived')),
  price_client_bob_amount       numeric(14,2) CHECK (price_client_bob_amount IS NULL OR price_client_bob_amount >= 0),
  price_client_bob_margin_pct   numeric(8,4) CHECK (price_client_bob_margin_pct IS NULL OR price_client_bob_margin_pct >= 0),
  price_client_usd_mode         text NOT NULL DEFAULT 'manual'
                                  CHECK (price_client_usd_mode IN ('manual', 'derived')),
  price_client_usd_amount       numeric(14,2) CHECK (price_client_usd_amount IS NULL OR price_client_usd_amount >= 0),
  price_client_usd_margin_pct   numeric(8,4) CHECK (price_client_usd_margin_pct IS NULL OR price_client_usd_margin_pct >= 0),
  price_reseller_bob_mode       text NOT NULL DEFAULT 'manual'
                                  CHECK (price_reseller_bob_mode IN ('manual', 'derived')),
  price_reseller_bob_amount     numeric(14,2) CHECK (price_reseller_bob_amount IS NULL OR price_reseller_bob_amount >= 0),
  price_reseller_bob_margin_pct numeric(8,4) CHECK (price_reseller_bob_margin_pct IS NULL OR price_reseller_bob_margin_pct >= 0),
  price_reseller_usd_mode       text NOT NULL DEFAULT 'manual'
                                  CHECK (price_reseller_usd_mode IN ('manual', 'derived')),
  price_reseller_usd_amount     numeric(14,2) CHECK (price_reseller_usd_amount IS NULL OR price_reseller_usd_amount >= 0),
  price_reseller_usd_margin_pct numeric(8,4) CHECK (price_reseller_usd_margin_pct IS NULL OR price_reseller_usd_margin_pct >= 0),
  commission_pct          numeric(7,2) CHECK (commission_pct >= 0),        -- NULL => default global
  cost_amount             numeric(14,4) CHECK (cost_amount >= 0),
  cost_currency           char(3) CHECK (cost_currency IN ('USD', 'BOB')),
  discount_pct            numeric(5,2) CHECK (discount_pct > 0 AND discount_pct < 100),
  discount_starts_at      timestamptz,
  discount_ends_at        timestamptz,
  reseller_price_override numeric(14,2) CHECK (reseller_price_override >= 0), -- sin uso por ahora
  input_schema            jsonb NOT NULL DEFAULT '[]'::jsonb,  -- campos a pedir en checkout (UID, zona...)
  is_enabled              boolean NOT NULL DEFAULT false,      -- interruptor del admin
  position                integer NOT NULL DEFAULT 0,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  deleted_at              timestamptz,
  CONSTRAINT ck_variant_provider_link CHECK (
    (fulfillment_type IN ('provider_code', 'provider_topup')
       AND provider_variant_id IS NOT NULL AND price_mode = 'commission')
    OR
    (fulfillment_type IN ('own_stock', 'manual_chat')
       AND provider_variant_id IS NULL AND price_mode = 'fixed')),
  CONSTRAINT ck_variant_cost_pair CHECK ((cost_amount IS NULL) = (cost_currency IS NULL)),
  CONSTRAINT ck_variant_commission_needs_cost CHECK (price_mode <> 'commission' OR cost_amount IS NOT NULL),
  CONSTRAINT ck_variant_discount_window CHECK (
    discount_starts_at IS NULL OR discount_ends_at IS NULL OR discount_ends_at > discount_starts_at)
);
CREATE INDEX ix_variants_product ON product_variants (product_id) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX uq_variants_name_active
  ON product_variants (product_id, lower(name)) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX uq_variants_provider_active
  ON product_variants (provider_variant_id)
  WHERE deleted_at IS NULL AND provider_variant_id IS NOT NULL;

-- ---------------------------------------------------------------------
-- Pedidos
-- ---------------------------------------------------------------------
CREATE SEQUENCE order_code_seq START 1000;

CREATE TABLE orders (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  -- Codigo legible para soporte. NO sirve como credencial de acceso.
  public_code       text NOT NULL UNIQUE
                      DEFAULT ('PX-' || lpad(nextval('order_code_seq')::text, 6, '0')),
  user_id           uuid REFERENCES users(id),
  guest_email       citext,
  guest_phone       text,
  buyer_type        text NOT NULL CHECK (buyer_type IN ('guest', 'customer', 'reseller')),
  access_token_hash bytea UNIQUE,              -- hash del enlace seguro (invitados y registrados)
  status            text NOT NULL DEFAULT 'pending_payment' CHECK (status IN
                      ('pending_payment', 'paid', 'fulfilling', 'completed', 'expired', 'cancelled')),
  needs_attention   boolean NOT NULL DEFAULT false,
  currency          char(3) NOT NULL DEFAULT 'BOB' CHECK (currency = 'BOB'),
  subtotal          numeric(14,2) NOT NULL CHECK (subtotal >= 0),
  discount_total    numeric(14,2) NOT NULL DEFAULT 0 CHECK (discount_total >= 0),
  total             numeric(14,2) NOT NULL CHECK (total >= 0),
  expires_at        timestamptz,
  paid_at           timestamptz,
  completed_at      timestamptz,
  created_ip        inet,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_order_buyer CHECK (
    (buyer_type = 'guest' AND user_id IS NULL AND guest_email IS NOT NULL)
    OR (buyer_type <> 'guest' AND user_id IS NOT NULL)),
  CONSTRAINT ck_order_total CHECK (total = subtotal - discount_total)
);
CREATE INDEX ix_orders_user ON orders (user_id, created_at DESC);
CREATE INDEX ix_orders_status_time ON orders (status, created_at DESC);
CREATE INDEX ix_orders_attention ON orders (created_at) WHERE needs_attention;
CREATE INDEX ix_orders_pending_expiry ON orders (expires_at) WHERE status = 'pending_payment';

CREATE TABLE order_items (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  order_id              uuid NOT NULL REFERENCES orders(id),
  variant_id            uuid NOT NULL REFERENCES product_variants(id),
  -- Snapshots: el historial no cambia aunque edites o borres el producto
  product_title         text NOT NULL,
  variant_name          text NOT NULL,
  fulfillment_type      text NOT NULL CHECK (fulfillment_type IN
                          ('own_stock', 'manual_chat', 'provider_code', 'provider_topup')),
  quantity              integer NOT NULL CHECK (quantity > 0),
  list_price            numeric(14,2) NOT NULL CHECK (list_price >= 0),
  promo_discount_pct    numeric(5,2) NOT NULL DEFAULT 0,
  reseller_discount_pct numeric(5,2) NOT NULL DEFAULT 0,
  unit_price            numeric(14,2) NOT NULL CHECK (unit_price >= 0),
  line_total            numeric(14,2) NOT NULL CHECK (line_total >= 0),
  cost_amount           numeric(14,4),         -- costo unitario original
  cost_currency         char(3),
  cost_fx_rate          numeric(14,6),         -- tipo de cambio usado (NULL si BOB)
  cost_bob              numeric(14,2),         -- costo unitario en Bs al momento de la compra
  input_data            jsonb NOT NULL DEFAULT '{}'::jsonb,
  fulfillment_status    text NOT NULL DEFAULT 'pending' CHECK (fulfillment_status IN
                          ('pending', 'reserved', 'processing', 'awaiting_manual',
                           'delivered', 'failed', 'cancelled')),
  failure_reason        text,                  -- interno; jamas se muestra al cliente
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_item_line_total CHECK (line_total = unit_price * quantity)
);
CREATE INDEX ix_order_items_order ON order_items (order_id);
CREATE INDEX ix_order_items_variant ON order_items (variant_id);
CREATE INDEX ix_order_items_open ON order_items (fulfillment_status)
  WHERE fulfillment_status IN ('processing', 'awaiting_manual', 'failed');

-- ---------------------------------------------------------------------
-- Stock propio
-- ---------------------------------------------------------------------
CREATE TABLE stock_import_batches (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  variant_id    uuid NOT NULL REFERENCES product_variants(id),
  filename      text,
  total_rows    integer NOT NULL DEFAULT 0,
  valid_rows    integer NOT NULL DEFAULT 0,
  rejected_rows integer NOT NULL DEFAULT 0,
  errors        jsonb,
  created_by    uuid REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE stock_units (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  variant_id    uuid NOT NULL REFERENCES product_variants(id),
  batch_id      uuid REFERENCES stock_import_batches(id),
  payload_enc   bytea NOT NULL,                -- cifrado en la app; la clave NO vive en la BD
  content_hash  bytea NOT NULL,                -- HMAC del contenido: evita cargar la misma unidad dos veces
  status        text NOT NULL DEFAULT 'available'
                  CHECK (status IN ('available', 'reserved', 'delivered', 'void')),
  order_item_id uuid REFERENCES order_items(id),
  reserved_until timestamptz,
  delivered_at  timestamptz,
  void_reason   text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (variant_id, content_hash),
  -- Una unidad pertenece a lo sumo a UN order_item (es una sola columna)
  CONSTRAINT ck_stock_status_link CHECK (
    (status IN ('available', 'void') AND order_item_id IS NULL)
    OR (status IN ('reserved', 'delivered') AND order_item_id IS NOT NULL)),
  CONSTRAINT ck_stock_reserved_ttl CHECK (status <> 'reserved' OR reserved_until IS NOT NULL)
);
-- Asignacion atomica:  SELECT ... WHERE variant_id=$1 AND status='available'
--                      ORDER BY created_at LIMIT n FOR UPDATE SKIP LOCKED
CREATE INDEX ix_stock_available ON stock_units (variant_id, created_at) WHERE status = 'available';
CREATE INDEX ix_stock_reserved_expiry ON stock_units (reserved_until) WHERE status = 'reserved';
CREATE INDEX ix_stock_order_item ON stock_units (order_item_id) WHERE order_item_id IS NOT NULL;

-- ---------------------------------------------------------------------
-- Pagos
-- ---------------------------------------------------------------------
CREATE TABLE payment_methods (
  code         text PRIMARY KEY,               -- 'binance_pay', 'qr_bob', ...
  display_name text NOT NULL,
  currency     text NOT NULL,                  -- 'USDT', 'BOB', ...
  is_enabled   boolean NOT NULL DEFAULT false,
  config       jsonb NOT NULL DEFAULT '{}'::jsonb,   -- SOLO config no secreta
  position     integer NOT NULL DEFAULT 0,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
INSERT INTO payment_methods (code, display_name, currency, position) VALUES
  ('binance_pay', 'Binance Pay', 'USDT', 1),
  ('qr_bob',      'QR en Bolivianos', 'BOB', 2),
  ('wallet',      'Saldo de la tienda', 'BOB', 3);

CREATE TABLE payments (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  order_id         uuid NOT NULL REFERENCES orders(id),
  method_code      text NOT NULL REFERENCES payment_methods(code),
  status           text NOT NULL DEFAULT 'created' CHECK (status IN
                     ('created', 'pending', 'confirmed', 'failed', 'expired', 'mismatch')),
  currency         text NOT NULL,
  amount_expected  numeric(20,8) NOT NULL CHECK (amount_expected > 0),
  amount_received  numeric(20,8),
  amount_bob       numeric(14,2) NOT NULL,     -- total del pedido en Bs
  rate_to_bob      numeric(20,8),              -- NULL si la moneda es BOB
  provider_ref     text,
  checkout_url     text,
  qr_payload       text,
  expires_at       timestamptz,
  confirmed_at     timestamptz,
  raw_confirmation jsonb,
  failure_reason   text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_payment_confirmed CHECK (
    status <> 'confirmed' OR (confirmed_at IS NOT NULL AND amount_received IS NOT NULL))
);
CREATE INDEX ix_payments_order ON payments (order_id);
CREATE INDEX ix_payments_open ON payments (expires_at) WHERE status IN ('created', 'pending');
CREATE UNIQUE INDEX uq_payments_provider_ref ON payments (method_code, provider_ref)
  WHERE provider_ref IS NOT NULL;
-- Anti doble cobro: un pedido tiene como maximo UN pago confirmado
CREATE UNIQUE INDEX uq_payments_one_confirmed ON payments (order_id) WHERE status = 'confirmed';

-- ---------------------------------------------------------------------
-- Pedidos al proveedor (Vemper)
-- ---------------------------------------------------------------------
CREATE TABLE provider_orders (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  order_item_id     uuid NOT NULL REFERENCES order_items(id),
  provider          text NOT NULL DEFAULT 'vemper',
  attempt_no        integer NOT NULL DEFAULT 1 CHECK (attempt_no > 0),
  -- Es el order_id que se manda a Vemper: '<order_item_id>-<attempt_no>'.
  -- Un timeout se reintenta con la MISMA clave; solo se sube attempt_no
  -- tras un 'failed' definitivo (Vemper devuelve el saldo).
  idempotency_key   text NOT NULL,
  external_order_id text,                      -- id que devuelve Vemper (ej. SV-00001)
  status            text NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'unknown')),
  cost_total_usd    numeric(14,4),
  request_payload   jsonb,
  response_payload  jsonb,
  correlation_id    text,
  last_error        text,                      -- interno
  retry_count       integer NOT NULL DEFAULT 0,
  next_retry_at     timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, idempotency_key)
);
CREATE UNIQUE INDEX uq_provider_orders_external ON provider_orders (provider, external_order_id)
  WHERE external_order_id IS NOT NULL;
-- Un solo pedido "vivo" por item (los 'failed' quedan como historial)
CREATE UNIQUE INDEX uq_provider_orders_one_live ON provider_orders (order_item_id)
  WHERE status IN ('pending', 'processing', 'completed', 'unknown');
CREATE INDEX ix_provider_orders_work ON provider_orders (next_retry_at)
  WHERE status IN ('pending', 'processing', 'unknown');

CREATE TABLE provider_requests (               -- historial de llamadas; define retencion (ej. 90 dias)
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  provider_order_id uuid REFERENCES provider_orders(id),
  provider          text NOT NULL DEFAULT 'vemper',
  method            text NOT NULL,
  endpoint          text NOT NULL,
  status_code       integer,
  duration_ms       integer,
  correlation_id    text,
  error             text,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_provider_requests_time ON provider_requests (created_at);

-- Eventos de webhook (pagos y proveedor). SOLO se insertan eventos con firma
-- VALIDA; los invalidos van al log de seguridad (no deben poder ocupar un event_id).
-- event_id: el del proveedor o, si no hay (Vemper), '<order_id>:<status>'.
CREATE TABLE webhook_events (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source            text NOT NULL,             -- 'binance_pay' | 'qr_bob' | 'vemper'
  event_id          text NOT NULL,
  event_type        text,
  raw_body          text NOT NULL,             -- bytes originales (para re-verificar firma)
  payload           jsonb,
  payment_id        uuid REFERENCES payments(id),
  provider_order_id uuid REFERENCES provider_orders(id),
  received_at       timestamptz NOT NULL DEFAULT now(),
  processed_at      timestamptz,
  processing_error  text,
  UNIQUE (source, event_id)
);
CREATE INDEX ix_webhook_events_pending ON webhook_events (received_at) WHERE processed_at IS NULL;

-- ---------------------------------------------------------------------
-- Entregas
-- ---------------------------------------------------------------------
CREATE TABLE deliveries (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  order_item_id uuid NOT NULL REFERENCES order_items(id),
  source       text NOT NULL CHECK (source IN ('own_stock', 'provider', 'admin_manual')),
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'failed')),
  content_enc  bytea,                          -- JSON cifrado: codigos, claves, o {"message":"Recarga exitosa"}
  delivered_by uuid REFERENCES users(id),
  delivered_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_delivery_done CHECK (
    status <> 'delivered' OR (content_enc IS NOT NULL AND delivered_at IS NOT NULL)),
  CONSTRAINT ck_delivery_manual_actor CHECK (
    source <> 'admin_manual' OR status <> 'delivered' OR delivered_by IS NOT NULL)
);
CREATE INDEX ix_deliveries_item ON deliveries (order_item_id);
CREATE UNIQUE INDEX uq_deliveries_one_delivered ON deliveries (order_item_id) WHERE status = 'delivered';

-- ---------------------------------------------------------------------
-- Soporte (chat solo texto; lo abre el cliente)
-- ---------------------------------------------------------------------
CREATE TABLE conversations (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id           uuid REFERENCES users(id),
  guest_email       citext,
  order_id          uuid REFERENCES orders(id),
  order_item_id     uuid REFERENCES order_items(id),
  topic             text NOT NULL CHECK (topic IN ('manual_request', 'order_issue', 'general')),
  status            text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  access_token_hash bytea UNIQUE,              -- acceso del invitado a su chat
  last_message_at   timestamptz,
  closed_at         timestamptz,
  closed_by         uuid REFERENCES users(id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_conv_party CHECK (user_id IS NOT NULL OR guest_email IS NOT NULL),
  CONSTRAINT ck_conv_issue_needs_order CHECK (topic <> 'order_issue' OR order_id IS NOT NULL)
);
CREATE INDEX ix_conversations_inbox ON conversations (last_message_at DESC) WHERE status = 'open';
CREATE INDEX ix_conversations_order ON conversations (order_id) WHERE order_id IS NOT NULL;
CREATE INDEX ix_conversations_user ON conversations (user_id) WHERE user_id IS NOT NULL;

CREATE TABLE messages (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES conversations(id),
  sender_type     text NOT NULL CHECK (sender_type IN ('customer', 'admin', 'system')),
  sender_user_id  uuid REFERENCES users(id),
  -- 'credential' = el admin marco el mensaje como credencial (hoy plano; permite cifrar/purgar luego)
  kind            text NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'credential')),
  body            text NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
  read_at         timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_msg_admin_sender CHECK (sender_type <> 'admin' OR sender_user_id IS NOT NULL)
);
CREATE INDEX ix_messages_conversation ON messages (conversation_id, created_at);
CREATE INDEX ix_messages_unread ON messages (conversation_id) WHERE read_at IS NULL;

CREATE FUNCTION touch_conversation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE conversations SET last_message_at = NEW.created_at WHERE id = NEW.conversation_id;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_messages_touch_conversation
  AFTER INSERT ON messages FOR EACH ROW EXECUTE FUNCTION touch_conversation();

-- Reembolsos / cancelaciones (se coordinan por soporte; aqui queda el registro)
CREATE TABLE refunds (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  order_id        uuid NOT NULL REFERENCES orders(id),
  payment_id      uuid NOT NULL REFERENCES payments(id),
  order_item_id   uuid REFERENCES order_items(id),
  conversation_id uuid REFERENCES conversations(id),
  amount_bob      numeric(14,2) NOT NULL CHECK (amount_bob > 0),
  -- 'wallet' = abono al saldo propio (solo usuarios registrados; la regla
  -- "invitado => original_method" la valida la app). 'original_method' = devolucion manual.
  destination     text NOT NULL DEFAULT 'wallet' CHECK (destination IN ('wallet', 'original_method')),
  status          text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'done', 'rejected')),
  reason          text,
  external_ref    text,                        -- referencia de la devolucion manual
  requested_by    uuid REFERENCES users(id),
  processed_by    uuid REFERENCES users(id),
  processed_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_refund_done CHECK (status <> 'done' OR (processed_by IS NOT NULL AND processed_at IS NOT NULL))
);
CREATE INDEX ix_refunds_order ON refunds (order_id);

-- ---------------------------------------------------------------------
-- Billetera (saldo propio, en Bs). El libro mayor es la verdad; wallets.balance
-- se mantiene por trigger y el CHECK (>= 0) impide el sobregiro: dos compras
-- simultaneas se serializan por el bloqueo de fila de wallets y la segunda falla.
-- La billetera se crea la primera vez que hace falta (INSERT ... ON CONFLICT DO NOTHING).
-- ---------------------------------------------------------------------
CREATE TABLE wallets (
  user_id    uuid PRIMARY KEY REFERENCES users(id),
  balance    numeric(14,2) NOT NULL DEFAULT 0 CHECK (balance >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE wallet_ledger (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id         uuid NOT NULL REFERENCES wallets(user_id),
  entry_type      text NOT NULL CHECK (entry_type IN
                    ('refund_credit', 'purchase_debit', 'purchase_reversal', 'admin_adjustment')),
  amount          numeric(14,2) NOT NULL CHECK (amount <> 0),   -- + abono / - cargo
  balance_after   numeric(14,2) NOT NULL,                       -- lo llena el trigger; NO lo mandes
  refund_id       uuid REFERENCES refunds(id),
  order_id        uuid REFERENCES orders(id),
  payment_id      uuid REFERENCES payments(id),
  -- Clave de idempotencia: ej. 'refund:<refund_id>' o 'pay:<payment_id>'
  idempotency_key text NOT NULL UNIQUE,
  note            text,
  created_by      uuid REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_ledger_sign CHECK (
    (entry_type IN ('refund_credit', 'purchase_reversal') AND amount > 0)
    OR (entry_type = 'purchase_debit' AND amount < 0)
    OR entry_type = 'admin_adjustment'),
  CONSTRAINT ck_ledger_refs CHECK (
    (entry_type <> 'refund_credit' OR refund_id IS NOT NULL)
    AND (entry_type NOT IN ('purchase_debit', 'purchase_reversal') OR payment_id IS NOT NULL)
    AND (entry_type <> 'admin_adjustment' OR (note IS NOT NULL AND created_by IS NOT NULL)))
);
CREATE INDEX ix_wallet_ledger_user ON wallet_ledger (user_id, id DESC);
-- Un reembolso se abona UNA sola vez; un pago se debita UNA sola vez
CREATE UNIQUE INDEX uq_ledger_one_credit_per_refund ON wallet_ledger (refund_id)
  WHERE entry_type = 'refund_credit';
CREATE UNIQUE INDEX uq_ledger_one_debit_per_payment ON wallet_ledger (payment_id)
  WHERE entry_type = 'purchase_debit';

CREATE FUNCTION wallet_apply_entry() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE new_balance numeric;
BEGIN
  UPDATE wallets SET balance = balance + NEW.amount
   WHERE user_id = NEW.user_id
   RETURNING balance INTO new_balance;      -- el CHECK (balance >= 0) frena el sobregiro
  IF NOT FOUND THEN
    RAISE EXCEPTION 'la billetera de % no existe', NEW.user_id;
  END IF;
  NEW.balance_after := new_balance;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_wallet_ledger_apply
  BEFORE INSERT ON wallet_ledger FOR EACH ROW EXECUTE FUNCTION wallet_apply_entry();
CREATE TRIGGER trg_wallet_ledger_append_only
  BEFORE UPDATE OR DELETE ON wallet_ledger FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------
-- Home por JSON (borrador / publicado)
-- ---------------------------------------------------------------------
CREATE TABLE storefront_pages (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  slug       text NOT NULL UNIQUE,             -- 'home'
  title      text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO storefront_pages (slug, title) VALUES ('home', 'Inicio');

CREATE TABLE page_versions (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  page_id        uuid NOT NULL REFERENCES storefront_pages(id),
  version        integer NOT NULL CHECK (version > 0),
  status         text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  schema_version integer NOT NULL DEFAULT 1,
  content        jsonb NOT NULL,               -- {"sections":[{"type":"hero","settings":{...}}, ...]}
  created_by     uuid REFERENCES users(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  published_at   timestamptz,
  UNIQUE (page_id, version),
  CONSTRAINT ck_page_published CHECK (status <> 'published' OR published_at IS NOT NULL)
);
-- Un borrador y un publicado por pagina. Al publicar: archivar el vigente primero, en la misma transaccion.
CREATE UNIQUE INDEX uq_page_one_draft     ON page_versions (page_id) WHERE status = 'draft';
CREATE UNIQUE INDEX uq_page_one_published ON page_versions (page_id) WHERE status = 'published';

-- ---------------------------------------------------------------------
-- Auditoria y cola de trabajos
-- ---------------------------------------------------------------------
CREATE TABLE audit_log (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_type    text NOT NULL CHECK (actor_type IN ('user', 'system', 'webhook')),
  actor_user_id uuid REFERENCES users(id),
  action        text NOT NULL,
  entity_type   text NOT NULL,
  entity_id     text,
  before        jsonb,
  after         jsonb,
  ip            inet,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_audit_entity ON audit_log (entity_type, entity_id, created_at DESC);
CREATE INDEX ix_audit_time ON audit_log (created_at DESC);
CREATE TRIGGER trg_audit_log_append_only
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Cola minima con encolado transaccional. OMITELA si usas pg-boss / Graphile Worker.
CREATE TABLE jobs (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  queue        text NOT NULL,
  type         text NOT NULL,
  payload      jsonb NOT NULL DEFAULT '{}'::jsonb,
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'done', 'dead')),
  run_at       timestamptz NOT NULL DEFAULT now(),
  attempts     integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 8,
  locked_at    timestamptz,
  locked_by    text,
  dedup_key    text,
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz
);
CREATE INDEX ix_jobs_ready ON jobs (queue, run_at) WHERE status = 'pending';
CREATE INDEX ix_jobs_stuck ON jobs (locked_at) WHERE status = 'processing';
CREATE UNIQUE INDEX uq_jobs_dedup ON jobs (dedup_key)
  WHERE dedup_key IS NOT NULL AND status IN ('pending', 'processing');

-- ---------------------------------------------------------------------
-- Disponibilidad efectiva de una variante (lo que ve el cliente)
-- Falta en la app: saldo del proveedor bajo y circuit breaker de Vemper.
-- ---------------------------------------------------------------------
CREATE VIEW v_variant_availability AS
SELECT v.id AS variant_id,
       v.product_id,
       (v.is_enabled
        AND v.deleted_at IS NULL
        AND p.deleted_at IS NULL
        AND p.status = 'active'
        AND CASE v.fulfillment_type
              WHEN 'own_stock' THEN EXISTS (
                SELECT 1 FROM stock_units su
                WHERE su.variant_id = v.id AND su.status = 'available')
              WHEN 'manual_chat' THEN true
              ELSE COALESCE(pv.is_active AND pv.missing_since IS NULL
                            AND (pv.stock IS NULL OR pv.stock > 0), false)
            END) AS is_available
FROM product_variants v
JOIN products p ON p.id = v.product_id
LEFT JOIN provider_variants pv ON pv.id = v.provider_variant_id;

-- ---------------------------------------------------------------------
-- updated_at automatico en toda tabla que lo tenga
-- ---------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOR t IN
    SELECT c.table_name
    FROM information_schema.columns c
    JOIN information_schema.tables tb
      ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name
    WHERE c.table_schema = current_schema()
      AND c.column_name = 'updated_at'
      AND tb.table_type = 'BASE TABLE'
  LOOP
    EXECUTE format(
      'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON %I
         FOR EACH ROW EXECUTE FUNCTION set_updated_at()', t, t);
  END LOOP;
END $$;

COMMIT;

-- ---------------------------------------------------------------------
-- Recomendado en produccion/QA (roles app reales; migrador es dueño de objetos):
--   REVOKE DELETE, TRUNCATE ON ALL TABLES IN SCHEMA public FROM playnex_app_prod;
--   GRANT DELETE ON product_images, jobs, provider_requests TO playnex_app_prod;
--   REVOKE DELETE, TRUNCATE ON ALL TABLES IN SCHEMA public FROM playnex_app_qa;
--   GRANT DELETE ON product_images, jobs, provider_requests TO playnex_app_qa;
-- Nada mas se borra: orders, payments, deliveries, audit_log, etc. son historial.
-- ---------------------------------------------------------------------
