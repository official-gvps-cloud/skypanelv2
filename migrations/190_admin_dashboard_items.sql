-- 190: Per-staff admin cockpit items (reminders, tasks, notes).
-- One table, discriminated by item_type. Rows belong to the staff user
-- (user_id). organization_id is recorded when the admin has an active org
-- for activity-log context; it is not the list tenant key.

CREATE TABLE IF NOT EXISTS admin_dashboard_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
  item_type TEXT NOT NULL
    CHECK (item_type IN ('reminder', 'task', 'note')),
  title TEXT NOT NULL,
  body TEXT,
  due_at TIMESTAMPTZ,
  link_kind TEXT
    CHECK (link_kind IS NULL OR link_kind IN ('ticket', 'client')),
  link_id UUID,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT admin_dashboard_items_title_not_blank
    CHECK (char_length(btrim(title)) > 0),
  CONSTRAINT admin_dashboard_items_link_pair
    CHECK (
      (link_kind IS NULL AND link_id IS NULL)
      OR (link_kind IS NOT NULL AND link_id IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_admin_dashboard_items_user_type
  ON admin_dashboard_items (user_id, item_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_dashboard_items_open
  ON admin_dashboard_items (user_id, item_type, due_at)
  WHERE completed_at IS NULL;

COMMENT ON TABLE admin_dashboard_items IS
  'Per-admin cockpit reminders, tasks, and notes for the /admin widget grid.';
