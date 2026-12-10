import { Suspense, lazy } from "react";
import { AdminPage } from "@/components/admin/AdminPage";
import { Card, CardContent } from "@/components/ui/card";

const BlogPostManager = lazy(async () => {
  const mod = await import("@/components/admin/blog/BlogPostManager");
  return { default: mod.BlogPostManager };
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

/** `/admin/content/blog` — blog posts. */
export function AdminBlogPostsSection() {
  return (
    <AdminPage description="Draft, publish, and manage blog posts.">
      <Suspense fallback={<Fallback />}>
        <BlogPostManager />
      </Suspense>
    </AdminPage>
  );
}

export default AdminBlogPostsSection;
