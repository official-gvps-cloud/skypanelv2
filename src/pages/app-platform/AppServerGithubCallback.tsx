import { useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";

const inFlight = new Set<string>();

function alreadyUsed(message: string): boolean {
  return /already used/i.test(message);
}

export default function AppServerGithubCallback() {
  const navigate = useNavigate();
  const [params] = useSearchParams();

  useEffect(() => {
    const installationId = params.get("installation_id");
    const state = params.get("state");
    if (!installationId) {
      toast.error("GitHub did not return an installation id");
      navigate("/app-platform", { replace: true });
      return;
    }
    const flightKey = `${installationId}:${state || ""}`;
    if (inFlight.has(flightKey) || sessionStorage.getItem(`gh-cb:${flightKey}`)) {
      return;
    }
    inFlight.add(flightKey);
    sessionStorage.setItem(`gh-cb:${flightKey}`, "1");
    void (async () => {
      try {
        const qs = new URLSearchParams({ installation_id: installationId });
        if (state) qs.set("state", state);
        const res = (await apiClient.get(`/platform/github/callback?${qs.toString()}`)) as { returnTo?: string | null };
        toast.success("GitHub App connected");
        // Accept legacy /app-servers returnTo values persisted in install intents before the rename.
        const dest =
          res.returnTo && (res.returnTo.startsWith("/app-platform") || res.returnTo.startsWith("/app-servers"))
            ? res.returnTo
            : "/app-platform";
        navigate(dest, { replace: true });
      } catch (error: any) {
        const message = String(error?.message || "");
        if (alreadyUsed(message)) {
          try {
            const status = (await apiClient.get("/platform/github/status")) as { installation?: { installation_id?: number } | null };
            if (status.installation) {
              toast.success("GitHub App connected");
              navigate("/app-platform", { replace: true });
              return;
            }
          } catch {
            // fall through to the original error
          }
        }
        toast.error(message || "Failed to save GitHub installation");
        navigate("/app-platform", { replace: true });
      } finally {
        inFlight.delete(flightKey);
      }
    })();
  }, [navigate, params]);

  return <p className="p-6 text-sm text-muted-foreground">Connecting GitHub App…</p>;
}
