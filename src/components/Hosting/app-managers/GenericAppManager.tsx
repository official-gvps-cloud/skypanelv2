import { useState } from "react";
import { toast } from "@/lib/toast";
import { Loader2, Trash2, Puzzle } from "lucide-react";
import { apiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";
import type { AppManagerProps } from "./types";

/**
 * Fallback manager for app types without a dedicated management UI.
 *
 * Shows the basic info (name/version/path) we already have from the list and
 * exposes the one operation available for any app type: delete via
 * `DELETE /hosting/apps/:id/apps/:appId`. When Enhance returns a new app type
 * tomorrow, it installs/lists/deletes via the Apps tab and gets this manager
 * until a dedicated one (like {@link WordPressAppManager}) is built.
 */
export default function GenericAppManager({ subscriptionId, app, onDelete }: AppManagerProps) {
  const [deleting, setDeleting] = useState(false);

  const handleDelete = async () => {
    if (!subscriptionId) return;
    if (!confirm(`Delete ${app.app} installation? This will remove all data.`)) return;
    const backupBeforeOperation = confirm("Create an Enhance backup before deleting this app?");
    setDeleting(true);
    try {
      const work = apiClient.delete(`/hosting/apps/${subscriptionId}/apps/${app.id}?backupBeforeOperation=${backupBeforeOperation ? "true" : "false"}`);
      toast.promise(work, {
        loading: `Deleting ${app.app}…`,
        success: `${app.app} deleted`,
        error: (e: any) => e?.message || "Failed to delete app",
      });
      await work;
      onDelete?.();
    } catch {
      // error already toasted by promise helper
    } finally {
      setDeleting(false);
    }
  };

  return (
    <TerminalPanel title={app.app} prompt="$">
      <div className="border-b border-border/80 bg-muted/15 px-4 py-2">
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
          <Puzzle className="h-3.5 w-3.5 text-primary" />
          {app.app} installation
        </p>
      </div>
      <div className="p-4 sm:p-5">
        <Card className="border-l-2 border-l-primary/40">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Puzzle className="h-4 w-4 text-muted-foreground" />
              Overview
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Type-specific management isn&apos;t available for <span className="font-medium text-foreground capitalize">{app.app}</span>.
              You can still review basic details and remove the installation.
            </p>
            <dl className="grid gap-2 sm:grid-cols-3">
              <div>
                <dt className="text-xs text-muted-foreground">Application</dt>
                <dd className="text-sm font-medium capitalize">{app.app}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Version</dt>
                <dd className="text-sm font-medium">{app.version || "Unknown"}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Path</dt>
                <dd className="text-sm font-medium">{app.path || "root"}</dd>
              </div>
            </dl>
            <div className="flex justify-end pt-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handleDelete()}
                disabled={deleting}
                className="text-destructive hover:text-destructive"
              >
                {deleting ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <Trash2 className="h-3 w-3 mr-1" />}
                Delete
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </TerminalPanel>
  );
}
