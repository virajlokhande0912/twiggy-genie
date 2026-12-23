CREATE TABLE restaurants (
  id text PRIMARY KEY, name text NOT NULL, city text NOT NULL, cuisine text NOT NULL,
  description text NOT NULL, lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  rating numeric(2,1) NOT NULL CHECK (rating BETWEEN 0 AND 5),
  open_hours text NOT NULL, is_open boolean NOT NULL,
  price_band integer NOT NULL CHECK (price_band BETWEEN 1 AND 4)
);
CREATE INDEX restaurants_city_idx ON restaurants(city);
CREATE TABLE dishes (
  id text PRIMARY KEY, restaurant_id text NOT NULL REFERENCES restaurants(id), name text NOT NULL,
  veg_type text NOT NULL CHECK (veg_type IN ('veg','egg','nonveg')), jain_friendly boolean NOT NULL,
  spice_level integer NOT NULL CHECK (spice_level BETWEEN 0 AND 5), allergens text[],
  price_paise integer NOT NULL CHECK (price_paise > 0), prep_minutes integer NOT NULL CHECK (prep_minutes > 0),
  rating numeric(2,1) NOT NULL CHECK (rating BETWEEN 0 AND 5)
);
CREATE INDEX dishes_restaurant_idx ON dishes(restaurant_id);
CREATE TABLE users (
  id uuid PRIMARY KEY, email text UNIQUE, password_hash text, name text NOT NULL,
  city text NOT NULL, address text NOT NULL, lat double precision, lng double precision,
  diet text NOT NULL CHECK (diet IN ('veg','jain','eggetarian','nonveg')),
  allergens text[] NOT NULL DEFAULT '{}', budget_paise integer CHECK (budget_paise > 0),
  profile_version integer NOT NULL DEFAULT 0, memory_since timestamptz,
  evaluator_until timestamptz,
  CHECK ((lat IS NULL) = (lng IS NULL))
);
CREATE INDEX users_evaluator_expiry_idx ON users(evaluator_until) WHERE evaluator_until IS NOT NULL;
CREATE TABLE sessions (
  id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions(user_id);
CREATE TABLE carts (
  id uuid PRIMARY KEY, user_id uuid UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version integer NOT NULL DEFAULT 0, items jsonb NOT NULL DEFAULT '[]', constraints jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE confirmations (
  id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cart_id uuid NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  cart_version integer NOT NULL, profile_version integer NOT NULL, snapshot jsonb NOT NULL,
  total_paise integer NOT NULL, address text NOT NULL, expires_at timestamptz NOT NULL, consumed_at timestamptz
);
CREATE INDEX confirmations_user_idx ON confirmations(user_id,expires_at);
CREATE TABLE orders (
  id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  confirmation_id uuid UNIQUE NOT NULL, snapshot jsonb NOT NULL, address text NOT NULL,
  status text NOT NULL CHECK (status IN ('PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED','CANCELLED')),
  created_at timestamptz NOT NULL, status_at timestamptz NOT NULL, arrival_at timestamptz NOT NULL,
  schedule jsonb NOT NULL
);
CREATE INDEX orders_user_idx ON orders(user_id,created_at DESC);
CREATE TABLE conversations (
  id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL, state text NOT NULL DEFAULT 'discovery', messages jsonb NOT NULL DEFAULT '[]',
  pending jsonb, version integer NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX conversations_owner_idx ON conversations(user_id,updated_at DESC);
