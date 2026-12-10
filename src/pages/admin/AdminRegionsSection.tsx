import { lazy, Suspense, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { Lock, Tag } from "lucide-react";
import { AdminPage } from "@/components/admin/AdminPage";
import { RegionAccessManager } from "@/components/admin/RegionAccessManager";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fullWidthTabsListClass } from "@/lib/portalTabs";

const RegionLabelManager = lazy(() => import("@/components/admin/RegionLabelManager"));

const REGION_TABS = ["access", "labels"] as const;
type RegionTab = (typeof REGION_TABS)[number];
const DEFAULT_REGION_TAB: RegionTab = "access";

function isRegionTab(value: string | null): value is RegionTab {
  return value !== null && (REGION_TABS as readonly string[]).includes(value);
}

/** `/admin/compute/regions` — access, labels (`?tab=labels`). Per-plan region assignment lives on `/admin/catalog/vps-plans`. */
export function AdminRegionsSection() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const regionTab: RegionTab = isRegionTab(rawTab) ? rawTab : DEFAULT_REGION_TAB;

  const handleTabChange = useCallback(
    (value: string) => {
      if (!isRegionTab(value)) return;
      const next = new URLSearchParams(searchParams);
      if (value === DEFAULT_REGION_TAB) {
        next.delete("tab");
      } else {
        next.set("tab", value);
      }
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  return (
    <AdminPage description="Control which regions are available and how they're labeled.">
      <Tabs value={regionTab} onValueChange={handleTabChange} className="space-y-6">
        <TabsList variant="raised" size="comfortable" className={fullWidthTabsListClass(2)}>
          <TabsTrigger value="access">
            <Lock className="mr-1.5 size-4" />
            Access
          </TabsTrigger>
          <TabsTrigger value="labels">
            <Tag className="mr-1.5 size-4" />
            Labels
          </TabsTrigger>
        </TabsList>

        <TabsContent value="access">
          <RegionAccessManager />
        </TabsContent>

        <TabsContent value="labels">
          <Suspense fallback={<div className="p-6 text-center text-muted-foreground text-sm">Loading…</div>}>
            <RegionLabelManager />
          </Suspense>
        </TabsContent>
      </Tabs>
    </AdminPage>
  );
}

export default AdminRegionsSection;
