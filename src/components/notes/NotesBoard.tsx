import { useEffect, useMemo, useState } from "react";
import {
  FileText,
  MoreHorizontal,
  Trash2,
  Pencil,
  Lock,
  Users,
} from "lucide-react";
import { toast } from "@/lib/toast";

import type {
  CreateNoteInput,
  Note,
  NoteScope,
  OrganizationNoteMembership,
} from "@/types/notes";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { IconStack } from "@/components/shared/icon-stack";
import { Frame, FramePanel } from "@/components/shared/frame";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  NotesListToolbar,
  type NotesListFilterState,
} from "@/components/notes/NotesListToolbar";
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
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  selectItems,
} from "@/components/ui/select";
import Pagination from "@/components/ui/Pagination";

type CreateMode = "personal-only" | "organization-only" | "choose-scope";

interface NotesBoardProps {
  title: string;
  description: string;
  notes: Note[];
  isLoading: boolean;
  isRefreshing?: boolean;
  allowCreate: boolean;
  createMode: CreateMode;
  initialCreateScope?: NoteScope;
  defaultOrganizationId?: string | null;
  organizationOptions?: OrganizationNoteMembership[];
  onRefresh?: () => void;
  onCreatePersonal: (input: CreateNoteInput) => Promise<unknown>;
  onCreateOrganization: (
    organizationId: string,
    input: CreateNoteInput,
  ) => Promise<unknown>;
  onUpdatePersonal: (noteId: string, input: CreateNoteInput) => Promise<unknown>;
  onUpdateOrganization: (
    organizationId: string,
    noteId: string,
    input: CreateNoteInput,
  ) => Promise<unknown>;
  onDeletePersonal: (noteId: string) => Promise<unknown>;
  onDeleteOrganization: (
    organizationId: string,
    noteId: string,
  ) => Promise<unknown>;
  canManageNote: (note: Note) => boolean;
  emptyStateTitle: string;
  emptyStateDescription: string;
}

function formatTimestamp(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(parsed);
}

export function NotesBoard({
  title,
  description,
  notes,
  isLoading,
  isRefreshing = false,
  allowCreate,
  createMode,
  initialCreateScope = "personal",
  defaultOrganizationId = null,
  organizationOptions = [],
  onRefresh,
  onCreatePersonal,
  onCreateOrganization,
  onUpdatePersonal,
  onUpdateOrganization,
  onDeletePersonal,
  onDeleteOrganization,
  canManageNote,
  emptyStateTitle,
  emptyStateDescription,
}: NotesBoardProps) {
  const [listFilters, setListFilters] = useState<NotesListFilterState>(
    {
      searchTerm: "",
      searchOperator: "contains",
      scopeFilter: "all",
      scopeOperator: "is",
    },
  );
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Note | null>(null);
  const [editingNote, setEditingNote] = useState<Note | null>(null);
  const [scope, setScope] = useState<NoteScope>(initialCreateScope);
  const [organizationId, setOrganizationId] = useState<string>(
    defaultOrganizationId || "",
  );
  const [titleValue, setTitleValue] = useState("");
  const [contentValue, setContentValue] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const manageableOrganizations = useMemo(
    () => organizationOptions.filter((organization) => organization.canManage),
    [organizationOptions],
  );

  useEffect(() => {
    if (!dialogOpen) {
      setEditingNote(null);
      setTitleValue("");
      setContentValue("");
      setScope(createMode === "organization-only" ? "organization" : initialCreateScope);
      setOrganizationId(defaultOrganizationId || manageableOrganizations[0]?.organizationId || "");
    }
  }, [
    createMode,
    defaultOrganizationId,
    dialogOpen,
    initialCreateScope,
    manageableOrganizations,
  ]);

  const filteredNotes = useMemo(() => {
    return notes.filter((note) => {
      const scopeMatches =
        listFilters.scopeFilter === "all" ||
        (listFilters.scopeOperator === "is_not"
          ? note.scope !== listFilters.scopeFilter
          : note.scope === listFilters.scopeFilter);
      if (!scopeMatches) {
        return false;
      }

      const term = listFilters.searchTerm.trim().toLowerCase();
      if (!term) {
        return true;
      }

      const haystack = [
        note.title,
        note.content,
        note.organizationName || "",
        note.updatedBy?.name || "",
        note.updatedBy?.email || "",
      ]
        .join(" ")
        .toLowerCase();

      switch (listFilters.searchOperator) {
        case "not_contains":
          return !haystack.includes(term);
        case "starts_with":
          return haystack.startsWith(term);
        case "ends_with":
          return haystack.endsWith(term);
        case "is":
          return haystack === term;
        default:
          return haystack.includes(term);
      }
    });
  }, [listFilters, notes]);

  const totalPages = Math.max(1, Math.ceil(filteredNotes.length / limit));
  const currentPage = Math.min(page, totalPages);
  const pagedNotes = filteredNotes.slice(
    (currentPage - 1) * limit,
    currentPage * limit,
  );

  const openCreateDialog = () => {
    setEditingNote(null);
    setDialogOpen(true);
  };

  const openEditDialog = (note: Note) => {
    setEditingNote(note);
    setScope(note.scope);
    setOrganizationId(note.organizationId || defaultOrganizationId || "");
    setTitleValue(note.title);
    setContentValue(note.content);
    setDialogOpen(true);
  };

  const handleSubmit = async () => {
    const normalizedTitle = titleValue.trim();
    if (!normalizedTitle) {
      toast.error("Title is required");
      return;
    }

    if (scope === "organization" && !organizationId) {
      toast.error("Select an organization for this note");
      return;
    }

    setSubmitting(true);
    const payload = {
      title: normalizedTitle,
      content: contentValue,
    };

    const isPersonal = editingNote
      ? editingNote.scope === "personal"
      : scope === "personal";
    const successMsg = editingNote
      ? isPersonal
        ? "Personal note updated"
        : "Organization note updated"
      : isPersonal
        ? "Personal note created"
        : "Organization note created";

    try {
      const work = editingNote
        ? editingNote.scope === "personal"
          ? onUpdatePersonal(editingNote.id, payload)
          : onUpdateOrganization(editingNote.organizationId!, editingNote.id, payload)
        : scope === "personal"
          ? onCreatePersonal(payload)
          : onCreateOrganization(organizationId, payload);

      toast.promise(work, {
        loading: editingNote ? "Saving note…" : "Creating note…",
        success: successMsg,
        error: (e: any) => e?.message || "Failed to save note",
      });
      await work;

      setDialogOpen(false);
    } catch (error: any) {
      // toast.promise already surfaced the error
      console.error("Failed to save note:", error);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) {
      return;
    }

    setSubmitting(true);
    const successMsg =
      deleteTarget.scope === "personal"
        ? "Personal note deleted"
        : "Organization note deleted";

    try {
      const work =
        deleteTarget.scope === "personal"
          ? onDeletePersonal(deleteTarget.id)
          : onDeleteOrganization(deleteTarget.organizationId!, deleteTarget.id);

      toast.promise(work, {
        loading: "Deleting note…",
        success: successMsg,
        error: (e: any) => e?.message || "Failed to delete note",
      });
      await work;
      setDeleteTarget(null);
    } catch (error: any) {
      // toast.promise already surfaced the error
      console.error("Failed to delete note:", error);
    } finally {
      setSubmitting(false);
    }
  };

  const showScopeSelector = createMode === "choose-scope" && !editingNote;
  const showOrganizationSelect =
    (createMode === "organization-only" || scope === "organization") &&
    !editingNote;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>

      <NotesListToolbar
        filters={listFilters}
        onFiltersChange={(nextFilters) => {
          setListFilters(nextFilters);
          setPage(1);
        }}
        onCreate={openCreateDialog}
        createDisabled={!allowCreate}
        onRefresh={onRefresh}
        isRefreshing={isRefreshing}
        showScopeFilter={createMode === "choose-scope"}
      />

      {isLoading ? (
        <Frame
          stacked
          dense
          className="border-l-2 border-l-primary/40"
          aria-label="Loading notes"
        >
          {[1, 2, 3].map((item) => (
            <FramePanel key={item} className="space-y-3 p-5">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-4 w-32" />
            </FramePanel>
          ))}
        </Frame>
      ) : filteredNotes.length === 0 ? (
        <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-14 ring-1 ring-foreground/10">
          <EmptyHeader>
            <EmptyMedia>
              <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
                <FileText className="size-5 text-primary" />
              </IconStack>
            </EmptyMedia>
            <EmptyTitle>
              {listFilters.searchTerm.trim() ||
              listFilters.scopeFilter !== "all"
                ? "No notes match your filters"
                : emptyStateTitle}
            </EmptyTitle>
            <EmptyDescription>
              {listFilters.searchTerm.trim() ||
              listFilters.scopeFilter !== "all"
                ? "Try adjusting or clearing your search and scope filters."
                : emptyStateDescription}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Frame
          stacked
          dense
          className="border-l-2 border-l-primary/40"
          aria-label="Notes"
        >
          {pagedNotes.map((note) => {
            const manageable = canManageNote(note);

            return (
              <FramePanel key={note.id} className="space-y-4 p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-semibold">{note.title}</h3>
                      <Badge variant="outline">
                        {note.scope === "personal" ? (
                          <>
                            <Lock className="mr-1 h-3 w-3" />
                            Personal
                          </>
                        ) : (
                          <>
                            <Users className="mr-1 h-3 w-3" />
                            Organization
                          </>
                        )}
                      </Badge>
                      {note.organizationName ? (
                        <Badge variant="secondary">
                          {note.organizationName}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words text-sm text-muted-foreground">
                      {note.content || "No content"}
                    </p>
                  </div>
                  <div className="flex items-center justify-end">
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon">
                          <MoreHorizontal className="h-4 w-4" />
                          <span className="sr-only">Note actions</span>
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {manageable ? (
                          <>
                            <DropdownMenuItem
                              onSelect={(event) => {
                                event.preventDefault();
                                openEditDialog(note);
                              }}
                            >
                              <Pencil className="mr-2 h-4 w-4" />
                              Edit
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              className="text-destructive focus:text-destructive"
                              onSelect={() => {
                                setDeleteTarget(note);
                              }}
                            >
                              <Trash2 className="mr-2 h-4 w-4" />
                              Delete
                            </DropdownMenuItem>
                          </>
                        ) : (
                          <DropdownMenuItem disabled>
                            <Lock className="mr-2 h-4 w-4" />
                            Read only
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
                <div className="flex flex-col gap-1 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                  <span>
                    Updated {formatTimestamp(note.updatedAt)}
                    {note.updatedBy?.name || note.updatedBy?.email
                      ? ` by ${note.updatedBy?.name || note.updatedBy?.email}`
                      : ""}
                  </span>
                  <span>Created {formatTimestamp(note.createdAt)}</span>
                </div>
              </FramePanel>
            );
          })}
        </Frame>
      )}

      <Pagination
        currentPage={currentPage}
        totalItems={filteredNotes.length}
        itemsPerPage={limit}
        onPageChange={setPage}
        onItemsPerPageChange={(newLimit) => {
          setLimit(newLimit);
          setPage(1);
        }}
        showItemsPerPage
        itemsPerPageOptions={[10, 25, 50, 100]}
      />

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="flex max-h-[85vh] min-h-0 max-w-2xl flex-col overflow-hidden sm:max-w-2xl">
          <DialogHeader className="shrink-0">
            <DialogTitle>{editingNote ? "Edit Note" : "Create Note"}</DialogTitle>
            <DialogDescription>
              {editingNote
                ? "Update the note title or content."
                : "Create a note and choose whether it stays personal or belongs to an organization."}
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-1">
            {showScopeSelector ? (
              <div className="space-y-2">
                <label className="text-sm font-medium" htmlFor="note-scope">
                  Note Scope
                </label>
                <Select
                  value={scope}
                  onValueChange={(value) => setScope(value as NoteScope)}
                >
                  <SelectTrigger id="note-scope">
                    <SelectValue placeholder="Select note scope" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="personal">Personal</SelectItem>
                    <SelectItem
                      value="organization"
                      disabled={manageableOrganizations.length === 0}
                    >
                      Organization
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            {showOrganizationSelect ? (
              <div className="space-y-2">
                <label className="text-sm font-medium" htmlFor="note-organization">
                  Organization
                </label>
                <Select
                  items={selectItems(manageableOrganizations, (o) => o.organizationId, (o) => o.organizationName)}
                  value={organizationId}
                  onValueChange={setOrganizationId}
                >
                  <SelectTrigger id="note-organization">
                    <SelectValue placeholder="Select an organization" />
                  </SelectTrigger>
                  <SelectContent>
                    {manageableOrganizations.map((organization) => (
                      <SelectItem
                        key={organization.organizationId}
                        value={organization.organizationId}
                      >
                        {organization.organizationName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor="note-title">
                Title
              </label>
              <Input
                id="note-title"
                value={titleValue}
                onChange={(event) => setTitleValue(event.target.value)}
                placeholder="Quarterly checklist"
                maxLength={160}
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor="note-content">
                Content
              </label>
              <Textarea
                id="note-content"
                value={contentValue}
                onChange={(event) => setContentValue(event.target.value)}
                placeholder="Write your notes here..."
                className="field-sizing-fixed min-h-[220px] max-h-[45vh] resize-y overflow-y-auto"
                maxLength={50000}
              />
            </div>
          </div>

          <DialogFooter className="shrink-0">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setDialogOpen(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="button" onClick={handleSubmit} disabled={submitting}>
              {submitting ? "Saving..." : editingNote ? "Save Changes" : "Create Note"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !submitting) {
            setDeleteTarget(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete note</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove{" "}
              <span className="font-medium">{deleteTarget?.title}</span>.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              onClick={() => void handleDelete()}
              disabled={submitting}
            >
              {submitting ? "Deleting..." : "Delete"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
