CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Users
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL, -- PBKDF2-HMAC-SHA512 (210k iterations)
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Families & Invites
-- Any member of a family automatically sees all collections with family_id = family.id
-- and has full permissions to add/edit items and modify collection schema/status labels.
CREATE TABLE IF NOT EXISTS families (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS family_members (
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (family_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_family_members_user ON family_members(user_id);

CREATE TABLE IF NOT EXISTS family_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id UUID NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE, -- cryptographically random URL-safe token
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_family_invites_family ON family_invites(family_id);

-- 3. Collections (Personal when family_id IS NULL, Family Shared when family_id IS NOT NULL)
CREATE TABLE IF NOT EXISTS collections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT 'layers',
  accent_color TEXT NOT NULL DEFAULT 'amber',
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id UUID REFERENCES families(id) ON DELETE SET NULL,
  status_tracking_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  status_tracker_name TEXT NOT NULL DEFAULT 'Status',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_collections_owner ON collections(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_collections_family ON collections(family_id) WHERE family_id IS NOT NULL;

-- 4. Dynamic Field Definitions per Collection
CREATE TABLE IF NOT EXISTS collection_fields (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id UUID NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  field_key TEXT NOT NULL,          -- e.g. 'name', 'author', 'price', 'custom_1a2b'
  catalog_key TEXT,                 -- NULL for arbitrary custom fields; matches standard catalog key otherwise
  label TEXT NOT NULL,              -- user-customizable display label
  field_type TEXT NOT NULL CHECK (
    field_type IN ('text', 'textarea', 'number', 'currency', 'date', 'select', 'boolean', 'url', 'image')
  ),
  options JSONB NOT NULL DEFAULT '[]'::jsonb, -- choices for 'select' fields
  is_required BOOLEAN NOT NULL DEFAULT FALSE,
  hidden_from_guests BOOLEAN NOT NULL DEFAULT FALSE,
  show_on_card BOOLEAN NOT NULL DEFAULT TRUE,
  is_filterable BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (collection_id, field_key)
);
CREATE INDEX IF NOT EXISTS idx_collection_fields_collection ON collection_fields(collection_id, sort_order);

-- 5. Customizable Status Labels per Collection
CREATE TABLE IF NOT EXISTS collection_status_labels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id UUID NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  label TEXT NOT NULL,              -- e.g. 'Not Read', 'Reading Now', 'Finished'
  color TEXT NOT NULL DEFAULT 'stone', -- stone | amber | emerald | sky | rose | violet
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  tracks_completion_date BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_status_labels_collection ON collection_status_labels(collection_id, sort_order);

-- 6. Collection Items (Dynamic JSONB Values)
CREATE TABLE IF NOT EXISTS collection_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id UUID NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  data JSONB NOT NULL DEFAULT '{}'::jsonb, -- keyed by collection_fields.field_key
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_items_collection_created ON collection_items(collection_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_items_data_gin ON collection_items USING GIN (data);

-- 7. Per-Person Status Tracking (Auto-Scales to Any Nth Family Member)
CREATE TABLE IF NOT EXISTS item_member_statuses (
  item_id UUID NOT NULL REFERENCES collection_items(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status_label_id UUID REFERENCES collection_status_labels(id) ON DELETE SET NULL,
  completed_at DATE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (item_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_item_statuses_user ON item_member_statuses(user_id);

-- 8. Named Guest Accounts & Collection Scopes (Strict GET-only)
CREATE TABLE IF NOT EXISTS guest_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,      -- PBKDF2-HMAC-SHA512 (210k iterations)
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id UUID REFERENCES families(id) ON DELETE CASCADE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS guest_collection_access (
  guest_id UUID NOT NULL REFERENCES guest_accounts(id) ON DELETE CASCADE,
  collection_id UUID NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  PRIMARY KEY (guest_id, collection_id)
);

-- 9. Auth Sessions (Unified Bearer Tokens for Users & Guests)
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,      -- SHA-256 hash of opaque random bearer token
  principal_type TEXT NOT NULL CHECK (principal_type IN ('user', 'guest')),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  guest_id UUID REFERENCES guest_accounts(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (principal_type = 'user' AND user_id IS NOT NULL AND guest_id IS NULL) OR
    (principal_type = 'guest' AND guest_id IS NOT NULL AND user_id IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
