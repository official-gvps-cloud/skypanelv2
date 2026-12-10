import { useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { platformKeys, usePlatformGithub } from "@/hooks/usePlatform";

export function GithubConnectCard({ returnTo }: { returnTo?: string }) {
  const qc = useQueryClient();
  const { data: github } = usePlatformGithub();
  const installation = github?.installation;
  const configured = Boolean(github?.configured);

  const connect = async () => {
    try {
      const qs = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : "";
      const res = (await apiClient.get(`/platform/github/install-url${qs}`)) as { url: string };
      window.location.href = res.url;
    } catch (error: any) {
      toast.error(error?.message || "GitHub App is not configured");
    }
  };

  const disconnect = async () => {
    try {
      await apiClient.delete("/platform/github");
      toast.success("GitHub App disconnected");
      await qc.invalidateQueries({ queryKey: platformKeys.github() });
    } catch (error: any) {
      toast.error(error?.message || "Failed to disconnect GitHub");
    }
  };

  return (
    <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10 space-y-2">
      <div className="text-xs text-muted-foreground">GitHub App</div>
      {!configured ? (
        <p className="text-sm text-muted-foreground">
          GitHub App is not configured on this panel. Ask an admin to configure it under Admin → App Platform → Health.
        </p>
      ) : installation ? (
        <>
          <p className="text-sm">
            Connected as{" "}
            <span className="font-mono">{installation.account_login || `installation ${installation.installation_id}`}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            Git deploys use this installation. Auto-deploy runs on push to the branch you pick for each app.
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => void connect()}>
              Reconnect
            </Button>
            <Button size="sm" variant="outline" onClick={() => void disconnect()}>
              Disconnect
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Connect the GitHub App to deploy private repos. No personal access tokens.
          </p>
          <Button size="sm" onClick={() => void connect()}>
            Connect GitHub App
          </Button>
        </>
      )}
    </div>
  );
}
