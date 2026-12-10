import { NotesBoard } from "@/components/notes/NotesBoard";
import {
  Frame,
  FrameDescription,
  FrameHeader,
  FramePanel,
  FrameTitle,
} from "@/components/shared/frame";
import { Alert, AlertDescription, AlertTitle } from "@/components/reui/alert";
import { AlertCircle } from "lucide-react";
import {
  useCreateOrganizationNote,
  useDeleteOrganizationNote,
  useOrganizationNotesDetail,
  useUpdateOrganizationNote,
} from "@/hooks/useNotes";

interface OrganizationNotesSectionProps {
  organizationId: string;
  organizationName: string;
}

export function OrganizationNotesSection({
  organizationId,
  organizationName,
}: OrganizationNotesSectionProps) {
  const {
    data,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useOrganizationNotesDetail(organizationId);
  const createOrganizationNote = useCreateOrganizationNote();
  const updateOrganizationNote = useUpdateOrganizationNote();
  const deleteOrganizationNote = useDeleteOrganizationNote();

  if (error instanceof Error) {
    return (
      <Alert variant="destructive">
        <AlertCircle />
        <AlertTitle>Failed to load notes</AlertTitle>
        <AlertDescription>{error.message}</AlertDescription>
      </Alert>
    );
  }

  const organization = data?.organization ?? {
    organizationId,
    organizationName,
    canManage: false,
  };

  return (
    <Frame stacked dense className="w-full border-l-2 border-l-primary/40">
      <FrameHeader className="bg-card">
        <p className="mb-1 font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
          Shared workspace
        </p>
        <FrameTitle>Organization Notes</FrameTitle>
        <FrameDescription>
          Runbooks, checklists, and internal reminders for {organizationName}.
        </FrameDescription>
      </FrameHeader>
      <FramePanel className="p-0 shadow-none sm:p-0">
        <div className="p-3 sm:p-4">
          <NotesBoard
            title="Organization Notes"
            description={`Shared notes for ${organizationName}.`}
            notes={data?.notes || []}
            isLoading={isLoading}
            isRefreshing={isFetching}
            allowCreate={organization.canManage}
            createMode="organization-only"
            defaultOrganizationId={organizationId}
            organizationOptions={[organization]}
            onRefresh={() => {
              void refetch();
            }}
            onCreatePersonal={async () => {
              throw new Error("Personal notes are not available in this view");
            }}
            onCreateOrganization={(targetOrganizationId, input) =>
              createOrganizationNote.mutateAsync({
                organizationId: targetOrganizationId,
                input,
              })
            }
            onUpdatePersonal={async () => {
              throw new Error("Personal notes are not available in this view");
            }}
            onUpdateOrganization={(targetOrganizationId, noteId, input) =>
              updateOrganizationNote.mutateAsync({
                organizationId: targetOrganizationId,
                noteId,
                input,
              })
            }
            onDeletePersonal={async () => {
              throw new Error("Personal notes are not available in this view");
            }}
            onDeleteOrganization={(targetOrganizationId, noteId) =>
              deleteOrganizationNote.mutateAsync({
                organizationId: targetOrganizationId,
                noteId,
              })
            }
            canManageNote={() => organization.canManage}
            emptyStateTitle="No organization notes yet"
            emptyStateDescription="Create a shared note for runbooks, checklists, or internal reminders."
          />
        </div>
      </FramePanel>
    </Frame>
  );
}
