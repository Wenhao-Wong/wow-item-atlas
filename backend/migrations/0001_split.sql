CREATE TABLE IF NOT EXISTS entries (
  key TEXT PRIMARY KEY, owner TEXT NOT NULL, item_id TEXT NOT NULL,
  name TEXT NOT NULL, payload TEXT NOT NULL, revision INTEGER NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS entries_owner ON entries(owner, item_id);
CREATE TABLE IF NOT EXISTS revisions (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, item_id TEXT NOT NULL, revision INTEGER NOT NULL,
  payload TEXT NOT NULL, note TEXT NOT NULL, actor TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS revisions_owner_item ON revisions(owner, item_id, revision);
CREATE TABLE IF NOT EXISTS catalog_items (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, search_text TEXT NOT NULL, payload TEXT NOT NULL,
  content_hash TEXT NOT NULL, import_id TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS catalog_refs (
  item_id TEXT NOT NULL, ref_id TEXT NOT NULL, role TEXT NOT NULL,
  PRIMARY KEY(item_id, ref_id, role)
);
CREATE INDEX IF NOT EXISTS catalog_refs_reverse ON catalog_refs(ref_id, role);
CREATE TABLE IF NOT EXISTS catalog_imports (
  id TEXT PRIMARY KEY, digest TEXT NOT NULL, actor TEXT NOT NULL, note TEXT NOT NULL,
  item_count INTEGER NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS catalog_lock (id INTEGER PRIMARY KEY, version INTEGER NOT NULL, token TEXT NOT NULL);
INSERT OR IGNORE INTO catalog_lock VALUES(1,0,'');
CREATE TABLE IF NOT EXISTS oauth_states (
  state TEXT PRIMARY KEY, verifier TEXT NOT NULL, client_challenge TEXT NOT NULL,
  client_state TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS oauth_handoffs (
  code_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, login TEXT NOT NULL,
  challenge TEXT NOT NULL, expires_at INTEGER NOT NULL
);
