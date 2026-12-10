import { useState, useEffect, useCallback, useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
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
import { Badge } from "@/components/ui/badge";
import {
  Plus,
  Pencil,
  Trash2,
  Loader2,
  Hash,
} from "lucide-react";
import {
  DataTable,
  DataTableColumnHeader,
} from "@/components/data-table";

interface BlogTag {
  id: string;
  name: string;
  slug: string;
  post_count: number;
}

const EMPTY_TAGS: BlogTag[] = [];

export function BlogTagManager() {
  const [tags, setTags] = useState<BlogTag[]>(EMPTY_TAGS);
  const [loading, setLoading] = useState(true);

  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [selectedTag, setSelectedTag] = useState<BlogTag | null>(null);
  const [saving, setSaving] = useState(false);

  const [formData, setFormData] = useState({
    name: "",
  });

  const fetchTags = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get<{ success: boolean; tags: BlogTag[] }>(
        "/admin/blog/tags",
      );
      setTags(res.tags?.length ? res.tags : EMPTY_TAGS);
    } catch {
      toast.error("Failed to fetch tags");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTags();
  }, [fetchTags]);

  const openCreateDialog = () => {
    setSelectedTag(null);
    setFormData({ name: "" });
    setEditDialogOpen(true);
  };

  const openEditDialog = (tag: BlogTag) => {
    setSelectedTag(tag);
    setFormData({ name: tag.name });
    setEditDialogOpen(true);
  };

  const openDeleteDialog = (tag: BlogTag) => {
    setSelectedTag(tag);
    setDeleteDialogOpen(true);
  };

  const handleSave = async () => {
    if (!formData.name.trim()) {
      toast.error("Tag name is required");
      return;
    }
    setSaving(true);
    const payload = {
      name: formData.name.trim(),
    };
    const work = selectedTag
      ? apiClient.put(`/admin/blog/tags/${selectedTag.id}`, payload)
      : apiClient.post("/admin/blog/tags", payload);
    toast.promise(work, {
      loading: selectedTag ? "Updating tag…" : "Creating tag…",
      success: selectedTag ? "Tag updated" : "Tag created",
      error: (e: any) =>
        e?.message ||
        (selectedTag ? "Failed to update tag" : "Failed to create tag"),
    });
    try {
      await work;
      setEditDialogOpen(false);
      fetchTags();
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedTag) return;
    try {
      const work = apiClient.delete(`/admin/blog/tags/${selectedTag.id}`);
      toast.promise(work, {
        loading: "Deleting tag…",
        success: "Tag deleted",
        error: (e: any) => e?.message || "Failed to delete tag",
      });
      await work;
      setDeleteDialogOpen(false);
      fetchTags();
    } catch {
      // toast.promise already surfaced the error (incl. 409 when posts still use the tag)
    }
  };

  const columns = useMemo<ColumnDef<BlogTag>[]>(
    () => [
      {
        accessorKey: "name",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Name" />,
        cell: ({ row }) => <span className="font-medium">{row.original.name}</span>,
      },
      {
        accessorKey: "slug",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Slug" />,
        cell: ({ row }) => (
          <span className="text-sm text-muted-foreground">{row.original.slug}</span>
        ),
      },
      {
        accessorKey: "post_count",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Posts" />,
        cell: ({ row }) => (
          <Badge variant="secondary">{Number(row.original.post_count) || 0}</Badge>
        ),
      },
      {
        id: "actions",
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1" onClick={(event) => event.stopPropagation()}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Edit tag ${row.original.name}`}
              onClick={() => openEditDialog(row.original)}
            >
              <Pencil className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Delete tag ${row.original.name}`}
              onClick={() => openDeleteDialog(row.original)}
              className="text-destructive hover:text-destructive"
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
    <Card className="border-l-2 border-l-primary/40">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Hash className="h-5 w-5" />
              Blog Tags
            </CardTitle>
            <p className="text-sm text-muted-foreground mt-1">
              Manage tags used to label and discover blog posts.
            </p>
          </div>
          <Button onClick={openCreateDialog} className="gap-2">
            <Plus className="h-4 w-4" />
            New Tag
          </Button>
        </div>
      </CardHeader>

      <CardContent>
        <DataTable
          columns={columns}
          data={tags}
          isLoading={loading}
          getRowId={(row) => row.id}
          searchPlaceholder="Search tags…"
          getSearchText={(tag) => `${tag.name} ${tag.slug}`}
          emptyState={
            <div className="px-4 py-6 text-center text-muted-foreground">
              <Hash className="mx-auto mb-2 h-8 w-8 opacity-50" />
              <p className="font-medium">No tags yet</p>
              <p className="mt-1 text-sm">Create a tag to label your blog posts.</p>
            </div>
          }
        />
      </CardContent>

      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {selectedTag ? "Edit Tag" : "Create Tag"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="tag-name">Name *</Label>
              <Input
                id="tag-name"
                value={formData.name}
                onChange={(e) =>
                  setFormData((prev) => ({ ...prev, name: e.target.value }))
                }
                placeholder="Tag name"
                maxLength={50}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              {selectedTag ? "Update" : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Tag</AlertDialogTitle>
            <AlertDialogDescription>
              {selectedTag && Number(selectedTag.post_count) > 0 ? (
                <>
                  <strong>{Number(selectedTag.post_count)}</strong> post
                  {Number(selectedTag.post_count) !== 1 ? "s" : ""} still use
                  &quot;{selectedTag.name}&quot;. Remove the tag from those posts
                  before deleting it.
                </>
              ) : (
                <>
                  Are you sure you want to delete &quot;{selectedTag?.name}
                  &quot;?
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            {selectedTag && Number(selectedTag.post_count) > 0 ? null : (
              <AlertDialogAction
                onClick={handleDelete}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                Delete
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
