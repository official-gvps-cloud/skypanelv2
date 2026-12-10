export type ActiveApiRoute = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  protected: boolean;
  admin: boolean;
  /** Dashboard-only: non-GET compute mutations denied for sk_live_* API keys (rejectApiKeyComputeMutations). */
  dashboardOnly: boolean;
  /** Customer programmable API — same catalog on /api-docs for every role. */
  client: boolean;
};

export const ACTIVE_API_ROUTE_MANIFEST: ActiveApiRoute[] = [
  {
    "method": "GET",
    "path": "/api/activities",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/activities/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/activities/:id/read",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/activities/organization/:organizationId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/activities/read-all",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/activities/unread-count",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/activity",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/activity/export",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/activity/recent",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/activity/summary",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/activity",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/activity/export",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/activity/summary",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/announcements",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/announcements",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/announcements/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/announcements/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/announcements/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/api-keys",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/api-keys/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/api-keys/:id/rate-limit-override",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/api-keys/:id/rate-limit-override",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/api-keys/:id/revoke",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/app-platform/billing/:organizationId/retry",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/app-platform/billing/overview",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/app-platform/github",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/app-platform/github",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/app-platform/health",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/app-platform/jobs/clear-queued",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/app-platform/plans",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/app-platform/plans",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/admin/app-platform/plans/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/app-platform/servers",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/app-platform/servers/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/app-platform/servers/:id/cancel",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/app-platform/servers/:id/destroy-now",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/app-platform/servers/:id/health-check",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/app-platform/servers/:id/jobs",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/app-platform/servers/:id/jobs/clear-queued",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/app-platform/servers/:id/prune",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/app-platform/servers/:id/reinstall-agent",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/app-platform/servers/:id/resume",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/app-platform/servers/:id/suspend",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/app-platform/stackscript/sync",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/app-platform/status",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/admin/app-platform/status",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/app-platform/templates",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/app-platform/templates",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/app-platform/templates/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/admin/app-platform/templates/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/app-platform/templates/:id/clone",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/app-platform/templates/:id/permanent",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/app-platform/templates/:id/restore",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/app-platform/templates/reset-builtin",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/app-platform/templates/sync-builtin",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/automation/self-test",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/automation/tasks",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/automation/tasks/:id/run",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/automation/tasks/:id/runs",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/automation/tasks/:id/toggle",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/billing/analytics",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/billing/analytics/export",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/billing/disputes",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/billing/disputes",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/billing/disputes/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/billing/disputes/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/billing/dunning",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/billing/invoices",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/billing/invoices/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/billing/invoices/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/billing/invoices/:id/download",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/billing/invoices/:id/line-items",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/billing/invoices/:id/line-items/:itemId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/billing/invoices/:id/line-items/:itemId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/billing/invoices/:id/payments",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/billing/invoices/:id/payments",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/billing/invoices/generate-statements",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/billing/stats",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/billing/transactions",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/billing/transactions",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/billing/transactions/:transactionId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/billing/transactions/:transactionId/invoice",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/billing/transactions/bulk-adjust",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/billing/users",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/blog/categories",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/blog/categories",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/blog/categories/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/blog/categories/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/blog/categories/reorder",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/blog/posts",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/blog/posts",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/blog/posts/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/blog/posts/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/blog/posts/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/blog/posts/:id/cover-image",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/blog/posts/:id/cover-image",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/blog/posts/bulk-category",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/blog/posts/bulk-delete",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/blog/posts/bulk-status",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/blog/tags",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/blog/tags",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/blog/tags/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/blog/tags/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/category-mappings",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/category-mappings",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/category-mappings/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/category-mappings/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/category-mappings/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/category-mappings/enabled",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/category-mappings/reorder",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/category-mappings/sync",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/contact/categories",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/contact/categories",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/contact/categories/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/contact/categories/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/contact/categories/reorder",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/contact/methods",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/contact/methods",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/contact/methods/:method_type",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/contact/methods/:method_type",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/contact/methods/:method_type",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/contact/methods/reorder",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/coupons",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/coupons",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/coupons/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/coupons/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/coupons/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/admin/coupons/:id/enabled",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/coupons/system",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/admin/coupons/system",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/dashboard-widgets",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/dashboard-widgets",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/dashboard-widgets/items",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/dashboard-widgets/items",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/dashboard-widgets/items/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/admin/dashboard-widgets/items/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/dashboard-widgets/summary",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/documentation/articles",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/documentation/articles",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/documentation/articles/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/documentation/articles/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/documentation/articles/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/documentation/articles/:id/files",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/documentation/articles/reorder",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/documentation/categories",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/documentation/categories",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/documentation/categories/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/documentation/categories/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/documentation/categories/reorder",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/documentation/files/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/egress/execute",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/egress/history",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/egress/live-usage",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/egress/pricing",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/egress/pricing/:regionId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/egress/pricing/sync",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/egress/retry-failed",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/email-templates",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/email-templates",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/email-templates/:name",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/email-templates/:name",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/email-templates/:name",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/email-templates/:name/send-test",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/email-templates/preview",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/credentials",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/enhance/credentials",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/login-policy/admin-lockdown/list",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/enhance/login-policy/admin-lockdown/list",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/login-policy/admin-lockdown/status",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/enhance/login-policy/admin-lockdown/status",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/login-policy/email-blacklist",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/enhance/login-policy/email-blacklist",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/login-policy/email-whitelist",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/enhance/login-policy/email-whitelist",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/login-policy/ip-blacklist",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/enhance/login-policy/ip-blacklist",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/login-policy/ip-whitelist",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/enhance/login-policy/ip-whitelist",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/login-policy/log-settings",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/enhance/login-policy/log-settings",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/login-policy/prohibited-domains",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/enhance/login-policy/prohibited-domains",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/login-policy/settings",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/enhance/login-policy/settings",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/enhance/orgs/:orgId/sync-customer",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/plans",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/enhance/plans/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/enhance/plans/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/enhance/plans/:id/allowances",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/enhance/plans/:id/allowances/:name",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/enhance/plans/:id/resources",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/enhance/plans/:id/resources/:name",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/enhance/plans/:id/selections",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/enhance/plans/:id/selections/:name",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/enhance/plans/purge-orphans",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/enhance/plans/sync",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/reports/blocked-ips",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/reports/blocked-logins",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/servers",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/enhance/servers/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/servers/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/admin/enhance/servers/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/enhance/servers/:id/decommission",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/servers/:id/historic-stats",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/servers/:id/live-stats",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/enhance/servers/:id/modsec-conf",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/servers/:id/modsec-conf",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/enhance/servers/:id/modsec-conf",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/servers/:id/modsec-status",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/enhance/servers/:id/modsec-status",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/servers/:id/owasp",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/enhance/servers/:id/owasp",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/servers/:id/packages",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/enhance/servers/:id/packages",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/servers/:id/roles",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/enhance/servers/:id/roles/:role",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/servers/:id/roles/:role",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/admin/enhance/servers/:id/roles/:role",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/enhance/servers/:id/roles/:role",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/enhance/servers/:id/spam/ip-whitelist",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/servers/:id/spam/ip-whitelist",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/enhance/servers/:id/spam/ip-whitelist",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/servers/:id/spam/smtp-rate-limit",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/enhance/servers/:id/spam/smtp-rate-limit",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/servers/:id/spam/website-rate-limit",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/enhance/servers/:id/spam/website-rate-limit",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/servers/:id/status",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/enhance/servers/:id/status",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/servers/:id/webserver",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/enhance/servers/:id/webserver",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/servers/dns-pool",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/servers/groups",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/servers/install-cmd",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/servers/registration-key",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/status",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/admin/enhance/status",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/enhance/status/test",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/subscriptions",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/enhance/subscriptions/:id/invoice",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/enhance/subscriptions/:id/mark-canceled",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/enhance/subscriptions/:id/refund",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/enhance/subscriptions/:id/retry-billing",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/enhance/subscriptions/:id/suspend",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/enhance/subscriptions/:id/sync-status",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/enhance/subscriptions/:id/unsuspend",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/enhance/subscriptions/health",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/faq/categories",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/faq/categories",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/faq/categories/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/faq/categories/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/faq/categories/reorder",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/faq/items",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/faq/items",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/faq/items/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/faq/items/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/faq/items/reorder",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/faq/updates",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/faq/updates",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/faq/updates/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/faq/updates/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/faq/updates/reorder",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/fraud-checks",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/fraud-checks/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/fraud-checks/:id/review",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/fraud-checks/abuse-risk",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/fraud-checks/config",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/fraud-checks/config",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/fraud-checks/ip-decisions",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/fraud-checks/ip-decisions",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/fraud-checks/ip-decisions/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/admin/fraud-checks/ip-decisions/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/fraud-checks/stats/summary",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/github/commits",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/impersonation/exit",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/linode/account/invoices",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/linode/account/invoices/:invoiceId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/linode/account/invoices/:invoiceId/items",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/linode/account/maintenance",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/linode/account/oauth-clients",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/linode/account/payments",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/linode/account/users",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/linode/account/users/:username/grants",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/linode/capacity",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/linode/monitor/alert-channels",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/linode/monitor/alert-definitions",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/linode/monitor/dashboards",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/linode/status",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/admin/linode/status",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/networking/firewall-settings",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/networking/firewall-settings",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/networking/firewall-templates",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/networking/firewall-templates/:slug",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/networking/firewalls",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/networking/firewalls",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/networking/firewalls/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/networking/firewalls/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/networking/firewalls/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/networking/firewalls/:id/devices",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/networking/firewalls/:id/devices",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/networking/firewalls/:id/devices/:deviceId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/networking/firewalls/:id/history",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/networking/firewalls/:id/rules",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/networking/firewalls/:id/rules",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/networking/ips",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/networking/ips",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/networking/ips/:address",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/networking/ips/:address/rdns",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/networking/ips/:instanceId/:address",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/networking/ips/assign",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/networking/ips/share",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/networking/ipv6/pools",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/networking/ipv6/range-rdns",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/networking/ipv6/range-rdns-records",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/networking/ipv6/ranges",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/networking/ipv6/ranges",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/networking/ipv6/ranges/:range",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/networking/rdns",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/networking/rdns",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/networking/rdns-config",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/networking/rdns-config",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/networking/vlans",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/networking/vlans/:regionId/:label",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/notification-queue",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/notification-queue/:id/retry",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/notification-queue/retry-all-failed",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/organizations",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/organizations",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/organizations/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/organizations/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/organizations/:id/members",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/organizations/:id/members/:userId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/organizations/:id/members/:userId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/organizations/export",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/plans",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/plans",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/plans/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/plans/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/plans/bulk",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/platform/availability",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/platform/availability",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/platform/maintenance",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/platform/maintenance",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/platform/maintenance/code",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/platform/maintenance/code/regenerate",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/platform/region-labels",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/platform/region-labels/:regionId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/platform/region-labels/:regionId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/platform/region-labels/:regionId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/platform/region-labels/bulk",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/providers",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/providers",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/providers/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/providers/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/providers/:id/regions",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/providers/:id/regions",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/providers/:id/validate",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/providers/reorder",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/provisioning/jobs",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/provisioning/jobs/:id/cancel",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/provisioning/jobs/:id/dismiss",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/provisioning/jobs/:id/retry",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/provisioning/jobs/retry-all-failed",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/rate-limits/accounts/search",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/rate-limits/ip-activity",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/rate-limits/ip-activity/events",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/rate-limits/organizations/overrides",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/rate-limits/organizations/overrides",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/rate-limits/organizations/overrides/:organizationId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/rate-limits/organizations/search",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/rate-limits/overrides",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/rate-limits/overrides",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/rate-limits/overrides/:userId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/refunds",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/refunds",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/refunds/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/refunds/:id/cancel",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/refunds/:id/process",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/refunds/context",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/reports",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/reserved-ip-pricing",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/reserved-ip-pricing",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/reserved-ip-pricing/inventory",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/reserved-ip-pricing/sync",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/security-parity",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/security-parity",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/security-parity/backup/run",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/security/ip-ledger",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/servers",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/servers/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/servers/:id/boot",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/servers/:id/reboot",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/servers/:id/shutdown",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/servers/bulk-delete",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/servers/bulk-reboot",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/servers/bulk-shutdown",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/service-requests",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/service-requests",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/service-requests/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/service-requests/:id/approve",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/service-requests/:id/complete",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/service-requests/:id/reject",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/service-requests/services",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/sessions/:userId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/sessions/:userId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/sessions/:userId/:sessionId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/sessions/impersonations/:adminId/:targetUserId/end",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/sessions/impersonations/active",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/sessions/staff-online",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/slack-webhooks",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/slack-webhooks",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/slack-webhooks/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/slack-webhooks/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/slack-webhooks/:id/test",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/slack-webhooks/event-types",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/ssh-keys",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/ssh-keys",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/ssh-keys/:keyId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/ssh-keys/:keyId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/admin/ssh-keys/:keyId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/ssh-keys/bulk-delete",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/stackscripts/configs",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/stackscripts/configs",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/stackscripts/configs/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/stackscripts/configs/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/support-chat/status",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/admin/support-chat/status",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/tax-rules",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/tax-rules",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/tax-rules/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/tax-rules/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/tax-rules/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/admin/tax-rules/:id/enabled",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/tax-rules/system",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/admin/tax-rules/system",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/theme",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/theme",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/theme/branding",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/theme/favicon",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/theme/favicon",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/theme/logo",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/theme/logo",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/theme/presets",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/theme/presets/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/theme/style",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/tickets",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/tickets/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/tickets/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/admin/tickets/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/admin/tickets/:id/archive",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/tickets/:id/assignable-members",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/tickets/:id/attachments",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/tickets/:id/attachments",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/tickets/:id/attachments/:attachmentId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/tickets/:id/attachments/:attachmentId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/admin/tickets/:id/escalate",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/tickets/:id/replies",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/tickets/:id/replies",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/admin/tickets/:id/replies/:replyId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/admin/tickets/:id/status",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/tickets/:id/stream",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/tickets/bulk-assign",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/tickets/bulk-status",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/tickets/departments",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/tickets/departments",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/tickets/departments/:departmentId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/tickets/departments/:departmentId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/tickets/macros",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/tickets/macros",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/tickets/macros/:macroId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/tickets/macros/:macroId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/upstream/plans",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/upstream/regions",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/upstream/stackscripts",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/users",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/users/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/users/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/users/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/users/:id/detail",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/users/:id/impersonate",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/users/:id/status",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/users/:id/trust-score",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/users/:id/unlock",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/users/bulk-delete",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/users/bulk-role",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/users/bulk-status",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/users/export",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/users/impersonation/exit",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/users/search",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/volume-billing/pricing",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/volume-billing/pricing",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/volume-billing/targets",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/volume-billing/volumes",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/volume-billing/volumes",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/volume-billing/volumes/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/volume-billing/volumes/:id/attach",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/volume-billing/volumes/:id/billing",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/volume-billing/volumes/:id/detach",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/volume-billing/volumes/:id/resize",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/volume-billing/volumes/overview",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/webhooks",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/webhooks",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/admin/webhooks/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/admin/webhooks/:id",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/admin/webhooks/:id/test",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/admin/webhooks/event-types",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/announcements",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/api-keys",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/api-keys",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/api-keys/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/api-keys/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PATCH",
    "path": "/api/api-keys/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/auth/2fa/backup-codes/regenerate",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/auth/2fa/disable",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/auth/2fa/setup",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/auth/2fa/status",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/auth/2fa/verify",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/auth/api-keys",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/auth/api-keys",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/auth/api-keys/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/auth/api-keys/:id/rotate",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/auth/forgot-password",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/auth/login",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/auth/logout",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/auth/me",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/auth/password",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/auth/preferences",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/auth/profile",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/auth/refresh",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/auth/register",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/auth/resend-verification",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/auth/reset-password",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/auth/sessions",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/auth/sessions",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/auth/sessions/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/auth/switch-organization",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/auth/verify-email",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/auth/verify-password",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/blog/categories",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/blog/images/:filename",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/blog/posts",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/blog/posts/:year/:slug",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/blog/tags",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/changelog",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/contact",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/contact/config",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/documentation/articles/:slug",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/documentation/categories",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/documentation/categories/:slug",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/documentation/files/:id",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/egress/admin/billing/run",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/egress/admin/credits/:orgId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/egress/admin/credits/:orgId",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/egress/admin/credits/:orgId/balance",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/egress/admin/settings/packs",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/egress/admin/settings/packs",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/egress/credits",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/egress/credits/history",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/egress/credits/packs",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/egress/credits/purchase/wallet",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/egress/credits/refund/wallet",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/egress/credits/wallet-balance",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/egress/usage/:vpsId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/egress/usage/:vpsId/summary",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/faq/categories",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/faq/updates",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/firewalls",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/firewalls",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/firewalls/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/firewalls/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/firewalls/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/firewalls/:id/devices",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/firewalls/:id/devices",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/firewalls/:id/devices/:deviceId",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/firewalls/:id/rules",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/firewalls/:id/rules",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/firewalls/:id/rules/:index",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/health",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/health/config-validation",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/health/detailed",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/health/metrics",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/health/organizations",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/health/platform-stats",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/health/rate-limiting",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/health/stats",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/health/status",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/health/uptime",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/hosting/apps/:id/apps",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/apps/:id/apps",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/apps/:id/apps/:appId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/apps/:id/installable",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/backups/:id/backup-status",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/backups/:id/backup/download",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/backups/:id/backup/upload",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/backups/:id/backups",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/backups/:id/backups",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/backups/:id/backups-disabled",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/backups/:id/backups-disabled",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/backups/:id/backups/:backupId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/backups/:id/backups/:backupId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/backups/:id/backups/:backupId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/backups/:id/backups/:backupId/directory-tree",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/backups/:id/backups/:backupId/restore-status",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/cron/:id/container-cron-enabled",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/cron/:id/container-cron-enabled",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/cron/:id/crontab",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/cron/:id/crontab",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PATCH",
    "path": "/api/hosting/cron/:id/crontab",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/dns/:id/cloudflare",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/dns/:id/cloudflare",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/dns/:id/cloudflare/:keyId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/dns/:id/cloudflare/:keyId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/dns/:id/domains",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/dns/:id/domains",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/dns/:id/domains/:domainId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/dns/:id/domains/:domainId/cloudflare",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/dns/:id/domains/:domainId/cloudflare",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/dns/:id/domains/:domainId/cloudflare",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/dns/:id/domains/:domainId/cloudflare/nameservers",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/dns/:id/domains/:domainId/dns",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PATCH",
    "path": "/api/hosting/dns/:id/domains/:domainId/dns",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/dns/:id/domains/:domainId/dns-query",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/dns/:id/domains/:domainId/dns/records",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/dns/:id/domains/:domainId/dns/records/:recordId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PATCH",
    "path": "/api/hosting/dns/:id/domains/:domainId/dns/records/:recordId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/dns/:id/domains/:domainId/dnssec",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/dns/:id/domains/:domainId/dnssec",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/dns/:id/domains/primary",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/email/:id/domains",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/email/:id/emails",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/email/:id/emails",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/email/:id/emails/:emailAddress",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/email/:id/emails/:emailAddress",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PATCH",
    "path": "/api/hosting/email/:id/emails/:emailAddress",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/email/:id/emails/:emailAddress/autoresponder",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/email/:id/emails/:emailAddress/autoresponder",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/email/:id/emails/:emailAddress/autoresponder",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/email/:id/emails/:emailAddress/client-conf",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/email/:id/emails/:emailAddress/spam-thresholds",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/email/:id/emails/:emailAddress/spam-thresholds",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/email/:id/emails/:emailAddress/sso",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/ftp/:id/ftp-users",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/ftp/:id/ftp-users",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/ftp/:id/ftp-users/:username",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PATCH",
    "path": "/api/hosting/ftp/:id/ftp-users/:username",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/joomla/:id/joomla",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/joomla/:id/joomla/:appId/info",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/joomla/:id/joomla/:appId/users",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/joomla/:id/joomla/:appId/users",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/joomla/:id/joomla/:appId/users/:username",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PATCH",
    "path": "/api/hosting/joomla/:id/joomla/:appId/users/:username",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/mysql/:id/mysql-dbs",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/mysql/:id/mysql-dbs",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/mysql/:id/mysql-dbs/:dbName",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/mysql/:id/mysql-dbs/:dbName/sql",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/mysql/:id/mysql-dbs/:dbName/sql",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/mysql/:id/mysql-dbs/:dbName/sso",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/mysql/:id/mysql-users",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/mysql/:id/mysql-users",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/mysql/:id/mysql-users/:username",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/mysql/:id/mysql-users/:username",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/mysql/:id/mysql-users/:username/access-hosts",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/mysql/:id/mysql-users/:username/access-hosts",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/mysql/:id/mysql-users/:username/privileges",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/nameservers",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/node/:id/node/possible-versions",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/node/:id/node/versions",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/node/:id/node/versions",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/node/:id/node/versions/default",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/node/:id/nvm",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/node/:id/persistent-apps",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/node/:id/persistent-apps",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/node/:id/persistent-apps/:appId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PATCH",
    "path": "/api/hosting/node/:id/persistent-apps/:appId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/node/:id/persistent-apps/:appId/log",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/openclaw/:id/devices",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/openclaw/:id/devices/approve",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/openclaw/:id/info",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/openclaw/:id/models",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/openclaw/:id/provider-keys",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/openclaw/:id/provider-keys",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/openclaw/:id/rotate-token",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/openclaw/:id/sso",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/plans",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/postgresql/:id/postgresql-dbs",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/postgresql/:id/postgresql-dbs",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/postgresql/:id/postgresql-dbs/:dbName",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/postgresql/:id/postgresql-users",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/postgresql/:id/postgresql-users",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/postgresql/:id/postgresql-users/:username",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PATCH",
    "path": "/api/hosting/postgresql/:id/postgresql-users/:username",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/postgresql/:id/postgresql-users/:username/privileges",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/postgresql/:id/postgresql-users/:username/privileges/:dbName",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/purchase",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/regions",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/services",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/services/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/services/:id/bandwidth",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/services/:id/billing",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/services/:id/cancel",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/services/:id/convert-trial",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/services/:id/database-capabilities",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/services/:id/push-live",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/services/:id/service-requests",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/services/:id/service-requests",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/ssh/:id/ssh-keys",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/ssh/:id/ssh-keys",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/ssh/:id/ssh-keys/:keyId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PATCH",
    "path": "/api/hosting/ssh/:id/ssh-keys/:keyId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/ssh/:id/ssh-password",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/ssl/:id/domains/:domainId/force_ssl",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/ssl/:id/domains/:domainId/mail_ssl",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/ssl/:id/domains/:domainId/mail_ssl",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/ssl/:id/domains/:domainId/mail_ssl/upload",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/ssl/:id/domains/:domainId/ssl",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/ssl/:id/domains/:domainId/ssl",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/ssl/:id/domains/:domainId/ssl/upload",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/sso",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/staging-domain",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/staging-subdomain",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/status",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/web/:id/domains/:domainId/mail-ssl",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/web/:id/domains/:domainId/modsec-status",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/web/:id/domains/:domainId/modsec-status",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/web/:id/domains/:domainId/nginx-fastcgi",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/web/:id/domains/:domainId/nginx-fastcgi",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/web/:id/domains/:domainId/nginx-fastcgi",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/web/:id/domains/:domainId/nginx-fastcgi/excluded-paths",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/web/:id/domains/:domainId/nginx-fastcgi/excluded-paths",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/web/:id/domains/:domainId/nginx-fastcgi/excluded-paths",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/web/:id/domains/:domainId/vhost",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/web/:id/domains/:domainId/vhost",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/web/:id/domains/:domainId/vhost",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/web/:id/domains/:domainId/webserver-rewrites",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/web/:id/domains/:domainId/webserver-rewrites",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/web/:id/domains/:domainId/webserver-rewrites",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/web/:id/file-manager",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/web/:id/htaccess",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PATCH",
    "path": "/api/hosting/web/:id/htaccess",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/web/:id/htaccess/ips",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/web/:id/htaccess/ips",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/web/:id/ioncube",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/web/:id/ioncube",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/web/:id/metrics",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/web/:id/php",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/web/:id/php",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/web/:id/php/error-log",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/web/:id/php/extensions",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/web/:id/php/extensions/:name",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/web/:id/php/extensions/:name",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/web/:id/php/extensions/available",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/web/:id/php/extensions/built-in",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/web/:id/php/ini",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/web/:id/php/ini/:key",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/web/:id/php/ini/:key",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/web/:id/php/restart",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/web/:id/redis",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/web/:id/redis",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/web/:id/webserver-kind",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/web/:id/website",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PATCH",
    "path": "/api/hosting/web/:id/website",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/web/:id/website",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/wordpress/:id/wordpress",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/assets/lookup",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/maintenance-mode",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/maintenance-mode",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/plugins",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/plugins",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/plugins/:pluginId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PATCH",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/plugins/:pluginId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PATCH",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/plugins/:pluginId/version",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/settings",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PATCH",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/settings",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/themes",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/themes",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/themes/:themeId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/themes/:themeId/activate",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PATCH",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/themes/:themeId/auto-update",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/themes/:themeId/update",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/users",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/users",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/users/:userId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PATCH",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/users/:userId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/users/:userId/sso",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/version",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PATCH",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/version",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/wp-config",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/wordpress/:id/wordpress/:appId/wp-config/:wpOption",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/wordpress/catalog/plugins",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/hosting/wordpress/catalog/themes",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/invoices",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/invoices/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/invoices/:id/download",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/invoices/from-billing-cycles",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/invoices/from-hosting-cycles",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/invoices/from-transaction/:transactionId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/invoices/from-transactions",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/notes/organizations",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/notes/personal",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/notes/personal",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/notes/personal/:noteId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/notes/personal/:noteId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/notes/personal/:noteId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/notifications",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/notifications/:id/read",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/notifications/read-all",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/notifications/stream",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/notifications/unread",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/notifications/unread-count",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/organizations",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/organizations/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/organizations/:id/egress",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/organizations/:id/egress/credits",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/organizations/:id/egress/credits/packs",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/organizations/:id/invitations",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/organizations/:id/members",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/organizations/:id/members",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/organizations/:id/members/:userId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/organizations/:id/members/:userId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/organizations/:id/members/invite",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/organizations/:id/notes",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/organizations/:id/notes",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/organizations/:id/notes/:noteId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/organizations/:id/notes/:noteId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/organizations/:id/notes/:noteId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/organizations/:id/roles",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/organizations/:id/roles",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/organizations/:id/roles/:roleId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/organizations/:id/roles/:roleId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/organizations/all",
    "protected": true,
    "admin": true,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/organizations/invitations/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/organizations/invitations/:token",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/organizations/invitations/:token/accept",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/organizations/invitations/:token/decline",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/organizations/resources",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/payments/billing/summary",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/payments/checkout-options",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/payments/create-payment",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/payments/history",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/payments/payram/config",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/payments/payram/intents/:referenceId/status",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/payments/payram/intents/latest",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/payments/payram/webhook",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/payments/quote",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/payments/refund",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/payments/transactions/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/payments/volumes",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/payments/wallet/balance",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/payments/wallet/transactions",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/platform/agent/bootstrap.sh",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/platform/agent/bundle.js",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/platform/agent/enroll",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/agent/unit",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/platform/apps/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/apps/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/platform/apps/:id/crons",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/platform/apps/:id/crons",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/platform/apps/:id/crons/:cronId",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/platform/apps/:id/crons/:cronId",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/platform/apps/:id/deploy",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/platform/apps/:id/deploy-webhook",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/apps/:id/deploy-webhook",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/platform/apps/:id/deploy-webhook/rotate",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/apps/:id/deployments",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/platform/apps/:id/deployments/:deploymentId/cancel",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/apps/:id/deployments/:deploymentId/logs/stream",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/platform/apps/:id/deployments/:deploymentId/rollback",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/apps/:id/domains",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/platform/apps/:id/domains",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/apps/:id/env",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PATCH",
    "path": "/api/platform/apps/:id/env",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/apps/:id/health",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PATCH",
    "path": "/api/platform/apps/:id/limits",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/apps/:id/logs",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/platform/apps/:id/logs/stream",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/platform/apps/:id/restart",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/platform/apps/:id/restart-policy",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/platform/apps/:id/source",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/platform/apps/:id/start",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/platform/apps/:id/stop",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/billing/cycles",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/platform/deploy/:appId",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/deployments/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/platform/domains/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "PATCH",
    "path": "/api/platform/domains/:id/options",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/platform/domains/:id/primary",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/platform/domains/:id/verify",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/firewalls",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/platform/github",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/github/branches",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/platform/github/callback",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/platform/github/install-url",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/platform/github/repos",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/platform/github/status",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/platform/github/webhook",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/jobs/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/platform/jobs/:id/cancel",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/jobs/:id/result",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/platform/plans",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/platform/regions",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/platform/servers",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/platform/servers",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/servers/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/platform/servers/:id/apps",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/apps",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/servers/:id/backups",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/backups/:backupId/restore",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/backups/disable",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/backups/enable",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/backups/schedule",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/backups/snapshot",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/boot",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/cancel",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/servers/:id/firewalls",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/firewalls",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/firewalls/:firewallId/rules",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/platform/servers/:id/firewalls/:firewallId/rules",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/platform/servers/:id/firewalls/:firewallId/rules/:index",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/health-check",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/platform/servers/:id/images",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/servers/:id/images",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/images/pull",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/servers/:id/ipv6",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/ipv6/assign",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/servers/:id/jobs",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/platform/servers/:id/logs/download",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/platform/servers/:id/logs/stream",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/platform/servers/:id/metrics",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/platform/servers/:id/metrics/history",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/metrics/refresh",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/prune",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/reboot",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/reinstall-agent",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/resize",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/shutdown",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/servers/:id/ssh-target",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/update",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/servers/:id/volumes",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/volumes",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/platform/servers/:id/volumes/:volId",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/volumes/:volId/detach",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/volumes/:volId/resize",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/platform/servers/:id/volumes/attach",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/status",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/platform/store",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/platform/store/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/platform/store/:id/install",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/platform/volumes",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/platform/volumes/:volId",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/platform/volumes/:volId/resize",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/pricing",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/pricing/category-mappings",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/pricing/fx",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/pricing/hosting",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/pricing/platform",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/pricing/public-regions",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/pricing/vps",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/reserved-ips",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/reserved-ips",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/reserved-ips/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/reserved-ips/regions",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/site-status",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/ssh-keys",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/ssh-keys",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/ssh-keys/:keyId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/support/chat",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/support/chat/escalate",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/support/chat/status",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/support/departments",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/support/guest/:token",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/support/guest/:token/replies",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/support/guest/:token/satisfaction",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/support/tickets",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/support/tickets",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/support/tickets/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/support/tickets/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/support/tickets/:id/assign",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/support/tickets/:id/attachments",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/support/tickets/:id/attachments",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/support/tickets/:id/attachments/:attachmentId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/support/tickets/:id/attachments/:attachmentId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/support/tickets/:id/priority",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/support/tickets/:id/reopen-request",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/support/tickets/:id/replies",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/support/tickets/:id/replies",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/support/tickets/:id/replies/:replyId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/support/tickets/:id/replies/:replyId",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/support/tickets/:id/satisfaction",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/support/tickets/:id/status",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/support/tickets/:id/stream",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/theme",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/theme/assets/:filename",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/vps",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/vps",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/vps/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/vps/:id",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/vps/:id/activity",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/backups/:backupId/restore",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/backups/disable",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/backups/enable",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/backups/schedule",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/backups/snapshot",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/boot",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/vps/:id/disks",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/disks",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/vps/:id/disks/:diskId",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/vps/:id/disks/:diskId",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/vps/:id/disks/:diskId",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/disks/:diskId/clone",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/disks/:diskId/password",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/disks/:diskId/resize",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/vps/:id/firewalls",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/firewalls",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/firewalls/:firewallId/rules",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/vps/:id/firewalls/:firewallId/rules",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/vps/:id/firewalls/:firewallId/rules/:index",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/firewalls/attach",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/firewalls/detach",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/vps/:id/hostname",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/vps/:id/networking/ipv6-rdns-records",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/networking/rdns",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/vps/:id/notes",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "PUT",
    "path": "/api/vps/:id/notes",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/vps/:id/os-disk",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/reboot",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/rebuild",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/rescue",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/rescue/exit",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/resize",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/vps/:id/service-requests",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/service-requests",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/shutdown",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/ssh/:sessionId/disconnect",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/ssh/:sessionId/input",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/ssh/:sessionId/resize",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/vps/:id/ssh/:sessionId/stream",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/ssh/connect",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/vps/:id/volumes",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/volumes",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "DELETE",
    "path": "/api/vps/:id/volumes/:volId",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/volumes/:volId/detach",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/volumes/:volId/resize",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/:id/volumes/attach",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "PUT",
    "path": "/api/vps/:id/watchdog",
    "protected": true,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "GET",
    "path": "/api/vps/apps",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/vps/firewalls",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/vps/images",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/vps/networking/config",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/vps/plans",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/vps/providers",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/vps/providers/:providerId/plans/:regionId",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/vps/providers/:providerId/regions",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/vps/providers/:providerId/ssh-keys",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/vps/stackscripts",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/vps/stats/uptime-summary",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/vps/uptime-summary",
    "protected": true,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "GET",
    "path": "/api/vps/volumes",
    "protected": false,
    "admin": false,
    "dashboardOnly": false,
    "client": true
  },
  {
    "method": "DELETE",
    "path": "/api/vps/volumes/:volId",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  },
  {
    "method": "POST",
    "path": "/api/vps/volumes/:volId/resize",
    "protected": false,
    "admin": false,
    "dashboardOnly": true,
    "client": false
  }
];
