import { useEffect, useState } from "react";
import { BRAND_NAME } from "@/lib/brand";
import type { InstanceEventSummary } from "./types";
import Pagination from "@/components/ui/Pagination";

interface ActivityTabProps {
  eventFeed: InstanceEventSummary[];
  formatEventAction: (value: string | null | undefined) => string;
  formatStatusLabel: (value: string | null | undefined) => string;
  statusBadgeClasses: (status: string | null | undefined) => string;
  formatDateTime: (value: string | null) => string;
}

const PAGE_SIZE_OPTIONS = [5, 10, 25];

export default function ActivityTab({
  eventFeed,
  formatEventAction,
  formatStatusLabel,
  statusBadgeClasses,
  formatDateTime,
}: ActivityTabProps) {
  const hasEvents = eventFeed.length > 0;
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(5);

  // Reset to page 1 whenever the underlying feed changes (e.g. tab switch,
  // live refresh) so we never end up parked on an empty page.
  useEffect(() => {
    setCurrentPage(1);
  }, [eventFeed.length]);

  const totalItems = eventFeed.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / itemsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * itemsPerPage;
  const pageItems = hasEvents ? eventFeed.slice(startIndex, startIndex + itemsPerPage) : [];

  return (
    <section className="rounded-lg border border-border border-l-2 border-l-primary/40 bg-card">
      <div className="px-4 py-4 space-y-1">
        <h2 className="text-lg font-semibold text-foreground">Activity Feed</h2>
        <p className="text-sm text-muted-foreground">
          Recent events for this instance — including provider activity and
          {BRAND_NAME} actions such as volume operations.
        </p>
      </div>
      <div className="px-4 py-4">
        {hasEvents ? (
          <div className="divide-y divide-border">
            {pageItems.map((event) => {
              const isApp = event.source === "app";
              return (
                <div
                  key={`${isApp ? "app" : "provider"}-${event.id}`}
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-foreground">
                        {formatEventAction(event.action)}
                      </p>
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                          isApp
                            ? "bg-primary/10 text-primary"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {isApp ? BRAND_NAME : "Provider"}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {event.message || "No additional details provided."}
                    </p>
                    {event.entityLabel && (
                      <p className="text-xs text-muted-foreground">
                        Entity: {event.entityLabel}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-col items-start gap-1 text-xs text-muted-foreground sm:items-end">
                    <span>{formatDateTime(event.created)}</span>
                    {event.username && (
                      <span>
                        By{" "}
                        {event.username === "Linode" ? BRAND_NAME : event.username}
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${statusBadgeClasses(event.status)}`}
                    >
                      {formatStatusLabel(event.status)}
                    </span>
                    {event.percentComplete !== null && (
                      <span>{event.percentComplete}% complete</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
            No activity recorded in the last 90 days.
          </div>
        )}
        {hasEvents && (
          <Pagination
            currentPage={safePage}
            totalItems={totalItems}
            itemsPerPage={itemsPerPage}
            itemsPerPageOptions={PAGE_SIZE_OPTIONS}
            onPageChange={(page) => setCurrentPage(page)}
            onItemsPerPageChange={(next) => {
              setItemsPerPage(next);
              setCurrentPage(1);
            }}
            className="mt-4"
          />
        )}
      </div>
    </section>
  );
}
