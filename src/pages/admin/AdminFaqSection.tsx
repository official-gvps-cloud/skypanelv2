import { FolderTree, ListChecks, History } from "lucide-react";
import { AdminPage } from "@/components/admin/AdminPage";
import { CategoryManager } from "@/components/admin/CategoryManager";
import { FAQItemManager } from "@/components/admin/FAQItemManager";
import { UpdatesManager } from "@/components/admin/UpdatesManager";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fullWidthTabsListClass } from "@/lib/portalTabs";

/** `/admin/content/faq` — categories, items, and latest updates. */
export function AdminFaqSection() {
  return (
    <AdminPage description="Manage FAQ categories, items, and latest updates for the public FAQ page.">
      <Tabs defaultValue="categories" className="space-y-6">
        <TabsList variant="raised" size="comfortable" className={fullWidthTabsListClass(3)}>
          <TabsTrigger value="categories">
            <FolderTree className="mr-1.5 size-4" />
            Categories
          </TabsTrigger>
          <TabsTrigger value="items">
            <ListChecks className="mr-1.5 size-4" />
            Items
          </TabsTrigger>
          <TabsTrigger value="updates">
            <History className="mr-1.5 size-4" />
            Updates
          </TabsTrigger>
        </TabsList>
        <TabsContent value="categories">
          <CategoryManager />
        </TabsContent>
        <TabsContent value="items">
          <FAQItemManager />
        </TabsContent>
        <TabsContent value="updates">
          <UpdatesManager />
        </TabsContent>
      </Tabs>
    </AdminPage>
  );
}

export default AdminFaqSection;
