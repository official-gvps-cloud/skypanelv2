/**
 * Canned-response (macro) CRUD dialog.
 *
 * Extracted from the legacy AdminSupportView so the new slim orchestrator and
 * any future call site can reuse it. Uses the shared TanStack Query hooks.
 * Includes a confirm step for delete (previously a one-click action).
 */

import React, { useState } from "react";
import { Loader2, Pencil, Trash2 } from "lucide-react";

import {
  useDeleteMacro,
  useSaveMacro,
  useTicketMacros,
} from "@/hooks/useSupportTickets";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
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
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";

interface MacroManagerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const EMPTY_FORM = { id: null as string | null, title: "", body: "", category: "" };

export const MacroManagerDialog: React.FC<MacroManagerDialogProps> = ({
  open,
  onOpenChange,
}) => {
  const { data: macros = [], isLoading } = useTicketMacros();
  const saveMutation = useSaveMacro();
  const deleteMutation = useDeleteMacro();

  const [form, setForm] = useState(EMPTY_FORM);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const handleSave = async () => {
    if (!form.title.trim() || !form.body.trim()) {
      toast.warning("Title and body are required");
      return;
    }
    try {
      await saveMutation.mutateAsync({
        id: form.id,
        title: form.title.trim(),
        body: form.body.trim(),
        category: form.category.trim() || undefined,
      });
      toast.success(form.id ? "Macro updated" : "Macro created");
      setForm(EMPTY_FORM);
    } catch (e: any) {
      toast.errorDescribed("Save failed", e.message || "Unknown error");
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await deleteMutation.mutateAsync(deleteId);
      toast.success("Macro deleted");
      setDeleteId(null);
      if (form.id === deleteId) setForm(EMPTY_FORM);
    } catch (e: any) {
      toast.errorDescribed("Delete failed", e.message || "Unknown error");
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="gap-0 p-0 sm:max-w-2xl">
          <DialogHeader className="space-y-1.5 border-b border-border px-6 py-4 text-left">
            <DialogTitle className="text-base font-semibold">
              Canned responses
            </DialogTitle>
            <DialogDescription>
              Reusable reply text for the composer. Inserting a macro pastes its
              body as literal text — no variables or templating.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 px-6 py-4">
            <div className="grid gap-3 rounded-lg border border-border bg-muted/20 p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="macro-title" className="text-xs font-medium">
                    Title
                  </Label>
                  <Input
                    id="macro-title"
                    value={form.title}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, title: e.target.value }))
                    }
                    placeholder="e.g. Requesting more info"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label
                    htmlFor="macro-category"
                    className="text-xs font-medium"
                  >
                    Category (optional)
                  </Label>
                  <Input
                    id="macro-category"
                    value={form.category}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, category: e.target.value }))
                    }
                    placeholder="e.g. billing"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="macro-body" className="text-xs font-medium">
                  Body
                </Label>
                <Textarea
                  id="macro-body"
                  rows={4}
                  value={form.body}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, body: e.target.value }))
                  }
                  placeholder="Reply text to insert…"
                  className="resize-none"
                />
              </div>
              <div className="flex justify-end gap-2">
                {form.id && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setForm(EMPTY_FORM)}
                  >
                    Cancel edit
                  </Button>
                )}
                <Button
                  size="sm"
                  onClick={handleSave}
                  disabled={saveMutation.isPending}
                >
                  {saveMutation.isPending && (
                    <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                  )}
                  {form.id ? "Update macro" : "Create macro"}
                </Button>
              </div>
            </div>

            <ScrollArea className="max-h-72">
              <div className="space-y-2 pr-2">
                {isLoading ? (
                  <p className="text-sm text-muted-foreground">Loading…</p>
                ) : macros.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                    No macros yet. Create one above.
                  </p>
                ) : (
                  macros.map((macro) => (
                    <div
                      key={macro.id}
                      className="flex items-start justify-between gap-3 rounded-lg border border-border bg-card p-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-medium text-foreground">
                          {macro.title}
                        </p>
                        <p className="line-clamp-2 text-xs text-muted-foreground">
                          {macro.body}
                        </p>
                        {macro.category && (
                          <span className="inline-flex rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                            {macro.category}
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          onClick={() =>
                            setForm({
                              id: macro.id,
                              title: macro.title,
                              body: macro.body,
                              category: macro.category || "",
                            })
                          }
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8 text-destructive hover:text-destructive"
                          onClick={() => setDeleteId(macro.id)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </ScrollArea>
          </div>

          <DialogFooter className="mx-0 mb-0 border-border bg-transparent px-6 py-3">
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete macro confirm */}
      <AlertDialog open={!!deleteId} onOpenChange={(o) => !o && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this macro?</AlertDialogTitle>
            <AlertDialogDescription>
              The canned response will be removed. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={handleDelete}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};
