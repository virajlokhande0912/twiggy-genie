ALTER TABLE confirmations ADD COLUMN IF NOT EXISTS high_value_challenge uuid;

CREATE TABLE IF NOT EXISTS agent_leases (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  lease_id uuid NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS request_windows (
  scope text NOT NULL,
  window_start timestamptz NOT NULL,
  hits integer NOT NULL,
  PRIMARY KEY (scope, window_start)
);
CREATE INDEX IF NOT EXISTS request_windows_expiry_idx ON request_windows(window_start);
