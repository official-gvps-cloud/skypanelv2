-- Migration 129: Global JWT invalidation cutoff per user
-- When password changes/resets (or similar credential events) stamp
-- tokens_revoked_before; auth middlewares reject JWTs whose iat is earlier.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS tokens_revoked_before TIMESTAMPTZ;
