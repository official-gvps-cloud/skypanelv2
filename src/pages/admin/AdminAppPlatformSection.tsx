import { Link } from "react-router-dom";
import { Package, Store, Server, CreditCard, HeartPulse } from "lucide-react";
import { AdminPage } from "@/components/admin/AdminPage";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fullWidthTabsListClass } from "@/lib/portalTabs";
import { PlansTab } from "./appplatform/PlansTab";
import { StoreTab } from "./appplatform/StoreTab";
import { FleetTab } from "./appplatform/FleetTab";
import { BillingTab } from "./appplatform/BillingTab";
import { HealthTab } from "./appplatform/HealthTab";

/** `/admin/compute/app-platform` — plans, store, fleet, billing, health. */
export function AdminAppPlatformSection() {
  return (
    <AdminPage
      description={
        <>
          Plans, the app store, fleet operations, billing, and GitHub/StackScript health. Enable or
          disable App Platform on{" "}
          <Link
            to="/admin/catalog/product-availability"
            className="text-primary underline-offset-4 hover:underline"
          >
            Product Availability
          </Link>
          .
        </>
      }
    >
      <Tabs defaultValue="plans">
        <TabsList variant="raised" size="comfortable" className={fullWidthTabsListClass(5)}>
          <TabsTrigger value="plans">
            <Package className="mr-1.5 size-4" />
            Plans
          </TabsTrigger>
          <TabsTrigger value="store">
            <Store className="mr-1.5 size-4" />
            Store
          </TabsTrigger>
          <TabsTrigger value="fleet">
            <Server className="mr-1.5 size-4" />
            Fleet
          </TabsTrigger>
          <TabsTrigger value="billing">
            <CreditCard className="mr-1.5 size-4" />
            Billing
          </TabsTrigger>
          <TabsTrigger value="health">
            <HeartPulse className="mr-1.5 size-4" />
            Health
          </TabsTrigger>
        </TabsList>
        <TabsContent value="plans">
          <PlansTab />
        </TabsContent>
        <TabsContent value="store">
          <StoreTab />
        </TabsContent>
        <TabsContent value="fleet">
          <FleetTab />
        </TabsContent>
        <TabsContent value="billing">
          <BillingTab />
        </TabsContent>
        <TabsContent value="health">
          <HealthTab />
        </TabsContent>
      </Tabs>
    </AdminPage>
  );
}

export default AdminAppPlatformSection;
