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
                  CHECK (status IN ('PLACED','PREPARING','READY','PICKED_UP','CANCELLED')),
  total_paise     int NOT NULL,
  pickup_code     text NOT NULL,
  idempotency_key uuid NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS orders_shop_status ON orders (shop_id, status);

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
