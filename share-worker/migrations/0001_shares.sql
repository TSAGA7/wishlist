CREATE TABLE IF NOT EXISTS shares (
  id TEXT PRIMARY KEY NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  owner_key_hash TEXT NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('wish', 'checklist')),
  permission TEXT NOT NULL CHECK (permission IN ('view', 'edit')),
  payload_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_shares_updated_at ON shares(updated_at);
