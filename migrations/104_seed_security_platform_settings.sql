-- Migration 104: Seed DB-backed Network Shield / FraudLabsPro config
--
-- Mirrors the current env-var defaults documented in api/config/index.ts so
-- behavior does not change on deploy. Once seeded, api/services/networkShieldService.ts
-- and api/services/fraudLabsProService.ts read these rows via getPlatformSetting()
-- first, falling back to the env vars only if the row is somehow missing.
-- ON CONFLICT DO NOTHING so re-running this migration (or a deploy that already
-- has admin-edited values) never clobbers an admin's saved configuration.

INSERT INTO platform_settings (key, value)
VALUES (
    'network_shield',
    '{
        "enabled": false,
        "blockVpn": true,
        "blockTor": true,
        "blockProxy": true,
        "persistBlocks": false,
        "requireLists": false,
        "syncIntervalMs": 21600000
    }'::jsonb
)
ON CONFLICT (key) DO NOTHING;

INSERT INTO platform_settings (key, value)
VALUES (
    'fraudlabspro',
    '{
        "enabled": false,
        "rejectScore": 80,
        "rejectVpn": true,
        "rejectProxy": true,
        "rejectTor": true,
        "rejectDisposableEmail": true
    }'::jsonb
)
ON CONFLICT (key) DO NOTHING;
