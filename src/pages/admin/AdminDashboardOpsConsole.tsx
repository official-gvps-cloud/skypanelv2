/**
 * Admin landing — WiseCP-style cockpit.
 * 8-figure stat strip + per-staff reorderable widget grid.
 */
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LayoutDashboard, RefreshCw, SlidersHorizontal } from "lucide-react";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { BRAND_NAME } from "@/lib/brand";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AutoRefreshSelect } from "@/components/admin/AutoRefreshSelect";
import { AdminPage } from "@/components/admin/AdminPage";
import {
  DASHBOARD_AUTO_REFRESH_STORAGE_KEY,
  autoRefreshIntervalToMs,
  useAutoRefreshInterval,
} from "@/hooks/useAutoRefreshInterval";
import { StatStrip } from "@/components/admin/dashboard/StatStrip";
import { WidgetGrid } from "@/components/admin/dashboard/WidgetGrid";
import {
  DEFAULT_WIDGET_LAYOUT,
  WIDGET_CATALOG,
} from "@/components/admin/dashboard/catalog";
import {
  adminDashboardKeys,
  type AdminDashboardItemsPayload,
  type AdminDashboardSummary,
  type AdminWidgetLayoutItem,
} from "@/components/admin/dashboard/types";

const EMPTY_ITEMS_PAYLOAD: AdminDashboardItemsPayload = {
  items: [],
  tickets: [],
  clients: [],
};

export function AdminDashboardOpsConsole() {
  const queryClient = useQueryClient();
  const { autoRefreshInterval, setAutoRefreshInterval } = useAutoRefreshInterval(
    DASHBOARD_AUTO_REFRESH_STORAGE_KEY,
  );

  const layoutQuery = useQuery({
    queryKey: adminDashboardKeys.layout(),
    queryFn: async () => {
      try {
        const data = await apiClient.get<{ layout: AdminWidgetLayoutItem[] }>(
          "/admin/dashboard-widgets",
        );
        return Array.isArray(data.layout) ? data.layout : DEFAULT_WIDGET_LAYOUT;
      } catch {
        return DEFAULT_WIDGET_LAYOUT;
      }
    },
    staleTime: 60_000,
  });

  const summaryQuery = useQuery({
    queryKey: adminDashboardKeys.summary(),
    queryFn: async () => {
      const data = await apiClient.get<{ summary: AdminDashboardSummary }>(
        "/admin/dashboard-widgets/summary",
      );
      return data.summary;
    },
    refetchInterval: autoRefreshIntervalToMs(autoRefreshInterval),
    staleTime: 15_000,
  });

  const itemsQuery = useQuery({
    queryKey: adminDashboardKeys.items(),
    queryFn: async () => {
      const data = await apiClient.get<AdminDashboardItemsPayload>(
        "/admin/dashboard-widgets/items",
      );
      return {
        items: Array.isArray(data.items) ? data.items : EMPTY_ITEMS_PAYLOAD.items,
        tickets: Array.isArray(data.tickets)
          ? data.tickets
          : EMPTY_ITEMS_PAYLOAD.tickets,
          clients: Array.isArray(data.clients)
          ? data.clients
          : EMPTY_ITEMS_PAYLOAD.clients,
      };
    },
    refetchInterval: autoRefreshIntervalToMs(autoRefreshInterval),
    staleTime: 15_000,
  });

  const saveLayout = useMutation({
    mutationFn: async (layout: AdminWidgetLayoutItem[]) => {
      const data = await apiClient.put<{ layout: AdminWidgetLayoutItem[] }>(
        "/admin/dashboard-widgets",
        { layout },
      );
      return data.layout;
    },
    onSuccess: (layout) => {
      queryClient.setQueryData(adminDashboardKeys.layout(), layout);
    },
    onError: () => {
      toast.error("Could not save dashboard layout.");
      void queryClient.invalidateQueries({ queryKey: adminDashboardKeys.layout() });
    },
  });

  const layout = layoutQuery.data ?? DEFAULT_WIDGET_LAYOUT;
  const itemPayload = itemsQuery.data ?? EMPTY_ITEMS_PAYLOAD;

  const [manualRefreshing, setManualRefreshing] = useState(false);
  const handleRefresh = async () => {
    setManualRefreshing(true);
    try {
      await Promise.all([summaryQuery.refetch(), itemsQuery.refetch()]);
    } finally {
      setManualRefreshing(false);
    }
  };

  const persist = (next: AdminWidgetLayoutItem[]) => {
    queryClient.setQueryData(adminDashboardKeys.layout(), next);
    saveLayout.mutate(next);
  };

  const toggleWidget = (id: AdminWidgetLayoutItem["id"], visible: boolean) => {
    persist(
      layout.map((item) => (item.id === id ? { ...item, visible } : item)),
    );
  };

  const visibleCount = useMemo(
    () => layout.filter((item) => item.visible).length,
    [layout],
  );

  return (
    <AdminPage
      description={`Operations cockpit for ${BRAND_NAME}. Figures reuse live billing, tickets, sessions, and catalog data. Drag widgets to reorder; hide what you do not need.`}
      toolbar={
        <>
          <AutoRefreshSelect
            value={autoRefreshInterval}
            onValueChange={setAutoRefreshInterval}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={manualRefreshing}
          >
            <RefreshCw
              className={`size-3.5 ${manualRefreshing ? "animate-spin" : ""}`}
            />
            Refresh
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" size="sm">
                <SlidersHorizontal className="size-3.5" />
                Customize
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>
                Widgets ({visibleCount} shown)
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {WIDGET_CATALOG.map((item) => {
                const current = layout.find((row) => row.id === item.id);
                return (
                  <DropdownMenuCheckboxItem
                    key={item.id}
                    checked={current?.visible !== false}
                    onCheckedChange={(checked) =>
                      toggleWidget(item.id, checked === true)
                    }
                    onSelect={(event) => event.preventDefault()}
                  >
                    {item.title}
                  </DropdownMenuCheckboxItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      }
    >
      <div className="flex min-w-0 w-full flex-col gap-6 pb-6">
        <StatStrip
          summary={summaryQuery.data}
          isLoading={summaryQuery.isLoading}
        />
        {visibleCount === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 border border-dashed border-border py-16 text-center">
            <LayoutDashboard className="size-8 text-muted-foreground" />
            <p className="text-sm font-medium">All widgets are hidden</p>
            <p className="text-sm text-muted-foreground">
              Use Customize to show the cockpit cards again.
            </p>
          </div>
        ) : (
          <WidgetGrid
            layout={layout}
            summary={summaryQuery.data}
            items={itemPayload.items}
            tickets={itemPayload.tickets}
            clients={itemPayload.clients}
            isLoading={summaryQuery.isLoading}
            itemsLoading={itemsQuery.isLoading}
            onReorder={persist}
          />
        )}
      </div>
    </AdminPage>
  );
}

export default AdminDashboardOpsConsole;
