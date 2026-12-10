import {
  Check,
  Globe,
  Loader2,
  RefreshCw,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import type { WordPressToolkit } from "./useWordPressToolkit";

/**
 * Overview tab: WordPress version + update action, then the site-level
 * settings (core auto-update policy, maintenance mode, login allowlist).
 * Behavior is unchanged from the former single-file manager — only restyled.
 */
export function OverviewTab({ toolkit }: { toolkit: WordPressToolkit }) {
  const { settings, maintenanceMode, version, loading, actionLoading, settingsSaving } = toolkit;

  return (
    <div className="space-y-4">
      {/* Version hero */}
      <div className="flex flex-col gap-3 rounded-lg border border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
            <Globe className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            {loading && !version ? (
              <Skeleton className="h-4 w-32" />
            ) : (
              <p className="text-sm font-medium leading-snug">
                WordPress core
                {version ? (
                  <Badge variant="outline" className="ml-2 text-[10px]">v{version}</Badge>
                ) : null}
              </p>
            )}
            <p className="mt-0.5 text-xs text-muted-foreground">
              Apply the latest available core release to this installation.
            </p>
          </div>
        </div>
        <Button
          size="sm"
          variant="outline"
          className="shrink-0"
          onClick={() => void toolkit.updateVersion()}
          disabled={actionLoading === "version" || loading}
        >
          {actionLoading === "version" ? <Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> : <RefreshCw className="h-3 w-3 mr-1.5" />}
          Update Version
        </Button>
      </div>

      {/* Site settings */}
      <Card className="border-l-2 border-l-primary/40">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <Settings className="h-4 w-4 text-muted-foreground" />Site Settings
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {!settings ? (
            loading ? (
              <div className="space-y-3">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Settings unavailable.</p>
            )
          ) : (
            <>
              <div className="grid gap-2 sm:grid-cols-[1fr_200px] sm:items-center">
                <div className="space-y-0.5">
                  <Label className="text-sm">Core auto-update</Label>
                  <p className="text-xs text-muted-foreground">
                    Minor releases apply security and maintenance updates only; major releases also upgrade to the next WordPress version.
                  </p>
                </div>
                <Select
                  value={settings.autoUpdateCore ?? "minor"}
                  onValueChange={(value) => toolkit.updateSettingsDraft("autoUpdateCore", value as "major" | "minor")}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="minor">Minor releases</SelectItem>
                    <SelectItem value="major">Major releases</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <Label className="text-sm">Maintenance mode</Label>
                  <p className="text-xs text-muted-foreground">
                    Temporarily block visitors while you work on this site.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {maintenanceMode === "active" ? (
                    <Badge variant="default" className="text-[10px]">
                      <ShieldCheck className="h-3 w-3 mr-1" />Active
                    </Badge>
                  ) : null}
                  <Switch
                    checked={maintenanceMode === "active"}
                    disabled={actionLoading === "maintenance"}
                    onCheckedChange={(value) => void toolkit.toggleMaintenanceMode(value)}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label className="text-sm">Login access allowlist</Label>
                <Input
                  value={(settings.loginAccess ?? []).join(", ")}
                  onChange={(event) => toolkit.updateSettingsDraft("loginAccess", event.target.value.split(",").map((item) => item.trim()).filter(Boolean))}
                  placeholder="192.0.2.10, 198.51.100.0/24"
                />
                <p className="text-xs text-muted-foreground">
                  Comma-separated list of IP addresses and CIDR ranges. Leave empty to allow logins from anywhere.
                </p>
              </div>
              <div className="flex justify-end">
                <Button size="sm" onClick={() => void toolkit.saveSettings()} disabled={settingsSaving}>
                  {settingsSaving ? <Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> : <Check className="h-3 w-3 mr-1.5" />}
                  Save Settings
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
