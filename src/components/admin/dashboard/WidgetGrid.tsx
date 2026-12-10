import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MeasuringStrategy,
  PointerSensor,
  closestCorners,
  defaultDropAnimationSideEffects,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
  type DropAnimation,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import { GripVertical } from "lucide-react";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type {
  AdminDashboardItem,
  AdminDashboardItemsPayload,
  AdminDashboardSummary,
  AdminDashboardWidgetId,
  AdminWidgetLayoutItem,
} from "./types";
import { WIDGET_CATALOG_BY_ID } from "./catalog";
import {
  BestSellersWidget,
  ClientsOnlineWidget,
  LatestOrdersWidget,
  OrdersChartWidget,
  PendingTicketsWidget,
  StaffOnlineWidget,
  UpcomingInvoicesWidget,
} from "./widgets";
import {
  NotesWidget,
  RemindersWidget,
  TasksWidget,
} from "./StaffItemWidgets";

const EMPTY_LAYOUT: AdminWidgetLayoutItem[] = [];
const EMPTY_ITEMS: AdminDashboardItem[] = [];
const EMPTY_TICKETS: AdminDashboardItemsPayload["tickets"] = [];
const EMPTY_CLIENTS: AdminDashboardItemsPayload["clients"] = [];

const dropAnimation: DropAnimation = {
  sideEffects: defaultDropAnimationSideEffects({
    styles: { active: { opacity: "0.5" } },
  }),
};

interface WidgetGridProps {
  layout: AdminWidgetLayoutItem[] | undefined;
  summary?: AdminDashboardSummary;
  items?: AdminDashboardItem[];
  tickets?: AdminDashboardItemsPayload["tickets"];
  clients?: AdminDashboardItemsPayload["clients"];
  isLoading?: boolean;
  itemsLoading?: boolean;
  onReorder: (next: AdminWidgetLayoutItem[]) => void;
}

function OverlayCard({ id }: { id: AdminDashboardWidgetId }) {
  const meta = WIDGET_CATALOG_BY_ID[id];
  const Icon = meta.icon;
  return (
    <Card className="min-w-[16rem] cursor-grabbing shadow-lg">
      <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0">
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <Icon className="size-4 text-muted-foreground" />
            {meta.title}
          </CardTitle>
          <CardDescription className="mt-1">{meta.description}</CardDescription>
        </div>
        <GripVertical className="size-4 text-muted-foreground" />
      </CardHeader>
    </Card>
  );
}

export function WidgetGrid({
  layout,
  summary,
  items,
  tickets,
  clients,
  isLoading,
  itemsLoading,
  onReorder,
}: WidgetGridProps) {
  const navigate = useNavigate();
  const rows = layout ?? EMPTY_LAYOUT;
  const itemList = items ?? EMPTY_ITEMS;
  const ticketList = tickets ?? EMPTY_TICKETS;
  const clientList = clients ?? EMPTY_CLIENTS;
  const [activeId, setActiveId] = useState<UniqueIdentifier | null>(null);

  const visible = useMemo(
    () => rows.filter((item) => item.visible),
    [rows],
  );
  const visibleIds = useMemo(
    () => visible.map((item) => item.id),
    [visible],
  );
  const reminders = useMemo(
    () => itemList.filter((item) => item.type === "reminder"),
    [itemList],
  );
  const tasks = useMemo(
    () => itemList.filter((item) => item.type === "task"),
    [itemList],
  );
  const notes = useMemo(
    () => itemList.filter((item) => item.type === "note"),
    [itemList],
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const go = (path?: string) => {
    if (path) navigate(path);
  };

  const onDragStart = (event: DragStartEvent) => {
    setActiveId(event.active.id);
  };

  const onDragCancel = () => {
    setActiveId(null);
  };

  const onDragEnd = (event: DragEndEvent) => {
    setActiveId(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = visibleIds.indexOf(active.id as AdminDashboardWidgetId);
    const newIndex = visibleIds.indexOf(over.id as AdminDashboardWidgetId);
    if (oldIndex < 0 || newIndex < 0) return;
    const nextVisible = arrayMove(visibleIds, oldIndex, newIndex);
    const hidden = rows.filter((item) => !item.visible).map((item) => item.id);
    const next: AdminWidgetLayoutItem[] = [
      ...nextVisible.map((id, order) => ({ id, visible: true, order })),
      ...hidden.map((id, index) => ({
        id,
        visible: false,
        order: nextVisible.length + index,
      })),
    ];
    onReorder(next);
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      autoScroll={{ threshold: { x: 0.12, y: 0.12 } }}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={onDragCancel}
    >
      <SortableContext items={visibleIds} strategy={rectSortingStrategy}>
        <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
          {visible.map((item) => {
            const meta = WIDGET_CATALOG_BY_ID[item.id];
            const onOpen = meta.href ? () => go(meta.href) : undefined;
            switch (item.id) {
              case "orders_chart":
                return (
                  <OrdersChartWidget
                    key={item.id}
                    summary={summary}
                    isLoading={isLoading}
                    onOpen={onOpen}
                  />
                );
              case "best_sellers":
                return (
                  <BestSellersWidget
                    key={item.id}
                    summary={summary}
                    isLoading={isLoading}
                    onOpen={onOpen}
                  />
                );
              case "latest_orders":
                return (
                  <LatestOrdersWidget
                    key={item.id}
                    summary={summary}
                    isLoading={isLoading}
                    onOpen={onOpen}
                  />
                );
              case "pending_tickets":
                return (
                  <PendingTicketsWidget
                    key={item.id}
                    summary={summary}
                    isLoading={isLoading}
                    onOpen={onOpen}
                  />
                );
              case "upcoming_invoices":
                return (
                  <UpcomingInvoicesWidget
                    key={item.id}
                    summary={summary}
                    isLoading={isLoading}
                    onOpen={onOpen}
                  />
                );
              case "clients_online":
                return (
                  <ClientsOnlineWidget
                    key={item.id}
                    summary={summary}
                    isLoading={isLoading}
                    onOpen={onOpen}
                  />
                );
              case "staff_online":
                return (
                  <StaffOnlineWidget
                    key={item.id}
                    summary={summary}
                    isLoading={isLoading}
                    onOpen={onOpen}
                  />
                );
              case "tasks":
                return (
                  <TasksWidget
                    key={item.id}
                    items={tasks}
                    isLoading={itemsLoading}
                  />
                );
              case "reminders":
                return (
                  <RemindersWidget
                    key={item.id}
                    items={reminders}
                    tickets={ticketList}
                    clients={clientList}
                    isLoading={itemsLoading}
                  />
                );
              case "notes":
                return (
                  <NotesWidget
                    key={item.id}
                    items={notes}
                    isLoading={itemsLoading}
                  />
                );
              default:
                return null;
            }
          })}
        </div>
      </SortableContext>
      <DragOverlay dropAnimation={dropAnimation}>
        {activeId ? (
          <OverlayCard id={activeId as AdminDashboardWidgetId} />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
