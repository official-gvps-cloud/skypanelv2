import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import { toast } from "@/lib/toast";
import { apiClient } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { FraudCheckList } from "@/components/admin/FraudCheckList";
import { OrgRateLimitsPanel } from "@/components/admin/OrgRateLimitsPanel";
import { ApiKeysPanel } from "@/components/admin/ApiKeysPanel";
import { IpLedgerPanel } from "@/components/admin/IpLedgerPanel";
import type {
  RateLimitHealthResponse,
  RateLimitMetrics,
  RateLimitOverrideSummary,
} from "@/components/admin/rate-limit-monitoring/types";
import {
  formatWindowMinutes,
} from "@/components/admin/rate-limit-monitoring/utils";
import { normalizeHealthResponse, normalizeOverride } from "@/components/admin/rate-limit-monitoring/normalize";
import { SecurityParityPanel } from "@/components/admin/security/SecurityParityPanel";
import { AccountsPanel } from "@/components/admin/security/AccountsPanel";
import { IpActivityPanel } from "@/components/admin/security/IpActivityPanel";
import { TrafficPanel } from "@/components/admin/security/TrafficPanel";
import { SecurityMetricsRail } from "@/components/admin/security/SecurityMetricsRail";
import { SecurityNavRail } from "@/components/admin/security/SecurityNavRail";
import { SecuritySectionHeader } from "@/components/admin/security/SecuritySectionHeader";
import {
  getSecurityNavItem,
  isSecurityTab,
  resolveSecurityTab,
  type SecurityTab,
} from "@/components/admin/security/config";
import type {
  AccountOverrideForm,
  AccountSearchResult,
  IpActivityRow,
  IpEventRow,
} from "@/components/admin/security/types";
import {
  emptyAccountForm,
  normalizeAccount,
  toDateTimeLocalInput,
} from "@/components/admin/security/utils";

export function SecurityControls() {
  const [metrics, setMetrics] = useState<RateLimitMetrics | null>(null);
  const [health, setHealth] = useState<RateLimitHealthResponse | null>(null);
  const [overrides, setOverrides] = useState<RateLimitOverrideSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [fraudSummary, setFraudSummary] = useState<{
    today_checks: number;
    today_registration: number;
    today_payment: number;
    today_blocked: number;
    total_checks: number;
  } | null>(null);
  const [accountSearch, setAccountSearch] = useState("");
  const [accountResults, setAccountResults] = useState<AccountSearchResult[]>([]);
  const [accountSearchLoading, setAccountSearchLoading] = useState(false);
  const [selectedAccount, setSelectedAccount] = useState<AccountSearchResult | null>(null);
  const [savingAccountOverride, setSavingAccountOverride] = useState(false);
  const [deletingOverrideId, setDeletingOverrideId] = useState<string | null>(null);
  const [ipActivity, setIpActivity] = useState<IpActivityRow[]>([]);
  const [ipActivityLoading, setIpActivityLoading] = useState(false);
  const [ipActivitySearch, setIpActivitySearch] = useState("");
  const [ipActivityHours, setIpActivityHours] = useState(24);
  const [ipActivityPage, setIpActivityPage] = useState(0);
  const [ipActivityTotal, setIpActivityTotal] = useState(0);
  const [selectedIpDetail, setSelectedIpDetail] = useState<string | null>(null);
  const [ipEvents, setIpEvents] = useState<IpEventRow[]>([]);
  const [ipEventsLoading, setIpEventsLoading] = useState(false);
  const [ipEventsTotal, setIpEventsTotal] = useState(0);
  const [overrideDialogOpen, setOverrideDialogOpen] = useState(false);

  const defaultAccountLimit = health?.configuration.rawLimits.authenticated ?? 5000;
  const defaultAccountWindow = Math.max(1, Math.round((health?.configuration.windows.authenticatedMs ?? 900000) / 60000));

  const [accountForm, setAccountForm] = useState<AccountOverrideForm>(() => emptyAccountForm(5000, 15));

  const location = useLocation();
  const navigate = useNavigate();
  const searchParams = useMemo(
    () => new URLSearchParams(location.search),
    [location.search],
  );

  // Prefer `?tab=`; accept legacy `secTab` once and rewrite.
  useEffect(() => {
    const legacy = searchParams.get("secTab");
    if (legacy === null) return;

    const next = new URLSearchParams(searchParams);
    next.delete("secTab");
    const resolved = resolveSecurityTab(legacy);
    if (resolved !== "access") {
      next.set("tab", resolved);
    } else if (!searchParams.get("tab")) {
      next.delete("tab");
    }
    const nextSearch = next.toString();
    navigate(
      {
        pathname: location.pathname,
        search: nextSearch ? `?${nextSearch}` : "",
        hash: "",
      },
      { replace: true },
    );
  }, [searchParams, location.pathname, navigate]);

  const urlSecurityTab = resolveSecurityTab(searchParams.get("tab"));
  const [activeSecurityTab, setActiveSecurityTab] = useState<SecurityTab>(urlSecurityTab);

  useEffect(() => {
    setActiveSecurityTab(urlSecurityTab);
  }, [urlSecurityTab]);

  const activeNavItem = useMemo(() => getSecurityNavItem(activeSecurityTab), [activeSecurityTab]);

  const handleSecurityTabChange = useCallback(
    (value: string) => {
      if (!isSecurityTab(value)) return;
      setActiveSecurityTab(value);
      const nextParams = new URLSearchParams(location.search);
      nextParams.delete("secTab");
      if (value !== "access") {
        nextParams.set("tab", value);
      } else {
        nextParams.delete("tab");
      }
      const nextSearch = nextParams.toString();
      navigate(
        {
          pathname: location.pathname,
          search: nextSearch ? `?${nextSearch}` : "",
          hash: "",
        },
        { replace: true },
      );
    },
    [location.pathname, location.search, navigate],
  );

  useEffect(() => {
    setAccountForm((previous) => {
      if (previous.userId || previous.email || previous.maxRequests !== 5000 || previous.windowMinutes !== 15) {
        return previous;
      }
      return emptyAccountForm(defaultAccountLimit, defaultAccountWindow);
    });
  }, [defaultAccountLimit, defaultAccountWindow]);

  const loadSecurityData = useCallback(async () => {
    setLoading(true);
    try {
      const [metricsResult, healthResult, overrideResult, fraudResult] = await Promise.allSettled([
        apiClient.get<{ metrics?: RateLimitMetrics }>("/api/health/metrics?window=15"),
        apiClient.get("/api/health/rate-limiting"),
        apiClient.get<{ overrides?: RateLimitOverrideSummary[] }>("/api/admin/rate-limits/overrides"),
        apiClient.get<{
          stats?: {
            today_checks: number;
            today_registration: number;
            today_payment: number;
            today_blocked: number;
            total_checks: number;
          };
        }>("/api/admin/fraud-checks/stats/summary"),
      ]);

      if (metricsResult.status === "fulfilled") {
        setMetrics(metricsResult.value.metrics ?? null);
      } else {
        console.error("Failed to load rate-limit metrics:", metricsResult.reason);
      }

      if (healthResult.status === "fulfilled") {
        setHealth(normalizeHealthResponse(healthResult.value));
      } else {
        console.error("Failed to load rate-limit health:", healthResult.reason);
      }

      if (overrideResult.status === "fulfilled") {
        setOverrides(
          Array.isArray(overrideResult.value.overrides)
            ? overrideResult.value.overrides.map(normalizeOverride)
            : [],
        );
      } else {
        console.error("Failed to load account overrides:", overrideResult.reason);
      }

      if (fraudResult.status === "fulfilled") {
        setFraudSummary(fraudResult.value.stats ?? null);
      } else {
        console.error("Failed to load FraudLabsPro summary:", fraudResult.reason);
      }

      setLastUpdated(new Date());
    } catch (error: any) {
      console.error("Failed to load security controls:", error);
      toast.error(error?.message ?? "Failed to load security controls");
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    await loadSecurityData();
  }, [loadSecurityData]);

  useEffect(() => {
    void loadSecurityData();
  }, [loadSecurityData]);

  const searchAccounts = useCallback(async () => {
    const query = accountSearch.trim();
    if (query.length < 2) {
      toast.error("Search by at least 2 characters of name or email");
      return;
    }

    setAccountSearchLoading(true);
    try {
      const data = await apiClient.get<{ accounts?: AccountSearchResult[] }>(
        `/api/admin/rate-limits/accounts/search?q=${encodeURIComponent(query)}`,
      );
      setAccountResults(Array.isArray(data.accounts) ? data.accounts.map(normalizeAccount) : []);
    } catch (error: any) {
      console.error("Failed to search accounts:", error);
      toast.error(error?.message ?? "Failed to search accounts");
    } finally {
      setAccountSearchLoading(false);
    }
  }, [accountSearch]);

  const selectAccount = useCallback(
    (account: AccountSearchResult) => {
      setSelectedAccount(account);
      setAccountForm({
        userId: account.id,
        email: account.email,
        maxRequests: account.activeOverride?.maxRequests ?? defaultAccountLimit,
        windowMinutes: account.activeOverride
          ? formatWindowMinutes(account.activeOverride.windowMs)
          : defaultAccountWindow,
        reason: account.activeOverride?.reason ?? "",
        expiresAt: toDateTimeLocalInput(account.activeOverride?.expiresAt ?? null),
      });
    },
    [defaultAccountLimit, defaultAccountWindow],
  );

  const submitAccountOverride = useCallback(async () => {
    if (!accountForm.userId && !accountForm.email.trim()) {
      toast.error("Select or enter an account first");
      return;
    }
    if (accountForm.maxRequests < 1 || accountForm.windowMinutes < 1) {
      toast.error("Max requests and window must be positive values");
      return;
    }

    setSavingAccountOverride(true);
    try {
      const payload: Record<string, unknown> = {
        maxRequests: Number(accountForm.maxRequests),
        windowMinutes: Number(accountForm.windowMinutes),
      };
      if (accountForm.userId) payload.userId = accountForm.userId;
      else payload.email = accountForm.email.trim().toLowerCase();
      if (accountForm.reason.trim()) payload.reason = accountForm.reason.trim();
      if (accountForm.expiresAt) payload.expiresAt = new Date(accountForm.expiresAt).toISOString();

      const work = (async () => {
        await apiClient.post("/api/admin/rate-limits/overrides", payload);
        const refreshSearch =
          accountSearch.trim().length >= 2 ? searchAccounts().catch(() => undefined) : Promise.resolve();
        await Promise.all([loadSecurityData(), refreshSearch]);
      })();
      toast.promise(work, {
        loading: "Saving account override…",
        success: "Account rate limit override saved",
        error: (e: any) => e?.message ?? "Failed to save account override",
      });
      await work;
      setOverrideDialogOpen(false);
    } catch (error: any) {
      console.error("Failed to save account override:", error);
    } finally {
      setSavingAccountOverride(false);
    }
  }, [accountForm, accountSearch, loadSecurityData, searchAccounts]);

  const deleteAccountOverride = useCallback(
    async (override: RateLimitOverrideSummary) => {
      setDeletingOverrideId(override.id);
      try {
        const work = (async () => {
          await apiClient.delete(`/api/admin/rate-limits/overrides/${override.userId}`);
          await loadSecurityData();
        })();
        toast.promise(work, {
          loading: "Removing account override…",
          success: "Account override removed",
          error: (e: any) => e?.message ?? "Failed to remove override",
        });
        await work;
      } catch (error: any) {
        console.error("Failed to remove account override:", error);
      } finally {
        setDeletingOverrideId(null);
      }
    },
    [loadSecurityData],
  );

  const loadIpActivity = useCallback(async () => {
    setIpActivityLoading(true);
    try {
      const params = new URLSearchParams({
        hours: String(ipActivityHours),
        limit: "50",
        offset: String(ipActivityPage * 50),
      });
      if (ipActivitySearch.trim()) params.set("q", ipActivitySearch.trim());
      const data = await apiClient.get<{ success: boolean; ips: IpActivityRow[]; pagination: { total: number } }>(
        `/api/admin/rate-limits/ip-activity?${params}`,
      );
      setIpActivity(data.ips ?? []);
      setIpActivityTotal(data.pagination?.total ?? 0);
    } catch (error: any) {
      console.error("Failed to load IP activity:", error);
      toast.error(error?.message ?? "Failed to load IP activity");
    } finally {
      setIpActivityLoading(false);
    }
  }, [ipActivityHours, ipActivitySearch, ipActivityPage]);

  const loadIpEvents = useCallback(
    async (ip: string) => {
      setIpEventsLoading(true);
      try {
        const data = await apiClient.get<{ success: boolean; events: IpEventRow[]; pagination: { total: number } }>(
          `/api/admin/rate-limits/ip-activity/events?ip=${encodeURIComponent(ip)}&hours=${ipActivityHours}&limit=50`,
        );
        setIpEvents(data.events ?? []);
        setIpEventsTotal(data.pagination?.total ?? 0);
      } catch (error: any) {
        console.error("Failed to load IP events:", error);
        toast.error(error?.message ?? "Failed to load IP events");
      } finally {
        setIpEventsLoading(false);
      }
    },
    [ipActivityHours],
  );

  const inspectIp = useCallback(
    (ip: string) => {
      setSelectedIpDetail(ip);
      void loadIpEvents(ip);
    },
    [loadIpEvents],
  );

  useEffect(() => {
    if (activeSecurityTab !== "ip-activity") return;
    void loadIpActivity();
  }, [activeSecurityTab, loadIpActivity]);

  const renderActivePanel = () => {
    switch (activeSecurityTab) {
      case "access":
        return <SecurityParityPanel />;
      case "accounts":
        return (
          <AccountsPanel
            accountSearch={accountSearch}
            onAccountSearchChange={setAccountSearch}
            accountSearchLoading={accountSearchLoading}
            onSearchAccounts={() => void searchAccounts()}
            accountResults={accountResults}
            selectedAccount={selectedAccount}
            onSelectAccount={selectAccount}
            accountForm={accountForm}
            onAccountFormChange={setAccountForm}
            onClearSelectedAccount={() => setSelectedAccount(null)}
            savingAccountOverride={savingAccountOverride}
            onSubmitAccountOverride={() => void submitAccountOverride()}
            overrides={overrides}
            deletingOverrideId={deletingOverrideId}
            onDeleteAccountOverride={(override) => void deleteAccountOverride(override)}
            overrideDialogOpen={overrideDialogOpen}
            onOverrideDialogOpenChange={setOverrideDialogOpen}
          />
        );
      case "traffic":
        return <TrafficPanel metrics={metrics} />;
      case "ip-activity":
        return (
          <IpActivityPanel
            ipActivitySearch={ipActivitySearch}
            onIpActivitySearchChange={(value) => {
              setIpActivitySearch(value);
              setIpActivityPage(0);
            }}
            ipActivityHours={ipActivityHours}
            onIpActivityHoursChange={(hours) => {
              setIpActivityHours(hours);
              setIpActivityPage(0);
            }}
            ipActivityLoading={ipActivityLoading}
            onRefresh={() => void loadIpActivity()}
            ipActivity={ipActivity}
            ipActivityPage={ipActivityPage}
            ipActivityTotal={ipActivityTotal}
            onIpActivityPageChange={setIpActivityPage}
            selectedIpDetail={selectedIpDetail}
            onSelectedIpDetailChange={(ip) => {
              setSelectedIpDetail(ip);
              if (!ip) setIpEvents([]);
            }}
            onInspectIp={inspectIp}
            ipEvents={ipEvents}
            ipEventsLoading={ipEventsLoading}
            ipEventsTotal={ipEventsTotal}
          />
        );
      case "fraudlabspro":
        return <FraudCheckList />;
      case "org-rate-limits":
        return <OrgRateLimitsPanel />;
      case "api-keys":
        return <ApiKeysPanel />;
      case "devices-ips":
        return <IpLedgerPanel />;
      default:
        return null;
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 border-b border-border/60 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-3xl text-sm text-muted-foreground">
          Manage rate limits, account trust, 2FA enforcement, and fraud review from one workspace.
        </p>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0"
          onClick={() => void refreshAll()}
          disabled={loading}
        >
          <RefreshCw className={cn("mr-2 h-4 w-4", loading && "animate-spin")} />
          Refresh
        </Button>
      </div>

      <SecurityMetricsRail
        health={health}
        metrics={metrics}
        overridesCount={overrides.length}
        fraudToday={fraudSummary?.today_checks ?? 0}
        fraudRegistration={fraudSummary?.today_registration ?? 0}
        fraudPayment={fraudSummary?.today_payment ?? 0}
        lastUpdated={lastUpdated}
        loading={loading}
      />

      <Tabs
        value={activeSecurityTab}
        onValueChange={handleSecurityTabChange}
        className="space-y-4"
      >
        <SecurityNavRail />

        <TabsContent value={activeSecurityTab} className="min-w-0 space-y-4 outline-none">
          <SecuritySectionHeader
            icon={activeNavItem.icon}
            title={activeNavItem.label}
            description={activeNavItem.description}
          />
          {renderActivePanel()}
        </TabsContent>
      </Tabs>
    </div>
  );
}
