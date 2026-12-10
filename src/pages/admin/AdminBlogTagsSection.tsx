import { Suspense, lazy } from "react";
import { AdminPage } from "@/components/admin/AdminPage";
import { Card, CardContent } from "@/components/ui/card";

const BlogTagManager = lazy(async () => {
  const mod = await import("@/components/admin/blog/BlogTagManager");
  return { default: mod.BlogTagManager };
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

/** `/admin/content/blog/tags` — blog tags. */
export function AdminBlogTagsSection() {
  return (
    <AdminPage description="Create and manage tags for blog post discovery.">
      <Suspense fallback={<Fallback />}>
        <BlogTagManager />
      </Suspense>
    </AdminPage>
  );
}

export default AdminBlogTagsSection;
