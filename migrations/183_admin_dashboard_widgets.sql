-- 183: Per-staff admin dashboard widget layout (WiseCP-style cockpit).
-- One row per admin user. `layout` is a JSONB array of
-- { id, visible, order } objects. Unknown widget ids are ignored at read time;
-- missing catalog ids are filled from defaults.

CREATE TABLE IF NOT EXISTS admin_dashboard_widgets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  layout JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT admin_dashboard_widgets_user_unique UNIQUE (user_id)
);

CREATE INDEX IF NOT EXISTS idx_admin_dashboard_widgets_user_id
  ON admin_dashboard_widgets (user_id);

COMMENT ON TABLE admin_dashboard_widgets IS
  'Per-admin widget order and visibility for the /admin cockpit.';
