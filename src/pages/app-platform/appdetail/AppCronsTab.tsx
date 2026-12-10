import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/reui/badge";
import { platformKeys, usePlatformCrons } from "@/hooks/usePlatform";

const emptyForm = { label: "", schedule: "*/15 * * * *", command: "" };

export default function AppCronsTab({ app }: { app: any }) {
  const qc = useQueryClient();
  const { data } = usePlatformCrons(app.id);
  const crons = data?.crons ?? [];
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);

  const invalidate = () => qc.invalidateQueries({ queryKey: platformKeys.crons(app.id) });

  const create = async () => {
    if (!form.schedule.trim() || !form.command.trim()) {
      toast.error("Schedule and command are required");
      return;
    }
    setBusy(true);
    try {
      await apiClient.post(`/platform/apps/${app.id}/crons`, form);
      toast.success("Scheduled task added");
      setForm(emptyForm);
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Failed to add scheduled task");
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (cron: any) => {
    try {
      await apiClient.patch(`/platform/apps/${app.id}/crons/${cron.id}`, { enabled: !cron.enabled });
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Failed to update scheduled task");
    }
  };

  const remove = async (cronId: string) => {
    try {
      await apiClient.delete(`/platform/apps/${app.id}/crons/${cronId}`);
      toast.success("Scheduled task removed");
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Failed to remove scheduled task");
    }
  };

  return (
    <div className="space-y-6">
      <div className="divide-y rounded-lg border border-border border-l-2 border-l-primary/40">
        {crons.length === 0 && <p className="px-4 py-6 text-sm text-muted-foreground">No scheduled tasks yet.</p>}
        {crons.map((c: any) => (
          <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
            <div>
              <div className="font-medium">{c.label}</div>
              <div className="text-xs font-mono text-muted-foreground">{c.schedule} · {c.command}</div>
              {c.last_run_at && (
                <div className="text-xs text-muted-foreground">last run {new Date(c.last_run_at).toLocaleString()} · {c.last_status}</div>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={c.enabled ? "default" : "secondary"}>{c.enabled ? "enabled" : "disabled"}</Badge>
              <Button size="sm" variant="outline" onClick={() => void toggle(c)}>
                {c.enabled ? "Disable" : "Enable"}
              </Button>
              <Button size="sm" variant="destructive" onClick={() => void remove(c.id)}>Delete</Button>
            </div>
          </div>
        ))}
      </div>
      <div className="grid gap-2 max-w-lg">
        <Label>Label</Label>
        <Input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="Nightly cleanup" />
        <Label>Schedule (cron expression)</Label>
        <Input className="font-mono" value={form.schedule} onChange={(e) => setForm({ ...form, schedule: e.target.value })} />
        <Label>Command</Label>
        <Input className="font-mono" value={form.command} onChange={(e) => setForm({ ...form, command: e.target.value })} placeholder="php artisan schedule:run" />
        <Button disabled={busy} onClick={() => void create()}>Add scheduled task</Button>
      </div>
    </div>
  );
}
