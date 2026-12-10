/**
 * Load the four Client 360 trust-score inputs for an admin user view.
 *
 * Every resource count is org-scoped via organization_members: a user sees
 * services, spend, and tickets from organizations they belong to. App Platform
 * backing VPS rows (billingMode = platform_included) are excluded from the
 * VPS count so they are not double-counted with platform_servers.
 */

import { query } from "../lib/database.js";
import {
  SPEND_PAYMENT_METHODS,
  spendPaymentMethodSql,
} from "../lib/spendAccounting.js";
import {
  TRUST_SCORE_THRESHOLDS,
  accountAgeDays,
  computeTrustScore,
  type TrustScoreResult,
} from "../lib/trustScore.js";

export interface UserTrustScorePayload extends TrustScoreResult {
  userId: string;
}

function parseCount(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

export async function getUserTrustScore(
  userId: string,
  now: Date = new Date(),
): Promise<UserTrustScorePayload | null> {
  const userResult = await query(
    `SELECT id, created_at FROM users WHERE id = $1`,
    [userId],
  );
  const user = userResult.rows[0];
  if (!user) return null;

  const ticketSince = new Date(
    now.getTime() - TRUST_SCORE_THRESHOLDS.recentTicketWindowDays * 86_400_000,
  );

  const [vpsResult, hostingResult, platformResult, spendResult, ticketResult] =
    await Promise.all([
      query(
        `SELECT COUNT(DISTINCT v.id)::int AS n
         FROM vps_instances v
         JOIN organization_members om ON om.organization_id = v.organization_id
         WHERE om.user_id = $1
           AND v.status <> 'deleted'
           AND COALESCE(v.configuration->>'billingMode', '') <> 'platform_included'`,
        [userId],
      ),
      query(
        `SELECT COUNT(DISTINCT hs.id)::int AS n
         FROM hosting_subscriptions hs
         JOIN organization_members om ON om.organization_id = hs.organization_id
         WHERE om.user_id = $1
           AND hs.status = 'active'`,
        [userId],
      ),
      query(
        `SELECT COUNT(DISTINCT ps.id)::int AS n
         FROM platform_servers ps
         JOIN organization_members om ON om.organization_id = ps.organization_id
         WHERE om.user_id = $1
           AND ps.status <> 'destroyed'`,
        [userId],
      ),
      query(
        `SELECT COALESCE(SUM(ABS(pt.amount)), 0) AS total
         FROM payment_transactions pt
         JOIN organization_members om ON om.organization_id = pt.organization_id
         WHERE om.user_id = $1
           AND pt.status IN ('completed', 'refunded')
           AND pt.amount < 0
           AND ${spendPaymentMethodSql(2)}`,
        [userId, [...SPEND_PAYMENT_METHODS]],
      ),
      query(
        `SELECT COUNT(DISTINCT st.id)::int AS n
         FROM support_tickets st
         JOIN organization_members om ON om.organization_id = st.organization_id
         WHERE om.user_id = $1
           AND st.created_at >= $2`,
        [userId, ticketSince.toISOString()],
      ),
    ]);

  const activeServicesCount =
    parseCount(vpsResult.rows[0]?.n) +
    parseCount(hostingResult.rows[0]?.n) +
    parseCount(platformResult.rows[0]?.n);

  const scored = computeTrustScore({
    activeServicesCount,
    revenueToDate: parseCount(spendResult.rows[0]?.total),
    accountAgeDays: accountAgeDays(user.created_at, now),
    recentTicketCount: parseCount(ticketResult.rows[0]?.n),
  });

  return {
    userId,
    ...scored,
  };
}
