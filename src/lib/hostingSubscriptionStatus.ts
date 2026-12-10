/**
 * Customer-portal helpers for Enhance hosting subscription cards.
 * Keep in lockstep with `api/lib/hostingSubscriptionStatus.ts`.
 */

export type HostingDisplayKind =
  | "provisioning"
  | "active"
  | "suspended"
  | "cancelled"
  | "error";

export interface HostingCardClassification {
  kind: HostingDisplayKind;
  label: string;
  errorReason: string | null;
  isEnded: boolean;
  showRunway: boolean;
}

export interface HostingCardLike {
  id?: string;
  domain?: string | null;
  status?: string | null;
  display_status?: string | null;
  displayStatus?: string | null;
  status_label?: string | null;
  statusLabel?: string | null;
  error_reason?: string | null;
  errorReason?: string | null;
  is_ended?: boolean;
  isEnded?: boolean;
  cancelled_at?: string | null;
  cancelledAt?: string | null;
  plan_name?: string | null;
  planName?: string | null;
  settings?: unknown;
  provisioning_error?: string | null;
}

const CANCELED_STATUS = new Set([
  "cancelled",
  "canceled",
  "terminated",
  "deleted",
  "ended",
  "gone",
]);

const SUSPENDED_STATUS = new Set(["suspended", "disabled", "inactive"]);

const CANCELED_TEXT_RE =
  /\b(cancel+ed|cancelled|canceled|terminat(?:ed|ion)|deleted|not found|does not exist|no longer exists|gone)\b/i;

function token(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

function parseSettings(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  if (typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return {};
}

function firstSentence(text: string, max = 120): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  const cut = collapsed.split(/(?<=[.!?])\s+/)[0] || collapsed;
  if (cut.length <= max) return cut;
  return `${cut.slice(0, max - 1).trimEnd()}…`;
}

export function humanizeHostingEnhanceError(
  raw: string | null | undefined,
  statusCode?: number | null,
): string | null {
  const text = (raw ?? "").replace(/\s+/g, " ").trim();
  const lower = text.toLowerCase();
  if (statusCode === 404 || /\bnot found\b/.test(lower) || /\bdoes not exist\b/.test(lower)) {
    return "Not found on Enhance";
  }
  if (/\b(cancelled|canceled)\b/.test(lower)) return "Canceled on Enhance";
  if (/\bterminat(?:ed|ion)\b/.test(lower)) return "Terminated on Enhance";
  if (/\bdeleted\b/.test(lower)) return "Deleted on Enhance";
  if (/\btimeout|timed out\b/.test(lower)) return "Enhance timed out";
  if (!text) return null;
  const stripped = text.replace(/^(error)[:\s-]+/i, "").trim();
  if (!stripped || /^error$/i.test(stripped) || /^failed$/i.test(stripped)) return null;
  return firstSentence(stripped);
}

function collectErrorText(service: HostingCardLike): string {
  const settings = parseSettings(service.settings);
  const pieces = [
    service.error_reason,
    service.errorReason,
    service.provisioning_error,
    typeof settings.provisioning_error === "string" ? settings.provisioning_error : null,
    typeof settings.enhance_error === "string" ? settings.enhance_error : null,
  ];
  return pieces
    .map((piece) => (typeof piece === "string" ? piece.trim() : ""))
    .filter(Boolean)
    .join(" ");
}

function readErrorStatus(service: HostingCardLike): number | null {
  const settings = parseSettings(service.settings);
  const raw = settings.enhance_error_status;
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  return Number.isFinite(n) ? n : null;
}

export function classifyHostingCard(service: HostingCardLike): HostingCardClassification {
  if (service.is_ended === true || service.isEnded === true) {
    const apiLabel = service.status_label ?? service.statusLabel;
    return {
      kind: "cancelled",
      label: apiLabel || "Canceled",
      errorReason: service.error_reason ?? service.errorReason ?? null,
      isEnded: true,
      showRunway: false,
    };
  }

  const status = token(service.display_status ?? service.displayStatus ?? service.status);
  const cancelledAt = service.cancelled_at ?? service.cancelledAt ?? null;
  const errorText = collectErrorText(service);
  const statusCode = readErrorStatus(service);
  const canceledError = statusCode === 404 || CANCELED_TEXT_RE.test(errorText);
  const humanError = humanizeHostingEnhanceError(errorText, statusCode);

  if (CANCELED_STATUS.has(status) || (status === "error" && (canceledError || cancelledAt))) {
    return {
      kind: "cancelled",
      label: "Canceled",
      errorReason: humanError ?? (cancelledAt ? null : "Canceled on Enhance"),
      isEnded: true,
      showRunway: false,
    };
  }

  if (SUSPENDED_STATUS.has(status)) {
    return {
      kind: "suspended",
      label: "Suspended",
      errorReason: null,
      isEnded: false,
      showRunway: true,
    };
  }

  if (status === "provisioning") {
    return {
      kind: "provisioning",
      label: "Provisioning",
      errorReason: humanError,
      isEnded: false,
      showRunway: true,
    };
  }

  if (status === "error") {
    return {
      kind: "error",
      label: "Error",
      errorReason: humanError ?? "Enhance reported a failure",
      isEnded: false,
      showRunway: false,
    };
  }

  return {
    kind: "active",
    label: "Active",
    errorReason: null,
    isEnded: false,
    showRunway: true,
  };
}

export function hostingCardBadgeVariant(
  kind: HostingDisplayKind,
): "success-light" | "destructive-light" | "warning-light" | "secondary" {
  if (kind === "active") return "success-light";
  if (kind === "provisioning") return "warning-light";
  if (kind === "suspended" || kind === "error") return "destructive-light";
  return "secondary";
}

export function hostingAttentionCopy(service: HostingCardLike): string | null {
  const classified = classifyHostingCard(service);
  if (classified.isEnded) return null;
  if (classified.kind === "suspended") {
    return "This hosting subscription is suspended.";
  }
  if (classified.kind === "error") {
    return classified.errorReason
      ? `This hosting subscription failed: ${classified.errorReason}.`
      : "This hosting subscription failed on Enhance.";
  }
  return null;
}

const KIND_RANK: Record<HostingDisplayKind, number> = {
  active: 0,
  provisioning: 1,
  suspended: 2,
  error: 3,
  cancelled: 4,
};

function domainPlanKey(service: HostingCardLike): string | null {
  const domain = (service.domain ?? "").trim().toLowerCase();
  const plan = (service.planName ?? service.plan_name ?? "").trim().toLowerCase();
  if (!domain || !plan) return null;
  return `${domain}|${plan}`;
}

/**
 * Drop duplicate hosting cards. Same id always collapses; same domain+plan
 * keeps the liveliest row (active > provisioning > suspended > error > canceled).
 */
export function dedupeHostingServices<T extends HostingCardLike & { id: string }>(
  services: T[],
): T[] {
  const byId = new Map<string, T>();
  for (const service of services) {
    if (!byId.has(service.id)) byId.set(service.id, service);
  }
  const unique = Array.from(byId.values());
  const winners = new Map<string, T>();
  for (const service of unique) {
    const key = domainPlanKey(service);
    if (!key) {
      winners.set(`id:${service.id}`, service);
      continue;
    }
    const existing = winners.get(key);
    if (!existing) {
      winners.set(key, service);
      continue;
    }
    const nextRank = KIND_RANK[classifyHostingCard(service).kind];
    const prevRank = KIND_RANK[classifyHostingCard(existing).kind];
    if (nextRank < prevRank) winners.set(key, service);
  }
  const kept = new Set(Array.from(winners.values()).map((row) => row.id));
  return unique.filter((row) => kept.has(row.id));
}
