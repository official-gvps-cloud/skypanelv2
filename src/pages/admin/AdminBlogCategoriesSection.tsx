import { Suspense, lazy } from "react";
import { AdminPage } from "@/components/admin/AdminPage";
import { Card, CardContent } from "@/components/ui/card";

const BlogCategoryManager = lazy(async () => {
  const mod = await import("@/components/admin/blog/BlogCategoryManager");
  return { default: mod.BlogCategoryManager };
});

function Fallback() {
  return (
    <Card className="border-dashed border-border">
      <CardContent className="flex min-h-[120px] items-center justify-center text-sm text-muted-foreground">
        Loading section...
      </CardContent>
    </Card>
  );
}

/** `/admin/content/blog/categories` — blog categories. */
export function AdminBlogCategoriesSection() {
  return (
    <AdminPage description="Organize blog posts into categories.">
      <Suspense fallback={<Fallback />}>
        <BlogCategoryManager />
      </Suspense>
    </AdminPage>
  );
}

export default AdminBlogCategoriesSection;
