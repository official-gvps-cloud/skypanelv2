import React, { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Edit, Trash2 } from 'lucide-react';
import type { EmailTemplate } from '@/services/adminEmailTemplateService';
import { format } from 'date-fns';
import {
  DataTable,
  DataTableColumnHeader,
} from '@/components/data-table';

const EMPTY_TEMPLATES: EmailTemplate[] = [];

interface EmailTemplateListProps {
  templates: EmailTemplate[];
  onEdit: (template: EmailTemplate) => void;
  onDelete: (template: EmailTemplate) => Promise<void>;
  isLoading?: boolean;
  isDeleting?: boolean;
}

export const EmailTemplateList: React.FC<EmailTemplateListProps> = ({
  templates,
  onEdit,
  onDelete,
  isLoading,
  isDeleting,
}) => {
  const [pendingDelete, setPendingDelete] = useState<EmailTemplate | null>(null);

  const tableData = templates.length > 0 ? templates : EMPTY_TEMPLATES;

  const columns = useMemo<ColumnDef<EmailTemplate>[]>(
    () => [
      {
        accessorKey: 'name',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Template Name" />,
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <span className="font-medium">{row.original.name}</span>
            {row.original.is_system ? (
              <Badge variant="outline" className="text-[10px] uppercase">
                System
              </Badge>
            ) : null}
          </div>
        ),
      },
      {
        accessorKey: 'subject',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Subject" />,
      },
      {
        accessorKey: 'updated_at',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Last Updated" />,
        cell: ({ row }) =>
          row.original.updated_at
            ? format(new Date(row.original.updated_at), 'MMM d, yyyy HH:mm')
            : 'N/A',
      },
      {
        id: 'actions',
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1" onClick={(event) => event.stopPropagation()}>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onEdit(row.original)}
              className="h-8 w-8 p-0"
            >
              <span className="sr-only">Edit</span>
              <Edit className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setPendingDelete(row.original)}
              disabled={row.original.is_system}
              title={row.original.is_system ? 'System templates cannot be deleted' : 'Delete template'}
              className="h-8 w-8 p-0 text-destructive hover:text-destructive disabled:text-muted-foreground"
            >
              <span className="sr-only">Delete</span>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ),
      },
    ],
    [onEdit],
  );

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    await onDelete(pendingDelete);
    setPendingDelete(null);
  };

  return (
    <>
      <DataTable
        columns={columns}
        data={tableData}
        isLoading={isLoading}
        getRowId={(row) => String(row.id)}
        searchPlaceholder="Search templates…"
        getSearchText={(template) => `${template.name} ${template.subject}`}
        emptyState={<span className="text-sm text-muted-foreground">No templates found.</span>}
      />

      <AlertDialog open={pendingDelete !== null} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Email Template</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete &quot;{pendingDelete?.name}&quot;? This action cannot
              be undone, and any code path that sends this template by name will fail until it is
              recreated.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              disabled={isDeleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeleting ? 'Deleting...' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};
