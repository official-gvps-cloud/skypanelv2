import { useEffect, useState, useCallback } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { getCsrfTokenFromDocument } from "@/lib/authCookies";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Plus,
  Pencil,
  Trash2,
  GripVertical,
  Loader2,
  FileText,
  X,
} from "lucide-react";
import { toast } from "@/lib/toast";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import RichTextEditor from "@/components/ui/rich-text-editor";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  selectItems,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import Pagination from "@/components/ui/Pagination";
import { apiClient, buildApiUrl } from "@/lib/api";

// Types
interface DocumentationCategory {
  id: string;
  name: string;
  slug: string;
}

interface DocumentationFile {
  id: string;
  filename: string;
  file_size: number;
  mime_type: string;
  created_at: string;
}

interface DocumentationArticle {
  id: string;
  category_id: string;
  title: string;
  slug: string;
  content: string;
  summary: string | null;
  display_order: number;
  is_active: boolean;
  category_name?: string;
  category_slug?: string;
  files?: DocumentationFile[];
  created_at: string;
  updated_at: string;
}

// Schema
const articleSchema = z.object({
  category_id: z.string().uuid("Please select a category"),
  title: z.string().min(1, "Title is required").max(500, "Title must be less than 500 characters"),
  slug: z
    .string()
    .min(1, "Slug is required")
    .max(500, "Slug must be less than 500 characters")
    .regex(/^[a-z0-9-]+$/, "Slug must be lowercase letters, numbers, and hyphens only"),
  content: z.string().min(1, "Content is required"),
  summary: z.string().max(500, "Summary must be less than 500 characters").optional(),
  is_active: z.boolean(),
});

type ArticleFormData = z.infer<typeof articleSchema>;

// Sortable Row Component
function SortableRow({
  article,
  onEdit,
  onDelete,
  onToggleActive,
}: {
  article: DocumentationArticle;
  onEdit: (article: DocumentationArticle) => void;
  onDelete: (article: DocumentationArticle) => void;
  onToggleActive: (article: DocumentationArticle) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: article.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <TableRow ref={setNodeRef} style={style}>
      <TableCell>
        <button
          className="cursor-grab active:cursor-grabbing"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="h-4 w-4 text-muted-foreground" />
        </button>
      </TableCell>
      <TableCell className="font-medium">{article.title}</TableCell>
      <TableCell>
        <code className="text-xs bg-muted px-2 py-1 rounded">{article.slug}</code>
      </TableCell>
      <TableCell>{article.category_name || "-"}</TableCell>
      <TableCell>
        <Badge variant="secondary">{article.files?.length || 0}</Badge>
      </TableCell>
      <TableCell>
        <div className="flex items-center gap-2">
          <Switch
            checked={article.is_active}
            onCheckedChange={() => onToggleActive(article)}
          />
          <span className="text-xs text-muted-foreground">
            {article.is_active ? "Active" : "Inactive"}
          </span>
        </div>
      </TableCell>
      <TableCell>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onEdit(article)}
            aria-label="Edit article"
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onDelete(article)}
            aria-label="Delete article"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}

export default function DocumentationArticleManager() {
  const [articles, setArticles] = useState<DocumentationArticle[]>([]);
  const [categories, setCategories] = useState<DocumentationCategory[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [selectedArticle, setSelectedArticle] = useState<DocumentationArticle | null>(null);
  const [uploadedFiles, setUploadedFiles] = useState<DocumentationFile[]>([]);
  const [filesToDelete, setFilesToDelete] = useState<string[]>([]);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);

  const getCsrfToken = (): string | null => {
    return getCsrfTokenFromDocument();
  };

  const getAuthHeaders = (): HeadersInit => {
    const userStr = localStorage.getItem("auth_user");
    let organizationId: string | undefined;
    
    if (userStr) {
      try {
        const user = JSON.parse(userStr);
        organizationId = user.organizationId;
      } catch {
        // ignore
      }
    }

    const csrfToken = getCsrfToken();
    return {
      ...(csrfToken && { "X-CSRF-Token": csrfToken }),
      ...(organizationId && { "X-Organization-ID": organizationId }),
    };
  };

  const form = useForm<ArticleFormData>({
    resolver: zodResolver(articleSchema),
    defaultValues: {
      category_id: "",
      title: "",
      slug: "",
      content: "",
      summary: "",
      is_active: true,
    },
  });

  const editForm = useForm<ArticleFormData>({
    resolver: zodResolver(articleSchema),
    defaultValues: {
      category_id: "",
      title: "",
      slug: "",
      content: "",
      summary: "",
      is_active: true,
    },
  });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  // Fetch categories
  const fetchCategories = useCallback(async () => {
    try {
      const data = await apiClient.get<{ categories: DocumentationCategory[] }>("/admin/documentation/categories");
      setCategories(data.categories || []);
    } catch (error) {
      console.error("Failed to fetch categories:", error);
    }
  }, []);

  // Fetch articles
  const fetchArticles = useCallback(async () => {
    try {
      setIsLoading(true);
      const params = new URLSearchParams();
      if (selectedCategoryId !== "all") params.set("category_id", selectedCategoryId);
      if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
      const qs = params.toString();
      const url = qs ? `/admin/documentation/articles?${qs}` : "/admin/documentation/articles";
      const data = await apiClient.get<{ articles: DocumentationArticle[] }>(url);
      setArticles(data.articles || []);
    } catch (error) {
      console.error("Failed to fetch articles:", error);
      toast.error("Failed to fetch articles");
    } finally {
      setIsLoading(false);
    }
  }, [selectedCategoryId, debouncedSearch]);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setCurrentPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  useEffect(() => {
    fetchArticles();
  }, [fetchArticles]);

  useEffect(() => {
    const totalPages = Math.max(1, Math.ceil(articles.length / itemsPerPage));
    setCurrentPage((prev) => Math.min(prev, totalPages));
  }, [articles.length, itemsPerPage]);

  const startIndex = (currentPage - 1) * itemsPerPage;
  const paginatedArticles = articles.slice(startIndex, startIndex + itemsPerPage);

  // Handle drag end
  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = articles.findIndex((art) => art.id === active.id);
    const newIndex = articles.findIndex((art) => art.id === over.id);
    const newArticles = arrayMove(articles, oldIndex, newIndex);
    setArticles(newArticles);

    const reorderData = newArticles.map((art, index) => ({
      id: art.id,
      display_order: index,
    }));

    try {
      await apiClient.post("/admin/documentation/articles/reorder", { articles: reorderData });
      toast.short("Articles reordered successfully");
    } catch (error: any) {
      toast.errorDescribed("Failed to reorder articles", error.message || "Unknown error");
      fetchArticles();
    }
  };

  // Format file size
  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  // Upload file
  const uploadFile = async (articleId: string, file: File): Promise<DocumentationFile | null> => {
    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await fetch(
        buildApiUrl(`/api/admin/documentation/articles/${articleId}/files`),
        {
          method: "POST",
          headers: getAuthHeaders(),
          credentials: "include",
          body: formData,
        }
      );

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to upload file");
      return data.file;
    } catch (error) {
      console.error("Failed to upload file:", error);
      throw error;
    }
  };

  // Delete file
  const deleteFile = async (fileId: string): Promise<boolean> => {
    try {
      await apiClient.delete(`/admin/documentation/files/${fileId}`);
      return true;
    } catch (error) {
      console.error("Failed to delete file:", error);
      throw error;
    }
  };

  // Create article
  const handleCreate = async (data: ArticleFormData) => {
    setIsSubmitting(true);
    try {
      const work = (async () => {
        const responseData = await apiClient.post<{ article: DocumentationArticle }>("/admin/documentation/articles", data);
        const newArticle = responseData.article;

        // Upload pending files
        for (const file of pendingFiles) {
          await uploadFile(newArticle.id, file);
        }

        // Merge category name into the sparse server response
        const category = categories.find(c => c.id === newArticle.category_id);
        const mergedArticle: DocumentationArticle = {
          ...newArticle,
          category_name: category?.name,
          category_slug: category?.slug,
          files: [],
        };
        setArticles((prev) => [...prev, mergedArticle]);
        return mergedArticle;
      })();
      toast.promise(work, {
        loading: "Creating article…",
        success: () => {
          setShowCreateDialog(false);
          form.reset();
          setPendingFiles([]);
          return "Article created successfully";
        },
        error: (e: any) => e?.message || "Failed to create article",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setIsSubmitting(false);
    }
  };

  // Edit article
  const handleEdit = async (data: ArticleFormData) => {
    if (!selectedArticle) return;

    setIsSubmitting(true);
    try {
      const work = (async () => {
        const responseData = await apiClient.put<{ article: DocumentationArticle }>(`/admin/documentation/articles/${selectedArticle.id}`, data);

        // Delete marked files
        for (const fileId of filesToDelete) {
          await deleteFile(fileId);
        }

        // Upload new files
        for (const file of pendingFiles) {
          await uploadFile(selectedArticle.id, file);
        }

        // Merge sparse server response with existing article to preserve category_name and files
        const category = categories.find(c => c.id === responseData.article.category_id);
        setArticles((prev) =>
          prev.map((art) =>
            art.id === selectedArticle.id
              ? {
                  ...art,
                  ...responseData.article,
                  category_name: category?.name ?? art.category_name,
                  category_slug: category?.slug ?? art.category_slug,
                  files: art.files,
                }
              : art
          )
        );
        return responseData;
      })();
      toast.promise(work, {
        loading: "Updating article…",
        success: () => {
          setShowEditDialog(false);
          setSelectedArticle(null);
          editForm.reset();
          setUploadedFiles([]);
          setFilesToDelete([]);
          setPendingFiles([]);
          return "Article updated successfully";
        },
        error: (e: any) => e?.message || "Failed to update article",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setIsSubmitting(false);
    }
  };

  // Delete article
  const handleDelete = async () => {
    if (!selectedArticle) return;

    setIsSubmitting(true);
    try {
      const work = (async () => {
        await apiClient.delete(`/admin/documentation/articles/${selectedArticle.id}`);
        setArticles((prev) => prev.filter((art) => art.id !== selectedArticle.id));
      })();
      toast.promise(work, {
        loading: "Deleting article…",
        success: () => {
          setShowDeleteDialog(false);
          setSelectedArticle(null);
          return "Article deleted successfully";
        },
        error: (e: any) => e?.message || "Failed to delete article",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setIsSubmitting(false);
    }
  };

  // Toggle active
  const handleToggleActive = async (article: DocumentationArticle) => {
    try {
      const work = apiClient.put<{ article: DocumentationArticle }>(`/admin/documentation/articles/${article.id}`, { is_active: !article.is_active });
      toast.promise(work, {
        loading: !article.is_active ? "Activating article…" : "Deactivating article…",
        success: `Article ${!article.is_active ? "activated" : "deactivated"}`,
        error: (e: any) => e?.message || "Failed to update article",
      });
      const data = await work;
      setArticles((prev) =>
        prev.map((art) =>
          art.id === article.id ? { ...art, ...data.article, category_name: art.category_name, category_slug: art.category_slug, files: art.files } : art
        )
      );
    } catch {
      // toast.promise already surfaced the error
    }
  };

  // Open edit dialog
  const openEditDialog = async (article: DocumentationArticle) => {
    try {
      const data = await apiClient.get<{ article: DocumentationArticle }>(`/admin/documentation/articles/${article.id}`);
      setSelectedArticle(data.article);
      setUploadedFiles(data.article.files || []);
      setFilesToDelete([]);
      setPendingFiles([]);
      editForm.reset({
        category_id: data.article.category_id,
        title: data.article.title,
        slug: data.article.slug,
        content: data.article.content,
        summary: data.article.summary || "",
        is_active: data.article.is_active,
      });
      setShowEditDialog(true);
    } catch {
      toast.error("Failed to load article");
    }
  };

  // Open delete dialog
  const openDeleteDialog = (article: DocumentationArticle) => {
    setSelectedArticle(article);
    setShowDeleteDialog(true);
  };

  // Handle file input
  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files) {
      setPendingFiles((prev) => [...prev, ...Array.from(files)]);
    }
    e.target.value = "";
  };

  // Remove pending file
  const removePendingFile = (index: number) => {
    setPendingFiles((prev) => prev.filter((_, i) => i !== index));
  };

  // Mark existing file for deletion
  const markFileForDeletion = (fileId: string) => {
    setFilesToDelete((prev) => [...prev, fileId]);
    setUploadedFiles((prev) => prev.filter((f) => f.id !== fileId));
  };

  return (
    <Card className="border-l-2 border-l-primary/40">
      <CardHeader className="flex flex-row items-center justify-between">
        <div className="flex items-center gap-4">
          <CardTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5" />
            Articles
          </CardTitle>
          <Select
                items={[{ value: "all", label: "All Categories" }, ...selectItems(categories, (cat) => cat.id, (cat) => cat.name)]}
            value={selectedCategoryId}
            onValueChange={(value) => {
              setSelectedCategoryId(value);
              setCurrentPage(1);
            }}
          >
            <SelectTrigger className="w-48">
              <SelectValue placeholder="Filter by category" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              {categories.map((cat) => (
                <SelectItem key={cat.id} value={cat.id}>
                  {cat.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search articles…"
            className="w-56"
          />
        </div>
        <Button onClick={() => setShowCreateDialog(true)}>
          <Plus className="h-4 w-4 mr-2" />
          Add Article
        </Button>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="text-center py-8 text-muted-foreground">Loading...</div>
        ) : articles.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            No articles yet. Create your first article to get started.
          </div>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={paginatedArticles.map((a) => a.id)}
              strategy={verticalListSortingStrategy}
            >
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10"></TableHead>
                    <TableHead>Title</TableHead>
                    <TableHead>Slug</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Files</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedArticles.map((article) => (
                    <SortableRow
                      key={article.id}
                      article={article}
                      onEdit={openEditDialog}
                      onDelete={openDeleteDialog}
                      onToggleActive={handleToggleActive}
                    />
                  ))}
                </TableBody>
              </Table>
            </SortableContext>
          </DndContext>
        )}

        <Pagination
          currentPage={currentPage}
          totalItems={articles.length}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
          onItemsPerPageChange={(value) => {
            setItemsPerPage(value);
            setCurrentPage(1);
          }}
          itemsPerPageOptions={[10, 25, 50]}
        />
      </CardContent>

      {/* Create Dialog */}
      <Dialog open={showCreateDialog} onOpenChange={(open) => {
        setShowCreateDialog(open);
        if (!open) {
          setPendingFiles([]);
        }
      }}>
        <DialogContent className="sm:max-w-5xl w-[calc(100%-2rem)] max-h-[90vh] flex flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle>Create Article</DialogTitle>
            <DialogDescription>
              Create a new documentation article.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={form.handleSubmit(handleCreate)} className="flex flex-col flex-1 min-h-0">
            <div className="flex-1 min-h-0 overflow-y-auto pr-1">
            <div className="space-y-4 px-1">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="category_id">Category</Label>
                <Select
                items={selectItems(categories, (cat) => cat.id, (cat) => cat.name)}
                  value={form.watch("category_id")}
                  onValueChange={(value) => form.setValue("category_id", value)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select a category" />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((cat) => (
                      <SelectItem key={cat.id} value={cat.id}>
                        {cat.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {form.formState.errors.category_id && (
                  <p className="text-sm text-destructive">{form.formState.errors.category_id.message}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="title">Title</Label>
                <Input
                  id="title"
                  {...form.register("title")}
                  placeholder="Article title"
                />
                {form.formState.errors.title && (
                  <p className="text-sm text-destructive">{form.formState.errors.title.message}</p>
                )}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="slug">Slug</Label>
              <Input
                id="slug"
                {...form.register("slug")}
                placeholder="url-friendly-slug"
              />
              {form.formState.errors.slug && (
                <p className="text-sm text-destructive">{form.formState.errors.slug.message}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="summary">Summary</Label>
              <Input
                id="summary"
                {...form.register("summary")}
                placeholder="Brief description of the article"
              />
              {form.formState.errors.summary && (
                <p className="text-sm text-destructive">{form.formState.errors.summary.message}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="content">Content</Label>
              <RichTextEditor
                value={form.watch("content") || ""}
                onChange={(html) => form.setValue("content", html)}
                placeholder="Start writing your article..."
                height={350}
              />
              {form.formState.errors.content && (
                <p className="text-sm text-destructive">{form.formState.errors.content.message}</p>
              )}
            </div>

            {/* File Upload */}
            <div className="space-y-2">
              <Label>Attachments</Label>
              <div className="border-2 border-dashed rounded-lg p-4">
                <Input
                  type="file"
                  multiple
                  onChange={handleFileInput}
                  className="cursor-pointer"
                />
                <p className="text-xs text-muted-foreground mt-2">
                  PDF, images, text files. Max 10MB each.
                </p>
              </div>
              {pendingFiles.length > 0 && (
                <div className="space-y-2 mt-2">
                  {pendingFiles.map((file, index) => (
                    <div
                      key={index}
                      className="flex items-center justify-between p-2 border rounded"
                    >
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4" />
                        <span className="text-sm">{file.name}</span>
                        <span className="text-xs text-muted-foreground">
                          ({formatFileSize(file.size)})
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removePendingFile(index)}
                        aria-label="Remove pending file"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between rounded-lg border p-4">
              <div className="space-y-0.5">
                <Label htmlFor="is_active">Active</Label>
              </div>
              <Switch
                id="is_active"
                checked={form.watch("is_active")}
                onCheckedChange={(checked) => form.setValue("is_active", checked)}
              />
            </div>
            </div>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                type="button"
                onClick={() => {
                  setShowCreateDialog(false);
                  setPendingFiles([]);
                }}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Creating...
                  </>
                ) : (
                  "Create"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog open={showEditDialog} onOpenChange={(open) => {
        setShowEditDialog(open);
        if (!open) {
          setUploadedFiles([]);
          setFilesToDelete([]);
          setPendingFiles([]);
        }
      }}>
        <DialogContent className="sm:max-w-5xl w-[calc(100%-2rem)] max-h-[90vh] flex flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle>Edit Article</DialogTitle>
            <DialogDescription>
              Update the article details.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={editForm.handleSubmit(handleEdit)} className="flex flex-col flex-1 min-h-0">
            <div className="flex-1 min-h-0 overflow-y-auto pr-1">
            <div className="space-y-4 px-1">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="edit-category_id">Category</Label>
                <Select
                items={selectItems(categories, (cat) => cat.id, (cat) => cat.name)}
                  value={editForm.watch("category_id")}
                  onValueChange={(value) => editForm.setValue("category_id", value)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select a category" />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((cat) => (
                      <SelectItem key={cat.id} value={cat.id}>
                        {cat.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {editForm.formState.errors.category_id && (
                  <p className="text-sm text-destructive">{editForm.formState.errors.category_id.message}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-title">Title</Label>
                <Input
                  id="edit-title"
                  {...editForm.register("title")}
                  placeholder="Article title"
                />
                {editForm.formState.errors.title && (
                  <p className="text-sm text-destructive">{editForm.formState.errors.title.message}</p>
                )}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-slug">Slug</Label>
              <Input
                id="edit-slug"
                {...editForm.register("slug")}
                placeholder="url-friendly-slug"
              />
              {editForm.formState.errors.slug && (
                <p className="text-sm text-destructive">{editForm.formState.errors.slug.message}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-summary">Summary</Label>
              <Input
                id="edit-summary"
                {...editForm.register("summary")}
                placeholder="Brief description of the article"
              />
              {editForm.formState.errors.summary && (
                <p className="text-sm text-destructive">{editForm.formState.errors.summary.message}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-content">Content</Label>
              <RichTextEditor
                value={editForm.watch("content") || ""}
                onChange={(html) => editForm.setValue("content", html)}
                height={350}
              />
              {editForm.formState.errors.content && (
                <p className="text-sm text-destructive">{editForm.formState.errors.content.message}</p>
              )}
            </div>

            {/* Existing Files */}
            {uploadedFiles.length > 0 && (
              <div className="space-y-2">
                <Label>Current Attachments</Label>
                <div className="space-y-2">
                  {uploadedFiles.map((file) => (
                    <div
                      key={file.id}
                      className="flex items-center justify-between p-2 border rounded"
                    >
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4" />
                        <span className="text-sm">{file.filename}</span>
                        <span className="text-xs text-muted-foreground">
                          ({formatFileSize(file.file_size)})
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => markFileForDeletion(file.id)}
                        aria-label="Remove attached file"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* New File Upload */}
            <div className="space-y-2">
              <Label>Add Attachments</Label>
              <div className="border-2 border-dashed rounded-lg p-4">
                <Input
                  type="file"
                  multiple
                  onChange={handleFileInput}
                  className="cursor-pointer"
                />
                <p className="text-xs text-muted-foreground mt-2">
                  PDF, images, text files. Max 10MB each.
                </p>
              </div>
              {pendingFiles.length > 0 && (
                <div className="space-y-2 mt-2">
                  {pendingFiles.map((file, index) => (
                    <div
                      key={index}
                      className="flex items-center justify-between p-2 border rounded"
                    >
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4" />
                        <span className="text-sm">{file.name}</span>
                        <span className="text-xs text-muted-foreground">
                          ({formatFileSize(file.size)})
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removePendingFile(index)}
                        aria-label="Remove pending file"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between rounded-lg border p-4">
              <div className="space-y-0.5">
                <Label htmlFor="edit-is_active">Active</Label>
              </div>
              <Switch
                id="edit-is_active"
                checked={editForm.watch("is_active")}
                onCheckedChange={(checked) => editForm.setValue("is_active", checked)}
              />
            </div>
            </div>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                type="button"
                onClick={() => {
                  setShowEditDialog(false);
                  setUploadedFiles([]);
                  setFilesToDelete([]);
                  setPendingFiles([]);
                }}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Saving...
                  </>
                ) : (
                  "Save Changes"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Dialog */}
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Article</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete "{selectedArticle?.title}"? This will
              also delete all attached files. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSubmitting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={isSubmitting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isSubmitting ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
