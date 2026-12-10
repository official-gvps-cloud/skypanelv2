/**
 * NotificationDropdown Component
 * Real-time notification dropdown with SSE support
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, Bell } from "lucide-react";
import { RiCheckLine } from "@remixicon/react";
import { toast } from "@/lib/toast";
import { Link, useNavigate } from "react-router-dom";


import { Button } from "@/components/ui/button";
import { IconStack } from "@/components/shared/icon-stack";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import {
  activityTileTint,
  resolveActivityIcon,
  type ActivityStatus,
} from "@/lib/activityVisuals";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { buildApiUrl, apiClient } from "@/lib/api";
import { platformKeys } from "@/hooks/usePlatform";

interface Notification {
  id: string;
  user_id: string;
  organization_id?: string | null;
  event_type: string;
  entity_type: string;
  entity_id?: string | null;
  message?: string | null;
  status: ActivityStatus;
  metadata?: Record<string, unknown>;
  created_at: string;
  is_read: boolean;
  read_at?: string | null;
}

const NOTIFICATION_LIST_CAP = 20;

const formatEntityType = (entityType: string) =>
  entityType
    .replace(/_/g, " ")
    .replace(/^./, (char) => char.toUpperCase());

const formatTimeAgo = (timestamp: string) => {
  const now = Date.now();
  const then = new Date(timestamp).getTime();
  const seconds = Math.floor((now - then) / 1000);

  if (seconds < 60) return "Just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
};

const NotificationDropdown: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const eventSourceRef = useRef<EventSource | null>(null);
  /** Imperative reconnect after max retries / visibility / sheet open. */
  const reconnectStreamRef = useRef<(() => void) | null>(null);

  const syncUnreadCount = (items: Notification[]) => {
    setUnreadCount(items.filter((n) => !n.is_read).length);
  };

  const markAsRead = useCallback(
    async (notificationId: string) => {
      if (!user) return;
      try {
        await apiClient.patch(`/notifications/${notificationId}/read`);

        setNotifications((prev) => {
          const next = prev.map((notification) =>
            notification.id === notificationId
              ? {
                  ...notification,
                  is_read: true,
                  read_at: new Date().toISOString(),
                }
              : notification,
          );
          syncUnreadCount(next);
          return next;
        });
      } catch (error) {
        console.error("Error marking notification as read:", error);
        toast.error("Failed to mark notification as read");
      }
    },
    [user],
  );

  const getNotificationTicketId = (
    notification: Notification,
  ): string | null => {
    if (notification.entity_type !== "support_ticket") {
      return null;
    }

    const metadataTicketId = notification.metadata?.ticket_id;
    if (
      typeof metadataTicketId === "string" &&
      metadataTicketId.trim().length > 0
    ) {
      return metadataTicketId;
    }

    if (
      typeof notification.entity_id === "string" &&
      notification.entity_id.trim().length > 0
    ) {
      return notification.entity_id;
    }

    return null;
  };

  const handleNotificationSelect = useCallback(
    async (notification: Notification) => {
      const ticketId = getNotificationTicketId(notification);
      if (!ticketId) {
        return;
      }

      if (!notification.is_read) {
        await markAsRead(notification.id);
      }

      setOpen(false);

      if (user?.role === "admin") {
        navigate(`/admin/support?ticketId=${encodeURIComponent(ticketId)}`);
        return;
      }

      navigate(`/support?ticketId=${encodeURIComponent(ticketId)}`);
    },
    [navigate, user?.role, markAsRead],
  );

  const markAllAsRead = async () => {
    if (!user || unreadCount === 0) return;
    try {
      await apiClient.patch("/notifications/read-all");

      setNotifications((prev) => {
        const next = prev.map((notification) => ({
          ...notification,
          is_read: true,
          read_at: new Date().toISOString(),
        }));
        syncUnreadCount(next);
        return next;
      });
      toast.short("All notifications marked as read");
    } catch (error) {
      console.error("Error marking all notifications as read:", error);
      toast.error("Failed to mark all notifications as read");
    }
  };

  const loadNotifications = useCallback(async () => {
    if (!user) return;
    try {
      setLoading(true);
      const payload = await apiClient.get<{ notifications: Notification[] }>(
        "/notifications/unread?limit=20",
      );
      const items: Notification[] = payload.notifications || [];
      setNotifications(items);
      // Prefer list-derived count when list is the full unread set; server
      // unread-count can still win via loadUnreadCount for totals > cap.
      syncUnreadCount(items);
    } catch (error) {
      console.error("Error fetching notifications:", error);
    } finally {
      setLoading(false);
    }
  }, [user]);

  const loadUnreadCount = useCallback(async () => {
    if (!user) return;
    try {
      const payload = await apiClient.get<{ count: number }>(
        "/notifications/unread-count",
      );
      setUnreadCount(payload.count || 0);
    } catch (error) {
      console.error("Error fetching unread count:", error);
    }
  }, [user]);

  // Seed list + accurate badge on mount (restore original live-load behavior)
  useEffect(() => {
    if (user) {
      void loadNotifications();
      void loadUnreadCount();
    }
  }, [user, loadNotifications, loadUnreadCount]);

  // Always refresh when sheet opens (not only when list is empty)
  useEffect(() => {
    if (open && user) {
      void loadNotifications();
      void loadUnreadCount();
      // Recover SSE if it died after max retries
      reconnectStreamRef.current?.();
    }
  }, [open, user, loadNotifications, loadUnreadCount]);

  useEffect(() => {
    let eventSource: EventSource | null = null;
    let retryCount = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let openSince: number | null = null;
    let exhausted = false;
    const maxRetries = 5;
    // Only reset the retry budget after the connection has stayed open long
    // enough to be considered healthy. A server that opens then immediately
    // closes (e.g. auth/DB failure during handshake) used to reset the budget
    // on every onopen, producing an unbounded reconnect storm.
    const minOpenMsForReset = 10_000;
    const baseRetryDelayMs = 1_000;
    const maxRetryDelayMs = 30_000;

    const clearReconnectTimer = () => {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const connectEventSource = () => {
      if (eventSource) {
        eventSource.close();
      }

      // EventSource cannot send custom headers; the skypanel_auth_token cookie is sent
      // automatically as an HttpOnly cookie for same-origin requests.
      const url = buildApiUrl("/notifications/stream");

      eventSource = new EventSource(url, { withCredentials: true });
      eventSourceRef.current = eventSource;
      openSince = null;
      exhausted = false;

      eventSource.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload?.type === "notification" && payload?.data) {
            const notification: Notification = payload.data;
            if (notification.is_read) {
              return; // Skip already-read activity such as suppressed audit logs
            }
            setNotifications((prev) => {
              if (prev.some((n) => n.id === notification.id)) {
                return prev;
              }
              return [notification, ...prev].slice(0, NOTIFICATION_LIST_CAP);
            });
            setUnreadCount((prev) => prev + 1);
            if (notification.event_type === "platform.server.ready") {
              const serverId = notification.entity_id;
              if (serverId) {
                void queryClient.invalidateQueries({ queryKey: platformKeys.server(serverId) });
                void queryClient.invalidateQueries({ queryKey: platformKeys.servers() });
              }
              toast.success(notification.message || "Agent is ready", {
                id: serverId ? `platform-server-ready-${serverId}` : undefined,
              });
            } else {
              toast.short(`${notification.event_type} ${notification.entity_type}`);
            }
          }
          // Ignore other event types like 'connected' or heartbeats
        } catch (error) {
          console.error("Error parsing notification message:", error);
        }
      };

      eventSource.onopen = () => {
        openSince = Date.now();
        // Reset retry count only after the connection proves stable (see
        // minOpenMsForReset above). We schedule the reset rather than doing it
        // synchronously so a quick-drop connection doesn't get a free pass.
        clearReconnectTimer();
        reconnectTimer = setTimeout(() => {
          retryCount = 0;
          exhausted = false;
          reconnectTimer = null;
        }, minOpenMsForReset);
      };

      eventSource.onerror = () => {
        eventSource?.close();

        // If the connection dropped before proving stable, don't reset the
        // budget — this is what bounds the reconnect loop.
        clearReconnectTimer();
        const stable =
          openSince !== null && Date.now() - openSince >= minOpenMsForReset;
        if (stable) {
          // A genuinely healthy connection just dropped — give it another budget.
          retryCount = 0;
          exhausted = false;
        }

        // Only show console warnings after the first retry attempt fails
        if (retryCount > 0) {
          console.warn(
            `Notification stream connection failed. Retry ${retryCount}/${maxRetries}`,
          );
        }

        if (retryCount < maxRetries) {
          retryCount++;
          // Exponential backoff capped at maxRetryDelayMs, so a failing server
          // doesn't get hit at a constant 1s cadence forever.
          const delay = Math.min(
            baseRetryDelayMs * 2 ** (retryCount - 1),
            maxRetryDelayMs,
          );
          reconnectTimer = setTimeout(connectEventSource, delay);
        } else {
          exhausted = true;
          console.warn(
            "Notification stream: Max retries reached. Will retry on focus or when notifications open.",
          );
        }
      };
    };

    /** Recover after budget exhausted (sheet open / tab visible). */
    const forceReconnect = () => {
      if (!user) return;
      // Only force when dead or exhausted — avoid storm while healthy
      const dead =
        exhausted ||
        !eventSourceRef.current ||
        eventSourceRef.current.readyState === EventSource.CLOSED;
      if (!dead) return;
      clearReconnectTimer();
      retryCount = 0;
      exhausted = false;
      connectEventSource();
    };

    reconnectStreamRef.current = forceReconnect;

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        forceReconnect();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    if (user) {
      connectEventSource();
    }

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      reconnectStreamRef.current = null;
      clearReconnectTimer();
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
    };
  }, [user, queryClient]);

  const hasNotifications = notifications.length > 0;

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative text-muted-foreground"
          aria-label="Open notifications"
        >
          <Bell className="h-5 w-5" />
          {/* Always show badge, with different styling for zero count */}
          <span
            className={`absolute -right-1 -top-1 inline-flex h-4 min-w-[1rem] items-center justify-center rounded-full px-1 text-[10px] font-semibold ${
              unreadCount > 0
                ? "bg-destructive text-destructive-foreground"
                : "bg-muted text-muted-foreground border border-border"
            }`}
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        </Button>
      </SheetTrigger>

      <SheetContent
        side="right"
        className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-md"
      >
        <SheetHeader className="shrink-0 flex-row items-center gap-2 space-y-0 pr-12">
          <SheetTitle className="flex items-center gap-2">
            Notifications
            {unreadCount > 0 && (
              <span className="flex size-5 items-center justify-center rounded-full bg-primary text-[10px] font-semibold text-primary-foreground">
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            )}
          </SheetTitle>
        </SheetHeader>

        <Separator className="shrink-0" />

        {loading && !hasNotifications ? (
          <div className="flex min-h-0 flex-1 items-center justify-center px-4 py-10 text-center text-sm text-muted-foreground">
            Loading notifications…
          </div>
        ) : !hasNotifications ? (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-4 py-10 text-center text-sm text-muted-foreground">
            <IconStack aria-hidden="true" className="mx-auto mb-3 h-20 w-18 text-primary">
              <Bell className="size-5 text-primary" />
            </IconStack>
            You are all caught up.
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <ul className="flex flex-col">
              {notifications.map((notification, index) => {
                const ticketId = getNotificationTicketId(notification);
                const isTicketNotification = Boolean(ticketId);
                const Icon = resolveActivityIcon(
                  notification.entity_type || notification.event_type,
                  notification.status,
                );
                const title =
                  notification.message ||
                  `${notification.event_type} ${notification.entity_type}`;

                return (
                  <li key={notification.id}>
                    <div
                      className={cn(
                        "flex items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/50",
                        !notification.is_read && "bg-muted/30",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-0.5 flex size-8 shrink-0 items-center justify-center border",
                          activityTileTint[notification.status] ??
                            activityTileTint.info,
                        )}
                      >
                        <Icon className="size-4" aria-hidden="true" />
                      </span>

                      <button
                        type="button"
                        disabled={!isTicketNotification}
                        onClick={() => {
                          if (isTicketNotification) {
                            void handleNotificationSelect(notification);
                          }
                        }}
                        className={cn(
                          "flex min-w-0 flex-1 flex-col gap-0.5 text-left",
                          isTicketNotification
                            ? "cursor-pointer"
                            : "cursor-default",
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span
                            className={cn(
                              "truncate text-xs font-medium",
                              notification.is_read
                                ? "text-muted-foreground"
                                : "text-foreground",
                            )}
                          >
                            {title}
                          </span>
                          <span className="shrink-0 text-[10px] text-muted-foreground">
                            {formatTimeAgo(notification.created_at)}
                          </span>
                        </div>
                        <p className="text-xs/relaxed text-muted-foreground">
                          {formatEntityType(notification.entity_type)}
                        </p>
                      </button>

                      {!notification.is_read && (
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          className="mt-0.5 shrink-0"
                          onClick={(event) => {
                            event.stopPropagation();
                            void markAsRead(notification.id);
                          }}
                          aria-label="Mark notification as read"
                        >
                          <RiCheckLine className="size-3.5" aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                    {index < notifications.length - 1 && <Separator />}
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <Separator className="shrink-0" />

        <SheetFooter className="shrink-0 gap-2 p-3 sm:flex-col">
          {hasNotifications && (
            <Button
              variant="outline"
              size="sm"
              className="w-full justify-center text-foreground"
              onClick={() => setOpen(false)}
              asChild
            >
              <Link to="/activity">
                View all activity
                <ArrowUpRight data-icon="inline-end" aria-hidden="true" />
              </Link>
            </Button>
          )}
          <div className="flex gap-2">
            <SheetClose asChild>
              <Button variant="outline" size="sm" className="flex-1">
                Close
              </Button>
            </SheetClose>
            <Button
              size="sm"
              className="flex-1"
              onClick={markAllAsRead}
              disabled={unreadCount === 0}
            >
              <RiCheckLine data-icon="inline-start" aria-hidden="true" />
              Mark All Read
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
};

export default NotificationDropdown;
