/**
 * Admin Client 360 trust score — a 0–100 composite from live account signals.
 *
 * This is an operational health/tenure score for admins, not a FraudLabsPro
 * screen and not a fraudGate IP decision. Thresholds are constants so the
 * formula can be tuned without a migration.
 */

export const TRUST_SCORE_WEIGHTS = {
  activeServices: 25,
  revenueToDate: 30,
  accountAge: 25,
  recentTicketLoad: 20,
} as const;

export const TRUST_SCORE_THRESHOLDS = {
  /** Active billed services (VPS + hosting + App Platform) that earn full weight. */
  activeServicesFullAt: 5,
  /** Lifetime wallet spend (USD) that earns full weight. */
  revenueToDateFullAt: 500,
  /** Account age in days that earns full weight. */
  accountAgeDaysFullAt: 365,
  /** Recent tickets at/above this count contribute 0 points. */
  recentTicketsZeroAt: 10,
  /** Window used by the ticket-load query (days). */
  recentTicketWindowDays: 30,
} as const;

export interface TrustScoreInputs {
  activeServicesCount: number;
  revenueToDate: number;
  accountAgeDays: number;
  recentTicketCount: number;
}

export interface TrustScoreComponent {
  points: number;
  maxPoints: number;
  /** Value that earns maxPoints (or, for ticket load, the zero-penalty floor). */
  fullAt: number;
  /** Inverse components only: value at which points hit 0. */
  zeroAt?: number;
  windowDays?: number;
}

export interface TrustScoreResult {
  score: number;
  inputs: TrustScoreInputs;
  components: {
    activeServices: TrustScoreComponent;
    revenueToDate: TrustScoreComponent;
    accountAge: TrustScoreComponent;
    recentTicketLoad: TrustScoreComponent;
  };
}

function nonNegativeNumber(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return n;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** Whole days between `createdAt` and `now`, floored at 0. */
export function accountAgeDays(
  createdAt: Date | string | null | undefined,
  now: Date = new Date(),
): number {
  if (!createdAt) return 0;
  const created = createdAt instanceof Date ? createdAt : new Date(createdAt);
  const createdMs = created.getTime();
  if (!Number.isFinite(createdMs)) return 0;
  return Math.max(0, Math.floor((now.getTime() - createdMs) / 86_400_000));
}

/**
 * Linear 0–maxPoints as `value` approaches `fullAt`. Values at/above `fullAt`
 * earn the full weight.
 */
function risingScore(value: number, fullAt: number, maxPoints: number): number {
  if (fullAt <= 0) return maxPoints;
  return clamp(value / fullAt, 0, 1) * maxPoints;
}

/**
 * Linear maxPoints–0 as `value` approaches `zeroAt`. Zero tickets earn the
 * full weight; `zeroAt` or more earn nothing.
 */
function fallingScore(value: number, zeroAt: number, maxPoints: number): number {
  if (zeroAt <= 0) return value > 0 ? 0 : maxPoints;
  return clamp(1 - value / zeroAt, 0, 1) * maxPoints;
}

/**
 * Compute a 0–100 integer trust score from the four Client 360 inputs.
 * Callers must supply live org-scoped counts — this function never invents data.
 */
export function computeTrustScore(raw: TrustScoreInputs): TrustScoreResult {
  const inputs: TrustScoreInputs = {
    activeServicesCount: nonNegativeNumber(raw.activeServicesCount),
    revenueToDate: nonNegativeNumber(raw.revenueToDate),
    accountAgeDays: nonNegativeNumber(raw.accountAgeDays),
    recentTicketCount: nonNegativeNumber(raw.recentTicketCount),
  };

  const activeServicesPoints = risingScore(
    inputs.activeServicesCount,
    TRUST_SCORE_THRESHOLDS.activeServicesFullAt,
    TRUST_SCORE_WEIGHTS.activeServices,
  );
  const revenuePoints = risingScore(
    inputs.revenueToDate,
    TRUST_SCORE_THRESHOLDS.revenueToDateFullAt,
    TRUST_SCORE_WEIGHTS.revenueToDate,
  );
  const agePoints = risingScore(
    inputs.accountAgeDays,
    TRUST_SCORE_THRESHOLDS.accountAgeDaysFullAt,
    TRUST_SCORE_WEIGHTS.accountAge,
  );
  const ticketPoints = fallingScore(
    inputs.recentTicketCount,
    TRUST_SCORE_THRESHOLDS.recentTicketsZeroAt,
    TRUST_SCORE_WEIGHTS.recentTicketLoad,
  );

  const score = clamp(
    Math.round(activeServicesPoints + revenuePoints + agePoints + ticketPoints),
    0,
    100,
  );

  return {
    score,
    inputs,
    components: {
      activeServices: {
        points: round2(activeServicesPoints),
        maxPoints: TRUST_SCORE_WEIGHTS.activeServices,
        fullAt: TRUST_SCORE_THRESHOLDS.activeServicesFullAt,
      },
      revenueToDate: {
        points: round2(revenuePoints),
        maxPoints: TRUST_SCORE_WEIGHTS.revenueToDate,
        fullAt: TRUST_SCORE_THRESHOLDS.revenueToDateFullAt,
      },
      accountAge: {
        points: round2(agePoints),
        maxPoints: TRUST_SCORE_WEIGHTS.accountAge,
        fullAt: TRUST_SCORE_THRESHOLDS.accountAgeDaysFullAt,
      },
      recentTicketLoad: {
        points: round2(ticketPoints),
        maxPoints: TRUST_SCORE_WEIGHTS.recentTicketLoad,
        fullAt: 0,
        zeroAt: TRUST_SCORE_THRESHOLDS.recentTicketsZeroAt,
        windowDays: TRUST_SCORE_THRESHOLDS.recentTicketWindowDays,
      },
    },
  };
}
