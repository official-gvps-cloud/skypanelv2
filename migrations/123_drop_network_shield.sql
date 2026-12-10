-- Migration 123: Remove Network Shield (iptoasn ASN→IP + Tor lists) entirely.
-- BitNinja (server-side) is the network-layer security backend.
-- FraudLabsPro remains for registration and payment top-offs only.
-- iptoasn.com is untrusted (reported as phishing); all ASN→IP code is gone.
--
-- Append-only: do not edit 092/109/113. Historic activity_log rows that mention
-- network_shield.* are left in place for audit.

DROP TABLE IF EXISTS network_shield_hits;

DELETE FROM platform_settings WHERE key = 'network_shield';
