import { useCallback, useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import {
  Loader2,
  RefreshCw,
  ExternalLink,
  Key,
  Smartphone,
  Copy,
  Eye,
  EyeOff,
  Check,
  AlertTriangle,
  RotateCw,
  Trash2,
  Bot,
} from "lucide-react";
import { apiClient } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";
import type { AppManagerProps } from "./types";

interface OpenclawInfo {
  /** Raw token — only present for callers with hosting_manage. */
  token?: string;
  /** True when a token exists but its value is redacted (view-only caller). */
  tokenPresent?: boolean;
}

interface OpenclawDevice {
  requestId?: string;
  id: string;
  platform?: string;
  clientMode?: string;
  clientId?: string;
}

interface OpenclawDeviceList {
  pending?: OpenclawDevice[];
  paired?: OpenclawDevice[];
}

type ProviderKeys = {
  openAi?: string | boolean;
  xAi?: string | boolean;
  anthropic?: string | boolean;
  gemini?: string | boolean;
  openrouter?: string | boolean;
};

const PROVIDER_FIELDS: { key: keyof ProviderKeys; label: string; hint: string }[] = [
  { key: "openAi", label: "OpenAI", hint: "API key for OpenAI (sk-…)" },
  { key: "xAi", label: "xAI", hint: "API key for xAI / Grok" },
  { key: "anthropic", label: "Anthropic", hint: "API key for Anthropic / Claude" },
  { key: "gemini", label: "Gemini", hint: "API key for Google Gemini" },
  { key: "openrouter", label: "OpenRouter", hint: "API key for OpenRouter" },
];

function maskToken(token: string): string {
  if (!token) return "";
  if (token.length <= 8) return "••••";
  return `••••••••${token.slice(-4)}`;
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * OpenClaw AI-gateway manager. OpenClaw is website-scoped (one install per
 * website), so all calls hit `/hosting/openclaw/:id/*` keyed on the
 * subscription id. Surfaces: SSO launch, access token (masked + copy +
 * rotate), pending/paired device lists (pairing is always required as of
 * Enhance 12.25.8), and provider API keys.
 */
export default function OpenclawAppManager({ subscriptionId, onOpenOpenclaw }: AppManagerProps) {
  const [info, setInfo] = useState<OpenclawInfo | null>(null);
  const [devices, setDevices] = useState<OpenclawDeviceList>({ pending: [], paired: [] });
  const [providerKeys, setProviderKeys] = useState<ProviderKeys>({});
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [ssoLoading, setSsoLoading] = useState(false);

  const [tokenRevealed, setTokenRevealed] = useState(false);
  const [rotatedToken, setRotatedToken] = useState<string | null>(null);

  const [keyDraft, setKeyDraft] = useState<Record<string, string>>({});
  const [keyRevealed, setKeyRevealed] = useState<Record<string, boolean>>({});
  const [savingKeys, setSavingKeys] = useState(false);

  const loadAll = useCallback(async () => {
    if (!subscriptionId) return;
    setLoading(true);
    // Use allSettled so a single failing endpoint (e.g. /devices or
    // /provider-keys 404'ing when nothing is configured yet) doesn't nuke the
    // whole load and hide the token. Each result is handled independently.
    const [infoRes, devicesRes, keysRes] = await Promise.allSettled([
      apiClient.get<OpenclawInfo>(`/hosting/openclaw/${subscriptionId}/info`),
      apiClient.get<OpenclawDeviceList>(`/hosting/openclaw/${subscriptionId}/devices`),
      apiClient.get<ProviderKeys>(`/hosting/openclaw/${subscriptionId}/provider-keys`),
    ]);

    if (infoRes.status === "fulfilled") {
      setInfo(infoRes.value ?? null);
    } else {
      // The token is the most important field — surface this error clearly so
      // we can tell a real upstream failure (e.g. OpenClaw not installed at the
      // Enhance level) apart from a sibling-call masking it.
      const msg = infoRes.reason instanceof Error ? infoRes.reason.message : "Failed to load OpenClaw info";
      toast.error(`Token: ${msg}`);
      setInfo(null);
    }
    setDevices({
      pending: devicesRes.status === "fulfilled" ? (devicesRes.value?.pending ?? []) : [],
      paired: devicesRes.status === "fulfilled" ? (devicesRes.value?.paired ?? []) : [],
    });
    setProviderKeys(keysRes.status === "fulfilled" ? (keysRes.value ?? {}) : {});
    setKeyDraft({});
    setLoading(false);
  }, [subscriptionId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSso = async () => {
    setSsoLoading(true);
    try {
      const res = await apiClient.get<{ url?: string }>(`/hosting/openclaw/${subscriptionId}/sso`);
      if (res.url) {
        window.open(res.url, "_blank", "noopener,noreferrer");
      } else {
        toast.error("SSO URL not available");
      }
    } catch (err) {
      toast.errorDescribed("Failed to open OpenClaw", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setSsoLoading(false);
    }
  };

  const handleCopyToken = async (token: string) => {
    const ok = await copyToClipboard(token);
    if (ok) toast.short("Token copied to clipboard");
    else toast.error("Failed to copy token");
  };

  const handleRotateToken = async () => {
    if (!confirm("Rotate the OpenClaw access token? Devices or clients using the current token will need the new one.")) {
      return;
    }
    setActionLoading("rotate");
    try {
      const res = await apiClient.post<{ token?: string }>(`/hosting/openclaw/${subscriptionId}/rotate-token`);
      const newToken = res?.token;
      if (newToken) {
        setRotatedToken(newToken);
        setInfo((prev) => (prev ? { ...prev, token: newToken } : prev));
        setTokenRevealed(true);
      }
      toast.critical("Token rotated");
    } catch (err) {
      toast.errorDescribed("Failed to rotate token", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setActionLoading(null);
    }
  };

  const handleApproveDevice = async (requestId: string) => {
    setActionLoading(`approve-${requestId}`);
    try {
      await apiClient.put(`/hosting/openclaw/${subscriptionId}/devices/approve`, { requestId });
      toast.short("Device approved");
      await loadAll();
    } catch (err) {
      toast.errorDescribed("Failed to approve device", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setActionLoading(null);
    }
  };

  const handleSaveProviderKeys = async () => {
    setSavingKeys(true);
    // Only send fields the user typed — empty draft means "unchanged", so
    // updating one key doesn't require re-entering the others.
    const payload: ProviderKeys = {};
    for (const field of PROVIDER_FIELDS) {
      const value = keyDraft[field.key];
      if (typeof value === "string" && value.trim() !== "") {
        payload[field.key] = value.trim();
      }
    }
    if (Object.keys(payload).length === 0) {
      toast.error("Enter at least one key to save");
      setSavingKeys(false);
      return;
    }
    try {
      await apiClient.put(`/hosting/openclaw/${subscriptionId}/provider-keys`, payload);
      toast.short("Provider keys saved");
      setKeyDraft({});
      await loadAll();
    } catch (err) {
      toast.errorDescribed("Failed to save provider keys", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setSavingKeys(false);
    }
  };

  return (
    <TerminalPanel title="OpenClaw" prompt="$">
      <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
          <Key className="h-3.5 w-3.5 text-primary" />
          AI gateway management
        </p>
        <div className="flex items-center gap-2">
          {onOpenOpenclaw && (
            <Button variant="outline" size="sm" onClick={onOpenOpenclaw}>
              <Bot className="mr-1.5 h-3 w-3" />
              OpenClaw
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => loadAll()} disabled={loading}>
            <RefreshCw className={cn("h-3 w-3 mr-1.5", loading && "animate-spin")} />Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={() => void handleSso()} disabled={ssoLoading}>
            {ssoLoading ? <Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> : <ExternalLink className="h-3 w-3 mr-1.5" />}
            Open OpenClaw
          </Button>
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        {loading && !info ? (
          <div className="flex items-center gap-2 py-8">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            <span className="text-sm text-muted-foreground">Loading OpenClaw details…</span>
          </div>
        ) : (
          <>
            {/* Access token */}
            <Card className="border-l-2 border-l-primary/40">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Key className="h-4 w-4 text-muted-foreground" />
                  Access Token
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  Gateway access token. Keep it secret. Connecting also requires a paired
                  device identity — new clients appear under Devices below until approved.
                </p>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="flex-1 flex items-center gap-2 rounded-md border bg-background px-3 py-2">
                    <code className="flex-1 font-mono text-sm break-all">
                      {info?.token
                        ? tokenRevealed ? info.token : maskToken(info.token)
                        : info?.tokenPresent
                          ? "•••••••• (hidden — hosting manage required)"
                          : "—"}
                    </code>
                    {info?.token && (
                      <>
                        <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => setTokenRevealed((v) => !v)} aria-label={tokenRevealed ? "Hide token" : "Reveal token"}>
                          {tokenRevealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </Button>
                        <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => void handleCopyToken(info.token)} aria-label="Copy token">
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    )}
                  </div>
                  <Button variant="outline" size="sm" onClick={() => void handleRotateToken()} disabled={actionLoading === "rotate"} className="text-destructive hover:text-destructive">
                    {actionLoading === "rotate" ? <Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> : <RotateCw className="h-3 w-3 mr-1.5" />}
                    Rotate
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* Devices — pairing is always required (Enhance 12.25.8+) */}
            <Card className="border-l-2 border-l-primary/40">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-sm flex items-center gap-2">
                    <Smartphone className="h-4 w-4 text-muted-foreground" />
                    Devices
                  </CardTitle>
                  <Button variant="ghost" size="sm" onClick={() => loadAll()} disabled={loading}>
                    <RefreshCw className={cn("h-3 w-3", loading && "animate-spin")} />
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-xs text-muted-foreground">
                  OpenClaw requires device pairing for every new client. Approve pending
                  devices here (CLI, mobile, etc.). The in-panel Chat client pairs
                  automatically on first connect.
                </p>
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Pending</h4>
                    <Badge variant="outline" className="text-[10px]">{devices.pending?.length ?? 0}</Badge>
                  </div>
                  {(devices.pending?.length ?? 0) === 0 ? (
                    <p className="text-xs text-muted-foreground">No devices waiting for approval.</p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Platform</TableHead>
                          <TableHead>Client ID</TableHead>
                          <TableHead>Mode</TableHead>
                          <TableHead className="text-right">Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {devices.pending?.map((device) => (
                          <TableRow key={device.requestId ?? device.id}>
                            <TableCell className="font-mono text-xs">{device.platform ?? "—"}</TableCell>
                            <TableCell className="font-mono text-xs break-all">{device.clientId ?? "—"}</TableCell>
                            <TableCell className="font-mono text-xs">{device.clientMode ?? "—"}</TableCell>
                            <TableCell className="text-right">
                              <Button variant="outline" size="sm" onClick={() => device.requestId && void handleApproveDevice(device.requestId)} disabled={!device.requestId || actionLoading === `approve-${device.requestId}`}>
                                {actionLoading === `approve-${device.requestId}` ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <Check className="h-3 w-3 mr-1" />}
                                Approve
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </div>
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Paired</h4>
                    <Badge variant="outline" className="text-[10px]">{devices.paired?.length ?? 0}</Badge>
                  </div>
                  {(devices.paired?.length ?? 0) === 0 ? (
                    <p className="text-xs text-muted-foreground">No paired devices.</p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Platform</TableHead>
                          <TableHead>Client ID</TableHead>
                          <TableHead>Mode</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {devices.paired?.map((device) => (
                          <TableRow key={device.id}>
                            <TableCell className="font-mono text-xs">{device.platform ?? "—"}</TableCell>
                            <TableCell className="font-mono text-xs break-all">{device.clientId ?? "—"}</TableCell>
                            <TableCell className="font-mono text-xs">{device.clientMode ?? "—"}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Provider keys */}
            <Card className="border-l-2 border-l-primary/40">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Key className="h-4 w-4 text-muted-foreground" />
                  AI Provider Keys
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  Configure API keys for the model providers OpenClaw can route to. Leave a field blank to keep its current value; entries only update what you type.
                </p>
                {PROVIDER_FIELDS.map((field) => {
                  const rawValue = providerKeys[field.key];
                  // Provider keys come back as strings (manage) or booleans
                  // (view-only presence). Either way, truthy = "Set".
                  const hasStored = Boolean(rawValue);
                  const revealed = keyRevealed[field.key];
                  return (
                    <div key={field.key} className="space-y-1">
                      <div className="flex items-center justify-between">
                        <Label className="text-sm">{field.label}</Label>
                        {hasStored && <Badge variant="outline" className="text-[10px]">Set</Badge>}
                      </div>
                      <div className="flex items-center gap-2">
                        <Input
                          type={revealed ? "text" : "password"}
                          value={keyDraft[field.key] ?? ""}
                          onChange={(e) => setKeyDraft((prev) => ({ ...prev, [field.key]: e.target.value }))}
                          placeholder={hasStored ? "•••••••• (enter a new key to replace)" : field.hint}
                          className="font-mono text-sm"
                          autoComplete="off"
                        />
                        <Button variant="ghost" size="sm" className="h-9 w-9 p-0" onClick={() => setKeyRevealed((prev) => ({ ...prev, [field.key]: !prev[field.key] }))} aria-label={revealed ? "Hide" : "Reveal"}>
                          {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </Button>
                        {(keyDraft[field.key] ?? "") !== "" && (
                          <Button variant="ghost" size="sm" className="h-9 w-9 p-0" onClick={() => setKeyDraft((prev) => ({ ...prev, [field.key]: "" }))} aria-label="Clear">
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
                <div className="flex justify-end pt-1">
                  <Button size="sm" onClick={() => void handleSaveProviderKeys()} disabled={savingKeys}>
                    {savingKeys && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}
                    Save Keys
                  </Button>
                </div>
              </CardContent>
            </Card>
          </>
        )}
      </div>

      {/* Rotate-token result dialog (shown once after rotation) */}
      <Dialog open={Boolean(rotatedToken)} onOpenChange={(open) => { if (!open) setRotatedToken(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              New Access Token
            </DialogTitle>
            <DialogDescription>
              Copy this token now — you won&apos;t see it in full again. Devices using the old token will need this new one.
            </DialogDescription>
          </DialogHeader>
          {rotatedToken ? (
            <div className="flex items-center gap-2 rounded-md border bg-muted/30 p-3">
              <code className="flex-1 font-mono text-sm break-all">{rotatedToken}</code>
              <Button variant="outline" size="sm" onClick={() => void handleCopyToken(rotatedToken)}>
                <Copy className="h-3 w-3 mr-1.5" />Copy
              </Button>
            </div>
          ) : null}
          <DialogFooter>
            <Button size="sm" onClick={() => setRotatedToken(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </TerminalPanel>
  );
}