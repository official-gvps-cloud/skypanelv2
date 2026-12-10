/**
 * Staff Sessions manager — live staff presence for /admin/system/staff-sessions.
 *
 * Lists every admin with one or more non-revoked sessions, grouped per staff
 * member: online-since and duration, last activity, per-session device/IP
 * detail, concurrent session count, active impersonations (force-end), and
 * session revoke. Self-revocation is guarded here because the admin DELETE
 * endpoints deliberately pass no currentJti — the UI blocks self-lockout
 * instead (revoke your own other sessions via Settings → Security).
 */

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Laptop,
  Loader2,
  LogOut,
  Monitor,
  RefreshCw,
  Smartphone,
  UserCheck,
} from "lucide-react";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { cn, formatRelativeTime } from "@/lib/utils";
import { AutoRefreshSelect } from "@/components/admin/AutoRefreshSelect";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import {
  STAFF_SESSIONS_AUTO_REFRESH_STORAGE_KEY,
  autoRefreshIntervalToMs,
  useAutoRefreshInterval,
} from "@/hooks/useAutoRefreshInterval";

// ── API contract (GET /api/admin/sessions/staff-online) ─────────────────────

interface StaffSessionRow {
  id: string;
  browser: string | null;
  os: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  lastActiveAt: string;
  createdAt: string;
}

interface StaffOnlineMember {
  id: string;
  name: string | null;
  email: string;
  role: string;
  status: string;
  isSelf: boolean;
  sessionCount: number;
  earliestSessionAt: string;
  latestActivityAt: string;
  activeNow: boolean;
  sessions: StaffSessionRow[];
}

interface StaffSessionsPayload {
  staff: StaffOnlineMember[];
  summary: {
    activeInLast15Minutes: number;
    staffWithActiveSessions: number;
    totalActiveSessions: number;
    totalStaff: number;
  };
  viewer: { userId: string | null; currentSessionId: string | null };
}

/** Returned verbatim (snake_case) from GET /admin/sessions/impersonations/active. */
interface ActiveImpersonationSession {
  activity_id: string;
  admin_id: string;
  target_user_id: string;
  started_at: string;
  admin_name: string | null;
  admin_email: string | null;
  target_name: string | null;
  target_email: string | null;
}

const staffSessionsKeys = {
  all: ["admin", "staff-sessions"] as const,
  list: () => [...staffSessionsKeys.all, "list"] as const,
  impersonations: () => [...staffSessionsKeys.all, "impersonations"] as const,
};

// ── Local helpers ───────────────────────────────────────────────────────────

// Pick a device icon based on the parsed OS (mirrors Settings sessions panel)
const sessionDeviceIcon = (os: string | null) => {
  const lower = (os || "").toLowerCase();
  if (
    lower.includes("android") ||
    lower.includes("ios") ||
    lower.includes("iphone") ||
    lower.includes("ipad") ||
    lower.includes("mobile")
  ) {
    return <Smartphone className="h-5 w-5" />;
  }
  if (lower.includes("mac")) {
    return <Laptop className="h-5 w-5" />;
  }
  return <Monitor className="h-5 w-5" />;
};

/** Elapsed online time since an ISO timestamp: "42m" / "3h 12m" / "2d 5h". */
const formatSessionDuration = (iso: string): string => {
  const started = new Date(iso).getTime();
  if (!Number.isFinite(started)) return "";
  const minutes = Math.max(0, Math.floor((Date.now() - started) / 60000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
};

const statusLabel = (status: string) =>
  status.charAt(0).toUpperCase() + status.slice(1);

/** Pending destructive action behind the shared confirm dialog. */
type PendingRevoke =
  | { kind: "session"; staffId: string; staffLabel: string; sessionId: string }
  | { kind: "all"; staffId: string; staffLabel: string; sessionCount: number };

// ── Component ───────────────────────────────────────────────────────────────

export function StaffSessionsManager() {
  const queryClient = useQueryClient();
  const { autoRefreshInterval, setAutoRefreshInterval } = useAutoRefreshInterval(
    STAFF_SESSIONS_AUTO_REFRESH_STORAGE_KEY,
  );

  const staffQuery = useQuery({
    queryKey: staffSessionsKeys.list(),
    queryFn: () =>
      apiClient.get<StaffSessionsPayload>("/admin/sessions/staff-online"),
    refetchInterval: autoRefreshIntervalToMs(autoRefreshInterval),
    staleTime: 15_000,
  });

  const impersonationsQuery = useQuery({
    queryKey: staffSessionsKeys.impersonations(),
    queryFn: () =>
      apiClient.get<{ sessions: ActiveImpersonationSession[] }>(
        "/admin/sessions/impersonations/active",
      ),
    refetchInterval: autoRefreshIntervalToMs(autoRefreshInterval),
    staleTime: 15_000,
  });

  const [manualRefreshing, setManualRefreshing] = useState(false);
  const handleRefresh = async () => {
    setManualRefreshing(true);
    try {
      await Promise.all([staffQuery.refetch(), impersonationsQuery.refetch()]);
    } finally {
      setManualRefreshing(false);
    }
  };

  const [pendingRevoke, setPendingRevoke] = useState<PendingRevoke | null>(null);
  const [revokingKey, setRevokingKey] = useState<string | null>(null);
  const [endingImpersonationKey, setEndingImpersonationKey] = useState<
    string | null
  >(null);

  const refreshStaffQueries = () =>
    queryClient.invalidateQueries({ queryKey: staffSessionsKeys.all });

  const handleConfirmRevoke = async () => {
    if (!pendingRevoke) return;
    const key =
      pendingRevoke.kind === "session"
        ? `${pendingRevoke.staffId}:${pendingRevoke.sessionId}`
        : `${pendingRevoke.staffId}:all`;
    setRevokingKey(key);
    try {
      const work =
        pendingRevoke.kind === "session"
          ? apiClient.delete(
              `/admin/sessions/${pendingRevoke.staffId}/${pendingRevoke.sessionId}`,
            )
          : apiClient.delete(`/admin/sessions/${pendingRevoke.staffId}`);
      const done = work.then(() => refreshStaffQueries());
      toast.promise(done, {
        loading:
          pendingRevoke.kind === "session"
            ? "Revoking session…"
            : "Revoking all sessions…",
        success:
          pendingRevoke.kind === "session"
            ? "Session revoked"
            : "All sessions revoked",
        error: (e: any) =>
          e?.message ||
          (pendingRevoke.kind === "session"
            ? "Failed to revoke session"
            : "Failed to revoke all sessions"),
      });
      await done;
      setPendingRevoke(null);
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setRevokingKey(null);
    }
  };

  const handleForceEndImpersonation = async (
    session: ActiveImpersonationSession,
  ) => {
    const key = `${session.admin_id}:${session.target_user_id}`;
    setEndingImpersonationKey(key);
    try {
      const work = apiClient
        .post(
          `/admin/sessions/impersonations/${session.admin_id}/${session.target_user_id}/end`,
        )
        .then(() => refreshStaffQueries());
      toast.promise(work, {
        loading: "Ending impersonation session…",
        success: "Impersonation session ended",
        error: (e: any) =>
          e?.message || "Failed to end impersonation session",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setEndingImpersonationKey(null);
    }
  };

  const staff = staffQuery.data?.staff ?? [];
  const summary = staffQuery.data?.summary ?? {
    activeInLast15Minutes: 0,
    staffWithActiveSessions: 0,
    totalActiveSessions: 0,
    totalStaff: 0,
  };
  const viewer = staffQuery.data?.viewer ?? {
    userId: null,
    currentSessionId: null,
  };
  const impersonations = useMemo(
    () => impersonationsQuery.data?.sessions ?? [],
    [impersonationsQuery.data],
  );

  // Correlate active impersonations onto the staff cards by admin_id.
  const impersonationsByAdminId = useMemo(
    () => new Map(impersonations.map((row) => [row.admin_id, row])),
    [impersonations],
  );

  const loading = staffQuery.isLoading;
  const error = staffQuery.isError ? (staffQuery.error as any) : null;
  const impersonationsError = impersonationsQuery.isError
    ? (impersonationsQuery.error as any)
    : null;

  return (
    <div className="flex min-w-0 w-full flex-col gap-6 pb-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        <AutoRefreshSelect
          value={autoRefreshInterval}
          onValueChange={setAutoRefreshInterval}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleRefresh}
          disabled={manualRefreshing}
        >
          <RefreshCw
            className={cn("size-3.5", manualRefreshing && "animate-spin")}
          />
          Refresh
        </Button>
      </div>

      {error ? (
        <Card className="border-l-2 border-l-destructive/50">
          <CardContent className="flex flex-col items-start gap-3 p-6">
            <p className="text-sm text-muted-foreground">
              {error?.message || "Failed to load staff sessions."}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void staffQuery.refetch()}
            >
              <RefreshCw className="size-3.5" />
              Retry
            </Button>
          </CardContent>
        </Card>
      ) : loading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-20 rounded-lg" />
            ))}
          </div>
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-48 rounded-lg" />
          ))}
        </div>
      ) : (
        <>
          {/* Stat tiles */}
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <Card className="border-l-2 border-l-primary/40">
              <CardContent className="p-4">
                <p className="text-2xl font-bold">
                  {summary.activeInLast15Minutes}
                </p>
                <p className="text-xs text-muted-foreground">
                  Active in last 15 min
                </p>
              </CardContent>
            </Card>
            <Card className="border-l-2 border-l-primary/40">
              <CardContent className="p-4">
                <p className="text-2xl font-bold">
                  {summary.staffWithActiveSessions} of {summary.totalStaff}
                </p>
                <p className="text-xs text-muted-foreground">
                  Staff with active sessions
                </p>
              </CardContent>
            </Card>
            <Card className="border-l-2 border-l-primary/40">
              <CardContent className="p-4">
                <p className="text-2xl font-bold">
                  {summary.totalActiveSessions}
                </p>
                <p className="text-xs text-muted-foreground">
                  Active staff sessions
                </p>
              </CardContent>
            </Card>
            <Card
              className={cn(
                "border-l-2",
                impersonationsError
                  ? "border-l-destructive/50"
                  : impersonations.length > 0
                    ? "border-l-amber-400/60"
                    : "border-l-primary/40",
              )}
            >
              <CardContent className="p-4">
                <p
                  className={cn(
                    "text-2xl font-bold",
                    impersonationsError
                      ? "text-destructive"
                      : impersonations.length > 0 &&
                        "text-amber-600 dark:text-amber-400",
                  )}
                >
                  {impersonationsError ? "—" : impersonations.length}
                </p>
                <p className="text-xs text-muted-foreground">
                  Active impersonations
                </p>
              </CardContent>
            </Card>
          </div>

          {impersonationsError ? (
            <Card className="border-l-2 border-l-destructive/50">
              <CardContent className="flex flex-col items-start gap-3 p-6">
                <p className="text-sm text-muted-foreground">
                  {impersonationsError?.message ||
                    "Failed to load active impersonation sessions."}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void impersonationsQuery.refetch()}
                >
                  <RefreshCw className="size-3.5" />
                  Retry
                </Button>
              </CardContent>
            </Card>
          ) : null}

          {/* Active impersonations banner */}
          {!impersonationsError && impersonations.length > 0 && (
            <Card className="border-amber-400/30 bg-amber-400/5">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base font-semibold">
                  <UserCheck className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  Active Impersonation Sessions
                </CardTitle>
                <CardDescription>
                  Admins currently viewing the platform as another user. Ending
                  a session here immediately signs the admin back out of the
                  impersonated account.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {impersonations.map((session) => {
                  const key = `${session.admin_id}:${session.target_user_id}`;
                  return (
                    <div
                      key={key}
                      className="flex flex-col gap-2 rounded-lg border bg-background/60 p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="text-sm">
                        <span className="font-medium">
                          {session.admin_name ||
                            session.admin_email ||
                            session.admin_id}
                        </span>
                        <span className="text-muted-foreground">
                          {" "}
                          is impersonating{" "}
                        </span>
                        <span className="font-medium">
                          {session.target_name ||
                            session.target_email ||
                            session.target_user_id}
                        </span>
                        <p className="text-xs text-muted-foreground">
                          Started{" "}
                          {new Date(session.started_at).toLocaleString()}
                        </p>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void handleForceEndImpersonation(session)}
                        disabled={endingImpersonationKey === key}
                      >
                        {endingImpersonationKey === key ? (
                          <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                        ) : (
                          <LogOut className="h-4 w-4 mr-1" />
                        )}
                        Force End
                      </Button>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}

          {/* Staff list */}
          {staff.length === 0 ? (
            <Card className="border-l-2 border-l-primary/40 bg-card">
              <CardContent className="p-6">
                <p className="text-sm text-muted-foreground">
                  No staff sessions are active right now.
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-4">
              {staff.map((member) => {
                const staffLabel = member.name || member.email;
                const impersonation = impersonationsByAdminId.get(member.id);
                const impersonationTarget = impersonation
                  ? impersonation.target_name ||
                    impersonation.target_email ||
                    impersonation.target_user_id
                  : null;
                return (
                  <Card key={member.id} className="border-l-2 border-l-primary/40">
                    <CardHeader className="flex flex-col gap-3 border-b border-border pb-4 lg:flex-row lg:items-start lg:justify-between">
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 font-semibold text-primary">
                          {staffLabel.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {member.activeNow && (
                              <span
                                className="size-2 rounded-full bg-emerald-500"
                                title="Active now"
                                aria-label="Active now"
                              />
                            )}
                            <span className="truncate font-medium">
                              {staffLabel}
                            </span>
                            <Badge variant="outline">Admin</Badge>
                            {member.isSelf && <Badge variant="ok">You</Badge>}
                            {member.status !== "active" && (
                              <Badge
                                variant="outline"
                                className="border-amber-400/30 bg-amber-400/10 text-amber-600 dark:text-amber-400"
                              >
                                {statusLabel(member.status)}
                              </Badge>
                            )}
                            {impersonationTarget && (
                              <Badge
                                variant="outline"
                                className="border-amber-400/30 bg-amber-400/10 text-amber-600 dark:text-amber-400"
                              >
                                Impersonating {impersonationTarget}
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {member.email}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-col gap-1 text-xs text-muted-foreground lg:items-end">
                        <p>
                          {member.sessionCount}{" "}
                          {member.sessionCount === 1 ? "device" : "devices"}
                        </p>
                        <p>
                          Online since{" "}
                          {formatRelativeTime(member.earliestSessionAt)} ·{" "}
                          {formatSessionDuration(member.earliestSessionAt)}
                        </p>
                        <p>
                          Last activity{" "}
                          {formatRelativeTime(member.latestActivityAt)}
                        </p>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3 p-4">
                      {member.sessions.map((session) => {
                        const isCurrentSession =
                          session.id === viewer.currentSessionId;
                        const revokeKey = `${member.id}:${session.id}`;
                        return (
                          <div
                            key={session.id}
                            className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="flex min-w-0 items-start gap-3">
                              <div className="mt-0.5 text-muted-foreground">
                                {sessionDeviceIcon(session.os)}
                              </div>
                              <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm font-medium">
                                    {[session.browser, session.os]
                                      .filter(Boolean)
                                      .join(" · ") || "Unknown device"}
                                  </span>
                                  {isCurrentSession && (
                                    <Badge variant="ok">Current</Badge>
                                  )}
                                </div>
                                {session.ipAddress && (
                                  <div className="font-mono text-sm text-muted-foreground">
                                    {session.ipAddress}
                                  </div>
                                )}
                                <div className="text-xs text-muted-foreground">
                                  Active{" "}
                                  {formatRelativeTime(session.lastActiveAt)} ·
                                  Signed in{" "}
                                  {new Date(session.createdAt).toLocaleString()}{" "}
                                  · {formatSessionDuration(session.createdAt)}
                                </div>
                                {session.userAgent && (
                                  <p
                                    className="truncate text-xs text-muted-foreground/70"
                                    title={session.userAgent}
                                  >
                                    {session.userAgent}
                                  </p>
                                )}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              {isCurrentSession ? (
                                <span className="text-xs text-muted-foreground">
                                  This is your current session
                                </span>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="text-destructive hover:bg-destructive/10 hover:text-destructive/90"
                                  disabled={revokingKey === revokeKey}
                                  onClick={() =>
                                    setPendingRevoke({
                                      kind: "session",
                                      staffId: member.id,
                                      staffLabel,
                                      sessionId: session.id,
                                    })
                                  }
                                >
                                  {revokingKey === revokeKey
                                    ? "Revoking…"
                                    : "Revoke"}
                                </Button>
                              )}
                            </div>
                          </div>
                        );
                      })}

                      <div className="flex justify-end border-t border-border pt-3">
                        {member.isSelf ? (
                          <p className="text-xs text-muted-foreground">
                            Manage your own sessions from Settings → Security.
                          </p>
                        ) : (
                          <Button
                            variant="destructive"
                            size="sm"
                            disabled={revokingKey === `${member.id}:all`}
                            onClick={() =>
                              setPendingRevoke({
                                kind: "all",
                                staffId: member.id,
                                staffLabel,
                                sessionCount: member.sessionCount,
                              })
                            }
                          >
                            Revoke all sessions
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Shared confirm dialog for revoke / revoke-all */}
      <Dialog
        open={pendingRevoke !== null}
        onOpenChange={(open) => {
          if (!open) setPendingRevoke(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" />
              {pendingRevoke?.kind === "all"
                ? "Revoke All Sessions"
                : "Revoke Session"}
            </DialogTitle>
            <DialogDescription>
              {pendingRevoke?.kind === "session"
                ? `Log out ${pendingRevoke.staffLabel} from this device? The session ends immediately and cannot be restored.`
                : pendingRevoke?.kind === "all"
                  ? `Revoke all ${pendingRevoke.sessionCount} session${pendingRevoke.sessionCount === 1 ? "" : "s"} for ${pendingRevoke.staffLabel}? They will be signed out everywhere immediately.`
                  : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setPendingRevoke(null)}
              disabled={revokingKey !== null}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => void handleConfirmRevoke()}
              disabled={revokingKey !== null}
            >
              {revokingKey !== null
                ? "Revoking…"
                : pendingRevoke?.kind === "all"
                  ? "Revoke All Sessions"
                  : "Revoke Session"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default StaffSessionsManager;
