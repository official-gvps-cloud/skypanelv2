import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Check,
  ClipboardList,
  Eye,
  Loader2,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";
import { AdminPage } from "@/components/admin/AdminPage";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { Textarea } from "@/components/ui/textarea";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import Pagination from "@/components/ui/Pagination";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";

const EMPTY_REQUESTS: ServiceRequestRow[] = [];

const KINDS = ["transfer", "cancellation", "upgrade", "downgrade"] as const;
const STATUSES = ["pending", "approved", "rejected", "completed"] as const;
const SERVICE_TYPES = ["vps", "hosting", "platform"] as const;

type ServiceKind = (typeof KINDS)[number];
type ServiceStatus = (typeof STATUSES)[number];
type ServiceType = (typeof SERVICE_TYPES)[number];

interface ServiceRequestRow {
  id: string;
  organization_id: string;
  organization_name?: string | null;
  service_type: ServiceType;
  service_id: string;
  service_label?: string | null;
  kind: ServiceKind;
  status: ServiceStatus;
  payload: Record<string, unknown>;
  requested_by: string | null;
  requested_by_email?: string | null;
  requested_by_name?: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
  updated_at: string;
}

interface Summary {
  pending: number;
  approved: number;
  rejected: number;
  completed: number;
  all: number;
}

const EMPTY_SUMMARY: Summary = {
  pending: 0,
  approved: 0,
  rejected: 0,
  completed: 0,
  all: 0,
};

const PAGE_SIZE = 25;

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
}

function kindLabel(kind: string): string {
  return kind.charAt(0).toUpperCase() + kind.slice(1);
}

function statusBadgeVariant(
  status: ServiceStatus,
): "warning" | "info" | "destructive" | "success" {
  if (status === "pending") return "warning";
  if (status === "approved") return "info";
  if (status === "rejected") return "destructive";
  return "success";
}

const EMPTY_CREATE = {
  organization_id: "",
  organization_name: "",
  service_type: "vps" as ServiceType,
  service_id: "",
  kind: "cancellation" as ServiceKind,
  note: "",
};

function serviceHref(type: ServiceType, id: string): string {
  if (type === "vps") return `/vps/${id}`;
  if (type === "hosting") return `/hosting/${id}`;
  return `/app-platform/${id}`;
}

export function AdminServiceRequestsSection() {
  const [kindFilter, setKindFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<ServiceRequestRow[]>(EMPTY_REQUESTS);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<Summary>(EMPTY_SUMMARY);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<ServiceRequestRow | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_CREATE);
  const [creating, setCreating] = useState(false);
  const [orgQuery, setOrgQuery] = useState("");
  const [orgResults, setOrgResults] = useState<Array<{ id: string; name: string }>>([]);
  const [serviceOptions, setServiceOptions] = useState<Array<{ id: string; label: string }>>([]);
  const [detail, setDetail] = useState<ServiceRequestRow | null>(null);

  const requests = useMemo(() => rows, [rows]);

  const load = useCallback(
    async (opts?: { quiet?: boolean }) => {
      if (!opts?.quiet) setLoading(true);
      try {
        const params = new URLSearchParams();
        if (kindFilter !== "all") params.set("kind", kindFilter);
        if (statusFilter !== "all") params.set("status", statusFilter);
        params.set("limit", String(PAGE_SIZE));
        params.set("offset", String((page - 1) * PAGE_SIZE));
        const data = await apiClient.get<{
          requests?: ServiceRequestRow[];
          total?: number;
          summary?: Summary;
        }>(`/admin/service-requests?${params.toString()}`);
        setRows(Array.isArray(data.requests) ? data.requests : EMPTY_REQUESTS);
        setTotal(Number(data.total ?? 0));
        setSummary(data.summary ?? EMPTY_SUMMARY);
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : "Unknown error";
        toast.errorDescribed("Failed to load service requests", message);
        setRows(EMPTY_REQUESTS);
      } finally {
        if (!opts?.quiet) setLoading(false);
      }
    },
    [kindFilter, statusFilter, page],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [kindFilter, statusFilter]);

  useEffect(() => {
    if (!orgQuery.trim()) {
      setOrgResults([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void apiClient
        .get<{ organizations?: Array<{ id: string; name: string }> }>(
          `/admin/organizations?search=${encodeURIComponent(orgQuery.trim())}`,
        )
        .then((data) => setOrgResults(Array.isArray(data.organizations) ? data.organizations : []))
        .catch(() => setOrgResults([]));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [orgQuery]);

  useEffect(() => {
    if (!createForm.organization_id) {
      setServiceOptions([]);
      return;
    }
    void apiClient
      .get<{ services?: Array<{ id: string; label: string }> }>(
        `/admin/service-requests/services?organization_id=${createForm.organization_id}&service_type=${createForm.service_type}`,
      )
      .then((data) => setServiceOptions(Array.isArray(data.services) ? data.services : []))
      .catch(() => setServiceOptions([]));
  }, [createForm.organization_id, createForm.service_type]);

  const hasPending = summary.pending > 0;
  useEffect(() => {
    if (!hasPending) return;
    const timer = window.setInterval(() => {
      void load({ quiet: true });
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [hasPending, load]);

  const runTransition = async (
    id: string,
    action: "approve" | "reject" | "complete",
    reviewNote?: string,
  ) => {
    setBusyId(id);
    try {
      await apiClient.post(`/admin/service-requests/${id}/${action}`, {
        review_note: reviewNote || undefined,
      });
      toast.success(
        action === "approve"
          ? "Request approved and executed where possible"
          : action === "reject"
            ? "Request rejected"
            : "Request marked completed",
      );
      setRejectTarget(null);
      setRejectNote("");
      await load({ quiet: true });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Unknown error";
      toast.errorDescribed(`Failed to ${action} request`, message);
    } finally {
      setBusyId(null);
    }
  };

  const submitCreate = async () => {
    if (!createForm.organization_id.trim() || !createForm.service_id.trim()) {
      toast.error("Organization and service IDs are required");
      return;
    }
    setCreating(true);
    try {
      await apiClient.post("/admin/service-requests", {
        organization_id: createForm.organization_id.trim(),
        service_type: createForm.service_type,
        service_id: createForm.service_id.trim(),
        kind: createForm.kind,
        payload: createForm.note.trim() ? { note: createForm.note.trim(), source: "admin" } : { source: "admin" },
      });
      toast.success("Service request queued");
      setCreateOpen(false);
      setCreateForm(EMPTY_CREATE);
      await load({ quiet: true });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Unknown error";
      toast.errorDescribed("Failed to create request", message);
    } finally {
      setCreating(false);
    }
  };

  return (
    <AdminPage
      description="Staff queue for transfer, cancellation, and plan-change requests. Approving a cancellation or VPS plan change runs the existing product action. Transfer stays staff-mediated."
      decoration={
        <div className="absolute right-0 top-0 h-full w-1/3 opacity-5">
          <ClipboardList className="absolute right-10 top-10 h-32 w-32 rotate-12" />
        </div>
      }
      toolbar={
        <>
          <Select value={kindFilter} onValueChange={setKindFilter}>
            <SelectTrigger className="w-[180px]" aria-label="Filter by kind">
              <SelectValue placeholder="Kind" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All kinds</SelectItem>
              {KINDS.map((kind) => (
                <SelectItem key={kind} value={kind}>
                  {kindLabel(kind)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-[180px]" aria-label="Filter by status">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {STATUSES.map((status) => (
                <SelectItem key={status} value={status}>
                  {kindLabel(status)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            {loading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />}
            Refresh
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" />
            New request
          </Button>
        </>
      }
    >
      <div className="mb-4 flex flex-wrap gap-2">
        <Badge variant="warning">{summary.pending} pending</Badge>
        <Badge variant="info">{summary.approved} approved</Badge>
        <Badge variant="destructive">{summary.rejected} rejected</Badge>
        <Badge variant="success">{summary.completed} completed</Badge>
      </div>

      <Card className="border-l-2 border-l-primary/40">
        <CardHeader>
          <CardTitle>Service requests</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading && requests.length === 0 ? (
            <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading queue…
            </div>
          ) : requests.length === 0 ? (
            <Empty className="border border-dashed">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ClipboardList />
                </EmptyMedia>
                <EmptyTitle>No service requests</EmptyTitle>
                <EmptyDescription>
                  Customer cancellation and plan-change requests land here. Staff can also file a request for any VPS, hosting plan, or App Platform server.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Created</TableHead>
                  <TableHead>Organization</TableHead>
                  <TableHead>Service</TableHead>
                  <TableHead>Kind</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Requested by</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {requests.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {formatDateTime(row.created_at)}
                    </TableCell>
                    <TableCell className="max-w-[160px] truncate">
                      {row.organization_name || row.organization_id}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <Link
                          to={serviceHref(row.service_type, row.service_id)}
                          className="font-medium underline-offset-2 hover:underline"
                        >
                          {row.service_label || row.service_id}
                        </Link>
                        <span className="text-xs uppercase tracking-wide text-muted-foreground">
                          {row.service_type}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{kindLabel(row.kind)}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={statusBadgeVariant(row.status)}>
                        {kindLabel(row.status)}
                      </Badge>
                    </TableCell>
                    <TableCell className="max-w-[180px] truncate text-muted-foreground">
                      {row.requested_by_email || row.requested_by_name || "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setDetail(row)}
                        >
                          <Eye className="mr-1 h-3.5 w-3.5" />
                          View
                        </Button>
                        {row.status === "pending" && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyId === row.id}
                              onClick={() => void runTransition(row.id, "approve")}
                            >
                              {busyId === row.id ? (
                                <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Check className="mr-1 h-3.5 w-3.5" />
                              )}
                              Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              disabled={busyId === row.id}
                              onClick={() => {
                                setRejectNote("");
                                setRejectTarget(row);
                              }}
                            >
                              <X className="mr-1 h-3.5 w-3.5" />
                              Reject
                            </Button>
                          </>
                        )}
                        {row.status === "approved" && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyId === row.id}
                            onClick={() => void runTransition(row.id, "complete")}
                          >
                            Mark completed
                          </Button>
                        )}
                        {row.status !== "pending" && row.status !== "approved" && (
                          <span className="text-xs text-muted-foreground">
                            {row.review_note || "—"}
                          </span>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          <Pagination
            currentPage={page}
            totalItems={total}
            itemsPerPage={PAGE_SIZE}
            onPageChange={setPage}
            showItemsPerPage={false}
          />
        </CardContent>
      </Card>

      <AlertDialog
        open={!!rejectTarget}
        onOpenChange={(open) => {
          if (!open) setRejectTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reject this request?</AlertDialogTitle>
            <AlertDialogDescription>
              The customer request stays on the record as rejected. This does not change the underlying service.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2">
            <Label htmlFor="reject-note">Note (optional)</Label>
            <Textarea
              id="reject-note"
              value={rejectNote}
              onChange={(event) => setRejectNote(event.target.value)}
              placeholder="Reason shown on the queue row"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep pending</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (rejectTarget) void runTransition(rejectTarget.id, "reject", rejectNote);
              }}
            >
              Reject
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>File a service request</DialogTitle>
            <DialogDescription>
              Creates a pending queue row. Approving a cancellation or VPS plan change runs the product action.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="sr-org">Organization</Label>
              <Input
                id="sr-org"
                value={orgQuery || createForm.organization_name}
                onChange={(event) => {
                  setOrgQuery(event.target.value);
                  setCreateForm((prev) => ({
                    ...prev,
                    organization_id: "",
                    organization_name: "",
                    service_id: "",
                  }));
                }}
                placeholder="Search organizations"
              />
              {orgResults.length > 0 ? (
                <div className="max-h-40 overflow-auto rounded-md border border-border">
                  {orgResults.map((org) => (
                    <button
                      key={org.id}
                      type="button"
                      className="block w-full px-3 py-2 text-left text-sm hover:bg-muted"
                      onClick={() => {
                        setCreateForm((prev) => ({
                          ...prev,
                          organization_id: org.id,
                          organization_name: org.name,
                          service_id: "",
                        }));
                        setOrgQuery("");
                        setOrgResults([]);
                      }}
                    >
                      {org.name}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Service type</Label>
                <Select
                  value={createForm.service_type}
                  onValueChange={(value) =>
                    setCreateForm((prev) => ({ ...prev, service_type: value as ServiceType }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SERVICE_TYPES.map((type) => (
                      <SelectItem key={type} value={type}>
                        {type}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Kind</Label>
                <Select
                  value={createForm.kind}
                  onValueChange={(value) =>
                    setCreateForm((prev) => ({ ...prev, kind: value as ServiceKind }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {KINDS.map((kind) => (
                      <SelectItem key={kind} value={kind}>
                        {kindLabel(kind)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Service</Label>
              <Select
                value={createForm.service_id || undefined}
                onValueChange={(value) =>
                  setCreateForm((prev) => ({ ...prev, service_id: value }))
                }
                disabled={!createForm.organization_id}
              >
                <SelectTrigger>
                  <SelectValue placeholder={createForm.organization_id ? "Select a service" : "Pick an organization first"} />
                </SelectTrigger>
                <SelectContent position="popper">
                  {serviceOptions.map((service) => (
                    <SelectItem key={service.id} value={service.id}>
                      {service.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sr-note">Note</Label>
              <Textarea
                id="sr-note"
                value={createForm.note}
                onChange={(event) =>
                  setCreateForm((prev) => ({ ...prev, note: event.target.value }))
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={creating}>
              Cancel
            </Button>
            <Button onClick={() => void submitCreate()} disabled={creating}>
              {creating ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              Queue request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(detail)} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {detail ? `${kindLabel(detail.kind)} · ${detail.service_label || detail.service_id}` : "Request"}
            </DialogTitle>
            <DialogDescription>
              {detail ? `${detail.organization_name || detail.organization_id} · ${kindLabel(detail.status)}` : ""}
            </DialogDescription>
          </DialogHeader>
          {detail ? (
            <div className="space-y-3">
              <div>
                <p className="mb-1 text-xs font-medium text-muted-foreground">Review note</p>
                <p className="text-sm">{detail.review_note || "—"}</p>
              </div>
              <div>
                <p className="mb-1 text-xs font-medium text-muted-foreground">Payload</p>
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-muted/40 p-3 text-xs">
                  {JSON.stringify(detail.payload ?? {}, null, 2)}
                </pre>
              </div>
              <Button variant="outline" asChild>
                <Link to={serviceHref(detail.service_type, detail.service_id)}>Open service</Link>
              </Button>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </AdminPage>
  );
}

export default AdminServiceRequestsSection;
