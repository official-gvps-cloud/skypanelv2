-- Migration 175: Remove Network Shield (iptoasn ASN→IP + Tor lists).
-- FraudLabsPro remains for registration and payment top-offs.
-- Permanent trusted/blocked IP rules (rate_limit_ip_rules) are unchanged.
--
-- Append-only: do not edit 092/109/113/123/126. Historic activity_log rows that
-- mention network_shield.* are left in place for audit.

DROP TABLE IF EXISTS network_shield_hits;

DELETE FROM platform_settings WHERE key = 'network_shield';
