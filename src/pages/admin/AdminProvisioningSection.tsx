import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Eye, ListChecks, RefreshCw, RotateCcw, X } from "lucide-react";

import { AdminPage } from "@/components/admin/AdminPage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import Pagination from "@/components/ui/Pagination";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";

type ProvisioningJobStatus = "pending" | "running" | "succeeded" | "failed";

interface ProvisioningJob {
  id: string;
  organization_id: string;
  provider: string;
  action: string;
  target_type: string;
  target_id: string | null;
  payload: Record<string, unknown> | null;
  status: ProvisioningJobStatus;
  attempts: number;
  max_attempts: number;
  last_error: string | null;
  run_at: string;
  created_at: string;
  updated_at: string;
}

interface JobsResponse {
  jobs: ProvisioningJob[];
  total: number;
  summary: Record<ProvisioningJobStatus, number>;
}

const EMPTY_SUMMARY: Record<ProvisioningJobStatus, number> = {
  pending: 0,
  running: 0,
  succeeded: 0,
  failed: 0,
};

const EMPTY_JOBS: ProvisioningJob[] = [];
const STATUS_FILTERS = ["all", "pending", "running", "failed", "succeeded"] as const;
const PROVIDER_FILTERS = ["all", "linode", "enhance"] as const;
const PAGE_SIZE = 25;

const formatDateTime = (value: string | null | undefined) => {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString();
};

const statusBadgeClass = (status: ProvisioningJobStatus) => {
  switch (status) {
    case "succeeded":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400";
    case "failed":
      return "border-destructive/30 bg-destructive/10 text-destructive";
    case "running":
      return "border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400";
    default:
      return "border-muted-foreground/20 bg-muted text-muted-foreground";
  }
};

const providerLabel = (provider: string) =>
  provider === "linode" ? "Linode" : provider === "enhance" ? "Enhance" : provider;

const isDismissed = (job: ProvisioningJob) =>
  String(job.last_error || "").includes("[dismissed]");

const targetHref = (job: ProvisioningJob): string | null => {
  if (!job.target_id) return null;
  if (job.target_type === "vps_instance") return `/vps/${job.target_id}`;
  if (job.target_type === "hosting_subscription") return `/hosting/${job.target_id}`;
  if (job.target_type === "platform_server") return `/app-platform/${job.target_id}`;
  return null;
};

const targetLabel = (job: ProvisioningJob) => {
  const payload = job.payload ?? {};
  const friendly =
    (typeof payload.label === "string" && payload.label) ||
    (typeof payload.domain === "string" && payload.domain) ||
    null;
  const typeLabel =
    job.target_type === "vps_instance"
      ? "VPS"
      : job.target_type === "hosting_subscription"
        ? "Hosting"
        : job.target_type;
  if (friendly) return `${typeLabel} · ${friendly}`;
  if (job.target_id) return `${typeLabel} · ${job.target_id.slice(0, 8)}…`;
  return typeLabel;
};

/** `/admin/operations/provisioning` — durable provider job queue with retry. */
export function AdminProvisioningSection() {
  const [jobs, setJobs] = useState<ProvisioningJob[]>(EMPTY_JOBS);
  const [summary, setSummary] = useState(EMPTY_SUMMARY);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [providerFilter, setProviderFilter] = useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [retryingAll, setRetryingAll] = useState(false);
  const [detail, setDetail] = useState<ProvisioningJob | null>(null);

  const rows = useMemo(() => jobs, [jobs]);

  const loadJobs = useCallback(
    async (options?: { background?: boolean }) => {
      if (!options?.background) setLoading(true);
      try {
        const params = new URLSearchParams();
        if (statusFilter !== "all") params.set("status", statusFilter);
        if (providerFilter !== "all") params.set("provider", providerFilter);
        params.set("limit", String(PAGE_SIZE));
        params.set("offset", String((page - 1) * PAGE_SIZE));
        const suffix = params.toString() ? `?${params.toString()}` : "";
        const data = await apiClient.get<JobsResponse>(
          `/admin/provisioning/jobs${suffix}`,
        );
        setJobs(Array.isArray(data?.jobs) ? data.jobs : EMPTY_JOBS);
        setSummary(data?.summary ?? EMPTY_SUMMARY);
        setTotal(typeof data?.total === "number" ? data.total : 0);
      } catch (err) {
        if (!options?.background) {
          toast.errorDescribed(
            "Failed to load provisioning jobs",
            err instanceof Error ? err.message : "Unknown error",
          );
        }
      } finally {
        if (!options?.background) setLoading(false);
      }
    },
    [statusFilter, providerFilter, page],
  );

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, providerFilter]);

  useEffect(() => {
    const hasActive = summary.pending > 0 || summary.running > 0;
    const interval = window.setInterval(
      () => void loadJobs({ background: true }),
      hasActive ? 5000 : 30000,
    );
    return () => window.clearInterval(interval);
  }, [loadJobs, summary.pending, summary.running]);

  const handleRetry = async (job: ProvisioningJob) => {
    setRetryingId(job.id);
    try {
      const result = await apiClient.post<{
        job: ProvisioningJob;
        processError: string | null;
      }>(`/admin/provisioning/jobs/${job.id}/retry`, {});
      if (result?.processError) {
        toast.errorDescribed("Retry failed", result.processError);
      } else if (result?.job?.status === "succeeded") {
        toast.short(`Job ${job.provider} ${job.action} succeeded`);
      } else {
        toast.short(`Job re-queued (${result?.job?.status ?? "pending"})`);
      }
      await loadJobs({ background: true });
    } catch (err) {
      toast.errorDescribed(
        "Failed to retry job",
        err instanceof Error ? err.message : "Unknown error",
      );
    } finally {
      setRetryingId(null);
    }
  };

  const handleRetryAllFailed = async () => {
    setRetryingAll(true);
    try {
      const result = await apiClient.post<{ count: number }>(
        "/admin/provisioning/jobs/retry-all-failed",
        {},
      );
      const count = result?.count ?? 0;
      if (count > 0) {
        toast.short(`Re-queued ${count} failed job${count === 1 ? "" : "s"}`);
      } else {
        toast.short("No failed jobs to retry");
      }
      await loadJobs({ background: true });
    } catch (err) {
      toast.errorDescribed(
        "Failed to retry failed jobs",
        err instanceof Error ? err.message : "Unknown error",
      );
    } finally {
      setRetryingAll(false);
    }
  };

  const handleCancel = async (job: ProvisioningJob) => {
    setRetryingId(job.id);
    try {
      await apiClient.post(`/admin/provisioning/jobs/${job.id}/cancel`, {});
      toast.short("Pending job canceled");
      await loadJobs({ background: true });
    } catch (err) {
      toast.errorDescribed(
        "Failed to cancel job",
        err instanceof Error ? err.message : "Unknown error",
      );
    } finally {
      setRetryingId(null);
    }
  };

  const handleDismiss = async (job: ProvisioningJob) => {
    setRetryingId(job.id);
    try {
      await apiClient.post(`/admin/provisioning/jobs/${job.id}/dismiss`, {});
      toast.short("Failed job dismissed");
      await loadJobs({ background: true });
    } catch (err) {
      toast.errorDescribed(
        "Failed to dismiss job",
        err instanceof Error ? err.message : "Unknown error",
      );
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <AdminPage
      description="Every Linode and Enhance lifecycle operation is recorded here with attempt counts and backoff. Failed jobs can be retried, canceled while pending, or dismissed."
      toolbar={
        <>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-40">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent position="popper">
              {STATUS_FILTERS.map((status) => (
                <SelectItem key={status} value={status}>
                  {status === "all" ? "All statuses" : status}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={providerFilter} onValueChange={setProviderFilter}>
            <SelectTrigger className="w-36">
              <SelectValue placeholder="Provider" />
            </SelectTrigger>
            <SelectContent position="popper">
              {PROVIDER_FILTERS.map((provider) => (
                <SelectItem key={provider} value={provider}>
                  {provider === "all" ? "All providers" : providerLabel(provider)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadJobs()}
            disabled={loading}
          >
            <RefreshCw className={loading ? "mr-2 h-4 w-4 animate-spin" : "mr-2 h-4 w-4"} />
            Refresh
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleRetryAllFailed()}
            disabled={retryingAll || summary.failed === 0}
          >
            <RotateCcw className={retryingAll ? "mr-2 h-4 w-4 animate-spin" : "mr-2 h-4 w-4"} />
            Retry all failed{summary.failed > 0 ? ` (${summary.failed})` : ""}
          </Button>
        </>
      }
    >
      <Card className="border-l-2 border-l-primary/40">
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Provider</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Target</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Attempts</TableHead>
                <TableHead className="w-[30%]">Last error</TableHead>
                <TableHead>Created</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                    Loading provisioning jobs…
                  </TableCell>
                </TableRow>
              ) : rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                    <div className="flex flex-col items-center gap-2">
                      <ListChecks className="h-6 w-6" />
                      <span>No provisioning jobs match these filters.</span>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((job) => {
                  const href = targetHref(job);
                  return (
                    <TableRow key={job.id}>
                      <TableCell className="font-medium">{providerLabel(job.provider)}</TableCell>
                      <TableCell>
                        <code className="text-xs">{job.action}</code>
                      </TableCell>
                      <TableCell className="max-w-56 truncate" title={job.target_id ?? undefined}>
                        {href ? (
                          <Link to={href} className="underline-offset-2 hover:underline">
                            {targetLabel(job)}
                          </Link>
                        ) : (
                          targetLabel(job)
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className={statusBadgeClass(job.status)}>
                          {isDismissed(job) ? "dismissed" : job.status}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {job.attempts}/{job.max_attempts}
                      </TableCell>
                      <TableCell
                        className="max-w-md truncate text-xs text-muted-foreground"
                        title={job.last_error ?? undefined}
                      >
                        {job.last_error ?? "—"}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDateTime(job.created_at)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-2">
                          <Button variant="outline" size="sm" onClick={() => setDetail(job)}>
                            <Eye className="mr-2 h-3.5 w-3.5" />
                            View
                          </Button>
                          {job.status === "pending" ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => void handleCancel(job)}
                              disabled={retryingId === job.id}
                            >
                              <X className="mr-2 h-3.5 w-3.5" />
                              Cancel
                            </Button>
                          ) : null}
                          {job.status === "failed" && !isDismissed(job) ? (
                            <>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => void handleRetry(job)}
                                disabled={retryingId === job.id}
                              >
                                <RotateCcw
                                  className={
                                    retryingId === job.id
                                      ? "mr-2 h-3.5 w-3.5 animate-spin"
                                      : "mr-2 h-3.5 w-3.5"
                                  }
                                />
                                Retry
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => void handleDismiss(job)}
                                disabled={retryingId === job.id}
                              >
                                Dismiss
                              </Button>
                            </>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Pagination
        currentPage={page}
        totalItems={total}
        itemsPerPage={PAGE_SIZE}
        onPageChange={setPage}
        showItemsPerPage={false}
      />
      <p className="text-xs text-muted-foreground">
        Showing {rows.length} of {total} job{total === 1 ? "" : "s"}. Pending: {summary.pending} ·
        Running: {summary.running} · Failed: {summary.failed} · Succeeded: {summary.succeeded}
      </p>

      <Dialog open={Boolean(detail)} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {detail ? `${providerLabel(detail.provider)} ${detail.action}` : "Job"}
            </DialogTitle>
            <DialogDescription>
              {detail ? `${detail.status} · ${targetLabel(detail)}` : ""}
            </DialogDescription>
          </DialogHeader>
          {detail ? (
            <div className="space-y-3">
              <div>
                <p className="mb-1 text-xs font-medium text-muted-foreground">Last error</p>
                <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-muted/40 p-3 text-xs">
                  {detail.last_error || "—"}
                </pre>
              </div>
              <div>
                <p className="mb-1 text-xs font-medium text-muted-foreground">Payload</p>
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-muted/40 p-3 text-xs">
                  {JSON.stringify(detail.payload ?? {}, null, 2)}
                </pre>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </AdminPage>
  );
}

export default AdminProvisioningSection;
