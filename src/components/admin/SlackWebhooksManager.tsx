import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Edit, Trash2, Send, Webhook, Loader2, Check } from "lucide-react";
import { toast } from "@/lib/toast";
import { apiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";

interface SlackWebhook {
  id: string;
  name: string;
  webhookUrl: string; // masked on read
  eventTypes: string[];
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

interface SlackWebhookEventType {
  value: string;
  label: string;
  group: string;
}

const EVENT_GROUPS = ["Users", "Billing", "Infrastructure", "Support", "Security"] as const;

const labelFor = (eventTypes: SlackWebhookEventType[], value: string) =>
  eventTypes.find((e) => e.value === value)?.label ?? value;

export const SlackWebhooksManager: React.FC = () => {
  const [webhooks, setWebhooks] = useState<SlackWebhook[]>([]);
  const [eventTypes, setEventTypes] = useState<SlackWebhookEventType[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [editing, setEditing] = useState<SlackWebhook | null>(null);

  // Form state
  const [formName, setFormName] = useState("");
  const [formUrl, setFormUrl] = useState("");
  const [formEnabled, setFormEnabled] = useState(true);
  const [formSelected, setFormSelected] = useState<Set<string>>(new Set());

  const groupedEventTypes = useMemo(() => {
    return EVENT_GROUPS.map((group) => ({
      group,
      items: eventTypes.filter((e) => e.group === group),
    })).filter((g) => g.items.length > 0);
  }, [eventTypes]);

  const fetchEventTypes = useCallback(async () => {
    try {
      const data = await apiClient.get<{ eventTypes: SlackWebhookEventType[] }>(
        "/admin/slack-webhooks/event-types",
      );
      setEventTypes(data.eventTypes || []);
    } catch (error: any) {
      toast.errorDescribed("Failed to load event types", error?.message || "Unknown error");
    }
  }, []);

  const fetchWebhooks = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiClient.get<{ webhooks: SlackWebhook[] }>("/admin/slack-webhooks");
      setWebhooks(data.webhooks || []);
    } catch (error: any) {
      toast.errorDescribed("Failed to load webhooks", error?.message || "Unknown error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchEventTypes();
    fetchWebhooks();
  }, [fetchEventTypes, fetchWebhooks]);

  const resetForm = () => {
    setFormName("");
    setFormUrl("");
    setFormEnabled(true);
    setFormSelected(new Set());
  };

  const openCreate = () => {
    resetForm();
    setEditing(null);
    setShowCreateDialog(true);
  };

  const openEdit = (webhook: SlackWebhook) => {
    setFormName(webhook.name);
    setFormUrl(""); // never expose the secret; blank = keep current
    setFormEnabled(webhook.enabled);
    setFormSelected(new Set(webhook.eventTypes));
    setEditing(webhook);
    setShowCreateDialog(true);
  };

  const toggleSelected = (value: string) => {
    setFormSelected((prev) => {
      const next = new Set(prev);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  };

  const handleSave = async () => {
    if (!formName.trim()) {
      toast.error("A name is required");
      return;
    }
    if (!editing && !formUrl.trim()) {
      toast.error("A Slack webhook URL is required");
      return;
    }
    const payload: Record<string, unknown> = {
      name: formName.trim(),
      eventTypes: Array.from(formSelected),
      enabled: formEnabled,
    };
    if (formUrl.trim()) payload.webhookUrl = formUrl.trim();

    setSubmitting(true);
    try {
      if (editing) {
        const work = apiClient.put<{ webhook: SlackWebhook }>(
          `/admin/slack-webhooks/${editing.id}`,
          payload,
        );
        toast.promise(work, {
          loading: "Updating webhook…",
          success: "Webhook updated",
          error: (e: any) => e?.message || "Failed to save webhook",
        });
        const data = await work;
        setWebhooks((prev) => prev.map((w) => (w.id === editing.id ? data.webhook : w)));
      } else {
        const work = apiClient.post<{ webhook: SlackWebhook }>(
          "/admin/slack-webhooks",
          payload,
        );
        toast.promise(work, {
          loading: "Creating webhook…",
          success: "Webhook created",
          error: (e: any) => e?.message || "Failed to save webhook",
        });
        const data = await work;
        setWebhooks((prev) => [data.webhook, ...prev]);
      }
      setShowCreateDialog(false);
      setEditing(null);
      resetForm();
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setSubmitting(false);
    }
  };

  const [deleting, setDeleting] = useState<SlackWebhook | null>(null);
  const handleDelete = async () => {
    if (!deleting) return;
    setSubmitting(true);
    try {
      const work = apiClient.delete(`/admin/slack-webhooks/${deleting.id}`);
      toast.promise(work, {
        loading: "Deleting webhook…",
        success: "Webhook deleted",
        error: (e: any) => e?.message || "Failed to delete webhook",
      });
      await work;
      setWebhooks((prev) => prev.filter((w) => w.id !== deleting.id));
      setDeleting(null);
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleEnabled = async (webhook: SlackWebhook) => {
    setTogglingId(webhook.id);
    try {
      const data = await apiClient.put<{ webhook: SlackWebhook }>(
        `/admin/slack-webhooks/${webhook.id}`,
        { enabled: !webhook.enabled },
      );
      setWebhooks((prev) => prev.map((w) => (w.id === webhook.id ? data.webhook : w)));
      toast.short(data.webhook.enabled ? "Webhook enabled" : "Webhook disabled");
    } catch (error: any) {
      toast.errorDescribed("Failed to update webhook", error?.message || "Unknown error");
    } finally {
      setTogglingId(null);
    }
  };

  const handleTest = async (webhook: SlackWebhook) => {
    setTestingId(webhook.id);
    try {
      const work = apiClient.post<{ success?: boolean; error?: string }>(
        `/admin/slack-webhooks/${webhook.id}/test`,
        {},
      ).then((data) => {
        if (!data.success) {
          throw new Error(data.error || "Slack rejected the test message");
        }
        return data;
      });
      toast.promise(work, {
        loading: "Sending test message…",
        success: "Test message sent to Slack",
        error: (e: any) => e?.message || "Failed to send test message",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setTestingId(null);
    }
  };

  return (
    <>
      <div className="mb-4 flex justify-end">
        <Button onClick={openCreate} className="gap-2">
          <Plus className="h-4 w-4" />
          Add Webhook
        </Button>
      </div>
      <Card className="border-border border-l-2 border-l-primary/40">
        <div className="border-b border-border/60 px-6 py-4">
          <h3 className="text-sm font-semibold text-foreground">Configured Webhooks</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Delivery targets and event subscriptions for Slack notifications.
          </p>
        </div>
        <CardContent className="p-6">
          {loading ? (
            <div className="flex items-center justify-center py-10 text-muted-foreground">
              <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading…
            </div>
          ) : webhooks.length === 0 ? (
            <div className="py-10 text-center text-muted-foreground">
              No Slack webhooks configured. Click <strong>Add Webhook</strong> to get
              started.
            </div>
          ) : (
            <div className="space-y-3">
              {webhooks.map((webhook) => (
                <div
                  key={webhook.id}
                  className="rounded-lg border border-border p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{webhook.name}</span>
                        <Badge variant={webhook.enabled ? "default" : "secondary"}>
                          {webhook.enabled ? "Enabled" : "Disabled"}
                        </Badge>
                      </div>
                      <p className="truncate font-mono text-xs text-muted-foreground">
                        {webhook.webhookUrl}
                      </p>
                      {webhook.eventTypes.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {webhook.eventTypes.map((value) => (
                            <Badge key={value} variant="outline">
                              {labelFor(eventTypes, value)}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          No event types selected — this webhook will never fire.
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Switch
                        checked={webhook.enabled}
                        disabled={togglingId === webhook.id}
                        onCheckedChange={() => handleToggleEnabled(webhook)}
                        aria-label="Toggle enabled"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleTest(webhook)}
                        disabled={testingId === webhook.id}
                        className="gap-1"
                      >
                        {testingId === webhook.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Send className="h-3 w-3" />
                        )}
                        Test
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openEdit(webhook)}
                        className="gap-1"
                      >
                        <Edit className="h-3 w-3" />
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => setDeleting(webhook)}
                        className="gap-1"
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Create / Edit Dialog */}
      <Dialog
        open={showCreateDialog}
        onOpenChange={(open) => {
          setShowCreateDialog(open);
          if (!open) {
            setEditing(null);
            resetForm();
          }
        }}
      >
        <DialogContent className="sm:max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden">
          <DialogHeader className="shrink-0">
            <DialogTitle>{editing ? "Edit Webhook" : "Add Slack Webhook"}</DialogTitle>
            <DialogDescription>
              Create an incoming webhook in Slack (Slack app → Incoming Webhooks → Add New
              Webhook to Workspace), copy the URL, and paste it here.
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain pr-1">
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label htmlFor="wh-name">Name *</Label>
                <Input
                  id="wh-name"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g., #alerts"
                  disabled={submitting}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="wh-url">Webhook URL *</Label>
                <Input
                  id="wh-url"
                  value={formUrl}
                  onChange={(e) => setFormUrl(e.target.value)}
                  placeholder={
                    editing
                      ? "https://hooks.slack.com/services/…  (leave blank to keep current)"
                      : "https://hooks.slack.com/services/…"
                  }
                  disabled={submitting}
                />
              </div>
              <div className="grid gap-2">
                <Label>Event types</Label>
                <p className="text-xs text-muted-foreground">
                  Select which events trigger this webhook.
                </p>
                <div className="space-y-3 rounded-lg border border-border p-3">
                  {groupedEventTypes.map(({ group, items }) => (
                    <div key={group} className="space-y-1.5">
                      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        {group}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {items.map((e) => {
                          const selected = formSelected.has(e.value);
                          return (
                            <button
                              type="button"
                              key={e.value}
                              onClick={() => toggleSelected(e.value)}
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors ${
                                selected
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-border bg-background hover:bg-accent"
                              }`}
                            >
                              {selected && <Check className="h-3 w-3" />}
                              {e.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  id="wh-enabled"
                  checked={formEnabled}
                  onCheckedChange={setFormEnabled}
                  disabled={submitting}
                />
                <Label htmlFor="wh-enabled" className="cursor-pointer">
                  Enabled
                </Label>
              </div>
            </div>
          </div>
          <DialogFooter className="shrink-0">
            <Button
              variant="outline"
              type="button"
              onClick={() => setShowCreateDialog(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="button" onClick={handleSave} disabled={submitting}>
              {submitting
                ? "Saving…"
                : editing
                  ? "Save Changes"
                  : "Create Webhook"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Webhook</AlertDialogTitle>
            <AlertDialogDescription>
              Delete the webhook “{deleting?.name}”? Slack will stop receiving notifications
              for its events. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={submitting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {submitting ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default SlackWebhooksManager;
