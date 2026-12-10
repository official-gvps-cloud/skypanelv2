-- Migration 109: Remove Network Shield (iptoasn / Tor list) entirely.
-- BitNinja is the sole network-layer security backend.
--
-- Append-only: do not edit 092_network_shield.sql. Historic activity_log rows
-- that mention network_shield.* are left in place for audit.

DROP TABLE IF EXISTS network_shield_hits;

DELETE FROM platform_settings WHERE key = 'network_shield';
