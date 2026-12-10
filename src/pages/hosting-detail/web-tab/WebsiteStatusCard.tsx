import { useCallback, useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import { FolderOpen, Loader2, Power } from "lucide-react";
import { apiClient } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";

interface Props {
  subscriptionId: string;
}

interface LaunchUrlResponse {
  url?: string;
}

function prepareLaunchWindow(): Window | null {
  const popup = window.open("about:blank", "_blank");
  if (!popup) return null;

  popup.document.title = "Opening File Manager…";
  const message = popup.document.createElement("p");
  message.textContent = "Authenticating with the hosting panel…";
  popup.document.body.replaceChildren(message);
  return popup;
}

function authenticateAndOpenFileManager(
  popup: Window,
  ssoUrl: string,
  fileManagerUrl: string,
): Promise<void> {
  return new Promise((resolve) => {
    const authFrame = document.createElement("iframe");
    authFrame.hidden = true;
    authFrame.tabIndex = -1;
    authFrame.setAttribute("aria-hidden", "true");
    authFrame.referrerPolicy = "no-referrer";

    let completed = false;
    let fallbackTimer = 0;
    const finish = () => {
      if (completed) return;
      completed = true;
      window.clearTimeout(fallbackTimer);
      authFrame.remove();

      if (!popup.closed) {
        popup.opener = null;
        popup.location.replace(fileManagerUrl);
      }
      resolve();
    };

    authFrame.addEventListener("load", () => {
      // The SSO endpoint sets the Enhance session cookie, then redirects the
      // hidden frame to the panel. Give that redirect a moment to settle.
      window.setTimeout(finish, 100);
    }, { once: true });
    authFrame.addEventListener("error", finish, { once: true });
    authFrame.src = ssoUrl;
    document.body.appendChild(authFrame);

    // Continue even if a browser suppresses the cross-origin iframe load event.
    fallbackTimer = window.setTimeout(finish, 5_000);
  });
}

export default function WebsiteStatusCard({ subscriptionId }: Props) {
  const [website, setWebsite] = useState<Record<string, any> | null>(null);
  const [loading, setLoading] = useState(true);
  const [togglingSuspend, setTogglingSuspend] = useState(false);
  const [openingFileManager, setOpeningFileManager] = useState(false);

  const load = useCallback(async () => {
    if (!subscriptionId) return;
    setLoading(true);
    try {
      const data = await apiClient.get<Record<string, any>>(`/hosting/web/${subscriptionId}/website`);
      setWebsite(data);
    } catch {
    } finally {
      setLoading(false);
    }
  }, [subscriptionId]);

  useEffect(() => { load(); }, [load]);

  const isSuspended =
    website?.normalizedStatus === "suspended" ||
    website?.status === "disabled" ||
    website?.isSuspended === true ||
    (typeof website?.suspendedBy === "string" && website.suspendedBy.trim().length > 0);

  const handleToggleSuspend = async () => {
    if (!subscriptionId) return;
    const action = isSuspended ? "unsuspend" : "suspend";
    if (!confirm(`${isSuspended ? "Unsuspend" : "Suspend"} this website?`)) return;
    setTogglingSuspend(true);
    try {
      const data = await apiClient.patch<Record<string, any>>(`/hosting/web/${subscriptionId}/website`, {
        isSuspended: !isSuspended,
      });
      setWebsite(data);
      toast.short(`Website ${action === "suspend" ? "suspended" : "unsuspended"}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Failed to ${action} website`);
    } finally {
      setTogglingSuspend(false);
    }
  };

  const handleOpenFileManager = async () => {
    if (!subscriptionId) return;
    const popup = prepareLaunchWindow();
    if (!popup) {
      toast.error("Allow pop-ups for this site to open the file manager");
      return;
    }

    setOpeningFileManager(true);
    try {
      const [sso, fileManager] = await Promise.all([
        apiClient.post<LaunchUrlResponse>("/hosting/sso", {}),
        apiClient.post<LaunchUrlResponse>(`/hosting/web/${subscriptionId}/file-manager`),
      ]);
      if (!sso.url || !fileManager.url) {
        throw new Error("File manager launch URL not available");
      }

      const ssoUrl = new URL(sso.url);
      const fileManagerUrl = new URL(fileManager.url);
      if (ssoUrl.origin !== fileManagerUrl.origin) {
        throw new Error("Hosting panel URL mismatch");
      }

      await authenticateAndOpenFileManager(
        popup,
        ssoUrl.toString(),
        fileManagerUrl.toString(),
      );
    } catch (err) {
      popup.close();
      toast.errorDescribed(
        "Failed to open file manager",
        err instanceof Error ? err.message : "Unknown error",
      );
    } finally {
      setOpeningFileManager(false);
    }
  };

  return (
    <TerminalPanel title="Website Status" prompt="$">
      <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
          <Power className="h-3.5 w-3.5 text-primary" />
          Manage website status and active state.
        </p>
        <div className="flex items-center gap-3">
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            ) : (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleOpenFileManager}
                  disabled={openingFileManager || isSuspended}
                >
                  {openingFileManager ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <FolderOpen className="h-3.5 w-3.5" />
                  )}
                  <span className="ml-1.5">Open File Manager</span>
                </Button>
                <Badge variant={isSuspended ? "destructive" : "default"}>
                  {isSuspended ? "Suspended" : "Active"}
                </Badge>
                <div className="flex items-center gap-2">
                  <Switch
                    checked={!isSuspended}
                    onCheckedChange={handleToggleSuspend}
                    disabled={togglingSuspend}
                  />
                </div>
              </>
            )}
        </div>
      </div>
    </TerminalPanel>
  );
}
