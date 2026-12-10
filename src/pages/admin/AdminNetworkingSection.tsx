import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Route,
  Network,
  Layers,
  Shield,
  ArrowRightLeft,
  Share2,
} from "lucide-react";

import { AdminPage } from "@/components/admin/AdminPage";
import { NetworkingDashboard } from "@/components/admin/networking/NetworkingDashboard";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fullWidthTabsListClass } from "@/lib/portalTabs";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import {
  getNetworkingRdnsConfig,
  updateNetworkingRdnsConfig,
} from "@/services/ipamService";

const NETWORKING_TABS = [
  "rdns",
  "ips",
  "vlans",
  "firewalls",
  "assign",
  "share",
] as const;

type AdminNetworkingTab = (typeof NETWORKING_TABS)[number];

const DEFAULT_NETWORKING_TAB: AdminNetworkingTab = "rdns";

function isAdminNetworkingTab(
  value: string | null,
): value is AdminNetworkingTab {
  return (
    value !== null &&
    (NETWORKING_TABS as readonly string[]).includes(value)
  );
}

/**
 * `/admin/compute/networking` — reverse DNS defaults + IPAM panels.
 * Self-contained: owns rDNS fetch/save and drives the active tab from `?tab=`.
 */
export function AdminNetworkingSection() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [rdnsBaseDomain, setRdnsBaseDomain] = useState("");
  const [rdnsLoading, setRdnsLoading] = useState(false);
  const [rdnsSaving, setRdnsSaving] = useState(false);

  // Accept legacy `netTab` once and rewrite to `tab` (preserve other params).
  useEffect(() => {
    const legacy = searchParams.get("netTab");
    if (legacy === null) return;

    const next = new URLSearchParams(searchParams);
    next.delete("netTab");
    if (isAdminNetworkingTab(legacy)) {
      next.set("tab", legacy);
    } else if (!isAdminNetworkingTab(next.get("tab"))) {
      next.set("tab", DEFAULT_NETWORKING_TAB);
    }
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const rawTab = searchParams.get("tab");
  const networkingTab: AdminNetworkingTab = isAdminNetworkingTab(rawTab)
    ? rawTab
    : DEFAULT_NETWORKING_TAB;

  const handleNetworkingTabChange = useCallback(
    (value: string) => {
      if (!isAdminNetworkingTab(value)) return;

      const next = new URLSearchParams(searchParams);
      next.delete("netTab");
      next.set("tab", value);
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const fetchNetworkingRdns = useCallback(async () => {
    setRdnsLoading(true);
    try {
      const config = await getNetworkingRdnsConfig();
      setRdnsBaseDomain(config.rdns_base_domain);
      if (config.warning) {
        toast.message(config.warning);
      }
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : "Unknown error";
      toast.errorDescribed("Request failed", message);
    } finally {
      setRdnsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchNetworkingRdns();
  }, [fetchNetworkingRdns]);

  const saveNetworkingRdns = async () => {
    if (!rdnsBaseDomain || !rdnsBaseDomain.trim()) {
      toast.error("Please enter a base domain");
      return;
    }
    const trimmed = rdnsBaseDomain.trim();
    setRdnsSaving(true);
    try {
      const work = updateNetworkingRdnsConfig(trimmed);
      toast.promise(work, {
        loading: "Saving rDNS configuration…",
        success: "rDNS configuration updated",
        error: (e: unknown) =>
          e instanceof Error
            ? e.message
            : "Failed to update rDNS configuration",
      });
      await work;
      setRdnsBaseDomain(trimmed);
    } catch (e: unknown) {
      console.error("rDNS save failed:", e);
    } finally {
      setRdnsSaving(false);
    }
  };

  return (
    <AdminPage description="Reverse DNS defaults and IP address management.">
      <Card className="border-l-2 border-l-primary/40">
        <CardContent className="pt-6">
          <Tabs
            value={networkingTab}
            onValueChange={handleNetworkingTabChange}
          >
            <TabsList
              variant="raised"
              size="comfortable"
              className={fullWidthTabsListClass(6)}
            >
              <TabsTrigger value="rdns">
                <Route className="mr-1.5 size-4" />
                Reverse DNS
              </TabsTrigger>
              <TabsTrigger value="ips">
                <Network className="mr-1.5 size-4" />
                IP Addresses
              </TabsTrigger>
              <TabsTrigger value="vlans">
                <Layers className="mr-1.5 size-4" />
                VLANs
              </TabsTrigger>
              <TabsTrigger value="firewalls">
                <Shield className="mr-1.5 size-4" />
                Firewalls
              </TabsTrigger>
              <TabsTrigger value="assign">
                <ArrowRightLeft className="mr-1.5 size-4" />
                Assign IPs
              </TabsTrigger>
              <TabsTrigger value="share">
                <Share2 className="mr-1.5 size-4" />
                Share IPs
              </TabsTrigger>
            </TabsList>
            {/*
              Keep-mounted panels (forceMount + hidden). Radix unmounts inactive
              TabsContent by default; that unmount/remount cycle re-fired every
              tab's useQuery on each click → the "flash previous tab" bug. With
              forceMount every panel stays mounted (queries keep their cache,
              component state survives), and we hide the inactive ones with the
              `hidden` attribute so they're removed from layout + a11y tree.
            */}
            <TabsContent
              value="rdns"
              forceMount
              className={cn(
                "min-h-[620px] space-y-6 pt-6",
                networkingTab !== "rdns" && "hidden",
              )}
            >
              <div className="space-y-3">
                <div>
                  <h3 className="text-base font-semibold text-foreground">
                    Reverse DNS Template
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    Define the base domain used when setting custom rDNS for VPS
                    instances. If unset, the system falls back to{" "}
                    <span className="font-mono">ip.rev.example.com</span>.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="rdns-domain">rDNS base domain</Label>
                    <Input
                      id="rdns-domain"
                      value={rdnsBaseDomain}
                      onChange={(e) => setRdnsBaseDomain(e.target.value)}
                      placeholder="ip.rev.example.com"
                      disabled={rdnsLoading}
                    />
                    <p className="text-xs text-muted-foreground">
                      Example final rDNS:{" "}
                      <span className="font-mono">
                        123-45-67-89.
                        {rdnsBaseDomain || "ip.rev.example.com"}
                      </span>
                    </p>
                  </div>
                </div>
                <div className="flex justify-end">
                  <Button
                    onClick={() => void saveNetworkingRdns()}
                    disabled={rdnsSaving || rdnsLoading}
                    className="gap-2"
                  >
                    {rdnsSaving ? "Saving…" : "Save rDNS Template"}
                  </Button>
                </div>
              </div>
            </TabsContent>

            <TabsContent
              value="ips"
              forceMount
              className={cn(
                "min-h-[620px] pt-6",
                networkingTab !== "ips" && "hidden",
              )}
            >
              <NetworkingDashboard tab="ips" />
            </TabsContent>
            <TabsContent
              value="vlans"
              forceMount
              className={cn(
                "min-h-[620px] pt-6",
                networkingTab !== "vlans" && "hidden",
              )}
            >
              <NetworkingDashboard tab="vlans" />
            </TabsContent>
            <TabsContent
              value="firewalls"
              forceMount
              className={cn(
                "min-h-[620px] pt-6",
                networkingTab !== "firewalls" && "hidden",
              )}
            >
              <NetworkingDashboard tab="firewalls" />
            </TabsContent>
            <TabsContent
              value="assign"
              forceMount
              className={cn(
                "min-h-[620px] pt-6",
                networkingTab !== "assign" && "hidden",
              )}
            >
              <NetworkingDashboard tab="assign" />
            </TabsContent>
            <TabsContent
              value="share"
              forceMount
              className={cn(
                "min-h-[620px] pt-6",
                networkingTab !== "share" && "hidden",
              )}
            >
              <NetworkingDashboard tab="share" />
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </AdminPage>
  );
}

export default AdminNetworkingSection;
