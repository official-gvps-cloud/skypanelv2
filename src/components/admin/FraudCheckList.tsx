import { useCallback, useEffect, useMemo, useState } from "react";
import { getCoreRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table";
import { apiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataGrid } from "@/components/data-grid/data-grid";
import { DataGridScrollArea } from "@/components/data-grid/data-grid-scroll-area";
import { DataGridTable } from "@/components/data-grid/data-grid-table";
import { StatCard } from "@/components/shared/stat-card";
import { SecurityWorkspaceFrame } from "@/components/admin/security/SecurityWorkspaceFrame";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import {
  Eye,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  Trash2,
} from "lucide-react";

interface FraudCheckRow {
  id: string;
  check_type: string;
  ip_address: string | null;
  email: string | null;
  score: number | null;
  status: string;
  action_taken: string | null;
  initial_action: string | null;
  is_vpn: boolean | null;
  is_proxy: boolean | null;
  is_tor: boolean | null;
  is_disposable_email: boolean | null;
  fraudlabspro_id: string | null;
  decision_reason: string | null;
  payment_order_id: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_reason: string | null;
  created_at: string;
  user_email: string | null;
  user_name: string | null;
  organization_name: string | null;
  ip_decision?: {
    decision: "trusted" | "blocked";
    origin: "manual" | "fraudlabspro";
    reason: string | null;
  } | null;
}

interface FraudIpDecisionRow {
  id: string;
  ipAddress: string;
  decision: "trusted" | "blocked";
  origin: "manual" | "fraudlabspro";
  reason: string | null;
  riskCategory: string | null;
  fraudCheckId: string | null;
  createdBy: string | null;
  createdByEmail?: string | null;
  createdByName?: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface FraudSummary {
  total_checks: number;
  allowed: number;
  flagged: number;
  blocked: number;
  avg_score: number;
  today_checks: number;
  today_blocked: number;
  today_registration: number;
  today_payment: number;
}

interface FraudConfig {
  enabled: boolean;
  rejectScore: number;
  rejectVpn: boolean;
  rejectProxy: boolean;
  rejectTor: boolean;
  rejectDisposableEmail: boolean;
  flaggedPaymentAction: "deny" | "suspend";
}

const EMPTY_CHECKS: FraudCheckRow[] = [];
const EMPTY_DECISIONS: FraudIpDecisionRow[] = [];

function actionBadge(action: string | null) {
  if (action === "blocked") return <Badge variant="destructive">Blocked</Badge>;
  if (action === "flagged") return <Badge variant="secondary">Review</Badge>;
  if (action === "allowed") return <Badge variant="outline">Allowed</Badge>;
  return <span className="text-muted-foreground">—</span>;
}

function originLabel(origin: string) {
  return origin === "fraudlabspro" ? "FraudLabsPro" : "Admin";
}

export function FraudCheckList() {
  const [workspaceTab, setWorkspaceTab] = useState("overview");
  const [summary, setSummary] = useState<FraudSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);

  const [checks, setChecks] = useState<FraudCheckRow[]>([]);
  const [checksTotal, setChecksTotal] = useState(0);
  const [checksLoading, setChecksLoading] = useState(false);
  const [checkSearchInput, setCheckSearchInput] = useState("");
  const [checkSearch, setCheckSearch] = useState("");
  const [checkStatus, setCheckStatus] = useState("all");
  const [checkType, setCheckType] = useState("all");
  const [checkPage, setCheckPage] = useState(0);
  const checkLimit = 20;
  const [selectedCheck, setSelectedCheck] = useState<FraudCheckRow | null>(null);
  const [reviewAction, setReviewAction] = useState<"allow" | "block" | "trust" | null>(null);
  const [reviewReason, setReviewReason] = useState("");
  const [reviewing, setReviewing] = useState(false);

  const [decisions, setDecisions] = useState<FraudIpDecisionRow[]>([]);
  const [decisionsTotal, setDecisionsTotal] = useState(0);
  const [decisionsLoading, setDecisionsLoading] = useState(false);
  const [decisionSearchInput, setDecisionSearchInput] = useState("");
  const [decisionSearch, setDecisionSearch] = useState("");
  const [decisionFilter, setDecisionFilter] = useState("all");
  const [originFilter, setOriginFilter] = useState("all");
  const [decisionPage, setDecisionPage] = useState(0);
  const decisionLimit = 20;
  const [decisionDialogOpen, setDecisionDialogOpen] = useState(false);
  const [editingDecision, setEditingDecision] = useState<FraudIpDecisionRow | null>(null);
  const [decisionForm, setDecisionForm] = useState({
    ipAddress: "",
    decision: "blocked" as "trusted" | "blocked",
    reason: "",
    expiresAt: "",
  });
  const [savingDecision, setSavingDecision] = useState(false);
  const [deletingDecisionId, setDeletingDecisionId] = useState<string | null>(null);

  const [config, setConfig] = useState<FraudConfig | null>(null);
  const [configLoading, setConfigLoading] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);

  const checkRows = useMemo(() => checks, [checks]);
  const decisionRows = useMemo(() => decisions, [decisions]);

  const loadSummary = useCallback(async () => {
    setSummaryLoading(true);
    try {
      const data = await apiClient.get<{ stats?: FraudSummary }>("/api/admin/fraud-checks/stats/summary");
      setSummary(data.stats ?? null);
    } catch (error: any) {
      toast.error(error?.message ?? "Failed to load FraudLabsPro summary");
    } finally {
      setSummaryLoading(false);
    }
  }, []);

  const loadChecks = useCallback(async () => {
    setChecksLoading(true);
    try {
      const params = new URLSearchParams({
        limit: String(checkLimit),
        offset: String(checkPage * checkLimit),
      });
      if (checkSearch) params.set("search", checkSearch);
      if (checkStatus !== "all") params.set("status", checkStatus);
      if (checkType !== "all") params.set("check_type", checkType);
      const data = await apiClient.get<{ checks?: FraudCheckRow[]; total?: number }>(
        `/api/admin/fraud-checks?${params}`,
      );
      setChecks(Array.isArray(data.checks) ? data.checks : EMPTY_CHECKS);
      setChecksTotal(data.total ?? 0);
    } catch (error: any) {
      toast.error(error?.message ?? "Failed to load fraud checks");
      setChecks(EMPTY_CHECKS);
    } finally {
      setChecksLoading(false);
    }
  }, [checkPage, checkSearch, checkStatus, checkType]);

  const loadDecisions = useCallback(async () => {
    setDecisionsLoading(true);
    try {
      const params = new URLSearchParams({
        limit: String(decisionLimit),
        offset: String(decisionPage * decisionLimit),
      });
      if (decisionSearch) params.set("q", decisionSearch);
      if (decisionFilter !== "all") params.set("decision", decisionFilter);
      if (originFilter !== "all") params.set("origin", originFilter);
      const data = await apiClient.get<{
        decisions?: FraudIpDecisionRow[];
        pagination?: { total: number };
      }>(`/api/admin/fraud-checks/ip-decisions?${params}`);
      setDecisions(Array.isArray(data.decisions) ? data.decisions : EMPTY_DECISIONS);
      setDecisionsTotal(data.pagination?.total ?? 0);
    } catch (error: any) {
      toast.error(error?.message ?? "Failed to load IP decisions");
      setDecisions(EMPTY_DECISIONS);
    } finally {
      setDecisionsLoading(false);
    }
  }, [decisionFilter, decisionPage, decisionSearch, originFilter]);

  const loadConfig = useCallback(async () => {
    setConfigLoading(true);
    try {
      const data = await apiClient.get<{ config?: FraudConfig }>("/api/admin/fraud-checks/config");
      setConfig(data.config ?? null);
    } catch (error: any) {
      toast.error(error?.message ?? "Failed to load FraudLabsPro config");
    } finally {
      setConfigLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    if (workspaceTab === "checks") void loadChecks();
  }, [workspaceTab, loadChecks]);

  useEffect(() => {
    if (workspaceTab === "decisions") void loadDecisions();
  }, [workspaceTab, loadDecisions]);

  useEffect(() => {
    if (workspaceTab === "config") void loadConfig();
  }, [workspaceTab, loadConfig]);

  const openCheck = useCallback(async (row: FraudCheckRow) => {
    try {
      const data = await apiClient.get<{ check?: FraudCheckRow }>(`/api/admin/fraud-checks/${row.id}`);
      setSelectedCheck(data.check ?? row);
      setReviewAction(null);
      setReviewReason("");
    } catch (error: any) {
      toast.error(error?.message ?? "Failed to load check detail");
      setSelectedCheck(row);
    }
  }, []);

  const submitReview = useCallback(async () => {
    if (!selectedCheck || !reviewAction) return;
    if (!reviewReason.trim()) {
      toast.error("A review reason is required");
      return;
    }
    setReviewing(true);
    try {
      const data = await apiClient.post<{ check?: FraudCheckRow }>(
        `/api/admin/fraud-checks/${selectedCheck.id}/review`,
        { action: reviewAction, reason: reviewReason.trim() },
      );
      setSelectedCheck(data.check ?? selectedCheck);
      setReviewAction(null);
      setReviewReason("");
      toast.success(
        reviewAction === "trust"
          ? "IP trusted"
          : reviewAction === "block"
            ? "IP blocked"
            : "Check allowed",
      );
      await Promise.all([loadChecks(), loadSummary(), loadDecisions()]);
    } catch (error: any) {
      toast.error(error?.message ?? "Failed to save review");
    } finally {
      setReviewing(false);
    }
  }, [loadChecks, loadDecisions, loadSummary, reviewAction, reviewReason, selectedCheck]);

  const submitDecision = useCallback(async () => {
    if (!decisionForm.ipAddress.trim()) {
      toast.error("IP address is required");
      return;
    }
    setSavingDecision(true);
    try {
      const payload: Record<string, unknown> = {
        ipAddress: decisionForm.ipAddress.trim(),
        decision: decisionForm.decision,
      };
      if (decisionForm.reason.trim()) payload.reason = decisionForm.reason.trim();
      if (decisionForm.expiresAt) payload.expiresAt = new Date(decisionForm.expiresAt).toISOString();

      if (editingDecision) {
        await apiClient.patch(`/api/admin/fraud-checks/ip-decisions/${editingDecision.id}`, {
          decision: payload.decision,
          reason: payload.reason ?? null,
          expiresAt: payload.expiresAt ?? null,
        });
      } else {
        await apiClient.post("/api/admin/fraud-checks/ip-decisions", payload);
      }
      toast.success(editingDecision ? "IP decision updated" : "IP decision saved");
      setDecisionDialogOpen(false);
      setEditingDecision(null);
      setDecisionForm({ ipAddress: "", decision: "blocked", reason: "", expiresAt: "" });
      await Promise.all([loadDecisions(), loadSummary()]);
    } catch (error: any) {
      toast.error(error?.message ?? "Failed to save IP decision");
    } finally {
      setSavingDecision(false);
    }
  }, [decisionForm, editingDecision, loadDecisions, loadSummary]);

  const deleteDecision = useCallback(async (row: FraudIpDecisionRow) => {
    setDeletingDecisionId(row.id);
    try {
      await apiClient.delete(`/api/admin/fraud-checks/ip-decisions/${row.id}`);
      toast.success("IP decision removed");
      await loadDecisions();
    } catch (error: any) {
      toast.error(error?.message ?? "Failed to remove IP decision");
    } finally {
      setDeletingDecisionId(null);
    }
  }, [loadDecisions]);

  const saveConfig = useCallback(async () => {
    if (!config) return;
    setSavingConfig(true);
    try {
      const data = await apiClient.put<{ config?: FraudConfig }>("/api/admin/fraud-checks/config", config);
      setConfig(data.config ?? config);
      toast.success("FraudLabsPro configuration saved");
    } catch (error: any) {
      toast.error(error?.message ?? "Failed to save configuration");
    } finally {
      setSavingConfig(false);
    }
  }, [config]);

  const checkColumns = useMemo<ColumnDef<FraudCheckRow>[]>(
    () => [
      {
        accessorKey: "created_at",
        header: "When",
        size: 160,
        minSize: 120,
        meta: { cellClassName: "overflow-hidden" },
        cell: ({ row }) => (
          <span className="block min-w-0 max-w-full truncate font-mono text-xs">
            {new Date(row.original.created_at).toLocaleString()}
          </span>
        ),
      },
      {
        accessorKey: "check_type",
        header: "Type",
        size: 110,
        minSize: 90,
        meta: { cellClassName: "overflow-hidden" },
        cell: ({ row }) => (
          <Badge variant="outline" className="capitalize">
            {row.original.check_type === "payment" ? "Funding" : row.original.check_type}
          </Badge>
        ),
      },
      {
        accessorKey: "ip_address",
        header: "IP",
        size: 220,
        minSize: 160,
        meta: { cellClassName: "overflow-hidden" },
        cell: ({ row }) => {
          const ip = row.original.ip_address || "—";
          return (
            <span className="block min-w-0 max-w-full break-all font-mono text-xs" title={ip}>
              {ip}
            </span>
          );
        },
      },
      {
        accessorKey: "email",
        header: "Email",
        size: 200,
        minSize: 140,
        meta: { cellClassName: "overflow-hidden" },
        cell: ({ row }) => {
          const email = row.original.email || row.original.user_email || "—";
          return (
            <span className="block min-w-0 max-w-full truncate text-xs" title={email}>
              {email}
            </span>
          );
        },
      },
      {
        accessorKey: "score",
        header: "Score",
        size: 70,
        minSize: 56,
        meta: { cellClassName: "overflow-hidden" },
        cell: ({ row }) => row.original.score ?? "—",
      },
      {
        accessorKey: "action_taken",
        header: "Decision",
        size: 110,
        minSize: 90,
        meta: { cellClassName: "overflow-hidden" },
        cell: ({ row }) => actionBadge(row.original.action_taken),
      },
      {
        id: "signals",
        header: "Signals",
        size: 160,
        minSize: 120,
        meta: { cellClassName: "overflow-hidden" },
        cell: ({ row }) => {
          const badges = [
            row.original.is_vpn ? <Badge key="vpn" variant="destructive">VPN</Badge> : null,
            row.original.is_proxy ? <Badge key="proxy" variant="destructive">Proxy</Badge> : null,
            row.original.is_tor ? <Badge key="tor" variant="destructive">Tor</Badge> : null,
            row.original.is_disposable_email ? (
              <Badge key="disposable" variant="secondary">Disposable</Badge>
            ) : null,
          ].filter(Boolean);
          if (badges.length > 0) {
            return <div className="flex min-w-0 flex-wrap gap-1">{badges}</div>;
          }
          if (row.original.decision_reason) {
            return (
              <Badge variant="outline" className="max-w-full truncate" title={row.original.decision_reason}>
                {row.original.decision_reason}
              </Badge>
            );
          }
          return <span className="text-muted-foreground">—</span>;
        },
      },
      {
        id: "actions",
        header: "",
        size: 110,
        minSize: 96,
        cell: ({ row }) => (
          <Button size="sm" variant="outline" onClick={() => void openCheck(row.original)}>
            <Eye className="mr-1 h-3 w-3" />
            Review
          </Button>
        ),
      },
    ],
    [openCheck],
  );

  const checkTable = useReactTable({
    data: checkRows,
    columns: checkColumns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.id,
    manualPagination: true,
    pageCount: Math.max(1, Math.ceil(checksTotal / checkLimit)),
    state: { pagination: { pageIndex: checkPage, pageSize: checkLimit } },
  });

  const decisionColumns = useMemo<ColumnDef<FraudIpDecisionRow>[]>(
    () => [
      {
        accessorKey: "ipAddress",
        header: "IP",
        size: 220,
        minSize: 160,
        meta: { cellClassName: "overflow-hidden" },
        cell: ({ row }) => (
          <span className="block min-w-0 max-w-full break-all font-mono text-xs" title={row.original.ipAddress}>
            {row.original.ipAddress}
          </span>
        ),
      },
      {
        accessorKey: "decision",
        header: "Decision",
        cell: ({ row }) =>
          row.original.decision === "trusted" ? (
            <Badge variant="secondary">Trusted</Badge>
          ) : (
            <Badge variant="destructive">Blocked</Badge>
          ),
      },
      {
        accessorKey: "origin",
        header: "Origin",
        cell: ({ row }) => originLabel(row.original.origin),
      },
      {
        accessorKey: "riskCategory",
        header: "Risk",
        cell: ({ row }) => row.original.riskCategory || "—",
      },
      {
        accessorKey: "reason",
        header: "Reason",
        cell: ({ row }) => <span className="line-clamp-2 text-xs">{row.original.reason || "—"}</span>,
      },
      {
        accessorKey: "fraudCheckId",
        header: "Check",
        cell: ({ row }) =>
          row.original.fraudCheckId ? (
            <span className="font-mono text-xs">{row.original.fraudCheckId.slice(0, 8)}</span>
          ) : (
            "—"
          ),
      },
      {
        id: "creator",
        header: "Creator",
        cell: ({ row }) => row.original.createdByEmail || row.original.createdByName || originLabel(row.original.origin),
      },
      {
        accessorKey: "expiresAt",
        header: "Expiry",
        cell: ({ row }) =>
          row.original.expiresAt ? new Date(row.original.expiresAt).toLocaleString() : "Permanent",
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <div className="flex justify-end gap-1">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setEditingDecision(row.original);
                setDecisionForm({
                  ipAddress: row.original.ipAddress,
                  decision: row.original.decision,
                  reason: row.original.reason ?? "",
                  expiresAt: row.original.expiresAt ? row.original.expiresAt.slice(0, 16) : "",
                });
                setDecisionDialogOpen(true);
              }}
            >
              Edit
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={deletingDecisionId === row.original.id}
              onClick={() => void deleteDecision(row.original)}
            >
              <Trash2 className="h-3 w-3" />
            </Button>
          </div>
        ),
      },
    ],
    [deleteDecision, deletingDecisionId],
  );

  const decisionTable = useReactTable({
    data: decisionRows,
    columns: decisionColumns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.id,
    manualPagination: true,
    pageCount: Math.max(1, Math.ceil(decisionsTotal / decisionLimit)),
    state: { pagination: { pageIndex: decisionPage, pageSize: decisionLimit } },
  });

  const registrationCount = summary
    ? Number((summary as FraudSummary & { today_registration?: number }).today_registration ?? 0)
    : 0;
  const paymentCount = summary
    ? Number((summary as FraudSummary & { today_payment?: number }).today_payment ?? 0)
    : 0;

  return (
    <div className="space-y-4">
      <Tabs value={workspaceTab} onValueChange={setWorkspaceTab} className="space-y-4">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="checks">Checks</TabsTrigger>
          <TabsTrigger value="decisions">IP Decisions</TabsTrigger>
          <TabsTrigger value="config">Configuration</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <StatCard
              title="Today"
              value={summaryLoading ? "…" : summary?.today_checks ?? 0}
              context={`${registrationCount} registrations, ${paymentCount} funding`}
            />
            <StatCard
              title="Allowed"
              value={summaryLoading ? "…" : summary?.allowed ?? 0}
              context="All recorded screens"
            />
            <StatCard
              title="Review"
              value={summaryLoading ? "…" : summary?.flagged ?? 0}
              context="Flagged for manual review"
            />
            <StatCard
              title="Blocked"
              value={summaryLoading ? "…" : summary?.blocked ?? 0}
              context={`${summary?.today_blocked ?? 0} blocked today`}
            />
            <StatCard
              title="Average score"
              value={summaryLoading ? "…" : Number(summary?.avg_score ?? 0).toFixed(1)}
              context={`${summary?.total_checks ?? 0} total checks`}
            />
            <StatCard
              title="All screens"
              value={summaryLoading ? "…" : summary?.total_checks ?? 0}
              context="Registration and wallet funding"
            />
          </div>
        </TabsContent>

        <TabsContent value="checks">
          <SecurityWorkspaceFrame
            title="FraudLabsPro checks"
            description="One recorded screen per signup or funding attempt."
            actions={
              <Button size="sm" variant="outline" onClick={() => void loadChecks()}>
                <RefreshCw className={cn("mr-2 h-4 w-4", checksLoading && "animate-spin")} />
                Refresh
              </Button>
            }
          >
            <div className="space-y-3 p-3">
              <div className="flex flex-wrap gap-2">
                <Input
                  className="max-w-xs"
                  placeholder="Search IP, email, or FLP id"
                  value={checkSearchInput}
                  onChange={(event) => setCheckSearchInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      setCheckPage(0);
                      setCheckSearch(checkSearchInput.trim());
                    }
                  }}
                />
                <Select
                  value={checkStatus}
                  onValueChange={(value) => {
                    setCheckPage(0);
                    setCheckStatus(value);
                  }}
                >
                  <SelectTrigger className="w-[140px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    <SelectItem value="all">All decisions</SelectItem>
                    <SelectItem value="allowed">Allowed</SelectItem>
                    <SelectItem value="flagged">Review</SelectItem>
                    <SelectItem value="blocked">Blocked</SelectItem>
                  </SelectContent>
                </Select>
                <Select
                  value={checkType}
                  onValueChange={(value) => {
                    setCheckPage(0);
                    setCheckType(value);
                  }}
                >
                  <SelectTrigger className="w-[150px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    <SelectItem value="all">All types</SelectItem>
                    <SelectItem value="registration">Registration</SelectItem>
                    <SelectItem value="payment">Funding</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  size="sm"
                  onClick={() => {
                    setCheckPage(0);
                    setCheckSearch(checkSearchInput.trim());
                  }}
                >
                  Apply
                </Button>
              </div>
              <DataGrid
                table={checkTable}
                recordCount={checksTotal}
                isLoading={checksLoading}
                tableLayout={{ dense: true, headerBackground: true, rowBorder: true }}
              >
                <DataGridScrollArea>
                  <DataGridTable />
                </DataGridScrollArea>
              </DataGrid>
              {checksTotal > checkLimit ? (
                <div className="flex justify-between">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={checkPage === 0}
                    onClick={() => setCheckPage((page) => Math.max(0, page - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={(checkPage + 1) * checkLimit >= checksTotal}
                    onClick={() => setCheckPage((page) => page + 1)}
                  >
                    Next
                  </Button>
                </div>
              ) : null}
            </div>
          </SecurityWorkspaceFrame>
        </TabsContent>

        <TabsContent value="decisions">
          <SecurityWorkspaceFrame
            title="IP decisions"
            description="Trusted IPs bypass fraudGate and screening. Blocked IPs are rejected at the gate. FraudLabsPro cannot overwrite trust."
            actions={
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => void loadDecisions()}>
                  <RefreshCw className={cn("mr-2 h-4 w-4", decisionsLoading && "animate-spin")} />
                  Refresh
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    setEditingDecision(null);
                    setDecisionForm({ ipAddress: "", decision: "blocked", reason: "", expiresAt: "" });
                    setDecisionDialogOpen(true);
                  }}
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Add decision
                </Button>
              </div>
            }
          >
            <div className="space-y-3 p-3">
              <div className="flex flex-wrap gap-2">
                <Input
                  className="max-w-xs"
                  placeholder="Search IP or reason"
                  value={decisionSearchInput}
                  onChange={(event) => setDecisionSearchInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      setDecisionPage(0);
                      setDecisionSearch(decisionSearchInput.trim());
                    }
                  }}
                />
                <Select
                  value={decisionFilter}
                  onValueChange={(value) => {
                    setDecisionPage(0);
                    setDecisionFilter(value);
                  }}
                >
                  <SelectTrigger className="w-[140px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    <SelectItem value="all">All decisions</SelectItem>
                    <SelectItem value="trusted">Trusted</SelectItem>
                    <SelectItem value="blocked">Blocked</SelectItem>
                  </SelectContent>
                </Select>
                <Select
                  value={originFilter}
                  onValueChange={(value) => {
                    setDecisionPage(0);
                    setOriginFilter(value);
                  }}
                >
                  <SelectTrigger className="w-[160px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    <SelectItem value="all">All origins</SelectItem>
                    <SelectItem value="fraudlabspro">FraudLabsPro</SelectItem>
                    <SelectItem value="manual">Admin</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  size="sm"
                  onClick={() => {
                    setDecisionPage(0);
                    setDecisionSearch(decisionSearchInput.trim());
                  }}
                >
                  Apply
                </Button>
              </div>
              <DataGrid
                table={decisionTable}
                recordCount={decisionsTotal}
                isLoading={decisionsLoading}
                tableLayout={{ dense: true, headerBackground: true, rowBorder: true }}
              >
                <DataGridScrollArea>
                  <DataGridTable />
                </DataGridScrollArea>
              </DataGrid>
              {decisionsTotal > decisionLimit ? (
                <div className="flex justify-between">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={decisionPage === 0}
                    onClick={() => setDecisionPage((page) => Math.max(0, page - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={(decisionPage + 1) * decisionLimit >= decisionsTotal}
                    onClick={() => setDecisionPage((page) => page + 1)}
                  >
                    Next
                  </Button>
                </div>
              ) : null}
            </div>
          </SecurityWorkspaceFrame>
        </TabsContent>

        <TabsContent value="config">
          <SecurityWorkspaceFrame
            title="FraudLabsPro configuration"
            description="Score threshold, VPN/proxy/Tor/disposable policy, and flagged-payment action."
          >
            {configLoading || !config ? (
              <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading configuration…
              </div>
            ) : (
              <div className="space-y-4 p-4">
                <label className="flex items-center justify-between gap-3 border border-border p-3">
                  <span>Enabled</span>
                  <Switch
                    checked={config.enabled}
                    onCheckedChange={(checked) => setConfig({ ...config, enabled: checked })}
                  />
                </label>
                <div className="space-y-1">
                  <Label htmlFor="reject-score">Reject score</Label>
                  <Input
                    id="reject-score"
                    type="number"
                    min={0}
                    max={100}
                    value={config.rejectScore}
                    onChange={(event) => setConfig({ ...config, rejectScore: Number(event.target.value) })}
                  />
                </div>
                {[
                  ["rejectVpn", "Reject VPN"] as const,
                  ["rejectProxy", "Reject proxy"] as const,
                  ["rejectTor", "Reject Tor"] as const,
                  ["rejectDisposableEmail", "Reject disposable email"] as const,
                ].map(([key, label]) => (
                  <label key={key} className="flex items-center justify-between gap-3 border border-border p-3">
                    <span>{label}</span>
                    <Switch
                      checked={config[key]}
                      onCheckedChange={(checked) => setConfig({ ...config, [key]: checked })}
                    />
                  </label>
                ))}
                <div className="space-y-1">
                  <Label>Flagged payment action</Label>
                  <Select
                    value={config.flaggedPaymentAction}
                    onValueChange={(value) =>
                      setConfig({ ...config, flaggedPaymentAction: value as "deny" | "suspend" })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      <SelectItem value="deny">Deny this payment only</SelectItem>
                      <SelectItem value="suspend">Deny and suspend the account</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <Button disabled={savingConfig} onClick={() => void saveConfig()}>
                  {savingConfig ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Save configuration
                </Button>
              </div>
            )}
          </SecurityWorkspaceFrame>
        </TabsContent>
      </Tabs>

      <Dialog open={Boolean(selectedCheck)} onOpenChange={(open) => !open && setSelectedCheck(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Fraud check</DialogTitle>
            <DialogDescription>
              {selectedCheck?.check_type === "payment" ? "Wallet funding" : "Registration"} screen
            </DialogDescription>
          </DialogHeader>
          {selectedCheck ? (
            <ScrollArea className="max-h-[60vh]">
              <div className="space-y-3 pr-3 text-sm">
                <div className="grid grid-cols-2 gap-2">
                  <div>Decision {actionBadge(selectedCheck.action_taken)}</div>
                  <div>Initial {actionBadge(selectedCheck.initial_action)}</div>
                  <div className="font-mono text-xs">IP {selectedCheck.ip_address || "—"}</div>
                  <div>Score {selectedCheck.score ?? "—"}</div>
                  <div className="col-span-2">{selectedCheck.decision_reason || "No automatic reason"}</div>
                  <div className="col-span-2 font-mono text-xs">
                    FLP id {selectedCheck.fraudlabspro_id || "—"}
                  </div>
                  {selectedCheck.ip_decision ? (
                    <div className="col-span-2">
                      Current IP decision: {selectedCheck.ip_decision.decision} ({originLabel(selectedCheck.ip_decision.origin)})
                    </div>
                  ) : null}
                </div>
                <div className="space-y-2 border-t border-border pt-3">
                  <Label>Review action</Label>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant={reviewAction === "allow" ? "default" : "outline"}
                      onClick={() => setReviewAction("allow")}
                    >
                      <ShieldCheck className="mr-1 h-3 w-3" />
                      Allow
                    </Button>
                    <Button
                      size="sm"
                      variant={reviewAction === "block" ? "default" : "outline"}
                      onClick={() => setReviewAction("block")}
                    >
                      <ShieldX className="mr-1 h-3 w-3" />
                      Block
                    </Button>
                    <Button
                      size="sm"
                      variant={reviewAction === "trust" ? "default" : "outline"}
                      onClick={() => setReviewAction("trust")}
                    >
                      <ShieldAlert className="mr-1 h-3 w-3" />
                      Trust IP
                    </Button>
                  </div>
                  <Textarea
                    placeholder="Review reason"
                    value={reviewReason}
                    onChange={(event) => setReviewReason(event.target.value)}
                  />
                </div>
              </div>
            </ScrollArea>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelectedCheck(null)}>
              Close
            </Button>
            <Button disabled={!reviewAction || reviewing} onClick={() => void submitReview()}>
              {reviewing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Save review
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={decisionDialogOpen} onOpenChange={setDecisionDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editingDecision ? "Edit IP decision" : "Add IP decision"}</DialogTitle>
            <DialogDescription>
              Trusted bypasses screening and the gate. Blocked rejects at the gate.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="decision-ip">IP address</Label>
              <Input
                id="decision-ip"
                className="font-mono"
                value={decisionForm.ipAddress}
                disabled={Boolean(editingDecision)}
                onChange={(event) => setDecisionForm((form) => ({ ...form, ipAddress: event.target.value }))}
              />
            </div>
            <div className="space-y-1">
              <Label>Decision</Label>
              <Select
                value={decisionForm.decision}
                onValueChange={(value) =>
                  setDecisionForm((form) => ({ ...form, decision: value as "trusted" | "blocked" }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  <SelectItem value="blocked">Blocked</SelectItem>
                  <SelectItem value="trusted">Trusted</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="decision-reason">Reason</Label>
              <Input
                id="decision-reason"
                value={decisionForm.reason}
                onChange={(event) => setDecisionForm((form) => ({ ...form, reason: event.target.value }))}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="decision-expiry">Expiry (optional)</Label>
              <Input
                id="decision-expiry"
                type="datetime-local"
                value={decisionForm.expiresAt}
                onChange={(event) => setDecisionForm((form) => ({ ...form, expiresAt: event.target.value }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDecisionDialogOpen(false)}>
              Cancel
            </Button>
            <Button disabled={savingDecision} onClick={() => void submitDecision()}>
              {savingDecision ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
