import type { CSSProperties, ReactNode } from "react";
import { GripVertical } from "lucide-react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { AdminDashboardWidgetId } from "./types";
import { WIDGET_CATALOG_BY_ID } from "./catalog";

interface WidgetCardProps {
  id: AdminDashboardWidgetId;
  children: ReactNode;
  isLoading?: boolean;
  onOpen?: () => void;
  className?: string;
}

export function WidgetCard({
  id,
  children,
  isLoading,
  onOpen,
  className,
}: WidgetCardProps) {
  const meta = WIDGET_CATALOG_BY_ID[id];
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
  };

  const Icon = meta.icon;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "min-w-0",
        meta.span === 2 && "xl:col-span-2",
        isDragging && "z-20 opacity-50",
      )}
    >
      <Card className={cn("h-full min-w-0 border-l-2 border-l-primary/40", className)}>
        <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <Icon className="size-4 text-muted-foreground" />
              {meta.title}
            </CardTitle>
            <CardDescription className="mt-1">{meta.description}</CardDescription>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {onOpen ? (
              <Button type="button" variant="ghost" size="sm" onClick={onOpen}>
                View
              </Button>
            ) : null}
            <button
              ref={setActivatorNodeRef}
              type="button"
              className="inline-flex size-8 touch-none cursor-grab items-center justify-center text-muted-foreground select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:cursor-grabbing"
              aria-label={`Reorder ${meta.title}`}
              {...attributes}
              {...listeners}
            >
              <GripVertical className="size-4" />
            </button>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
            </div>
          ) : (
            children
          )}
        </CardContent>
      </Card>
    </div>
  );
}
