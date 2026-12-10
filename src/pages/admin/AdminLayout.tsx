import { Suspense, useEffect } from "react";
import { Outlet, useLocation, useNavigate, Navigate, useParams } from "react-router-dom";

import { Card, CardContent } from "@/components/ui/card";
import { resolveAdminHashRedirect } from "@/lib/adminLegacyRedirects";

function AdminSectionFallback() {
  return (
    <Card className="border-dashed border-border">
      <CardContent className="flex min-h-[160px] items-center justify-center text-sm text-muted-foreground">
        Loading section...
      </CardContent>
    </Card>
  );
}

/**
 * Redirects legacy `/admin#section` (and `/admin` + hash) to nested paths.
 * Renders nothing when there is no hash to rewrite.
 */
export function AdminLegacyHashRedirect() {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const hashRaw = location.hash ? location.hash.slice(1) : "";
    if (!hashRaw) return;

    const target = resolveAdminHashRedirect(hashRaw, location.search);
    if (!target) {
      // Unknown hash on /admin → drop hash, stay on dashboard
      if (location.pathname.replace(/\/+$/, "") === "/admin") {
        navigate({ pathname: "/admin", search: location.search }, { replace: true });
      }
      return;
    }

    navigate(
      {
        pathname: target.pathname,
        search: target.search ?? "",
        hash: "",
      },
      { replace: true },
    );
  }, [location.hash, location.pathname, location.search, navigate]);

  return null;
}

/** `/admin/user/:id` → `/admin/customers/users/:id` */
export function AdminLegacyUserRedirect() {
  const { id } = useParams<{ id: string }>();
  if (!id) return <Navigate to="/admin/customers/users" replace />;
  return <Navigate to={`/admin/customers/users/${id}`} replace />;
}

/**
 * Admin nested-route shell. AppLayout / TerminalPanel wrap this via AdminRoute.
 * No data fetching — sections own their own queries/state.
 */
export default function AdminLayout() {
  return (
    <div className="flex min-h-0 min-w-0 w-full max-w-full flex-1 flex-col gap-6 px-1 sm:px-0">
      <AdminLegacyHashRedirect />
      <Suspense fallback={<AdminSectionFallback />}>
        <Outlet />
      </Suspense>
    </div>
  );
}
