import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Check, Plus, Trash2 } from "lucide-react";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { WidgetCard } from "./WidgetCard";
import { WidgetEmpty } from "./WidgetEmpty";
import { WIDGET_CATALOG_BY_ID } from "./catalog";
import {
  adminDashboardKeys,
  type AdminDashboardItem,
  type AdminDashboardItemsPayload,
  type AdminDashboardLinkKind,
} from "./types";

const EMPTY_ITEMS: AdminDashboardItem[] = [];
const EMPTY_TICKETS: AdminDashboardItemsPayload["tickets"] = [];
const EMPTY_CLIENTS: AdminDashboardItemsPayload["clients"] = [];

function relativeTime(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString();
}

function isOverdue(value: string | null | undefined): boolean {
  if (!value) return false;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  return date.getTime() < Date.now();
}

function fromDateTimeLocal(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function useDashboardItemMutations() {
  const queryClient = useQueryClient();
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: adminDashboardKeys.items() });
    void queryClient.invalidateQueries({ queryKey: adminDashboardKeys.summary() });
  };

  const createItem = useMutation({
    mutationFn: async (body: Record<string, unknown>) => {
      const data = await apiClient.post<{ item: AdminDashboardItem }>(
        "/admin/dashboard-widgets/items",
        body,
      );
      return data.item;
    },
    onSuccess: invalidate,
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Could not save.");
    },
  });

  const patchItem = useMutation({
    mutationFn: async ({
      id,
      body,
    }: {
      id: string;
      body: Record<string, unknown>;
    }) => {
      const data = await apiClient.patch<{ item: AdminDashboardItem }>(
        `/admin/dashboard-widgets/items/${id}`,
        body,
      );
      return data.item;
    },
    onSuccess: invalidate,
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Could not update.");
    },
  });

  const deleteItem = useMutation({
    mutationFn: async (id: string) => {
      await apiClient.delete(`/admin/dashboard-widgets/items/${id}`);
    },
    onSuccess: invalidate,
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Could not delete.");
    },
  });

  return { createItem, patchItem, deleteItem };
}

function ItemRowActions({
  onDelete,
  busy,
}: {
  onDelete: () => void;
  busy?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      aria-label="Delete"
      disabled={busy}
      onClick={onDelete}
    >
      <Trash2 />
    </Button>
  );
}

export function TasksWidget({
  items,
  isLoading,
}: {
  items?: AdminDashboardItem[];
  isLoading?: boolean;
}) {
  const rows = items ?? EMPTY_ITEMS;
  const { createItem, patchItem, deleteItem } = useDashboardItemMutations();
  const [title, setTitle] = useState("");
  const [dueAt, setDueAt] = useState("");

  const onCreate = (event: FormEvent) => {
    event.preventDefault();
    const nextTitle = title.trim();
    if (!nextTitle) return;
    createItem.mutate(
      {
        type: "task",
        title: nextTitle,
        dueAt: fromDateTimeLocal(dueAt),
      },
      {
        onSuccess: () => {
          setTitle("");
          setDueAt("");
        },
      },
    );
  };

  return (
    <WidgetCard id="tasks" isLoading={isLoading}>
      <div className="space-y-3">
        {rows.length === 0 ? (
          <WidgetEmpty
            icon={WIDGET_CATALOG_BY_ID.tasks.icon}
            title="No open tasks"
            description="Add a to-do for yourself. Completed tasks leave this list."
          />
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-md border border-border">
            {rows.map((item) => (
              <li
                key={item.id}
                className="flex items-start gap-2 px-3 py-2 text-sm"
              >
                <Checkbox
                  className="mt-0.5"
                  checked={false}
                  disabled={patchItem.isPending}
                  onCheckedChange={() =>
                    patchItem.mutate({ id: item.id, body: { completed: true } })
                  }
                  aria-label={`Complete ${item.title}`}
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{item.title}</span>
                  {item.dueAt ? (
                    <span
                      className={cn(
                        "text-xs text-muted-foreground",
                        isOverdue(item.dueAt) && "text-destructive",
                      )}
                    >
                      Due {relativeTime(item.dueAt)}
                    </span>
                  ) : null}
                </span>
                <ItemRowActions
                  busy={deleteItem.isPending}
                  onDelete={() => deleteItem.mutate(item.id)}
                />
              </li>
            ))}
          </ul>
        )}
        <form className="space-y-2" onSubmit={onCreate}>
          <Input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="New task"
            maxLength={160}
            aria-label="Task title"
          />
          <div className="flex items-center gap-2">
            <Input
              type="datetime-local"
              value={dueAt}
              onChange={(event) => setDueAt(event.target.value)}
              aria-label="Optional due date"
              className="flex-1"
            />
            <Button
              type="submit"
              size="sm"
              disabled={!title.trim() || createItem.isPending}
            >
              <Plus />
              Add
            </Button>
          </div>
        </form>
      </div>
    </WidgetCard>
  );
}

export function RemindersWidget({
  items,
  tickets,
  clients,
  isLoading,
}: {
  items?: AdminDashboardItem[];
  tickets?: AdminDashboardItemsPayload["tickets"];
  clients?: AdminDashboardItemsPayload["clients"];
  isLoading?: boolean;
}) {
  const navigate = useNavigate();
  const rows = items ?? EMPTY_ITEMS;
  const ticketOptions = tickets ?? EMPTY_TICKETS;
  const clientOptions = clients ?? EMPTY_CLIENTS;
  const { createItem, patchItem, deleteItem } = useDashboardItemMutations();
  const [title, setTitle] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [linkKind, setLinkKind] = useState<"none" | AdminDashboardLinkKind>(
    "none",
  );
  const [linkId, setLinkId] = useState("");

  const onCreate = (event: FormEvent) => {
    event.preventDefault();
    const nextTitle = title.trim();
    const isoDue = fromDateTimeLocal(dueAt);
    if (!nextTitle || !isoDue) {
      toast.error("Reminders need a title and due date.");
      return;
    }
    createItem.mutate(
      {
        type: "reminder",
        title: nextTitle,
        dueAt: isoDue,
        linkKind: linkKind === "none" ? null : linkKind,
        linkId: linkKind === "none" ? null : linkId || null,
      },
      {
        onSuccess: () => {
          setTitle("");
          setDueAt("");
          setLinkKind("none");
          setLinkId("");
        },
      },
    );
  };

  return (
    <WidgetCard id="reminders" isLoading={isLoading}>
      <div className="space-y-3">
        {rows.length === 0 ? (
          <WidgetEmpty
            icon={WIDGET_CATALOG_BY_ID.reminders.icon}
            title="No open reminders"
            description="Create a follow-up with a due date. Optionally link a ticket or client."
          />
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-md border border-border">
            {rows.map((item) => (
              <li
                key={item.id}
                className="flex items-start gap-2 px-3 py-2 text-sm"
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="mt-0.5"
                  aria-label={`Complete ${item.title}`}
                  disabled={patchItem.isPending}
                  onClick={() =>
                    patchItem.mutate({ id: item.id, body: { completed: true } })
                  }
                >
                  <Check />
                </Button>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{item.title}</span>
                  <span
                    className={cn(
                      "block text-xs text-muted-foreground",
                      isOverdue(item.dueAt) && "text-destructive",
                    )}
                  >
                    {item.dueAt ? `Due ${relativeTime(item.dueAt)}` : "No due date"}
                  </span>
                  {item.linkHref ? (
                    <button
                      type="button"
                      className="mt-0.5 text-xs text-primary hover:underline"
                      onClick={() => navigate(item.linkHref!)}
                    >
                      {item.linkLabel || "Open linked record"}
                    </button>
                  ) : null}
                </span>
                <ItemRowActions
                  busy={deleteItem.isPending}
                  onDelete={() => deleteItem.mutate(item.id)}
                />
              </li>
            ))}
          </ul>
        )}
        <form className="space-y-2" onSubmit={onCreate}>
          <Input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Reminder title"
            maxLength={160}
            aria-label="Reminder title"
          />
          <Input
            type="datetime-local"
            value={dueAt}
            onChange={(event) => setDueAt(event.target.value)}
            aria-label="Due date"
            required
          />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="reminder-link-kind" className="text-xs">
                Link
              </Label>
              <Select
                value={linkKind}
                onValueChange={(value) => {
                  const next = value as "none" | AdminDashboardLinkKind;
                  setLinkKind(next);
                  setLinkId("");
                }}
              >
                <SelectTrigger id="reminder-link-kind" className="w-full">
                  <SelectValue placeholder="No link" />
                </SelectTrigger>
                <SelectContent position="popper">
                  <SelectItem value="none">No link</SelectItem>
                  <SelectItem value="ticket">Ticket</SelectItem>
                  <SelectItem value="client">Client</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {linkKind === "ticket" ? (
              <div className="space-y-1">
                <Label htmlFor="reminder-ticket" className="text-xs">
                  Ticket
                </Label>
                <Select
                  value={linkId || undefined}
                  onValueChange={setLinkId}
                >
                  <SelectTrigger id="reminder-ticket" className="w-full">
                    <SelectValue placeholder="Select ticket" />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    {ticketOptions.length === 0 ? (
                      <SelectItem value="none" disabled>
                        No open tickets
                      </SelectItem>
                    ) : (
                      ticketOptions.map((ticket) => (
                        <SelectItem key={ticket.id} value={ticket.id}>
                          {ticket.subject}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            {linkKind === "client" ? (
              <div className="space-y-1">
                <Label htmlFor="reminder-client" className="text-xs">
                  Client
                </Label>
                <Select
                  value={linkId || undefined}
                  onValueChange={setLinkId}
                >
                  <SelectTrigger id="reminder-client" className="w-full">
                    <SelectValue placeholder="Select client" />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    {clientOptions.length === 0 ? (
                      <SelectItem value="none" disabled>
                        No customers yet
                      </SelectItem>
                    ) : (
                      clientOptions.map((client) => (
                        <SelectItem key={client.id} value={client.id}>
                          {client.name || client.email}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
          </div>
          <Button
            type="submit"
            size="sm"
            disabled={
              !title.trim() ||
              !dueAt ||
              createItem.isPending ||
              (linkKind !== "none" && !linkId)
            }
          >
            <Plus />
            Add reminder
          </Button>
        </form>
      </div>
    </WidgetCard>
  );
}

export function NotesWidget({
  items,
  isLoading,
}: {
  items?: AdminDashboardItem[];
  isLoading?: boolean;
}) {
  const rows = items ?? EMPTY_ITEMS;
  const { createItem, patchItem, deleteItem } = useDashboardItemMutations();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editBody, setEditBody] = useState("");

  const onCreate = (event: FormEvent) => {
    event.preventDefault();
    const nextTitle = title.trim();
    if (!nextTitle) return;
    createItem.mutate(
      { type: "note", title: nextTitle, body },
      {
        onSuccess: () => {
          setTitle("");
          setBody("");
        },
      },
    );
  };

  const startEdit = (item: AdminDashboardItem) => {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditBody(item.body ?? "");
  };

  const saveEdit = (event: FormEvent) => {
    event.preventDefault();
    if (!editingId) return;
    const nextTitle = editTitle.trim();
    if (!nextTitle) return;
    patchItem.mutate(
      { id: editingId, body: { title: nextTitle, body: editBody } },
      { onSuccess: () => setEditingId(null) },
    );
  };

  return (
    <WidgetCard id="notes" isLoading={isLoading}>
      <div className="space-y-3">
        {rows.length === 0 ? (
          <WidgetEmpty
            icon={WIDGET_CATALOG_BY_ID.notes.icon}
            title="No dashboard notes"
            description="Notes here are saved to your staff account, not the browser."
          />
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-md border border-border">
            {rows.map((item) => (
              <li key={item.id} className="px-3 py-2 text-sm">
                {editingId === item.id ? (
                  <form className="space-y-2" onSubmit={saveEdit}>
                    <Input
                      value={editTitle}
                      onChange={(event) => setEditTitle(event.target.value)}
                      maxLength={160}
                      aria-label="Note title"
                    />
                    <Textarea
                      value={editBody}
                      onChange={(event) => setEditBody(event.target.value)}
                      rows={3}
                      aria-label="Note body"
                    />
                    <div className="flex gap-2">
                      <Button type="submit" size="sm" disabled={patchItem.isPending}>
                        Save
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="flex items-start gap-2">
                    <button
                      type="button"
                      className="min-w-0 flex-1 text-left"
                      onClick={() => startEdit(item)}
                    >
                      <span className="block truncate font-medium">{item.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {item.body || relativeTime(item.updatedAt)}
                      </span>
                    </button>
                    <ItemRowActions
                      busy={deleteItem.isPending}
                      onDelete={() => deleteItem.mutate(item.id)}
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <form className="space-y-2" onSubmit={onCreate}>
          <Input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Note title"
            maxLength={160}
            aria-label="New note title"
          />
          <Textarea
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder="Write a note…"
            rows={3}
            aria-label="New note body"
          />
          <Button
            type="submit"
            size="sm"
            disabled={!title.trim() || createItem.isPending}
          >
            <Plus />
            Save note
          </Button>
        </form>
      </div>
    </WidgetCard>
  );
}
