import { apiClient } from "@/lib/api";

export type PlatformJobResult = {
  status: string;
  data: unknown;
  error: string | null;
};

export function friendlyPlatformAgentError(raw: string): string {
  if (/unknown action/i.test(raw)) {
    return "This agent cannot run that job yet. Reinstall the agent in Settings.";
  }
  if (/agent is offline/i.test(raw)) {
    return "Agent is offline. Reinstall the agent in Settings if this is an old server.";
  }
  return raw.replace(/\bLinode\b/gi, "server");
}

/**
 * Poll GET /platform/jobs/:id/result until the agent finishes or we time out.
 * List/pull/remove image jobs enqueue and return a jobId; the UI waits here.
 */
export async function pollPlatformJobResult(
  jobId: string,
  opts?: { timeoutMs?: number; intervalMs?: number },
): Promise<PlatformJobResult> {
  const timeoutMs = opts?.timeoutMs ?? 45_000;
  const intervalMs = opts?.intervalMs ?? 1_000;
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = (await apiClient.get(`/platform/jobs/${jobId}/result`)) as PlatformJobResult;
    if (res.status === "succeeded") return res;
    if (res.status === "failed" || res.status === "cancelled") {
      throw new Error(friendlyPlatformAgentError(res.error || `Job ${res.status}`));
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error("Timed out waiting for the agent. Reinstall the agent in Settings if this is an old server.");
}
