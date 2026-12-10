import { useCallback, useMemo } from "react";
import { FileText } from "lucide-react";

import { NotesBoard } from "@/components/notes/NotesBoard";
import { StatCard } from "@/components/shared/stat-card";
import {
  useCreateOrganizationNote,
  useCreatePersonalNote,
  useDeleteOrganizationNote,
  useDeletePersonalNote,
  useOrganizationNotesOverview,
  usePersonalNotes,
  useUpdateOrganizationNote,
  useUpdatePersonalNote,
} from "@/hooks/useNotes";
import type { Note } from "@/types/notes";
import { PageHero } from "@/components/layouts/PageHero";

export default function Notes() {
  const {
    data: personalNotes = [],
    isLoading: isPersonalLoading,
    isFetching: isPersonalFetching,
    error: personalError,
    refetch: refetchPersonal,
  } = usePersonalNotes();
  const {
    data: organizationOverview,
    isLoading: isOrgLoading,
    isFetching: isOrgFetching,
    error: orgError,
    refetch: refetchOrganizations,
  } = useOrganizationNotesOverview();
  const createPersonalNote = useCreatePersonalNote();
  const updatePersonalNote = useUpdatePersonalNote();
  const deletePersonalNote = useDeletePersonalNote();
  const createOrganizationNote = useCreateOrganizationNote();
  const updateOrganizationNote = useUpdateOrganizationNote();
  const deleteOrganizationNote = useDeleteOrganizationNote();

  const canManageByOrg = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const org of organizationOverview?.organizations ?? []) {
      map.set(org.organizationId, org.canManage);
    }
    return map;
  }, [organizationOverview?.organizations]);

  const notes = useMemo(() => {
    const merged = [...personalNotes, ...(organizationOverview?.notes ?? [])];
    merged.sort((a, b) => {
      const cmp = b.updatedAt.localeCompare(a.updatedAt);
      return cmp !== 0 ? cmp : b.id.localeCompare(a.id);
    });
    return merged;
  }, [personalNotes, organizationOverview?.notes]);

  const noteCounts = useMemo(
    () => ({
      personal: personalNotes.length,
      organization: organizationOverview?.notes.length ?? 0,
      total: notes.length,
    }),
    [notes.length, organizationOverview?.notes.length, personalNotes.length],
  );

  const canManageNote = useCallback(
    (note: Note) =>
      note.scope === "personal"
        ? true
        : Boolean(note.organizationId && canManageByOrg.get(note.organizationId)),
    [canManageByOrg],
  );

  const error = personalError ?? orgError;

  if (error instanceof Error) {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-6 text-sm text-destructive">
        {error.message}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHero
        description={
          <>
            Keep private reminders in your personal notes, and publish shared
            runbooks or team context to any organization you can manage — all
            from one place.
          </>
        }
        decoration={
          <FileText
            className="absolute right-10 top-10 h-32 w-32 rotate-12 text-primary opacity-5"
            aria-hidden
          />
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          title="Personal"
          value={String(noteCounts.personal)}
          context="Private notes visible only to you"
        />
        <StatCard
          title="Organization"
          value={String(noteCounts.organization)}
          context="Shared notes across your organizations"
        />
        <StatCard
          title="Total"
          value={String(noteCounts.total)}
          context="All notes in this workspace"
        />
      </div>

      <NotesBoard
        title="All Notes"
        description="Personal reminders and shared organization notes. Search by title, content, organization, or author."
        notes={notes}
        isLoading={isPersonalLoading || isOrgLoading}
        isRefreshing={isPersonalFetching || isOrgFetching}
        allowCreate
        createMode="choose-scope"
        initialCreateScope="personal"
        organizationOptions={organizationOverview?.organizations || []}
        onRefresh={() => {
          void refetchPersonal();
          void refetchOrganizations();
        }}
        onCreatePersonal={(input) => createPersonalNote.mutateAsync(input)}
        onCreateOrganization={(organizationId, input) =>
          createOrganizationNote.mutateAsync({ organizationId, input })
        }
        onUpdatePersonal={(noteId, input) =>
          updatePersonalNote.mutateAsync({ noteId, input })
        }
        onUpdateOrganization={(organizationId, noteId, input) =>
          updateOrganizationNote.mutateAsync({ organizationId, noteId, input })
        }
        onDeletePersonal={(noteId) => deletePersonalNote.mutateAsync(noteId)}
        onDeleteOrganization={(organizationId, noteId) =>
          deleteOrganizationNote.mutateAsync({ organizationId, noteId })
        }
        canManageNote={canManageNote}
        emptyStateTitle="No notes yet"
        emptyStateDescription="Create a personal note for private reminders, or pick an organization to share a note with your team."
      />
    </div>
  );
}
