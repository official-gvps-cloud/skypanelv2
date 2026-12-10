import React from "react";
import { Link, useLocation } from "react-router-dom";
import { Columns3, Table2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Workspace / Table segmented control for the customer `/support` surface.
 * Shared by SupportHeader and the full-screen ticket detail toolbar so the
 * chrome stays in one row on `/support/:ticketId`.
 */
export const SupportViewToggle: React.FC = () => {
  const { pathname } = useLocation();
  // `/support/table` is the table view; everything else under `/support` is
  // treated as the workspace view (incl. the full-screen ticket route).
  const isTable = pathname.startsWith("/support/table");

  return (
    <div className="bg-muted flex items-center gap-1 rounded-md p-1">
      <Link
        to="/support"
        aria-current={!isTable ? "page" : undefined}
        className={cn(
          "inline-flex h-7 items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium transition-colors",
          !isTable
            ? "bg-background text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        <Columns3 className="size-4" />
        <span className="max-sm:hidden">Workspace</span>
      </Link>
      <Link
        to="/support/table"
        aria-current={isTable ? "page" : undefined}
        className={cn(
          "inline-flex h-7 items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium transition-colors",
          isTable
            ? "bg-background text-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        <Table2 className="size-4" />
        <span className="max-sm:hidden">Table</span>
      </Link>
    </div>
  );
};

interface SupportHeaderProps {
  /** Opens the create-ticket dialog. */
  onNewTicket: () => void;
}

/**
 * Shared top bar for the customer `/support` surface.
 *
 * Page title lives in AppLayout's TerminalPanel h2. This bar keeps the
 * Workspace/Table toggle and create action. Rendered by the `Support`
 * layout route for workspace and table views; ticket detail owns its own
 * unified row (Back + toggle + New ticket + actions).
 */
export const SupportHeader: React.FC<SupportHeaderProps> = ({ onNewTicket }) => {
  const { pathname } = useLocation();
  const isTable = pathname.startsWith("/support/table");

  return (
    <div className="flex h-14 shrink-0 items-center justify-end gap-3 border-b border-border px-4 sm:px-6">
      <SupportViewToggle />

      {!isTable && (
        <Button onClick={onNewTicket} size="sm" className="gap-1.5">
          New ticket
        </Button>
      )}
    </div>
  );
};

export default SupportHeader;
