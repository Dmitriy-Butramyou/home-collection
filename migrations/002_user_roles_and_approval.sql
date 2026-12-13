-- Add administrator role and account approval status to users
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES users(id) ON DELETE SET NULL;

-- Grandfather all existing accounts so current owners immediately become approved admins
UPDATE users
SET is_admin = TRUE,
    approval_status = 'approved',
    approved_at = COALESCE(approved_at, NOW())
WHERE approval_status = 'pending';

CREATE INDEX IF NOT EXISTS idx_users_approval_status ON users(approval_status);
