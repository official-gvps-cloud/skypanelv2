-- 083_vps_rescue_ssh_key.sql
-- Adds SSH-key-based rescue credentials and bootstrap tracking.
--
-- The platform injects an ed25519 public key into Finnix's authorized_keys via
-- Lish (when the customer does not set a rescue password). The matching
-- encrypted private key is stored here, and the SSH bridge uses it to connect.
-- rescue_bootstrap_completed_at records when Lish-via-SSH injection succeeded.
-- rescue_bootstrap_error captures the last failure for ops debugging; it is
-- never surfaced to customers.

ALTER TABLE vps_instances
  ADD COLUMN rescue_ssh_private_key_enc text,
  ADD COLUMN rescue_bootstrap_completed_at timestamptz,
  ADD COLUMN rescue_bootstrap_error text;

COMMENT ON COLUMN vps_instances.rescue_ssh_private_key_enc IS 'Encrypted ed25519 private key generated for passwordless rescue SSH access (cleared on exit)';
COMMENT ON COLUMN vps_instances.rescue_bootstrap_completed_at IS 'Timestamp the Lish-via-SSH bootstrap command last completed successfully';
COMMENT ON COLUMN vps_instances.rescue_bootstrap_error IS 'Internal code for the last rescue bootstrap failure (never shown to customers)';
