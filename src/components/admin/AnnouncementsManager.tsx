import { useState, useEffect, useCallback, useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import {
  Plus,
  Edit,
  Trash2,
  Megaphone,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { format } from "date-fns";
import { apiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { IconStack } from "@/components/shared/icon-stack";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { AnnouncementPreviewRow } from "@/components/AnnouncementBanner";
import {
  DataTable,
  DataTableColumnHeader,
  type FilterSidebarValues,
} from "@/components/data-table";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  selectItems,
} from "@/components/ui/select";

interface AnnouncementsManagerProps {
  /** @deprecated Cookie auth; optional for call-site compatibility. */
  token?: string;
}

interface Announcement {
  id: string;
  title: string;
  message: string;
  type: string;
  target_audience: string;
  is_active: boolean;
  is_dismissable: boolean;
  priority: number;
  starts_at: string | null;
  expires_at: string | null;
  created_by: string;
  created_by_email: string | null;
  created_at: string;
  updated_at: string;
}

const announcementSchema = z.object({
  title: z.string().min(1, "Title is required").max(255, "Title must be 255 characters or less"),
  message: z.string().min(1, "Message is required").max(10000, "Message must be 10000 characters or less"),
  type: z.enum(["info", "warning", "success", "maintenance", "urgent"]),
  target_audience: z.enum(["all", "authenticated", "guests", "admin"]),
  is_active: z.boolean(),
  is_dismissable: z.boolean(),
  priority: z.number().int().min(0, "Priority must be 0 or higher"),
  starts_at: z.string().nullable().optional(),
  expires_at: z.string().nullable().optional(),
});

type AnnouncementFormData = z.infer<typeof announcementSchema>;

const TYPE_LABELS: Record<string, string> = {
  info: "Info",
  warning: "Warning",
  success: "Success",
  maintenance: "Maintenance",
  urgent: "Urgent",
};

const TYPE_COLORS: Record<string, string> = {
  info: "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/25",
  warning: "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/25",
  success: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/25",
  maintenance: "bg-orange-500/15 text-orange-700 dark:text-orange-400 border-orange-500/25",
  urgent: "bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/25",
};

const AUDIENCE_LABELS: Record<string, string> = {
  all: "All Users",
  authenticated: "Authenticated",
  guests: "Guests",
  admin: "Admins Only",
};

const AUDIENCE_COLORS: Record<string, string> = {
  all: "",
  authenticated: "bg-purple-500/15 text-purple-700 dark:text-purple-400 border-purple-500/25",
  guests: "bg-slate-500/15 text-slate-700 dark:text-slate-400 border-slate-500/25",
  admin: "bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/25",
};

const EMPTY_ANNOUNCEMENTS: Announcement[] = [];
const ANNOUNCEMENT_FILTERS = [
  {
    id: "type",
    label: "Type",
    options: Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label })),
  },
  {
    id: "is_active",
    label: "Status",
    options: [
      { value: "true", label: "Active" },
      { value: "false", label: "Inactive" },
    ],
  },
];

const EMPTY_FORM = {
  title: "",
  message: "",
  type: "info" as const,
  target_audience: "all" as const,
  is_active: false,
  is_dismissable: true,
  priority: 0,
  starts_at: "" as string | null,
  expires_at: "" as string | null,
};

const TYPE_OPTIONS = Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label }));
const AUDIENCE_OPTIONS = Object.entries(AUDIENCE_LABELS).map(([value, label]) => ({ value, label }));

/** Normalize form dates for the API: empty → null; datetime-local → ISO when valid. */
function toApiDate(value: string | null | undefined): string | null {
  if (value == null || value === "") return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function buildAnnouncementPayload(data: AnnouncementFormData) {
  return {
    title: data.title,
    message: data.message,
    type: data.type,
    target_audience: data.target_audience,
    is_active: data.is_active,
    is_dismissable: data.is_dismissable,
    priority: data.priority,
    starts_at: toApiDate(data.starts_at),
    expires_at: toApiDate(data.expires_at),
  };
}

export const AnnouncementsManager: React.FC<AnnouncementsManagerProps> = ({ token: _token }) => {
  const [announcements, setAnnouncements] = useState<Announcement[]>(EMPTY_ANNOUNCEMENTS);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState<Announcement | null>(null);
  const [filterValues, setFilterValues] = useState<FilterSidebarValues>({});
  const [searchQuery, setSearchQuery] = useState("");
  const filterType = filterValues.type?.[0] ?? "all";
  const filterActive = filterValues.is_active?.[0] ?? "all";

  const createForm = useForm<AnnouncementFormData>({
    resolver: zodResolver(announcementSchema),
    defaultValues: EMPTY_FORM,
  });

  const editForm = useForm<AnnouncementFormData>({
    resolver: zodResolver(announcementSchema),
    defaultValues: EMPTY_FORM,
  });

  // Calling watch() with no field name subscribes to every field change, which is exactly
  // what the live preview below needs — re-render on any keystroke/toggle in the dialog.
  const createWatch = createForm.watch();
  const editWatch = editForm.watch();

  const fetchAnnouncements = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (filterType !== "all") params.set("type", filterType);
      if (filterActive !== "all") params.set("is_active", filterActive);
      if (searchQuery.trim()) params.set("search", searchQuery.trim());

      const data = await apiClient.get<{ announcements: Announcement[] }>(
        `/admin/announcements?${params.toString()}`
      );
      setAnnouncements(data.announcements?.length ? data.announcements : EMPTY_ANNOUNCEMENTS);
    } catch (error: any) {
      toast.errorDescribed("Failed to load announcements", error.message || "Unknown error");
    } finally {
      setLoading(false);
    }
  }, [filterType, filterActive, searchQuery]);

  useEffect(() => {
    fetchAnnouncements();
  }, [fetchAnnouncements]);

  const handleCreate = async (data: AnnouncementFormData) => {
    setSubmitting(true);
    try {
      const work = (async () => {
        const responseData = await apiClient.post<{ announcement: Announcement }>(
          "/admin/announcements",
          buildAnnouncementPayload(data)
        );
        setAnnouncements((prev) => [responseData.announcement, ...prev]);
        return responseData;
      })();
      toast.promise(work, {
        loading: "Creating announcement…",
        success: () => {
          setShowCreateDialog(false);
          createForm.reset(EMPTY_FORM);
          return "Announcement created";
        },
        error: (e: any) => e?.message || "Failed to create announcement",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setSubmitting(false);
    }
  };

  const openEdit = (announcement: Announcement) => {
    setSelectedAnnouncement(announcement);
    editForm.reset({
      title: announcement.title,
      message: announcement.message,
      type: announcement.type as any,
      target_audience: announcement.target_audience as any,
      is_active: announcement.is_active,
      is_dismissable: announcement.is_dismissable,
      priority: announcement.priority,
      starts_at: announcement.starts_at ? format(new Date(announcement.starts_at), "yyyy-MM-dd'T'HH:mm") : "",
      expires_at: announcement.expires_at ? format(new Date(announcement.expires_at), "yyyy-MM-dd'T'HH:mm") : "",
    });
    setShowEditDialog(true);
  };

  const handleUpdate = async (data: AnnouncementFormData) => {
    if (!selectedAnnouncement) return;
    setSubmitting(true);
    try {
      const work = (async () => {
        const responseData = await apiClient.put<{ announcement: Announcement }>(
          `/admin/announcements/${selectedAnnouncement.id}`,
          buildAnnouncementPayload(data)
        );

        setAnnouncements((prev) =>
          prev.map((a) => (a.id === selectedAnnouncement.id ? responseData.announcement : a))
        );
        return responseData;
      })();
      toast.promise(work, {
        loading: "Updating announcement…",
        success: () => {
          setShowEditDialog(false);
          setSelectedAnnouncement(null);
          editForm.reset(EMPTY_FORM);
          return "Announcement updated";
        },
        error: (e: any) => e?.message || "Failed to update announcement",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (announcement: Announcement) => {
    try {
      const responseData = await apiClient.put<{ announcement: Announcement }>(
        `/admin/announcements/${announcement.id}`,
        { is_active: !announcement.is_active }
      );

      setAnnouncements((prev) =>
        prev.map((a) => (a.id === announcement.id ? responseData.announcement : a))
      );
      toast.short(announcement.is_active ? "Announcement deactivated" : "Announcement activated");
    } catch (error: any) {
      toast.errorDescribed("Failed to toggle announcement", error.message || "Unknown error");
    }
  };

  const openDelete = (announcement: Announcement) => {
    setSelectedAnnouncement(announcement);
    setShowDeleteDialog(true);
  };

  const handleDelete = async () => {
    if (!selectedAnnouncement) return;
    setSubmitting(true);
    try {
      const work = (async () => {
        await apiClient.delete(`/admin/announcements/${selectedAnnouncement.id}`);
        setAnnouncements((prev) => prev.filter((a) => a.id !== selectedAnnouncement.id));
      })();
      toast.promise(work, {
        loading: "Deleting announcement…",
        success: () => {
          setShowDeleteDialog(false);
          setSelectedAnnouncement(null);
          return "Announcement deleted";
        },
        error: (e: any) => e?.message || "Failed to delete announcement",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setSubmitting(false);
    }
  };

  const formatDate = (dateStr: string | null) => {
    if (!dateStr) return "—";
    return format(new Date(dateStr), "MMM d, yyyy HH:mm");
  };

  const columns = useMemo<ColumnDef<Announcement>[]>(
    () => [
      {
        accessorKey: "title",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Title" />,
        cell: ({ row }) => (
          <span className="font-medium">{row.original.title}</span>
        ),
      },
      {
        accessorKey: "type",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Type" />,
        cell: ({ row }) => (
          <Badge variant="outline" className={TYPE_COLORS[row.original.type] || ""}>
            {TYPE_LABELS[row.original.type] || row.original.type}
          </Badge>
        ),
      },
      {
        accessorKey: "target_audience",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Audience" />,
        cell: ({ row }) => (
          <Badge
            variant="outline"
            className={AUDIENCE_COLORS[row.original.target_audience] || ""}
          >
            {AUDIENCE_LABELS[row.original.target_audience] || row.original.target_audience}
          </Badge>
        ),
      },
      {
        accessorKey: "is_active",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Active" />,
        cell: ({ row }) => (
          <div onClick={(event) => event.stopPropagation()}>
            <Switch
              checked={row.original.is_active}
              onCheckedChange={() => handleToggleActive(row.original)}
            />
          </div>
        ),
      },
      {
        accessorKey: "priority",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Priority" />,
        cell: ({ row }) => row.original.priority,
      },
      {
        id: "schedule",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Schedule" />,
        cell: ({ row }) => {
          const a = row.original;
          if (!a.starts_at && !a.expires_at) {
            return <span className="text-xs text-muted-foreground">—</span>;
          }
          return (
            <div className="space-y-0.5 text-xs text-muted-foreground">
              {a.starts_at && <div>From: {formatDate(a.starts_at)}</div>}
              {a.expires_at && <div>Until: {formatDate(a.expires_at)}</div>}
            </div>
          );
        },
      },
      {
        id: "actions",
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1" onClick={(event) => event.stopPropagation()}>
            <Button variant="ghost" size="sm" onClick={() => openEdit(row.original)}>
              <Edit className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => openDelete(row.original)}
              className="text-destructive hover:text-destructive"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ),
      },
    ],
    // handlers are stable enough for this UI; recreated each render is fine
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [announcements],
  );

  return (
    <div className="space-y-6">
      <DataTable
        columns={columns}
        data={announcements}
        isLoading={loading}
        getRowId={(row) => row.id}
        searchPlaceholder="Search title or message…"
        searchValue={searchQuery}
        onSearchChange={setSearchQuery}
        getSearchText={(row) => `${row.title} ${row.message}`}
        filters={ANNOUNCEMENT_FILTERS}
        filterValues={filterValues}
        onFilterValuesChange={setFilterValues}
        manualFiltering
        toolbar={
          <Button onClick={() => setShowCreateDialog(true)}>
            <Plus className="mr-2 h-4 w-4" />
            New Announcement
          </Button>
        }
        emptyState={
          <div className="flex flex-col items-center gap-2 py-8 text-muted-foreground">
            <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
              <Megaphone className="size-5 text-primary" />
            </IconStack>
            <span>No announcements found</span>
          </div>
        }
      />

      {/* Create Dialog */}
      <Dialog
        open={showCreateDialog}
        onOpenChange={(open) => {
          setShowCreateDialog(open);
          if (!open) createForm.reset(EMPTY_FORM);
        }}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle>Create Announcement</DialogTitle>
            <DialogDescription>
              Broadcast a message to your platform users. Choose the type, audience, and
              optional scheduling.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={createForm.handleSubmit(handleCreate)} className="flex flex-col flex-1 min-h-0">
            {/* Overflow scroll instead of ScrollArea: Base UI ScrollArea + RHF register
                can leave field refs unregistered (values read as undefined on submit). */}
            <div className="flex-1 min-h-0 overflow-y-auto pr-1">
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label htmlFor="create-title">Title *</Label>
                <Controller
                  name="title"
                  control={createForm.control}
                  render={({ field }) => (
                    <Input
                      id="create-title"
                      value={field.value ?? ""}
                      onValueChange={field.onChange}
                      onBlur={field.onBlur}
                      ref={field.ref}
                      name={field.name}
                      placeholder="e.g., Scheduled Maintenance Window"
                      disabled={submitting}
                    />
                  )}
                />
                {createForm.formState.errors.title && (
                  <p className="text-sm text-destructive">
                    {createForm.formState.errors.title.message}
                  </p>
                )}
              </div>

              <div className="grid gap-2">
                <Label htmlFor="create-message">Message *</Label>
                <Controller
                  name="message"
                  control={createForm.control}
                  render={({ field }) => (
                    <Textarea
                      id="create-message"
                      value={field.value ?? ""}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      ref={field.ref}
                      name={field.name}
                      placeholder="Enter the announcement message..."
                      rows={3}
                      disabled={submitting}
                    />
                  )}
                />
                {createForm.formState.errors.message && (
                  <p className="text-sm text-destructive">
                    {createForm.formState.errors.message.message}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="grid gap-2">
                  <Label>Type *</Label>
                  <Controller
                    name="type"
                    control={createForm.control}
                    render={({ field }) => (
                      <Select
                        items={selectItems(TYPE_OPTIONS, (o) => o.value, (o) => o.label)}
                        value={field.value}
                        onValueChange={field.onChange}
                        disabled={submitting}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {TYPE_OPTIONS.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
                <div className="grid gap-2">
                  <Label>Target Audience *</Label>
                  <Controller
                    name="target_audience"
                    control={createForm.control}
                    render={({ field }) => (
                      <Select
                        items={selectItems(AUDIENCE_OPTIONS, (o) => o.value, (o) => o.label)}
                        value={field.value}
                        onValueChange={field.onChange}
                        disabled={submitting}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {AUDIENCE_OPTIONS.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="create-priority">Priority</Label>
                  <Controller
                    name="priority"
                    control={createForm.control}
                    render={({ field }) => (
                      <Input
                        id="create-priority"
                        type="number"
                        min={0}
                        value={Number.isFinite(field.value) ? String(field.value) : "0"}
                        onValueChange={(v) => {
                          const n = Number(v);
                          field.onChange(Number.isNaN(n) ? 0 : n);
                        }}
                        onBlur={field.onBlur}
                        ref={field.ref}
                        name={field.name}
                        disabled={submitting}
                      />
                    )}
                  />
                  {createForm.formState.errors.priority && (
                    <p className="text-sm text-destructive">
                      {createForm.formState.errors.priority.message}
                    </p>
                  )}
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="create-starts">Starts At</Label>
                  <Controller
                    name="starts_at"
                    control={createForm.control}
                    render={({ field }) => (
                      <Input
                        id="create-starts"
                        type="datetime-local"
                        value={field.value ?? ""}
                        onValueChange={field.onChange}
                        onBlur={field.onBlur}
                        ref={field.ref}
                        name={field.name}
                        disabled={submitting}
                      />
                    )}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="create-expires">Expires At</Label>
                  <Controller
                    name="expires_at"
                    control={createForm.control}
                    render={({ field }) => (
                      <Input
                        id="create-expires"
                        type="datetime-local"
                        value={field.value ?? ""}
                        onValueChange={field.onChange}
                        onBlur={field.onBlur}
                        ref={field.ref}
                        name={field.name}
                        disabled={submitting}
                      />
                    )}
                  />
                </div>
              </div>

              <div className="flex items-center gap-6">
                <div className="flex items-center gap-2">
                  <Controller
                    name="is_active"
                    control={createForm.control}
                    render={({ field }) => (
                      <Switch checked={field.value} onCheckedChange={field.onChange} disabled={submitting} />
                    )}
                  />
                  <Label>Active</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Controller
                    name="is_dismissable"
                    control={createForm.control}
                    render={({ field }) => (
                      <Switch checked={field.value} onCheckedChange={field.onChange} disabled={submitting} />
                    )}
                  />
                  <Label>Dismissible</Label>
                </div>
              </div>

              <div className="grid gap-2">
                <Label>Live Preview</Label>
                <div className="overflow-hidden rounded-md border">
                  <AnnouncementPreviewRow
                    announcement={{
                      id: "preview",
                      title: createWatch.title,
                      message: createWatch.message,
                      type: createWatch.type,
                      is_dismissable: createWatch.is_dismissable,
                    }}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  This is exactly how the banner will render once activated — no need to toggle
                  Active on and off to check it.
                </p>
              </div>
            </div>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                type="button"
                onClick={() => setShowCreateDialog(false)}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Creating..." : "Create Announcement"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog
        open={showEditDialog}
        onOpenChange={(open) => {
          setShowEditDialog(open);
          if (!open) {
            setSelectedAnnouncement(null);
            editForm.reset(EMPTY_FORM);
          }
        }}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle>Edit Announcement</DialogTitle>
            <DialogDescription>
              Update the announcement details.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={editForm.handleSubmit(handleUpdate)} className="flex flex-col flex-1 min-h-0">
            <div className="flex-1 min-h-0 overflow-y-auto pr-1">
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label htmlFor="edit-title">Title *</Label>
                <Controller
                  name="title"
                  control={editForm.control}
                  render={({ field }) => (
                    <Input
                      id="edit-title"
                      value={field.value ?? ""}
                      onValueChange={field.onChange}
                      onBlur={field.onBlur}
                      ref={field.ref}
                      name={field.name}
                      placeholder="e.g., Scheduled Maintenance Window"
                      disabled={submitting}
                    />
                  )}
                />
                {editForm.formState.errors.title && (
                  <p className="text-sm text-destructive">
                    {editForm.formState.errors.title.message}
                  </p>
                )}
              </div>

              <div className="grid gap-2">
                <Label htmlFor="edit-message">Message *</Label>
                <Controller
                  name="message"
                  control={editForm.control}
                  render={({ field }) => (
                    <Textarea
                      id="edit-message"
                      value={field.value ?? ""}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      ref={field.ref}
                      name={field.name}
                      placeholder="Enter the announcement message..."
                      rows={3}
                      disabled={submitting}
                    />
                  )}
                />
                {editForm.formState.errors.message && (
                  <p className="text-sm text-destructive">
                    {editForm.formState.errors.message.message}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="grid gap-2">
                  <Label>Type *</Label>
                  <Controller
                    name="type"
                    control={editForm.control}
                    render={({ field }) => (
                      <Select
                        items={selectItems(TYPE_OPTIONS, (o) => o.value, (o) => o.label)}
                        value={field.value}
                        onValueChange={field.onChange}
                        disabled={submitting}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {TYPE_OPTIONS.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
                <div className="grid gap-2">
                  <Label>Target Audience *</Label>
                  <Controller
                    name="target_audience"
                    control={editForm.control}
                    render={({ field }) => (
                      <Select
                        items={selectItems(AUDIENCE_OPTIONS, (o) => o.value, (o) => o.label)}
                        value={field.value}
                        onValueChange={field.onChange}
                        disabled={submitting}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {AUDIENCE_OPTIONS.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="edit-priority">Priority</Label>
                  <Controller
                    name="priority"
                    control={editForm.control}
                    render={({ field }) => (
                      <Input
                        id="edit-priority"
                        type="number"
                        min={0}
                        value={Number.isFinite(field.value) ? String(field.value) : "0"}
                        onValueChange={(v) => {
                          const n = Number(v);
                          field.onChange(Number.isNaN(n) ? 0 : n);
                        }}
                        onBlur={field.onBlur}
                        ref={field.ref}
                        name={field.name}
                        disabled={submitting}
                      />
                    )}
                  />
                  {editForm.formState.errors.priority && (
                    <p className="text-sm text-destructive">
                      {editForm.formState.errors.priority.message}
                    </p>
                  )}
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="edit-starts">Starts At</Label>
                  <Controller
                    name="starts_at"
                    control={editForm.control}
                    render={({ field }) => (
                      <Input
                        id="edit-starts"
                        type="datetime-local"
                        value={field.value ?? ""}
                        onValueChange={field.onChange}
                        onBlur={field.onBlur}
                        ref={field.ref}
                        name={field.name}
                        disabled={submitting}
                      />
                    )}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="edit-expires">Expires At</Label>
                  <Controller
                    name="expires_at"
                    control={editForm.control}
                    render={({ field }) => (
                      <Input
                        id="edit-expires"
                        type="datetime-local"
                        value={field.value ?? ""}
                        onValueChange={field.onChange}
                        onBlur={field.onBlur}
                        ref={field.ref}
                        name={field.name}
                        disabled={submitting}
                      />
                    )}
                  />
                </div>
              </div>

              <div className="flex items-center gap-6">
                <div className="flex items-center gap-2">
                  <Controller
                    name="is_active"
                    control={editForm.control}
                    render={({ field }) => (
                      <Switch checked={field.value} onCheckedChange={field.onChange} disabled={submitting} />
                    )}
                  />
                  <Label>Active</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Controller
                    name="is_dismissable"
                    control={editForm.control}
                    render={({ field }) => (
                      <Switch checked={field.value} onCheckedChange={field.onChange} disabled={submitting} />
                    )}
                  />
                  <Label>Dismissible</Label>
                </div>
              </div>

              <div className="grid gap-2">
                <Label>Live Preview</Label>
                <div className="overflow-hidden rounded-md border">
                  <AnnouncementPreviewRow
                    announcement={{
                      id: "preview",
                      title: editWatch.title,
                      message: editWatch.message,
                      type: editWatch.type,
                      is_dismissable: editWatch.is_dismissable,
                    }}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  This is exactly how the banner will render once activated — no need to toggle
                  Active on and off to check it.
                </p>
              </div>
            </div>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                type="button"
                onClick={() => setShowEditDialog(false)}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Saving..." : "Save Changes"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Announcement</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete &quot;{selectedAnnouncement?.title}&quot;? This
              action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={submitting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {submitting ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
