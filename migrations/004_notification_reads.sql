ALTER TABLE orders ADD COLUMN notification_reads text[] NOT NULL DEFAULT '{}'
  CHECK (notification_reads <@ ARRAY['PREPARATION_COMPLETE', 'OUT_FOR_DELIVERY']::text[]);
