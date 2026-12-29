CREATE TABLE IF NOT EXISTS users (
  id            serial PRIMARY KEY,
  email         text NOT NULL UNIQUE,
  name          text NOT NULL,
  password_hash text NOT NULL,
  role          text NOT NULL DEFAULT 'EMPLOYEE' CHECK (role IN ('EMPLOYEE','VENDOR','ADMIN'))
);

CREATE TABLE IF NOT EXISTS shops (
  id          serial PRIMARY KEY,
  name        text NOT NULL UNIQUE,
  description text NOT NULL,
  owner_id    int NOT NULL REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS menu_items (
  id          serial PRIMARY KEY,
  shop_id     int NOT NULL REFERENCES shops(id),
  name        text NOT NULL,
  description text NOT NULL,
  price_paise int NOT NULL CHECK (price_paise > 0),
  is_veg      boolean NOT NULL,
  stock       int NOT NULL CHECK (stock >= 0),
  UNIQUE (shop_id, name)
);

CREATE TABLE IF NOT EXISTS orders (
  id              serial PRIMARY KEY,
  user_id         int NOT NULL REFERENCES users(id),
  shop_id         int NOT NULL REFERENCES shops(id),
  status          text NOT NULL DEFAULT 'PLACED'
                  CHECK (status IN ('AWAITING_PAYMENT','PLACED','PREPARING','READY','PICKED_UP','CANCELLED')),
  payment_method  text NOT NULL DEFAULT 'AT_PICKUP'
                  CHECK (payment_method IN ('ONLINE','AT_PICKUP')),
  payment_status  text NOT NULL DEFAULT 'UNPAID'
                  CHECK (payment_status IN ('UNPAID','PAID')),
  total_paise     int NOT NULL,
  pickup_code     text NOT NULL,
  idempotency_key uuid NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS orders_shop_status ON orders (shop_id, status);

ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check
  CHECK (status IN ('AWAITING_PAYMENT','PLACED','PREPARING','READY','PICKED_UP','CANCELLED'));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_method text NOT NULL DEFAULT 'LEGACY';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'UNPAID';
ALTER TABLE orders ALTER COLUMN payment_method SET DEFAULT 'AT_PICKUP';
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_payment_method_check;
ALTER TABLE orders ADD CONSTRAINT orders_payment_method_check
  CHECK (payment_method IN ('ONLINE','AT_PICKUP','LEGACY'));
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_payment_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_payment_status_check
  CHECK (payment_status IN ('UNPAID','PAID'));

CREATE TABLE IF NOT EXISTS order_items (
  id           serial PRIMARY KEY,
  order_id     int NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id int NOT NULL REFERENCES menu_items(id),
  quantity     int NOT NULL CHECK (quantity > 0),
  price_paise  int NOT NULL
);

CREATE EXTENSION IF NOT EXISTS vector;
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS embedding vector(768); -- nomic-embed-text

CREATE TABLE IF NOT EXISTS occupancy_readings (
  id           serial PRIMARY KEY,
  people       int NOT NULL CHECK (people >= 0),
  recorded_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE shops ADD COLUMN IF NOT EXISTS address text NOT NULL DEFAULT '';
ALTER TABLE shops ADD COLUMN IF NOT EXISTS rating numeric(2,1) NOT NULL DEFAULT 0;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS image_url text;
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS image_url text;
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS rating numeric(2,1) NOT NULL DEFAULT 0;
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS review_count int NOT NULL DEFAULT 0;
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS customisable boolean NOT NULL DEFAULT false;
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS is_available boolean NOT NULL DEFAULT true;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS ready_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS picked_up_at timestamptz;

CREATE TABLE IF NOT EXISTS payment_attempts (
  id                  bigserial PRIMARY KEY,
  order_id            int NOT NULL UNIQUE REFERENCES orders(id),
  provider_order_id   text UNIQUE,
  provider_payment_id text UNIQUE,
  amount_paise        int NOT NULL CHECK (amount_paise > 0),
  currency            text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  status              text NOT NULL DEFAULT 'CREATING'
                      CHECK (status IN ('CREATING','PENDING','PAID','FAILED','EXPIRED','REFUND_REQUIRED')),
  expires_at          timestamptz NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  paid_at             timestamptz,
  failure_reason      text
);
ALTER TABLE payment_attempts ALTER COLUMN status SET DEFAULT 'CREATING';
ALTER TABLE payment_attempts DROP CONSTRAINT IF EXISTS payment_attempts_status_check;
ALTER TABLE payment_attempts ADD CONSTRAINT payment_attempts_status_check
  CHECK (status IN ('CREATING','PENDING','PAID','FAILED','EXPIRED','REFUND_REQUIRED'));
DROP INDEX IF EXISTS payment_attempts_expiry;
CREATE INDEX payment_attempts_expiry ON payment_attempts (expires_at)
  WHERE status IN ('CREATING','PENDING','FAILED');

CREATE TABLE IF NOT EXISTS payment_webhook_events (
  event_id    text PRIMARY KEY,
  event_type  text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
