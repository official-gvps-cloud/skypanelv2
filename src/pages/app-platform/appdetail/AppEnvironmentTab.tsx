import { useEffect, useState } from "react";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

function parseEnv(raw: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const idx = trimmed.indexOf("=");
    env[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1);
  }
  return env;
}

export default function AppEnvironmentTab({ app, onChanged }: { app: any; onChanged: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void apiClient.get(`/platform/apps/${app.id}/env`).then((res: any) => {
      if (cancelled) return;
      setText(Object.entries(res.env || {}).map(([k, v]) => `${k}=${v}`).join("\n"));
      setLoaded(true);
    }).catch((error: any) => toast.error(error?.message || "Failed to load environment"));
    return () => { cancelled = true; };
  }, [app.id]);

  const importFile = async (file: File) => {
    const content = await file.text();
    setText((prev) => (prev ? `${prev}\n${content}` : content));
  };

  const download = () => {
    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${app.slug}.env`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const save = async (redeploy: boolean) => {
    setBusy(true);
    try {
      await apiClient.patch(`/platform/apps/${app.id}/env`, { env: parseEnv(text), redeploy });
      toast.success(redeploy ? "Environment saved — redeploy queued" : "Environment saved");
      onChanged();
    } catch (error: any) {
      toast.error(error?.message || "Failed to save environment");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 max-w-2xl">
      <Label>Environment (KEY=value per line)</Label>
      <textarea
        className="min-h-64 w-full border bg-background p-2 font-mono text-xs"
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={!loaded}
      />
      <p className="text-xs text-muted-foreground">
        Secrets are encrypted at rest. Saving with redeploy applies changes immediately; saving alone applies on the next deploy. Public hostname values are set automatically on deploy and are not listed here.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !loaded} onClick={() => void save(true)}>Save &amp; redeploy</Button>
        <Button variant="outline" disabled={busy || !loaded} onClick={() => void save(false)}>Save only</Button>
        <Button variant="outline" onClick={download}>Download .env</Button>
        <label className="inline-flex items-center">
          <input
            type="file"
            accept=".env,text/plain"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ""; }}
          />
          <span className="cursor-pointer border px-3 py-2 text-sm hover:bg-accent">Import .env</span>
        </label>
      </div>
    </div>
  );
}
