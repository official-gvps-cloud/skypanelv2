-- Migration 119: Enforce one main wallet per organization
--
-- Main wallets historically had no UNIQUE(organization_id); hosting_wallets
-- already does. Duplicate wallet rows make debit/credit by organization_id
-- non-deterministic. Collapse duplicates (keep highest balance, then oldest)
-- then add the unique index.

BEGIN;

-- Merge duplicate balances into the keeper row, then delete extras.
WITH ranked AS (
  SELECT
    id,
    organization_id,
    balance,
    ROW_NUMBER() OVER (
      PARTITION BY organization_id
      ORDER BY balance DESC, created_at ASC NULLS FIRST, id ASC
    ) AS rn
  FROM wallets
),
dupes AS (
  SELECT organization_id, SUM(balance) AS total_balance
  FROM wallets
  GROUP BY organization_id
  HAVING COUNT(*) > 1
),
keepers AS (
  SELECT r.id, r.organization_id, d.total_balance
  FROM ranked r
  JOIN dupes d ON d.organization_id = r.organization_id
  WHERE r.rn = 1
)
UPDATE wallets w
SET balance = k.total_balance,
    updated_at = NOW()
FROM keepers k
WHERE w.id = k.id;

DELETE FROM wallets w
USING (
  SELECT id
  FROM (
    SELECT
      id,
      ROW_NUMBER() OVER (
        PARTITION BY organization_id
        ORDER BY balance DESC, created_at ASC NULLS FIRST, id ASC
      ) AS rn
    FROM wallets
  ) ranked
  WHERE rn > 1
) extras
WHERE w.id = extras.id;

CREATE UNIQUE INDEX IF NOT EXISTS idx_wallets_organization_id_unique
  ON wallets (organization_id);

COMMIT;
