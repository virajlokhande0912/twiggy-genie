ALTER TABLE conversations ADD COLUMN recommendations jsonb NOT NULL DEFAULT '[]';

CREATE TABLE password_resets (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  digest text UNIQUE NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE TABLE order_groups (
  id uuid PRIMARY KEY,
  host_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id text NOT NULL REFERENCES restaurants(id),
  invite_digest text UNIQUE NOT NULL,
  invite_expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  staged_at timestamptz,
  placed_at timestamptz,
  version integer NOT NULL DEFAULT 0
);
CREATE TABLE order_group_members (
  group_id uuid NOT NULL REFERENCES order_groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  items jsonb NOT NULL DEFAULT '[]',
  PRIMARY KEY(group_id,user_id)
);
CREATE INDEX order_group_members_user_idx ON order_group_members(user_id);
ALTER TABLE carts ADD COLUMN group_id uuid REFERENCES order_groups(id) ON DELETE SET NULL;
