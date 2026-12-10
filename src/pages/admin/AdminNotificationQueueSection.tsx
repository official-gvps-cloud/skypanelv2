import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Mail, RefreshCw, RotateCcw } from "lucide-react";

import { AdminPage } from "@/components/admin/AdminPage";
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
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

type QueueStatus = "pending" | "sending" | "sent" | "failed";

interface NotificationQueueItem {
  id: string;
  to_email: string;
  subject: string;
  template: string;
  status: QueueStatus;
  attempts: number;
  max_attempts: number;
  last_error: string | null;
  sent_at: string | null;
  created_at: string;
}

interface QueueResponse {
  notifications: NotificationQueueItem[];
  total: number;
  limit: number;
  offset: number;
}

const EMPTY_NOTIFICATIONS: NotificationQueueItem[] = [];
const notificationQueueKeys = {
  all: ["admin", "notification-queue"] as const,
  list: (status: string, offset: number) =>
    [...notificationQueueKeys.all, status, offset] as const,
};

const formatDate = (value: string | null) =>
  value ? new Date(value).toLocaleString() : "—";

const statusClasses: Record<QueueStatus, string> = {
  pending: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  sending: "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  sent: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  failed: "border-destructive/30 bg-destructive/10 text-destructive",
};

export function AdminNotificationQueueSection() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<QueueStatus | "all">("all");
  const [offset, setOffset] = useState(0);
  const limit = 50;

  const queueQuery = useQuery({
    queryKey: notificationQueueKeys.list(status, offset),
    queryFn: () => {
      const params = new URLSearchParams({
        limit: String(limit),
        offset: String(offset),
      });
      if (status !== "all") params.set("status", status);
      return apiClient.get<QueueResponse>(
        `/admin/notification-queue?${params.toString()}`,
      );
    },
    refetchInterval: 15_000,
  });

  const notifications = useMemo(
    () => queueQuery.data?.notifications ?? EMPTY_NOTIFICATIONS,
    [queueQuery.data?.notifications],
  );

  const refreshQueue = async () => {
    await queryClient.invalidateQueries({
      queryKey: notificationQueueKeys.all,
    });
  };

  const retryMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient.post(`/admin/notification-queue/${id}/retry`, {}),
    onSuccess: async () => {
      toast.success("Notification queued for retry");
      await refreshQueue();
    },
    onError: (error: Error) =>
      toast.errorDescribed("Retry failed", error.message),
  });

  const retryAllMutation = useMutation({
    mutationFn: () =>
      apiClient.post<{ retried: number }>(
        "/admin/notification-queue/retry-all-failed",
        {},
      ),
    onSuccess: async ({ retried }) => {
      toast.success(
        retried === 1
          ? "1 notification queued for retry"
          : `${retried} notifications queued for retry`,
      );
      await refreshQueue();
    },
    onError: (error: Error) =>
      toast.errorDescribed("Retry all failed", error.message),
  });

  const total = queueQuery.data?.total ?? 0;
  const pageStart = total === 0 ? 0 : offset + 1;
  const pageEnd = Math.min(offset + limit, total);

  return (
    <AdminPage
      description="Track every outbound email from queueing through delivery, inspect failures, and retry safely."
      toolbar={
        <>
          <Select
            value={status}
            onValueChange={(value) => {
              setStatus(value as QueueStatus | "all");
              setOffset(0);
            }}
          >
            <SelectTrigger aria-label="Filter queue by status" className="w-44">
              <SelectValue placeholder="All statuses" />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="sending">Sending</SelectItem>
              <SelectItem value="sent">Sent</SelectItem>
              <SelectItem value="failed">Failed</SelectItem>
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void queueQuery.refetch()}
            disabled={queueQuery.isFetching}
          >
            <RefreshCw
              className={cn(
                "mr-2 size-4",
                queueQuery.isFetching && "animate-spin",
              )}
            />
            Refresh
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => retryAllMutation.mutate()}
            disabled={retryAllMutation.isPending}
          >
            {retryAllMutation.isPending ? (
              <Loader2 className="mr-2 size-4 animate-spin" />
            ) : (
              <RotateCcw className="mr-2 size-4" />
            )}
            Retry all failed
          </Button>
        </>
      }
    >
      <Card className="border-l-2 border-l-primary/40">
        <CardHeader className="border-b">
          <CardTitle>Outbound email queue</CardTitle>
          <CardDescription>
            {total > 0
              ? `Showing ${pageStart}–${pageEnd} of ${total} messages`
              : "No messages match this status."}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {queueQuery.isLoading ? (
            <div className="flex items-center justify-center py-16 text-sm text-muted-foreground">
              <Loader2 className="mr-2 size-4 animate-spin" />
              Loading notification queue…
            </div>
          ) : queueQuery.isError ? (
            <div className="flex flex-col items-center gap-3 py-16 text-center">
              <p className="text-sm text-destructive">
                {queueQuery.error instanceof Error
                  ? queueQuery.error.message
                  : "Failed to load notification queue"}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void queueQuery.refetch()}
              >
                Try again
              </Button>
            </div>
          ) : notifications.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-16 text-center">
              <Mail className="size-7 text-muted-foreground" />
              <p className="font-medium">No queued emails</p>
              <p className="text-sm text-muted-foreground">
                New outbound messages will appear here automatically.
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Recipient</TableHead>
                  <TableHead>Subject</TableHead>
                  <TableHead>Template</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Attempts</TableHead>
                  <TableHead>Last error</TableHead>
                  <TableHead>Sent</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {notifications.map((notification) => (
                  <TableRow key={notification.id}>
                    <TableCell className="max-w-56 truncate">
                      {notification.to_email}
                    </TableCell>
                    <TableCell
                      className="max-w-64 truncate font-medium"
                      title={notification.subject}
                    >
                      {notification.subject}
                    </TableCell>
                    <TableCell>
                      <code className="text-xs text-muted-foreground">
                        {notification.template}
                      </code>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={cn(
                          "capitalize",
                          statusClasses[notification.status],
                        )}
                      >
                        {notification.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {notification.attempts}/{notification.max_attempts}
                    </TableCell>
                    <TableCell
                      className="max-w-72 truncate text-muted-foreground"
                      title={notification.last_error ?? undefined}
                    >
                      {notification.last_error || "—"}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatDate(notification.sent_at)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={
                          notification.status !== "failed" ||
                          retryMutation.isPending
                        }
                        onClick={() => retryMutation.mutate(notification.id)}
                      >
                        <RotateCcw className="mr-2 size-3.5" />
                        Retry
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {total > limit ? (
        <div className="mt-4 flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={offset === 0}
            onClick={() => setOffset((current) => Math.max(0, current - limit))}
          >
            Previous
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={offset + limit >= total}
            onClick={() => setOffset((current) => current + limit)}
          >
            Next
          </Button>
        </div>
      ) : null}
    </AdminPage>
  );
}

export default AdminNotificationQueueSection;
