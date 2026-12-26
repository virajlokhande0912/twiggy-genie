ALTER TABLE order_group_members ADD COLUMN left_at timestamptz
  CHECK (left_at IS NULL OR items = '[]'::jsonb);
