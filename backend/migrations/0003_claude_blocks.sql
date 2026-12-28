-- Only daily totals, never individual requests or visitor identifiers.
CREATE TABLE IF NOT EXISTS claude_blocks_daily (
  day TEXT NOT NULL,
  agent TEXT NOT NULL,
  blocks INTEGER NOT NULL DEFAULT 0 CHECK (blocks >= 0),
  PRIMARY KEY (day, agent)
);
