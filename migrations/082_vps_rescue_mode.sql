-- 082_vps_rescue_mode.sql
-- Tracks app-side state for VPS instances booted into Linode's Finnix recovery
-- environment. Linode's instance object exposes no "rescue mode" flag, so we
-- track it ourselves to drive the UI banner, SSH bridge credential selection,
-- and the exit-rescue flow.

ALTER TABLE vps_instances
  ADD COLUMN rescue_active boolean NOT NULL DEFAULT false,
  ADD COLUMN rescue_started_at timestamptz,
  ADD COLUMN rescue_password_enc text;

COMMENT ON COLUMN vps_instances.rescue_active IS 'True when instance is booted into Linode Finnix recovery environment';
COMMENT ON COLUMN vps_instances.rescue_started_at IS 'Timestamp the current rescue session was started (cleared on exit)';
COMMENT ON COLUMN vps_instances.rescue_password_enc IS 'Optional encrypted rescue SSH password (separate from the normal root password)';
