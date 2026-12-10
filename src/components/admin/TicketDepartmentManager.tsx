import { useMemo, useState } from "react";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";

import {
  useDeleteDepartment,
  useSaveDepartment,
  useTicketDepartments,
} from "@/hooks/useSupportTickets";
import { toast } from "@/lib/toast";
import type { TicketDepartment } from "@/types/support";
import { Badge } from "@/components/reui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Frame,
  FrameHeader,
  FramePanel,
  FrameTitle,
} from "@/components/shared/frame";

const EMPTY_FORM = {
  id: null as string | null,
  name: "",
  description: "",
  is_active: true,
  display_order: "",
};

export function TicketDepartmentManager() {
  const { data, isLoading } = useTicketDepartments(true);
  const departments = useMemo(() => data ?? [], [data]);
  const saveMutation = useSaveDepartment();
  const deleteMutation = useDeleteDepartment();

  const [form, setForm] = useState(EMPTY_FORM);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const editing = Boolean(form.id);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setDialogOpen(true);
  };

  const openEdit = (department: TicketDepartment) => {
    setForm({
      id: department.id,
      name: department.name,
      description: department.description ?? "",
      is_active: department.is_active,
      display_order: String(department.display_order),
    });
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (form.name.trim().length < 2) {
      toast.warning("Name must be at least 2 characters");
      return;
    }
    const orderRaw = form.display_order.trim();
    const displayOrder =
      orderRaw === "" ? undefined : Number(orderRaw);
    if (displayOrder != null && !Number.isFinite(displayOrder)) {
      toast.warning("Display order must be a number");
      return;
    }
    try {
      await saveMutation.mutateAsync({
        id: form.id,
        name: form.name.trim(),
        description: form.description.trim() || null,
        is_active: form.is_active,
        display_order: displayOrder,
      });
      toast.success(editing ? "Department updated" : "Department created");
      setDialogOpen(false);
      setForm(EMPTY_FORM);
    } catch (e: any) {
      toast.errorDescribed("Save failed", e.message || "Unknown error");
    }
  };

  const handleToggleActive = async (department: TicketDepartment) => {
    try {
      await saveMutation.mutateAsync({
        id: department.id,
        name: department.name,
        description: department.description,
        is_active: !department.is_active,
        display_order: department.display_order,
      });
      toast.success(
        department.is_active ? "Department deactivated" : "Department activated",
      );
    } catch (e: any) {
      toast.errorDescribed("Update failed", e.message || "Unknown error");
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await deleteMutation.mutateAsync(deleteId);
      toast.success("Department deleted");
      setDeleteId(null);
    } catch (e: any) {
      toast.errorDescribed("Delete failed", e.message || "Unknown error");
    }
  };

  return (
    <>
      <Frame className="w-full border-l-2 border-l-primary/40" stacked dense>
        <FrameHeader className="flex w-full flex-row flex-wrap items-center justify-between gap-3">
          <FrameTitle>Departments</FrameTitle>
          <Button size="sm" onClick={openCreate}>
            <Plus className="size-3.5" />
            Add department
          </Button>
        </FrameHeader>
        <FramePanel className="p-0 shadow-none">
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Loading departments…
            </div>
          ) : departments.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">
              No departments yet. Add a queue so customers can file tickets into
              it.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead className="hidden sm:table-cell">Slug</TableHead>
                  <TableHead>Tickets</TableHead>
                  <TableHead>Active</TableHead>
                  <TableHead className="hidden md:table-cell">Order</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {departments.map((department) => (
                  <TableRow key={department.id}>
                    <TableCell>
                      <div className="min-w-0">
                        <div className="font-medium">{department.name}</div>
                        {department.description ? (
                          <div className="truncate text-xs text-muted-foreground">
                            {department.description}
                          </div>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="hidden font-mono text-xs text-muted-foreground sm:table-cell">
                      {department.slug}
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary" size="sm" className="tabular-nums">
                        {department.ticket_count ?? 0}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Switch
                          checked={department.is_active}
                          onCheckedChange={() => void handleToggleActive(department)}
                          aria-label={`Toggle ${department.name}`}
                        />
                        <span className="text-xs text-muted-foreground">
                          {department.is_active ? "Active" : "Off"}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="hidden tabular-nums text-muted-foreground md:table-cell">
                      {department.display_order}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="outline"
                          size="icon-sm"
                          aria-label={`Edit ${department.name}`}
                          onClick={() => openEdit(department)}
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button
                          variant="outline"
                          size="icon-sm"
                          aria-label={`Delete ${department.name}`}
                          onClick={() => setDeleteId(department.id)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </FramePanel>
      </Frame>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editing ? "Edit department" : "New department"}
            </DialogTitle>
            <DialogDescription>
              Queues tickets into a named desk. Deleting a department leaves
              existing tickets unassigned.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="dept-name">Name</Label>
              <Input
                id="dept-name"
                value={form.name}
                onChange={(e) =>
                  setForm((current) => ({ ...current, name: e.target.value }))
                }
                placeholder="e.g. Billing"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dept-description">Description</Label>
              <Textarea
                id="dept-description"
                rows={3}
                value={form.description}
                onChange={(e) =>
                  setForm((current) => ({
                    ...current,
                    description: e.target.value,
                  }))
                }
                placeholder="When should a ticket land here?"
                className="resize-none"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dept-order">Display order</Label>
              <Input
                id="dept-order"
                inputMode="numeric"
                value={form.display_order}
                onChange={(e) =>
                  setForm((current) => ({
                    ...current,
                    display_order: e.target.value,
                  }))
                }
                placeholder="Leave blank to append"
              />
            </div>
            <div className="flex items-center justify-between gap-3 border border-border px-3 py-2">
              <div>
                <p className="text-sm font-medium">Active</p>
                <p className="text-xs text-muted-foreground">
                  Inactive queues cannot be selected on new tickets.
                </p>
              </div>
              <Switch
                checked={form.is_active}
                onCheckedChange={(checked) =>
                  setForm((current) => ({ ...current, is_active: checked }))
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => void handleSave()}
              disabled={saveMutation.isPending}
            >
              {saveMutation.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(deleteId)}
        onOpenChange={(open) => {
          if (!open) setDeleteId(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this department?</AlertDialogTitle>
            <AlertDialogDescription>
              Tickets in this queue become unassigned. This does not delete
              tickets.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => void handleDelete()}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
