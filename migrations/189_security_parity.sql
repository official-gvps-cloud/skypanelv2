-- Migration 189: Security parity settings (2FA enforcement, admin IP allowlist,
-- panel DB backup). Defaults are fail-open so existing operators (including
-- Storm) are not locked out: 2FA require is off until an admin enables it, and
-- an empty admin IP allowlist means no IP restriction.
--
-- Stored as a platform_settings JSONB row (same pattern as fraudlabspro).
-- ON CONFLICT DO NOTHING so re-running never clobbers an admin's saved values.

INSERT INTO platform_settings (key, value)
VALUES (
    'security_parity',
    '{
        "require_2fa_clients": false,
        "require_2fa_admins": false,
        "admin_ip_allowlist": [],
        "panel_backup_enabled": false,
        "panel_backup_destination": "",
        "panel_backup_command": "",
        "panel_backup_last_run_at": null,
        "panel_backup_last_status": null,
        "panel_backup_last_error": null,
        "panel_backup_last_path": null
    }'::jsonb
)
ON CONFLICT (key) DO NOTHING;
