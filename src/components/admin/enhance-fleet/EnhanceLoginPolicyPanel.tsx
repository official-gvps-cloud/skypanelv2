/**
 * Platform-wide Enhance login policy: allow/deny lists, admin-lockdown IP
 * list, prohibited domains, plus the read-only blocked-IP/blocked-login
 * security reports. All entirely unused from the admin side before this file.
 */
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getCoreRowModel,
  getPaginationRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import {
  enhanceFleetKeys,
  useEnhanceLoginPolicySettings,
  useEnhanceBlockedIpsReport,
  useEnhanceBlockedLoginsReport,
} from "@/hooks/useEnhanceFleetAdmin";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Loader2 } from "lucide-react";
import { DataGrid, DataGridContainer } from "@/components/data-grid/data-grid";
import { DataGridTable } from "@/components/data-grid/data-grid-table";
import { DataGridScrollArea } from "@/components/data-grid/data-grid-scroll-area";
import { DataGridPagination } from "@/components/data-grid/data-grid-pagination";

function linesToList(text: string): string[] {
  return text.split("\n").map((s) => s.trim()).filter(Boolean);
}

function listToLines(list: string[] | undefined): string {
  return (list || []).join("\n");
}

/** One "newline-per-entry" editable list backed by a GET/PUT pair. */
function ListEditorCard({
  title,
  description,
  fetchPath,
  savePath,
  bodyKey,
}: {
  title: string;
  description: string;
  fetchPath: string;
  savePath: string;
  bodyKey: string;
}) {
  const [value, setValue] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .get<any>(fetchPath)
      .then((res) => {
        if (cancelled) return;
        const list: string[] | undefined = Array.isArray(res) ? res : res?.[bodyKey];
        setValue(listToLines(list));
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchPath]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await apiClient.put(savePath, { [bodyKey]: linesToList(value) });
      toast.short(`${title} saved`);
    } catch (error: any) {
      toast.errorDescribed(`Failed to save ${title}`, error?.message || "Unknown error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="border-l-2 border-l-primary/40">
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!loaded ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : (
          <>
            <Textarea
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="One entry per line"
              rows={4}
              className="font-mono text-sm"
              disabled={saving}
            />
            <div className="flex justify-end">
              <Button size="sm" onClick={handleSave} disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
                Save
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** Raw-newline-string (not a JSON array) editable text: prohibited domains, admin-lockdown list. */
function RawTextEditorCard({
  title,
  description,
  fetchPath,
  savePath,
  bodyKey,
}: {
  title: string;
  description: string;
  fetchPath: string;
  savePath: string;
  bodyKey: string;
}) {
  const [value, setValue] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .get<string>(fetchPath)
      .then((res) => {
        if (cancelled) return;
        setValue(typeof res === "string" ? res : "");
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
    return () => {
      cancelled = true;
    };
  }, [fetchPath]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await apiClient.put(savePath, { [bodyKey]: value });
      toast.short(`${title} saved`);
    } catch (error: any) {
      toast.errorDescribed(`Failed to save ${title}`, error?.message || "Unknown error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="border-l-2 border-l-primary/40">
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!loaded ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : (
          <>
            <Textarea
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="One entry per line"
              rows={4}
              className="font-mono text-sm"
              disabled={saving}
            />
            <div className="flex justify-end">
              <Button size="sm" onClick={handleSave} disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
                Save
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function AdminLockdownCard() {
  const [enabled, setEnabled] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [toggling, setToggling] = useState(false);

  useEffect(() => {
    apiClient
      .get<boolean>("/admin/enhance/login-policy/admin-lockdown/status")
      .then((res) => setEnabled(!!res))
      .finally(() => setLoaded(true));
  }, []);

  const handleToggle = async (checked: boolean) => {
    setToggling(true);
    try {
      await apiClient.put("/admin/enhance/login-policy/admin-lockdown/status", { enabled: checked });
      setEnabled(checked);
      toast.short(`Admin IP lockdown ${checked ? "enabled" : "disabled"}`);
    } catch (error: any) {
      toast.errorDescribed("Failed to update admin lockdown", error?.message || "Unknown error");
    } finally {
      setToggling(false);
    }
  };

  return (
    <Card className="border-l-2 border-l-primary/40">
      <CardHeader>
        <CardTitle className="text-base">Master-Org Admin IP Lockdown</CardTitle>
        <CardDescription>
          When enabled, only IPs in the list below may log into the master organisation admin panel.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!loaded ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : (
          <div className="flex items-center gap-3">
            <Switch checked={enabled} disabled={toggling} onCheckedChange={handleToggle} />
            <span className="text-sm text-muted-foreground">{enabled ? "Locked down" : "Not locked down"}</span>
          </div>
        )}
        <RawTextEditorCard
          title="Allowed Admin IPs"
          description="Newline-separated IPs allowed to reach the admin panel while lockdown is enabled."
          fetchPath="/admin/enhance/login-policy/admin-lockdown/list"
          savePath="/admin/enhance/login-policy/admin-lockdown/list"
          bodyKey="list"
        />
      </CardContent>
    </Card>
  );
}

interface BlockedEntry {
  key: string;
  blockedUntil?: number | string;
  currentFailures?: number;
  allFailures?: number;
}

// Enhance's orchd report passes this through untyped: the OAS spec claims an
// integer but the panel really receives ISO strings, so parse defensively
// rather than trusting either shape.
function formatBlockedUntil(value: number | string | undefined): string {
  if (value === undefined || value === null || value === "") return "—";
  let date: Date;
  if (typeof value === "number" || /^\d+$/.test(value)) {
    const ts = typeof value === "number" ? value : parseInt(value, 10);
    date = new Date(ts < 10_000_000_000 ? ts * 1000 : ts);
  } else {
    date = new Date(value);
  }
  return isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function toBlockedEntries(map: Record<string, { blockedUntil?: number | string; currentFailures?: number; allFailures?: number }> | undefined): BlockedEntry[] {
  return Object.entries(map || {}).map(([key, v]) => ({ key, ...v }));
}

function BlockedReportGrid({ title, data, isLoading, keyLabel }: { title: string; data: BlockedEntry[]; isLoading: boolean; keyLabel: string }) {
  const columns = useMemo<ColumnDef<BlockedEntry>[]>(
    () => [
      {
        accessorKey: "key",
        header: keyLabel,
        size: 220,
        minSize: 160,
        meta: { cellClassName: "overflow-hidden" },
        cell: ({ row }) => {
          const key = row.original.key || "—";
          return (
            <span className="block min-w-0 max-w-full break-all font-mono text-xs" title={key}>
              {key}
            </span>
          );
        },
      },
      {
        accessorKey: "blockedUntil",
        header: "Blocked Until",
        cell: ({ row }) => formatBlockedUntil(row.original.blockedUntil),
      },
      { accessorKey: "currentFailures", header: "Current Failures" },
      { accessorKey: "allFailures", header: "All-Time Failures" },
    ],
    [keyLabel],
  );

  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 10 } },
  });

  return (
    <Card className="border-l-2 border-l-primary/40">
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          {title}
          <Badge variant="secondary">{data.length}</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : (
          <DataGrid table={table} recordCount={data.length} emptyMessage={`No ${title.toLowerCase()} currently active`}>
            <DataGridContainer>
              <DataGridScrollArea>
                <DataGridTable />
              </DataGridScrollArea>
            </DataGridContainer>
            {data.length > 10 && <DataGridPagination sizes={[10, 25, 50]} />}
          </DataGrid>
        )}
      </CardContent>
    </Card>
  );
}

export function EnhanceLoginPolicyPanel() {
  const queryClient = useQueryClient();
  const { data: settings, isLoading: settingsLoading } = useEnhanceLoginPolicySettings();
  const { data: blockedIps, isLoading: ipsLoading } = useEnhanceBlockedIpsReport();
  const { data: blockedLogins, isLoading: loginsLoading } = useEnhanceBlockedLoginsReport();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  const effectiveEnabled = enabled ?? !!settings?.enabled;

  const handleToggleEnabled = async (checked: boolean) => {
    setSavingSettings(true);
    try {
      await apiClient.put("/admin/enhance/login-policy/settings", { ...settings, enabled: checked });
      setEnabled(checked);
      toast.short(`Login policy ${checked ? "enabled" : "disabled"}`);
      await queryClient.invalidateQueries({ queryKey: enhanceFleetKeys.loginPolicy() });
    } catch (error: any) {
      toast.errorDescribed("Failed to update login policy", error?.message || "Unknown error");
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card className="border-l-2 border-l-primary/40">
        <CardHeader>
          <CardTitle className="text-base">Login Policy</CardTitle>
          <CardDescription>
            Global brute-force protection: auto-blocks an IP or email after too many failed logins within
            a rolling window (thresholds are managed on the Enhance side; this switch just turns the
            feature on/off).
          </CardDescription>
        </CardHeader>
        <CardContent>
          {settingsLoading ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          ) : (
            <div className="flex items-center gap-3">
              <Switch checked={effectiveEnabled} disabled={savingSettings} onCheckedChange={handleToggleEnabled} />
              <span className="text-sm text-muted-foreground">{effectiveEnabled ? "Enabled" : "Disabled"}</span>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <ListEditorCard
          title="Login IP Whitelist"
          description="IPs exempt from login blocking."
          fetchPath="/admin/enhance/login-policy/ip-whitelist"
          savePath="/admin/enhance/login-policy/ip-whitelist"
          bodyKey="ipList"
        />
        <ListEditorCard
          title="Login IP Blacklist"
          description="IPs always blocked from logging in."
          fetchPath="/admin/enhance/login-policy/ip-blacklist"
          savePath="/admin/enhance/login-policy/ip-blacklist"
          bodyKey="ipList"
        />
        <ListEditorCard
          title="Login Email Whitelist"
          description="Login emails exempt from blocking."
          fetchPath="/admin/enhance/login-policy/email-whitelist"
          savePath="/admin/enhance/login-policy/email-whitelist"
          bodyKey="emailList"
        />
        <ListEditorCard
          title="Login Email Blacklist"
          description="Login emails always blocked."
          fetchPath="/admin/enhance/login-policy/email-blacklist"
          savePath="/admin/enhance/login-policy/email-blacklist"
          bodyKey="emailList"
        />
      </div>

      <RawTextEditorCard
        title="Prohibited Domains"
        description="Domains customers may never register or add as a website, platform-wide."
        fetchPath="/admin/enhance/login-policy/prohibited-domains"
        savePath="/admin/enhance/login-policy/prohibited-domains"
        bodyKey="domains"
      />

      <AdminLockdownCard />

      <BlockedReportGrid title="Blocked IPs" data={toBlockedEntries(blockedIps)} isLoading={ipsLoading} keyLabel="IP" />
      <BlockedReportGrid title="Blocked Logins" data={toBlockedEntries(blockedLogins)} isLoading={loginsLoading} keyLabel="Login" />
    </div>
  );
}
