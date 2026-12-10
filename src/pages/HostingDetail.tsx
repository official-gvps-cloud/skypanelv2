import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Activity, RefreshCw } from "lucide-react";
import { toast } from "@/lib/toast";
import { apiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Status } from "@/components/ui/status";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { HostingHero } from "@/components/hosting/HostingHero";
import { useHostingFirstBackup, useOpenclawInstalled } from "@/lib/hostingTabs";
// OverviewTab stays eager — it's the default landing tab, so keeping it inline
// avoids an extra round-trip on the most common first paint.
import OverviewTab from "./hosting-detail/OverviewTab";
// All other tabs are lazy-loaded so each becomes its own chunk; only one tab
// renders at a time, so bundling them all would create a single oversized chunk.
const WebTab = lazy(() => import("./hosting-detail/WebTab"));
const DnsTab = lazy(() => import("./hosting-detail/DnsTab"));
const EmailTab = lazy(() => import("./hosting-detail/EmailTab"));
const FtpTab = lazy(() => import("./hosting-detail/FtpTab"));
const SslTab = lazy(() => import("./hosting-detail/SslTab"));
const DatabaseTab = lazy(() => import("./hosting-detail/DatabaseTab"));
const AppsTab = lazy(() => import("./hosting-detail/AppsTab"));
const RuntimeTab = lazy(() => import("./hosting-detail/RuntimeTab"));
const BackupsTab = lazy(() => import("./hosting-detail/BackupsTab"));
const CronTab = lazy(() => import("./hosting-detail/CronTab"));
const SshKeysTab = lazy(() => import("./hosting-detail/SshKeysTab"));
// OpenclawChat pulls in the react-markdown/micromark pipeline; it only mounts
// inside the fullscreen popup, so defer it to its own chunk.
const OpenclawChat = lazy(() => import("@/components/hosting/OpenclawChat"));

function TabLoadingFallback() {
  return (
    <div className="flex items-center justify-center py-12 rounded-lg border border-dashed border-border bg-card/50">
      <Activity className="h-6 w-6 animate-spin text-muted-foreground" />
      <span className="ml-2 text-sm text-muted-foreground">
        Loading…
      </span>
    </div>
  );
}

function SshGateErrorFallback({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-12 rounded-lg border border-dashed border-border bg-card/50">
      <p className="text-sm text-muted-foreground">SSH availability could not be checked.</p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        <RefreshCw className="h-3 w-3 mr-1.5" />Retry
      </Button>
    </div>
  );
}

type StatusVariant = React.ComponentProps<typeof Status>["variant"];

function getServiceStatusVariant(status?: string): StatusVariant {
  const value = (status ?? "").toLowerCase();
  if (["active", "running", "online"].includes(value)) return "success";
  if (["suspended", "error", "failed", "cancelled", "canceled"].includes(value)) return "error";
  if (["provisioning", "creating", "deploying"].includes(value)) return "provisioning";
  if (["pending"].includes(value)) return "pending";
  return "stopped";
}

export default function HostingDetail() {
  const { id, tab: tabParam } = useParams<{ id: string; tab: string }>();
  const navigate = useNavigate();
  const [openclawOpen, setOpenclawOpen] = useState(false);
  const [service, setService] = useState<Record<string, any> | null>(null);
  const [serviceLoading, setServiceLoading] = useState(true);
  const [ssoLoading, setSsoLoading] = useState(false);
  const [sshGateError, setSshGateError] = useState(false);
  const isResellerPlan = service?.is_reseller_plan === true;

  // Tab is route-driven (/hosting/:id/:tab) so URLs are shareable and
  // back/forward works. Defaults to "overview" when no tab is in the URL.
  const activeTab = tabParam && tabParam !== "openclaw" ? tabParam : "overview";

  const loadService = useCallback(async (opts?: { quiet?: boolean }) => {
    if (!id) return;
    if (!opts?.quiet) setServiceLoading(true);
    try {
      const data = await apiClient.get<{ service: Record<string, any> }>(
        `/hosting/services/${id}`
      );
      setService(data.service ?? null);
      if (data.service?.is_reseller_plan && tabParam && tabParam !== "overview") {
        // Reseller plans are read-only — keep them on overview.
        navigate(`/hosting/${id}`, { replace: true });
      }
    } catch {
      toast.error("No active hosting plan found.");
      navigate("/hosting", { replace: true });
    } finally {
      if (!opts?.quiet) setServiceLoading(false);
    }
  }, [id, navigate, tabParam]);

  useEffect(() => {
    loadService();
  }, [loadService]);

  const isOpenclawPlan = /openclaw/i.test(String(service?.plan_name ?? ""));
  const { openclawInstalled, openclawInstalledLoading, reloadOpenclawInstalled } = useOpenclawInstalled(id, {
    pollUntilInstalled: isOpenclawPlan,
  });
  const { hasFirstBackup, reloadFirstBackup } = useHostingFirstBackup(id);
  const hasFirstBackupRef = useRef(hasFirstBackup);
  hasFirstBackupRef.current = hasFirstBackup;

  const applySshGateResult = useCallback((ready: boolean | null) => {
    if (ready === false && id) {
      navigate(`/hosting/${id}/backups`, { replace: true });
      return;
    }
    if (ready === null && !hasFirstBackupRef.current) {
      setSshGateError(true);
    }
  }, [id, navigate]);

  // If the active tab got hidden (e.g. openclaw uninstalled while viewing it),
  // fall back to overview. The OpenClaw tab opens a popup rather than a route,
  // so it never appears as the URL tab.
  useEffect(() => {
    if (tabParam === "openclaw" || (activeTab === "openclaw" && !openclawInstalled)) {
      navigate(`/hosting/${id}`, { replace: true });
    }
  }, [tabParam, activeTab, openclawInstalled, id, navigate]);

  // Always revalidate on /ssh (even with a cached unlock) so a stale true
  // cannot keep advertising SSH after backups are gone. Redirect only when a
  // successful list confirms there is still no restore point. A fetch error
  // keeps a cached unlock and shows retry only while still locked.
  useEffect(() => {
    if (!id || activeTab !== "ssh") return;
    if (hasFirstBackup) {
      setSshGateError(false);
    }
    let cancelled = false;
    void (async () => {
      const ready = await reloadFirstBackup();
      if (cancelled) return;
      applySshGateResult(ready);
    })();
    return () => {
      cancelled = true;
    };
  }, [id, activeTab, hasFirstBackup, reloadFirstBackup, applySshGateResult]);

  const retrySshGate = useCallback(() => {
    setSshGateError(false);
    void (async () => {
      const ready = await reloadFirstBackup();
      applySshGateResult(ready);
    })();
  }, [reloadFirstBackup, applySshGateResult]);

  const handleSso = useCallback(async () => {
    setSsoLoading(true);
    try {
      const data = await apiClient.post<{ url: string }>("/hosting/sso", {});
      if (data.url) {
        window.open(data.url, "_blank", "noopener,noreferrer");
        return;
      }

      toast.error("No panel link was returned");
    } catch (error: any) {
      toast.errorDescribed("Failed to open hosting panel", error?.message || "Unknown error");
    } finally {
      setSsoLoading(false);
    }
  }, []);

  const [pushLiveOpen, setPushLiveOpen] = useState(false);
  const [pushLiveDomain, setPushLiveDomain] = useState("");
  const [pushLivePending, setPushLivePending] = useState(false);
  const handlePushLive = useCallback(async () => {
    if (!id) return;
    const domain = pushLiveDomain.trim().toLowerCase();
    if (!domain || !domain.includes(".")) {
      toast.error("Enter a domain you own, such as example.com");
      return;
    }
    setPushLivePending(true);
    try {
      const promise = apiClient.post(`/hosting/services/${id}/push-live`, { domain });
      toast.promise(promise, {
        loading: "Making staging website live…",
        success: "Staging website is now live",
        error: (e: any) => e?.message || "Failed to make website live",
      });
      await promise;
      setPushLiveOpen(false);
      setPushLiveDomain("");
      await loadService({ quiet: true });
    } catch {
      // error already toasted by promise helper
    } finally {
      setPushLivePending(false);
    }
  }, [id, loadService, pushLiveDomain]);

  if (!id) {
    return (
      <div className="container mx-auto py-8 px-4 sm:px-6 lg:px-8">
        <p className="text-muted-foreground">Invalid subscription ID.</p>
      </div>
    );
  }

  const statusVariant = getServiceStatusVariant(service?.status);

  return (
    <div className="container mx-auto py-8 px-4 sm:px-6 lg:px-8 font-mono">
      <div className="mb-6 space-y-4">
        {isResellerPlan ? (
          <Card className="border-l-2 border-l-primary/40 bg-primary/5 rounded-lg">
            <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-semibold">Reseller hosting is managed in the upstream panel</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  This page is read-only. Use the upstream panel to manage reseller customers, packages, websites, DNS, email, SSL, databases, apps, backups, cron, and SSH access.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={handleSso}
                disabled={ssoLoading}
              >
                {ssoLoading ? "Opening…" : "Open Hosting Panel"}
              </Button>
            </CardContent>
          </Card>
        ) : (
          <HostingHero
            service={service}
            statusVariant={statusVariant}
            isResellerPlan={false}
            onOpenPanel={handleSso}
            panelLoading={ssoLoading}
            subscriptionId={id}
            onPushLive={() => setPushLiveOpen(true)}
            pushLivePending={pushLivePending}
          />
        )}
      </div>

      <div className="space-y-6">
        <div className="min-w-0 space-y-6">
          {activeTab === "overview" &&
            (serviceLoading ? (
              <div className="flex items-center justify-center py-12 rounded-lg border border-dashed border-border bg-card/50">
                <Activity className="h-6 w-6 animate-spin text-muted-foreground" />
                <span className="ml-2 text-sm text-muted-foreground">
                  Loading service details...
                </span>
              </div>
            ) : (
              <OverviewTab
                service={service ?? {}}
                readOnly={isResellerPlan}
                onServiceRefresh={() => loadService({ quiet: true })}
                showOpenclawNotice={
                  isOpenclawPlan &&
                  !isResellerPlan &&
                  !openclawInstalledLoading &&
                  !openclawInstalled
                }
              />
            ))}
          <Suspense fallback={<TabLoadingFallback />}>
            {!isResellerPlan && activeTab === "web" && <WebTab subscriptionId={id} />}
            {!isResellerPlan && activeTab === "dns" && <DnsTab subscriptionId={id} />}
            {!isResellerPlan && activeTab === "email" && <EmailTab subscriptionId={id} />}
            {!isResellerPlan && activeTab === "ftp" && <FtpTab subscriptionId={id} />}
            {!isResellerPlan && activeTab === "ssl" && <SslTab subscriptionId={id} />}
            {!isResellerPlan && activeTab === "database" && <DatabaseTab subscriptionId={id} />}
            {!isResellerPlan && activeTab === "apps" && (
              <AppsTab
                subscriptionId={id}
                onAppsChanged={reloadOpenclawInstalled}
                onOpenOpenclaw={() => setOpenclawOpen(true)}
              />
            )}
            {!isResellerPlan && activeTab === "runtime" && <RuntimeTab subscriptionId={id} />}
            {!isResellerPlan && activeTab === "backups" && <BackupsTab subscriptionId={id} />}
            {!isResellerPlan && activeTab === "cron" && <CronTab subscriptionId={id} />}
            {!isResellerPlan && activeTab === "ssh" && (
              hasFirstBackup ? (
                <SshKeysTab subscriptionId={id} />
              ) : sshGateError ? (
                <SshGateErrorFallback onRetry={retrySshGate} />
              ) : (
                <TabLoadingFallback />
              )
            )}
          </Suspense>
        </div>
      </div>

      <Dialog
        open={pushLiveOpen && !isResellerPlan}
        onOpenChange={(open) => {
          if (pushLivePending) return;
          setPushLiveOpen(open);
          if (!open) setPushLiveDomain("");
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Make website live</DialogTitle>
            <DialogDescription>
              Enter the domain you own. It becomes the live primary hostname.
              Point its DNS at this site&apos;s nameservers or primary IP.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="push-live-domain">Domain</Label>
            <Input
              id="push-live-domain"
              placeholder="example.com"
              value={pushLiveDomain}
              onChange={(e) => setPushLiveDomain(e.target.value)}
              disabled={pushLivePending}
              autoComplete="off"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setPushLiveOpen(false)}
              disabled={pushLivePending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void handlePushLive()}
              disabled={pushLivePending || !pushLiveDomain.trim()}
            >
              {pushLivePending ? "Making live…" : "Make website live"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* OpenClaw fullscreen popup. Opens from the OpenClaw manage header.
          DialogContent defaults include sm:max-w-sm + centered translate; override
          every size/position token so the chat shell truly fills the viewport. */}
      <Dialog open={openclawOpen && !isResellerPlan} onOpenChange={setOpenclawOpen}>
        <DialogContent
          className="fixed inset-0 top-0 left-0 z-50 flex h-dvh w-dvw max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden border-0 bg-card p-0 ring-0 sm:max-w-none"
          hideCloseButton
        >
          <DialogTitle className="sr-only">OpenClaw Chat</DialogTitle>
          <div className="flex h-full min-h-0 w-full flex-1 flex-col">
            {openclawOpen && (
              <Suspense
                fallback={
                  <div className="flex h-full items-center justify-center">
                    <Activity className="h-6 w-6 animate-spin text-muted-foreground" />
                    <span className="ml-2 text-sm text-muted-foreground">
                      Loading…
                    </span>
                  </div>
                }
              >
                <OpenclawChat subscriptionId={id} fullscreen onClose={() => setOpenclawOpen(false)} />
              </Suspense>
            )}
          </div>
        </DialogContent>
      </Dialog>
</div>
  );
}
