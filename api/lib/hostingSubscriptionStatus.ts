/**
 * Classify SkyPanel hosting subscription rows vs Enhance remote state.
 *
 * Local `hosting_subscriptions.status` is a closed CHECK list
 * (`provisioning|active|suspended|cancelled|error`). Canceled Enhance
 * websites/subscriptions are often left as `error` (purchase rollback, 404
 * during cancel, or a deleted remote) — callers must not treat that as a
 * live failure when the remote (or stored error text) is canceled-like.
 */

export type HostingLocalStatus =
  | "provisioning"
  | "active"
  | "suspended"
  | "cancelled"
  | "error";

export type HostingDisplayKind = HostingLocalStatus;

export interface HostingStatusClassification {
  kind: HostingDisplayKind;
  /** Customer-facing badge, e.g. "Canceled" — never a blank "error". */
  label: string;
  /** Short human reason for real Enhance failures; null when none. */
  errorReason: string | null;
  /** Ended / canceled / deleted — omit from the active dashboard grid. */
  isEnded: boolean;
  /** Whether next-billing / overdue copy is meaningful. */
  showRunway: boolean;
}

export interface HostingStatusInput {
  status?: string | null;
  cancelled_at?: string | Date | null;
  cancelledAt?: string | Date | null;
  error_reason?: string | null;
  errorReason?: string | null;
  settings?: unknown;
  provisioning_error?: string | null;
}

export interface HostingSyncDecisionInput {
  localStatus: string;
  hadWebsiteId: boolean;
  hadSubscriptionId: boolean;
  website: {
    status?: string | null;
    isSuspended?: boolean | null;
    suspendedBy?: unknown;
  } | null;
  websiteMissing: boolean;
  subscription: { status?: string | null } | null;
  subscriptionMissing: boolean;
  websiteError: string | null;
  subscriptionError: string | null;
}

export interface HostingSyncDecision {
  /** Null means leave local status unchanged. */
  nextStatus: HostingLocalStatus | null;
  missingOnEnhance: boolean;
  errorReason: string | null;
  enhanceWebsiteStatus: string | null;
  enhanceSubscriptionStatus: string | null;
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

export function parseHostingSettings(raw: unknown): Record<string, unknown> {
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

export function normalizeHostingStatusToken(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

export function isCanceledLikeStatus(value: unknown): boolean {
  return CANCELED_STATUS.has(normalizeHostingStatusToken(value));
}

export function isSuspendedLikeStatus(value: unknown): boolean {
  return SUSPENDED_STATUS.has(normalizeHostingStatusToken(value));
}

function readSettingString(settings: Record<string, unknown>, key: string): string | null {
  const value = settings[key];
  if (typeof value === "string" && value.trim()) return value.trim();
  return null;
}

function stringifyUnknown(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value instanceof Error) return value.message || "";
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

export function collectHostingErrorText(input: HostingStatusInput): string {
  const settings = parseHostingSettings(input.settings);
  const pieces = [
    input.error_reason,
    input.errorReason,
    input.provisioning_error,
    readSettingString(settings, "provisioning_error"),
    readSettingString(settings, "enhance_error"),
    readSettingString(settings, "last_error"),
    stringifyUnknown(settings.enhance_error_body),
  ];
  return pieces
    .map((piece) => (typeof piece === "string" ? piece.trim() : ""))
    .filter(Boolean)
    .join(" ");
}

export function readEnhanceErrorStatus(input: HostingStatusInput): number | null {
  const settings = parseHostingSettings(input.settings);
  const raw = settings.enhance_error_status;
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  return Number.isFinite(n) ? n : null;
}

function firstSentence(text: string, max = 120): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  const cut = collapsed.split(/(?<=[.!?])\s+/)[0] || collapsed;
  if (cut.length <= max) return cut;
  return `${cut.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Map raw Enhance / local error text to a short customer-facing reason.
 * Returns null when there is no real failure to report.
 */
export function humanizeHostingEnhanceError(
  raw: string | null | undefined,
  statusCode?: number | null,
): string | null {
  const text = (raw ?? "").replace(/\s+/g, " ").trim();
  const lower = text.toLowerCase();
  const code = statusCode ?? null;

  if (code === 404 || /\bnot found\b/.test(lower) || /\bdoes not exist\b/.test(lower)) {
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

export function isCanceledLikeError(
  raw: string | null | undefined,
  statusCode?: number | null,
): boolean {
  if (statusCode === 404) return true;
  const text = (raw ?? "").trim();
  if (!text) return false;
  return CANCELED_TEXT_RE.test(text);
}

export function classifyHostingSubscription(
  input: HostingStatusInput,
): HostingStatusClassification {
  const status = normalizeHostingStatusToken(input.status);
  const cancelledAt = input.cancelled_at ?? input.cancelledAt ?? null;
  const errorText = collectHostingErrorText(input);
  const statusCode = readEnhanceErrorStatus(input);
  const canceledError = isCanceledLikeError(errorText, statusCode);
  const humanError = humanizeHostingEnhanceError(errorText, statusCode);

  if (isCanceledLikeStatus(status) || (status === "error" && (canceledError || cancelledAt))) {
    return {
      kind: "cancelled",
      label: "Canceled",
      errorReason: humanError ?? (cancelledAt ? null : "Canceled on Enhance"),
      isEnded: true,
      showRunway: false,
    };
  }

  if (isSuspendedLikeStatus(status)) {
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

  if (status === "active" || !status) {
    return {
      kind: "active",
      label: status === "active" || !status ? "Active" : firstSentence(status, 24),
      errorReason: null,
      isEnded: false,
      showRunway: true,
    };
  }

  return {
    kind: "error",
    label: firstSentence(status, 24) || "Error",
    errorReason: humanError,
    isEnded: false,
    showRunway: false,
  };
}

function remoteLooksCanceled(
  status: string | null | undefined,
  missing: boolean,
  hadId: boolean,
): boolean {
  if (hadId && missing) return true;
  return isCanceledLikeStatus(status);
}

/**
 * Conservative mapping from an Enhance website/subscription lookup to a local
 * status change. Never reactivates cancelled or unsuspends billing-held rows.
 * Never issues wallet credits — callers must not debit/credit on sync.
 */
export function decideHostingSyncUpdate(
  input: HostingSyncDecisionInput,
): HostingSyncDecision {
  const local = normalizeHostingStatusToken(input.localStatus) as HostingLocalStatus;
  const websiteStatus = input.website?.status ?? null;
  const subscriptionStatus = input.subscription?.status ?? null;
  const websiteSuspended =
    input.website?.isSuspended === true ||
    Boolean(input.website?.suspendedBy) ||
    isSuspendedLikeStatus(websiteStatus);

  const websiteCanceled = remoteLooksCanceled(
    websiteStatus,
    input.websiteMissing,
    input.hadWebsiteId,
  );
  const subscriptionCanceled = remoteLooksCanceled(
    subscriptionStatus,
    input.subscriptionMissing,
    input.hadSubscriptionId,
  );
  const noRemoteIds = !input.hadWebsiteId && !input.hadSubscriptionId;
  const lookupFailed = Boolean(input.websiteError || input.subscriptionError);

  const enhanceWebsiteStatus = websiteCanceled && input.websiteMissing
    ? "missing"
    : websiteStatus;
  const enhanceSubscriptionStatus = subscriptionCanceled && input.subscriptionMissing
    ? "missing"
    : subscriptionStatus;

  if (noRemoteIds) {
    return {
      nextStatus: null,
      missingOnEnhance: true,
      errorReason: "No Enhance website or subscription id",
      enhanceWebsiteStatus: null,
      enhanceSubscriptionStatus: null,
    };
  }

  if (lookupFailed && !websiteCanceled && !subscriptionCanceled) {
    return {
      nextStatus: null,
      missingOnEnhance: false,
      errorReason: input.websiteError || input.subscriptionError,
      enhanceWebsiteStatus,
      enhanceSubscriptionStatus,
    };
  }

  if (websiteCanceled || subscriptionCanceled) {
    const reason =
      input.websiteMissing || input.subscriptionMissing
        ? "Not found on Enhance"
        : "Canceled on Enhance";
    return {
      nextStatus: local === "cancelled" ? null : "cancelled",
      missingOnEnhance: true,
      errorReason: reason,
      enhanceWebsiteStatus,
      enhanceSubscriptionStatus,
    };
  }

  if (websiteSuspended) {
    if (local === "cancelled") {
      return {
        nextStatus: null,
        missingOnEnhance: false,
        errorReason: null,
        enhanceWebsiteStatus,
        enhanceSubscriptionStatus,
      };
    }
    return {
      nextStatus: local === "suspended" ? null : "suspended",
      missingOnEnhance: false,
      errorReason: null,
      enhanceWebsiteStatus,
      enhanceSubscriptionStatus,
    };
  }

  const remoteActive =
    normalizeHostingStatusToken(websiteStatus) === "active" ||
    (!input.hadWebsiteId && normalizeHostingStatusToken(subscriptionStatus) === "active");

  if (remoteActive) {
    if (local === "cancelled" || local === "suspended") {
      return {
        nextStatus: null,
        missingOnEnhance: false,
        errorReason: null,
        enhanceWebsiteStatus,
        enhanceSubscriptionStatus,
      };
    }
    if (local === "error" || local === "provisioning") {
      return {
        nextStatus: "active",
        missingOnEnhance: false,
        errorReason: null,
        enhanceWebsiteStatus,
        enhanceSubscriptionStatus,
      };
    }
  }

  return {
    nextStatus: null,
    missingOnEnhance: false,
    errorReason: null,
    enhanceWebsiteStatus,
    enhanceSubscriptionStatus,
  };
}

export function presentHostingStatusFields(input: HostingStatusInput): {
  display_status: HostingDisplayKind;
  status_label: string;
  error_reason: string | null;
  is_ended: boolean;
} {
  const classified = classifyHostingSubscription(input);
  return {
    display_status: classified.kind,
    status_label: classified.label,
    error_reason: classified.errorReason,
    is_ended: classified.isEnded,
  };
}

/** Customer list payload: display fields without leaking `settings`. */
export function presentCustomerHostingService<T extends HostingStatusInput>(
  row: T,
): Omit<T, "settings"> & {
  display_status: HostingDisplayKind;
  status_label: string;
  error_reason: string | null;
  is_ended: boolean;
} {
  const fields = presentHostingStatusFields(row);
  const { settings: _settings, ...rest } = row as T & { settings?: unknown };
  void _settings;
  return {
    ...(rest as Omit<T, "settings">),
    ...fields,
  };
}

export function presentAdminHostingSubscription<T extends HostingStatusInput & {
  enhance_website_id?: string | null;
  enhance_subscription_id?: string | null;
}>(row: T): T & {
  display_status: HostingDisplayKind;
  status_label: string;
  error_reason: string | null;
  is_ended: boolean;
  enhance_sync_missing: boolean;
  needs_attention: boolean;
} {
  const settings = parseHostingSettings(row.settings);
  const fields = presentHostingStatusFields(row);
  const enhance_sync_missing = settings.enhance_sync_missing === true;
  return {
    ...row,
    ...fields,
    enhance_sync_missing,
    needs_attention: hostingNeedsAttention({ ...row, enhance_sync_missing }),
  };
}

/** Rows staff should clean up: local `error`, or Enhance reported missing while still live. */
export function hostingNeedsAttention(input: HostingStatusInput & {
  enhance_sync_missing?: boolean | null;
}): boolean {
  const status = normalizeHostingStatusToken(input.status);
  const settings = parseHostingSettings(input.settings);
  const missing =
    input.enhance_sync_missing === true || settings.enhance_sync_missing === true;
  if (status === "error") return true;
  if (missing && status !== "cancelled") return true;
  return false;
}

export function mergeHostingSettings(existing: unknown, patch: Record<string, unknown>): string {
  return JSON.stringify({ ...parseHostingSettings(existing), ...patch });
}

export function describeEnhanceLookupError(error: unknown): {
  missing: boolean;
  message: string | null;
  statusCode: number | null;
} {
  const err = error as { statusCode?: number; status?: number; message?: string } | null;
  const statusCode =
    typeof err?.statusCode === "number"
      ? err.statusCode
      : typeof err?.status === "number"
        ? err.status
        : null;
  const message = error instanceof Error ? error.message : stringifyUnknown(error);
  const human = humanizeHostingEnhanceError(message, statusCode);
  if (statusCode === 404 || isCanceledLikeError(message, statusCode)) {
    return { missing: true, message: human ?? "Not found on Enhance", statusCode };
  }
  return { missing: false, message: human ?? (message.trim() || "Enhance request failed"), statusCode };
}
