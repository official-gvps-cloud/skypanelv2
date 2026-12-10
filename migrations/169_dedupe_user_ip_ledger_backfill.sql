-- Migration 169: Consolidate the user_ip_events backfill seeded by 168
--
-- 168 seeded the ledger from three overlapping sources, so a single
-- historical sighting could land as 2-3 rows: every registration exists in
-- both fraud_checks (check_type='registration') and activity_logs
-- (auth.register), and every login exists in both user_sessions and
-- activity_logs (auth.login). This rebuilds the backfill rows so each
-- sighting appears once:
--   1. activity_logs is canonical for auth events (one row per log entry).
--   2. fraud_checks payment rows are kept as-is (nothing else covers
--      payments); registration rows only when activity_logs has no
--      'register' row for that (user, ip) — covers users whose auth
--      activity log was pruned.
--   3. user_sessions rows only for (user, ip) pairs with no 'login' row —
--      sessions become fallback coverage for logins the activity log
--      missed, instead of duplicating every logged login as both a
--      'session' row and a 'login' row.
--
-- Only source='backfill' rows are touched. Runtime rows (auth/payments/
-- fraud) are appended once per real event and are never duplicates by
-- design. Delete-then-reinsert makes the outcome identical whether this
-- runs right after a fresh 168 apply or on a database already carrying the
-- duplicated backfill.

DELETE FROM user_ip_events WHERE source = 'backfill';

-- Canonical auth events: one row per auth.login / auth.register log.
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

-- Fraud checks: payments always (no overlapping source); registrations only
-- when the user has no 'register' row from activity_logs for the same IP.
INSERT INTO user_ip_events (user_id, event_type, ip_address, source, created_at)
SELECT COALESCE(fc.user_id, u.id) AS user_id,
       CASE fc.check_type WHEN 'registration' THEN 'register' ELSE 'payment' END AS event_type,
       fc.ip_address,
       'backfill',
       fc.created_at
  FROM fraud_checks fc
  LEFT JOIN users u ON u.email = fc.email
 WHERE fc.ip_address IS NOT NULL
   AND COALESCE(fc.user_id, u.id) IS NOT NULL
   AND (
         fc.check_type <> 'registration'
         OR NOT EXISTS (
              SELECT 1
                FROM user_ip_events e
               WHERE e.source = 'backfill'
                 AND e.user_id = COALESCE(fc.user_id, u.id)
                 AND e.event_type = 'register'
                 AND e.ip_address = fc.ip_address
            )
       );

-- Sessions: only for (user, ip) pairs with no 'login' coverage from
-- activity_logs. Distinct sessions from one IP stay distinct rows; sessions
-- that merely duplicate a logged login are dropped.
INSERT INTO user_ip_events (user_id, event_type, ip_address, user_agent, browser, os, source, created_at)
SELECT s.user_id, 'session', s.ip_address::inet, s.user_agent, s.browser, s.os, 'backfill', s.created_at
  FROM user_sessions s
 WHERE s.ip_address IS NOT NULL
   AND s.ip_address ~ '^[0-9a-fA-F.:]+$'
   AND NOT EXISTS (
        SELECT 1
          FROM user_ip_events e
         WHERE e.source = 'backfill'
           AND e.user_id = s.user_id
           AND e.event_type = 'login'
           AND e.ip_address = s.ip_address::inet
      );
