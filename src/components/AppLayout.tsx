import React, { useEffect, useMemo, useState, useCallback } from "react";
import { AppSidebar } from "./AppSidebar";
import { AppTopBar } from "./AppTopBar";
import {
  SidebarProvider,
  SidebarInset,
} from "@/components/ui/sidebar";
import { CommandPalette } from "@/components/layout/CommandPalette";
import { ValidationPatterns } from "@/lib/validation";
import { getWorkspaceTitle } from "@/lib/workspaceTitle";
import {
  BreadcrumbProvider,
  useBreadcrumb,
} from "@/contexts/BreadcrumbContext";
import { useLocation } from "react-router-dom";

const NESTED_INSTANCE_SIDEBAR_WIDTH =
  "calc(var(--sidebar-width-icon) + 13.75rem)";

interface AppLayoutProps {
  children: React.ReactNode;
}

const AppLayout: React.FC<AppLayoutProps> = ({ children }) => {
  const location = useLocation();
  const { dynamicOverrides, workspaceBanner } = useBreadcrumb();
  const [commandOpen, setCommandOpen] = useState(false);

  const workspaceTitle = useMemo(
    () => getWorkspaceTitle(location.pathname, dynamicOverrides),
    [location.pathname, dynamicOverrides],
  );

  const getSidebarPreference = useCallback(() => {
    if (typeof window === "undefined") {
      return true;
    }

    const cookie = document.cookie
      .split("; ")
      .find((row) => row.startsWith("sidebar_state="));

    return cookie ? cookie.split("=")[1] !== "false" : true;
  }, []);

  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(() =>
    getSidebarPreference(),
  );

  const isNestedInstanceRoute = useMemo(() => {
    const vpsMatch = location.pathname.match(/^\/vps\/([^/]+)/);
    if (vpsMatch?.[1] && ValidationPatterns.uuid.test(vpsMatch[1])) {
      return true;
    }
    const platformMatch = location.pathname.match(/^\/app-platform\/([^/]+)/);
    const platformId = platformMatch?.[1];
    if (!platformId || platformId === "new" || platformId === "store") {
      return false;
    }
    return ValidationPatterns.uuid.test(platformId);
  }, [location.pathname]);

  useEffect(() => {
    if (isNestedInstanceRoute) {
      setIsSidebarOpen(true);
    }
  }, [isNestedInstanceRoute]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setCommandOpen((open) => !open);
      }
    };

    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, []);

  return (
    <SidebarProvider
      defaultOpen={isSidebarOpen}
      open={isSidebarOpen}
      onOpenChange={setIsSidebarOpen}
      className="dashboard-app-shell"
      style={
        isNestedInstanceRoute
          ? ({ "--sidebar-width": NESTED_INSTANCE_SIDEBAR_WIDTH } as React.CSSProperties)
          : undefined
      }
    >
      <AppSidebar onOpenCommand={() => setCommandOpen(true)} />
      <SidebarInset className="overflow-hidden md:peer-data-[variant=inset]:border">
        <AppTopBar onOpenCommand={() => setCommandOpen(true)} />

        <div className="terminal-main-scroll flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto">
          <div className="flex min-h-full flex-col">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-6">
              <h1 className="min-w-0 truncate text-lg font-semibold tracking-tight">
                {workspaceTitle}
              </h1>
              {workspaceBanner ? (
                <div className="flex min-w-0 shrink-0 items-center">
                  {workspaceBanner}
                </div>
              ) : null}
            </div>
            <div className="flex min-w-0 w-full max-w-full flex-1 flex-col gap-4 overflow-x-hidden p-3 pt-3 sm:p-4 sm:pt-4 md:p-6 md:pt-5">
              <main className="flex min-w-0 w-full flex-1 flex-col">
                {children}
              </main>
            </div>
          </div>
        </div>

        <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} />
      </SidebarInset>
    </SidebarProvider>
  );
};

const AppLayoutWithProvider: React.FC<AppLayoutProps> = ({ children }) => {
  return (
    <BreadcrumbProvider>
      <AppLayout>{children}</AppLayout>
    </BreadcrumbProvider>
  );
};

export default AppLayoutWithProvider;
