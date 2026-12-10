import { lazy, Suspense } from "react";
import { FolderTree, Mail, Clock } from "lucide-react";
import { AdminPage } from "@/components/admin/AdminPage";
import { ContactCategoryManager } from "@/components/admin/ContactCategoryManager";
import { ContactMethodManager } from "@/components/admin/ContactMethodManager";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fullWidthTabsListClass } from "@/lib/portalTabs";

const PlatformAvailabilityManager = lazy(
  () => import("@/components/admin/PlatformAvailabilityManager"),
);

/** `/admin/support/contact` — categories, methods, support hours. */
export function AdminContactManagementSection() {
  return (
    <AdminPage description="Manage contact page content, methods, and support hours.">
      <Tabs defaultValue="categories" className="space-y-6">
        <TabsList variant="raised" size="comfortable" className={fullWidthTabsListClass(3)}>
          <TabsTrigger value="categories">
            <FolderTree className="mr-1.5 size-4" />
            Categories
          </TabsTrigger>
          <TabsTrigger value="methods">
            <Mail className="mr-1.5 size-4" />
            Contact Methods
          </TabsTrigger>
          <TabsTrigger value="availability">
            <Clock className="mr-1.5 size-4" />
            Support Hours
          </TabsTrigger>
        </TabsList>

        <TabsContent value="categories">
          <ContactCategoryManager />
        </TabsContent>

        <TabsContent value="methods">
          <ContactMethodManager />
        </TabsContent>

        <TabsContent value="availability">
          <Suspense fallback={<div className="p-6 text-center text-muted-foreground text-sm">Loading…</div>}>
            <PlatformAvailabilityManager />
          </Suspense>
        </TabsContent>
      </Tabs>
    </AdminPage>
  );
}

export default AdminContactManagementSection;
