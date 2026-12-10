-- Migration 168: Canonical user IP/device ledger
--
-- Fixes the root gap found in the Rahul fraud investigation: signup IPs were
-- only ever captured when FraudLabsPro happened to run, and IP/device data
-- was scattered across user_sessions, fraud_checks, and activity_logs with
-- no single queryable source. This migration:
--   1. Adds users.signup_ip / signup_user_agent, backfilled best-effort.
--   2. Creates user_ip_events, a single append-only ledger of every IP
--      sighting for a user (register/verify_email/login/payment/session),
--      backfilled from the three existing sources above.
--
-- Note: fraud_checks rows for check_type='registration' never carry a
-- user_id (api/services/fraudLabsProService.ts screenRegistration() is
-- called before the user row exists), so that source is backfilled by
-- matching on email instead.
--
-- Append-only: no existing table is altered destructively, no data is
-- deleted. All backfill UPDATEs are guarded so re-running this migration
-- (which the runner's checksum validation prevents anyway) would be a
-- no-op rather than clobber admin/user-entered data.

CREATE TABLE IF NOT EXISTS user_ip_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_type varchar(30) NOT NULL CHECK (event_type IN ('register', 'verify_email', 'login', 'payment', 'session')),
  ip_address inet,
  user_agent text,
  browser varchar(100),
  os varchar(100),
  source varchar(30) NOT NULL CHECK (source IN ('auth', 'payments', 'fraud', 'backfill')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_ip_events_user ON user_ip_events(user_id);
CREATE INDEX IF NOT EXISTS idx_user_ip_events_ip ON user_ip_events(ip_address);
CREATE INDEX IF NOT EXISTS idx_user_ip_events_created ON user_ip_events(created_at);

COMMENT ON TABLE user_ip_events IS
  'Append-only ledger of every IP/device sighting for a user, across registration, email verification, login, payment, and session creation. Canonical source for admin IP/device history (see api/routes/admin/ipLedger.ts).';

ALTER TABLE users ADD COLUMN IF NOT EXISTS signup_ip varchar(64);
ALTER TABLE users ADD COLUMN IF NOT EXISTS signup_user_agent text;

-- Backfill 1: signup_ip from the earliest 'registration' fraud_checks row,
-- matched by email (user_id is never populated on these rows historically).
UPDATE users u
   SET signup_ip = frc.ip_address::text
  FROM (
         SELECT DISTINCT ON (email) email, ip_address
           FROM fraud_checks
          WHERE check_type = 'registration'
            AND ip_address IS NOT NULL
            AND email IS NOT NULL
          ORDER BY email, created_at ASC
       ) frc
 WHERE u.email = frc.email
   AND u.signup_ip IS NULL;

-- Backfill 2: fill any remaining signup_ip, and signup_user_agent (which
-- fraud_checks never stores), from each user's earliest user_sessions row.
UPDATE users u
   SET signup_ip = COALESCE(u.signup_ip, fs.ip_address),
       signup_user_agent = COALESCE(u.signup_user_agent, fs.user_agent)
  FROM (
         SELECT DISTINCT ON (user_id) user_id, ip_address, user_agent
           FROM user_sessions
          ORDER BY user_id, created_at ASC
       ) fs
 WHERE u.id = fs.user_id
   AND (u.signup_ip IS NULL OR u.signup_user_agent IS NULL);

-- Backfill 3: seed user_ip_events from user_sessions (one row per session).
INSERT INTO user_ip_events (user_id, event_type, ip_address, user_agent, browser, os, source, created_at)
SELECT user_id, 'session', ip_address::inet, user_agent, browser, os, 'backfill', created_at
  FROM user_sessions
 WHERE ip_address IS NOT NULL
   AND ip_address ~ '^[0-9a-fA-F.:]+$';

-- Backfill 4: seed user_ip_events from fraud_checks (registration/payment
-- checks). Registration rows join to users by email since user_id is null;
-- payment rows already carry user_id when the payer was authenticated.
INSERT INTO user_ip_events (user_id, event_type, ip_address, source, created_at)
SELECT COALESCE(fc.user_id, u.id) AS user_id,
       CASE fc.check_type WHEN 'registration' THEN 'register' ELSE 'payment' END AS event_type,
       fc.ip_address,
       'backfill',
       fc.created_at
  FROM fraud_checks fc
  LEFT JOIN users u ON u.email = fc.email
 WHERE fc.ip_address IS NOT NULL
   AND COALESCE(fc.user_id, u.id) IS NOT NULL;

-- Backfill 5: seed user_ip_events from activity_logs auth events (covers
-- any login/register IP not already captured via the sources above).
INSERT INTO user_ip_events (user_id, event_type, ip_address, user_agent, source, created_at)
SELECT user_id,
       CASE event_type WHEN 'auth.register' THEN 'register' ELSE 'login' END AS event_type,
       ip_address::inet,
       user_agent,
       'backfill',
       created_at
  FROM activity_logs
 WHERE user_id IS NOT NULL
   AND ip_address IS NOT NULL
   AND ip_address ~ '^[0-9a-fA-F.:]+$'
   AND event_type IN ('auth.login', 'auth.register');
