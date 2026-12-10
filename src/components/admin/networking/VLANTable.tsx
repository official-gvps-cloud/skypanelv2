import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
import { RefreshCw, Trash2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { listVLANs, deleteVLAN, type IPAMVLAN } from "@/services/ipamService";
import {
  DataTable,
  DataTableColumnHeader,
} from "@/components/data-table";

const EMPTY_VLANS: IPAMVLAN[] = [];

export function VLANTable() {
  const queryClient = useQueryClient();
  const [deleteTarget, setDeleteTarget] = useState<IPAMVLAN | null>(null);

  const {
    data,
    isLoading: loading,
    refetch,
  } = useQuery<IPAMVLAN[]>({
    queryKey: ["admin", "networking", "vlans"],
    queryFn: async () => {
      const result = await listVLANs();
      if (!result.success || !result.data) throw new Error(result.error || "Failed to load VLANs");
      return result.data;
    },
  });
  const vlans = data?.length ? data : EMPTY_VLANS;

  const deleteMutation = useMutation({
    mutationFn: (vlan: IPAMVLAN) => deleteVLAN(vlan.region, vlan.label),
    onSuccess: () => {
      toast.short("VLAN deleted");
      setDeleteTarget(null);
      queryClient.invalidateQueries({ queryKey: ["admin", "networking", "vlans"] });
    },
    onError: (err: Error) => toast.errorDescribed("Failed to delete VLAN", err.message || "Unknown error"),
  });

  const columns = useMemo<ColumnDef<IPAMVLAN>[]>(
    () => [
      {
        accessorKey: "label",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Label" />,
        cell: ({ row }) => <span className="font-medium">{row.original.label}</span>,
      },
      {
        accessorKey: "region",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Region" />,
      },
      {
        id: "instances",
        accessorFn: (row) => row.instanceIds.join(" "),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Attached Instances" />,
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1">
            {row.original.instanceIds.length > 0 ? (
              row.original.instanceIds.map((id) => (
                <Badge key={id} variant="secondary" className="font-mono text-xs">
                  {id}
                </Badge>
              ))
            ) : (
              <span className="text-sm text-muted-foreground">None</span>
            )}
          </div>
        ),
      },
      {
        accessorKey: "created",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Created" />,
        cell: ({ row }) =>
          row.original.created ? new Date(row.original.created).toLocaleDateString() : "-",
      },
      {
        id: "actions",
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <div className="text-right" onClick={(event) => event.stopPropagation()}>
            <Button
              variant="ghost"
              size="sm"
              className="text-destructive"
              onClick={() => setDeleteTarget(row.original)}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ),
      },
    ],
    [],
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-semibold">VLANs</h3>
          <p className="text-sm text-muted-foreground">{vlans.length} VLANs</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()} disabled={loading}>
          <RefreshCw className={`mr-1 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      <Card className="border-l-2 border-l-primary/40">
        <CardContent className="pt-6">
          <DataTable
            columns={columns}
            data={vlans}
            isLoading={loading}
            getRowId={(row) => `${row.region}-${row.label}`}
            searchPlaceholder="Filter by label, region, or instance id…"
            getSearchText={(vlan) =>
              [vlan.label, vlan.region, ...vlan.instanceIds.map(String)].join(" ")
            }
            emptyState={<span className="text-sm text-muted-foreground">No VLANs found.</span>}
          />
        </CardContent>
      </Card>

      <AlertDialog open={!!deleteTarget} onOpenChange={(v) => !v && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete VLAN</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete VLAN "{deleteTarget?.label}" in {deleteTarget?.region}?
              This will detach all instances from this VLAN.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget)}
              disabled={deleteMutation.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteMutation.isPending ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
