CREATE TABLE IF NOT EXISTS ine_flow_state (
  user_id TEXT NOT NULL,
  flow_id TEXT NOT NULL,
  state_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, flow_id)
);

CREATE INDEX IF NOT EXISTS ine_flow_state_expires_at ON ine_flow_state (expires_at);
