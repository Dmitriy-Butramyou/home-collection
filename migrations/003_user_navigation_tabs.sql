-- Per-user navigation tab visibility and ordering for quick-switch collection tabs
CREATE TABLE IF NOT EXISTS user_collection_tab_prefs (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  collection_id UUID NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  show_in_tabs BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, collection_id)
);

CREATE INDEX IF NOT EXISTS idx_user_tab_prefs_user
  ON user_collection_tab_prefs(user_id, sort_order);
