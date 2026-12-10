import { useState, useEffect, useCallback, useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
  FolderOpen,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import {
  DataTable,
  DataTableColumnHeader,
} from "@/components/data-table";

interface BlogCategory {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  display_order: number;
  post_count: number;
}

const EMPTY_CATEGORIES: BlogCategory[] = [];

export function BlogCategoryManager() {
  const [categories, setCategories] = useState<BlogCategory[]>(EMPTY_CATEGORIES);
  const [loading, setLoading] = useState(true);

  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<BlogCategory | null>(null);
  const [saving, setSaving] = useState(false);

  const [formData, setFormData] = useState({
    name: "",
    description: "",
  });

  const fetchCategories = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get<{ success: boolean; categories: BlogCategory[] }>(
        "/admin/blog/categories",
      );
      setCategories(res.categories?.length ? res.categories : EMPTY_CATEGORIES);
    } catch {
      toast.error("Failed to fetch categories");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  const openCreateDialog = () => {
    setSelectedCategory(null);
    setFormData({ name: "", description: "" });
    setEditDialogOpen(true);
  };

  const openEditDialog = (cat: BlogCategory) => {
    setSelectedCategory(cat);
    setFormData({ name: cat.name, description: cat.description || "" });
    setEditDialogOpen(true);
  };

  const openDeleteDialog = (cat: BlogCategory) => {
    setSelectedCategory(cat);
    setDeleteDialogOpen(true);
  };

  const handleSave = async () => {
    if (!formData.name.trim()) {
      toast.error("Category name is required");
      return;
    }
    setSaving(true);
    const payload = {
      name: formData.name,
      description: formData.description || null,
    };
    const work = selectedCategory
      ? apiClient.put(`/admin/blog/categories/${selectedCategory.id}`, payload)
      : apiClient.post("/admin/blog/categories", payload);
    toast.promise(work, {
      loading: selectedCategory ? "Updating category…" : "Creating category…",
      success: selectedCategory ? "Category updated" : "Category created",
      error: () => (selectedCategory ? "Failed to update category" : "Failed to create category"),
    });
    try {
      await work;
      setEditDialogOpen(false);
      fetchCategories();
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedCategory) return;
    try {
      const work = apiClient.delete(`/admin/blog/categories/${selectedCategory.id}`);
      toast.promise(work, {
        loading: "Deleting category…",
        success: "Category deleted",
        error: (e: any) => e?.message || "Failed to delete category",
      });
      await work;
      setDeleteDialogOpen(false);
      fetchCategories();
    } catch {
      // toast.promise already surfaced the error
    }
  };

  const handleReorder = async (catId: string, direction: "up" | "down") => {
    const idx = categories.findIndex((c) => c.id === catId);
    if (idx < 0) return;
    const swapIdx = direction === "up" ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= categories.length) return;

    const updated = [...categories];
    [updated[idx], updated[swapIdx]] = [updated[swapIdx], updated[idx]];

    setCategories(updated);
    try {
      await apiClient.post("/admin/blog/categories/reorder", {
        orders: updated.map((c, i) => ({ id: c.id, display_order: i })),
      });
    } catch {
      toast.error("Failed to reorder categories");
      fetchCategories();
    }
  };

  const columns = useMemo<ColumnDef<BlogCategory>[]>(
    () => [
      {
        id: "order",
        enableSorting: false,
        header: () => <span>Order</span>,
        cell: ({ row }) => {
          const idx = categories.findIndex((c) => c.id === row.original.id);
          return (
            <div className="flex gap-1" onClick={(event) => event.stopPropagation()}>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={() => handleReorder(row.original.id, "up")}
                disabled={idx <= 0}
              >
                <ArrowUp className="h-3 w-3" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={() => handleReorder(row.original.id, "down")}
                disabled={idx < 0 || idx >= categories.length - 1}
              >
                <ArrowDown className="h-3 w-3" />
              </Button>
            </div>
          );
        },
      },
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
        cell: ({ row }) => <Badge variant="secondary">{row.original.post_count}</Badge>,
      },
      {
        id: "actions",
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1" onClick={(event) => event.stopPropagation()}>
            <Button variant="ghost" size="icon" onClick={() => openEditDialog(row.original)}>
              <Pencil className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => openDeleteDialog(row.original)}
              className="text-destructive hover:text-destructive"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ),
      },
    ],
    [categories],
  );

  return (
    <Card className="border-l-2 border-l-primary/40">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <FolderOpen className="h-5 w-5" />
              Blog Categories
            </CardTitle>
            <p className="text-sm text-muted-foreground mt-1">
              Organize your blog posts into categories.
            </p>
          </div>
          <Button onClick={openCreateDialog} className="gap-2">
            <Plus className="h-4 w-4" />
            New Category
          </Button>
        </div>
      </CardHeader>

      <CardContent>
        <DataTable
          columns={columns}
          data={categories}
          isLoading={loading}
          getRowId={(row) => row.id}
          searchPlaceholder="Search categories…"
          getSearchText={(cat) => `${cat.name} ${cat.slug} ${cat.description ?? ""}`}
          emptyState={
            <div className="px-4 py-6 text-center text-muted-foreground">
              <FolderOpen className="mx-auto mb-2 h-8 w-8 opacity-50" />
              <p className="font-medium">No categories yet</p>
              <p className="mt-1 text-sm">Create a category to organize your blog posts.</p>
            </div>
          }
        />
      </CardContent>

      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{selectedCategory ? "Edit Category" : "Create Category"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="cat-name">Name *</Label>
              <Input
                id="cat-name"
                value={formData.name}
                onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="Category name"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cat-desc">Description</Label>
              <Textarea
                id="cat-desc"
                value={formData.description}
                onChange={(e) => setFormData((prev) => ({ ...prev, description: e.target.value }))}
                placeholder="Optional description"
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              {selectedCategory ? "Update" : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Category</AlertDialogTitle>
            <AlertDialogDescription>
              {selectedCategory && selectedCategory.post_count > 0 ? (
                <>
                  <strong>{selectedCategory.post_count}</strong> post{selectedCategory.post_count !== 1 ? 's' : ''} use
                  &quot;{selectedCategory.name}&quot;. Deleting it will remove the category from
                  {selectedCategory.post_count !== 1 ? ' those posts' : ' that post'} — they will not be deleted, just
                  uncategorized.
                </>
              ) : (
                <>Are you sure you want to delete &quot;{selectedCategory?.name}&quot;?</>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
