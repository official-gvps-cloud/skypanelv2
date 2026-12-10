import { useState } from "react";
import { Search } from "lucide-react";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SecurityWorkspaceFrame } from "@/components/admin/security/SecurityWorkspaceFrame";
import { formatDateTime } from "@/components/admin/rate-limit-monitoring/utils";

interface IpLedgerUser {
  id: string;
  email: string;
  name: string | null;
}

interface IpLedgerEvent {
  id: string;
  userId: string;
  eventType: string;
  ipAddress: string | null;
  userAgent: string | null;
  browser: string | null;
  os: string | null;
  source: string;
  createdAt: string;
}

interface UserLookupResponse {
  user: IpLedgerUser | null;
  events: IpLedgerEvent[];
}

interface IpLookupResponse {
  users: IpLedgerUser[];
  events: IpLedgerEvent[];
}

const EVENT_LABELS: Record<string, string> = {
  register: "Register",
  verify_email: "Verify Email",
  login: "Login",
  payment: "Payment",
  session: "Session",
};

/** Admin Security → Devices & IPs: search the user_ip_events ledger by user or by IP. */
export function IpLedgerPanel() {
  const [userIdInput, setUserIdInput] = useState("");
  const [ipInput, setIpInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [events, setEvents] = useState<IpLedgerEvent[]>([]);
  const [users, setUsers] = useState<IpLedgerUser[]>([]);
  const [searched, setSearched] = useState(false);

  const usersById = new Map(users.map((u) => [u.id, u]));

  const handleSearch = async () => {
    const userId = userIdInput.trim();
    const ip = ipInput.trim();
    if (!userId && !ip) {
      toast.error("Enter a user ID or an IP address");
      return;
    }
    setLoading(true);
    setSearched(true);
    try {
      const params = new URLSearchParams();
      if (userId) params.set("userId", userId);
      if (ip) params.set("ip", ip);
      const res = await apiClient.get<UserLookupResponse | IpLookupResponse>(
        `/admin/security/ip-ledger?${params.toString()}`,
      );
      setEvents(res.events ?? []);
      if ("user" in res) {
        setUsers(res.user ? [res.user] : []);
      } else {
        setUsers(res.users ?? []);
      }
    } catch (e: any) {
      toast.error(e?.message || "Failed to load IP ledger");
      setEvents([]);
      setUsers([]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SecurityWorkspaceFrame
      title="IP / device history"
      description={
        searched
          ? `${events.length} event${events.length !== 1 ? "s" : ""} — search by user to trace devices, or by IP for multi-account detection.`
          : "Search by user to see every IP/device they've used, or by IP to see every user seen from it."
      }
    >
      <div className="space-y-4 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1 space-y-1.5">
            <Label htmlFor="ledger-user-id" className="text-xs text-muted-foreground">
              User ID
            </Label>
            <Input
              id="ledger-user-id"
              value={userIdInput}
              onChange={(e) => setUserIdInput(e.target.value)}
              placeholder="User UUID"
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleSearch();
              }}
            />
          </div>
          <div className="flex-1 space-y-1.5">
            <Label htmlFor="ledger-ip" className="text-xs text-muted-foreground">
              IP address
            </Label>
            <Input
              id="ledger-ip"
              value={ipInput}
              onChange={(e) => setIpInput(e.target.value)}
              placeholder="e.g. 203.0.113.42"
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleSearch();
              }}
            />
          </div>
          <Button onClick={() => void handleSearch()} disabled={loading}>
            <Search className="mr-2 h-4 w-4" />
            Search
          </Button>
        </div>

        <div className="overflow-x-auto border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Event</TableHead>
                <TableHead>User</TableHead>
                <TableHead>IP</TableHead>
                <TableHead>Browser / OS</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Time</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {events.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-sm text-muted-foreground">
                    {loading ? "Loading…" : searched ? "No IP events found." : "No search performed yet."}
                  </TableCell>
                </TableRow>
              ) : (
                events.map((event) => {
                  const user = usersById.get(event.userId);
                  return (
                    <TableRow key={event.id}>
                      <TableCell>
                        <Badge variant="outline" className="text-[11px]">
                          {EVENT_LABELS[event.eventType] ?? event.eventType}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        {user ? (
                          <>
                            <div className="text-foreground">{user.name || user.email}</div>
                            {user.name ? <div className="text-muted-foreground">{user.email}</div> : null}
                          </>
                        ) : (
                          <span className="font-mono text-muted-foreground">{event.userId}</span>
                        )}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{event.ipAddress || "—"}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {[event.browser, event.os].filter(Boolean).join(" / ") || "—"}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="text-[11px] capitalize">
                          {event.source}
                        </Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatDateTime(event.createdAt)}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </div>
    </SecurityWorkspaceFrame>
  );
}
