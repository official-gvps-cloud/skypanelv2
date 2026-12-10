import { useState, useEffect, useCallback, useMemo } from "react";
import { getCoreRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table";
import { apiClient, buildApiUrl } from "@/lib/api";
import { getCsrfTokenFromDocument } from "@/lib/authCookies";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/reui/badge";
import { cn } from "@/lib/utils";
import { DataGrid } from "@/components/data-grid/data-grid";
import { DataGridScrollArea } from "@/components/data-grid/data-grid-scroll-area";
import { DataGridTable } from "@/components/data-grid/data-grid-table";
import {
  Filters,
  createFilter,
  type Filter as ReuiFilter,
  type FilterFieldConfig,
} from "@/components/reui/filters";
import {
  Frame,
  FrameFooter,
  FrameHeader,
  FramePanel,
  FrameTitle,
} from "@/components/shared/frame";
import { IconStack } from "@/components/shared/icon-stack";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import Pagination from "@/components/ui/Pagination";
import { BlogPostWizard } from "@/components/admin/blog/BlogPostWizard";
import {
  Plus,
  Pencil,
  Trash2,
  RefreshCw,
  X,
  Eye,
  FileText,
  BookOpen,
  Check,
  ListFilter,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";

interface BlogTag {
  id: string;
  name: string;
  slug: string;
  post_count?: number;
}

interface BlogCategory {
  id: string;
  name: string;
  slug: string;
  description?: string;
}

type BlogPostStatus = "draft" | "published" | "archived";
type ComputedBlogStatus = BlogPostStatus | "scheduled";

interface BlogPost {
  id: string;
  title: string;
  slug: string;
  content: string;
  excerpt: string | null;
  cover_image_url: string | null;
  category_id: string | null;
  category_name: string | null;
  category_slug: string | null;
  status: BlogPostStatus;
  computed_status?: ComputedBlogStatus;
  publish_at: string | null;
  author_name: string | null;
  meta_title: string | null;
  meta_description: string | null;
  og_image_url: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  tags: BlogTag[];
}

interface PaginationInfo {
  currentPage: number;
  totalItems: number;
  itemsPerPage: number;
}

// Convert an ISO timestamp to a <input type="datetime-local"> value (local time, no timezone suffix).
const toDatetimeLocalValue = (iso: string | null): string => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// Convert a <input type="datetime-local"> value back to an ISO timestamp (or null if empty).
const fromDatetimeLocalValue = (value: string): string | null => {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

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
    } catch {}
  }
  const csrfToken = getCsrfToken();
  return {
    ...(csrfToken && { "X-CSRF-Token": csrfToken }),
    ...(organizationId && { "X-Organization-ID": organizationId }),
  };
};

export function BlogPostManager() {
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [categories, setCategories] = useState<BlogCategory[]>([]);
  const [allTags, setAllTags] = useState<BlogTag[]>([]);
  const [loading, setLoading] = useState(true);
  const [pagination, setPagination] = useState<PaginationInfo>({
    currentPage: 1,
    totalItems: 0,
    itemsPerPage: 10,
  });
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");

  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [selectedPost, setSelectedPost] = useState<BlogPost | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [pendingCoverFile, setPendingCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [coverFileInputKey, setCoverFileInputKey] = useState(0);

  const [formData, setFormData] = useState({
    title: "",
    slug: "",
    content: "",
    excerpt: "",
    category_id: "",
    status: "draft" as BlogPostStatus,
    publish_at: "",
    meta_title: "",
    meta_description: "",
    og_image_url: "",
    tag_ids: [] as string[],
  });
  const [newTagName, setNewTagName] = useState("");

  // Bulk selection + actions
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleteDialogOpen, setBulkDeleteDialogOpen] = useState(false);
  const [bulkStatusValue, setBulkStatusValue] = useState<BlogPostStatus>("published");
  const [bulkCategoryValue, setBulkCategoryValue] = useState<string>("none");
  const [isBulkActing, setIsBulkActing] = useState(false);

  const fetchPosts = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: pagination.currentPage.toString(),
        limit: pagination.itemsPerPage.toString(),
      });
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (categoryFilter !== "all") params.set("category_id", categoryFilter);
      if (searchQuery) params.set("search", searchQuery);

      const res = await apiClient.get<{ success: boolean; posts: BlogPost[]; pagination: PaginationInfo }>(
        `/admin/blog/posts?${params.toString()}`,
      );
      setPosts(res.posts || []);
      setPagination(res.pagination || { currentPage: 1, totalItems: 0, itemsPerPage: 10 });
    } catch {
      toast.error("Failed to fetch blog posts");
    } finally {
      setLoading(false);
    }
  }, [pagination.currentPage, pagination.itemsPerPage, statusFilter, categoryFilter, searchQuery]);

  const fetchCategories = useCallback(async () => {
    try {
      const res = await apiClient.get<{ success: boolean; categories: BlogCategory[] }>(
        "/admin/blog/categories",
      );
      setCategories(res.categories || []);
    } catch (err) {
      console.error("Failed to fetch blog categories:", err);
      toast.error("Failed to load categories");
    }
  }, []);

  const fetchTags = useCallback(async () => {
    try {
      const res = await apiClient.get<{ success: boolean; tags: BlogTag[] }>(
        "/admin/blog/tags",
      );
      setAllTags(res.tags || []);
    } catch (err) {
      console.error("Failed to fetch blog tags:", err);
      toast.error("Failed to load tags");
    }
  }, []);

  useEffect(() => {
    fetchPosts();
  }, [fetchPosts]);

  useEffect(() => {
    fetchCategories();
    fetchTags();
  }, [fetchCategories, fetchTags]);

  const clearPendingCover = useCallback(() => {
    setCoverPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setPendingCoverFile(null);
    setCoverFileInputKey((k) => k + 1);
  }, []);

  const openCreateDialog = () => {
    clearPendingCover();
    setSelectedPost(null);
    setFormData({
      title: "",
      slug: "",
      content: "",
      excerpt: "",
      category_id: "",
      status: "draft",
      publish_at: "",
      meta_title: "",
      meta_description: "",
      og_image_url: "",
      tag_ids: [],
    });
    setEditDialogOpen(true);
  };

  const openEditDialog = (post: BlogPost) => {
    clearPendingCover();
    setSelectedPost(post);
    setFormData({
      title: post.title,
      slug: post.slug,
      content: post.content || "",
      excerpt: post.excerpt || "",
      category_id: post.category_id || "",
      status: post.status,
      publish_at: toDatetimeLocalValue(post.publish_at),
      meta_title: post.meta_title || "",
      meta_description: post.meta_description || "",
      og_image_url: post.og_image_url || "",
      tag_ids: post.tags?.map((t) => t.id) || [],
    });
    setEditDialogOpen(true);
  };

  const openDeleteDialog = (post: BlogPost) => {
    setSelectedPost(post);
    setDeleteDialogOpen(true);
  };

  const handleSave = async () => {
    if (!formData.title.trim()) {
      toast.error("Title is required");
      return;
    }
    setSaving(true);
    const payload: Record<string, unknown> = {
      title: formData.title,
      slug: formData.slug || undefined,
      content: formData.content,
      excerpt: formData.excerpt || null,
      category_id: formData.category_id || null,
      status: formData.status,
      publish_at: fromDatetimeLocalValue(formData.publish_at),
      meta_title: formData.meta_title || null,
      meta_description: formData.meta_description || null,
      og_image_url: formData.og_image_url.trim() || null,
      tag_ids: formData.tag_ids,
    };

    try {
      if (selectedPost) {
        const work = apiClient.put(`/admin/blog/posts/${selectedPost.id}`, payload);
        toast.promise(work, {
          loading: "Updating post…",
          success: "Post updated",
          error: (e: any) => e?.message || "Failed to update post",
        });
        await work;
      } else {
        const work = apiClient.post<{ success: boolean; post: BlogPost }>(
          "/admin/blog/posts",
          payload,
        );
        toast.promise(work, {
          loading: "Creating post…",
          success: "Post created",
          error: (e: any) => e?.message || "Failed to create post",
        });
        const res = await work;
        const newId = res?.post?.id;
        if (pendingCoverFile && newId) {
          setUploadingCover(true);
          try {
            const formDataUpload = new FormData();
            formDataUpload.append("cover", pendingCoverFile);
            const uploadWork = fetch(
              buildApiUrl(`/api/admin/blog/posts/${newId}/cover-image`),
              {
                method: "POST",
                headers: getAuthHeaders(),
                credentials: "include",
                body: formDataUpload,
              },
            ).then(async (uploadRes) => {
              if (!uploadRes.ok) throw new Error("Upload failed");
              return uploadRes.json();
            });
            toast.promise(uploadWork, {
              loading: "Uploading cover image…",
              success: "Cover image uploaded",
              error: () => "Post created but cover upload failed",
            });
            await uploadWork;
          } catch {
            // toast.promise already surfaced the error
          } finally {
            setUploadingCover(false);
          }
        }
      }
      clearPendingCover();
      setEditDialogOpen(false);
      fetchPosts();
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedPost) return;
    try {
      const work = apiClient.delete(`/admin/blog/posts/${selectedPost.id}`);
      toast.promise(work, {
        loading: "Deleting post…",
        success: "Post deleted",
        error: (e: any) => e?.message || "Failed to delete post",
      });
      await work;
      setDeleteDialogOpen(false);
      fetchPosts();
    } catch {
      // toast.promise already surfaced the error
    }
  };

  const handleToggleStatus = async (post: BlogPost) => {
    const newStatus = post.status === "published" ? "draft" : "published";
    try {
      const work = apiClient.put(`/admin/blog/posts/${post.id}`, { status: newStatus });
      toast.promise(work, {
        loading: newStatus === "published" ? "Publishing…" : "Unpublishing…",
        success: `Post ${newStatus === "published" ? "published" : "unpublished"}`,
        error: (e: any) => e?.message || "Failed to update post status",
      });
      await work;
      fetchPosts();
    } catch {
      // toast.promise already surfaced the error
    }
  };

  const handleCoverUpload = async (postId: string, file: File) => {
    setUploadingCover(true);
    try {
      const formDataUpload = new FormData();
      formDataUpload.append("cover", file);
      const work = fetch(buildApiUrl(`/api/admin/blog/posts/${postId}/cover-image`), {
        method: "POST",
        headers: getAuthHeaders(),
        credentials: "include",
        body: formDataUpload,
      }).then(async (res) => {
        if (!res.ok) throw new Error("Upload failed");
        return res.json();
      });
      toast.promise(work, {
        loading: "Uploading cover image…",
        success: "Cover image uploaded",
        error: (e: any) => e?.message || "Failed to upload cover image",
      });
      const data = await work;
      // Refresh the dialog snapshot so the cover preview renders immediately;
      // fetchPosts() only updates the list, not selectedPost.
      setSelectedPost((prev) =>
        prev && prev.id === postId ? { ...prev, cover_image_url: data.coverImageUrl } : prev,
      );
      fetchPosts();
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setUploadingCover(false);
    }
  };

  const handleCoverDelete = async (postId: string) => {
    try {
      const work = apiClient.delete(`/admin/blog/posts/${postId}/cover-image`);
      toast.promise(work, {
        loading: "Removing cover image…",
        success: "Cover image removed",
        error: (e: any) => e?.message || "Failed to remove cover image",
      });
      await work;
      setSelectedPost((prev) =>
        prev && prev.id === postId ? { ...prev, cover_image_url: null } : prev,
      );
      fetchPosts();
    } catch {
      // toast.promise already surfaced the error
    }
  };

  const handleCreateTag = async () => {
    if (!newTagName.trim()) return;
    try {
      const res = await apiClient.post<{ success: boolean; tag: BlogTag }>("/admin/blog/tags", {
        name: newTagName.trim(),
      });
      setAllTags((prev) => [...prev, res.tag]);
      setFormData((prev) => ({ ...prev, tag_ids: [...prev.tag_ids, res.tag.id] }));
      setNewTagName("");
    } catch {
      toast.error("Failed to create tag");
    }
  };

  const toggleTag = (tagId: string) => {
    setFormData((prev) => ({
      ...prev,
      tag_ids: prev.tag_ids.includes(tagId)
        ? prev.tag_ids.filter((id) => id !== tagId)
        : [...prev.tag_ids, tagId],
    }));
  };

  // Row selection for bulk actions
  const toggleSelect = (postId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(postId)) next.delete(postId);
      else next.add(postId);
      return next;
    });
  };

  const allOnPageSelected = posts.length > 0 && posts.every((p) => selectedIds.has(p.id));
  const someOnPageSelected = posts.some((p) => selectedIds.has(p.id));

  const toggleSelectAllOnPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) posts.forEach((p) => next.delete(p.id));
      else posts.forEach((p) => next.add(p.id));
      return next;
    });
  };

  const handleClearSelection = () => setSelectedIds(new Set());

  const handleBulkDelete = async () => {
    setIsBulkActing(true);
    const postIds = [...selectedIds];
    try {
      const work = (async () => {
        const result = await apiClient.post<{ deleted: unknown[]; skipped: unknown[] }>("/admin/blog/posts/bulk-delete", { postIds });
        setSelectedIds(new Set());
        await fetchPosts();
        return result;
      })();
      toast.promise(work, {
        loading: `Deleting ${postIds.length} post${postIds.length !== 1 ? "s" : ""}…`,
        success: (result) => {
          setBulkDeleteDialogOpen(false);
          return `Deleted ${result.deleted.length} post${result.deleted.length !== 1 ? "s" : ""}`;
        },
        error: (e: any) => e?.message || "Failed to bulk delete posts",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setIsBulkActing(false);
    }
  };

  const handleBulkStatus = async () => {
    setIsBulkActing(true);
    const postIds = [...selectedIds];
    try {
      const work = (async () => {
        const result = await apiClient.post<{ updated: unknown[]; skipped: unknown[] }>("/admin/blog/posts/bulk-status", {
          postIds,
          status: bulkStatusValue,
        });
        setSelectedIds(new Set());
        await fetchPosts();
        return result;
      })();
      toast.promise(work, {
        loading: `Updating ${postIds.length} post${postIds.length !== 1 ? "s" : ""}…`,
        success: (result) => `Set ${result.updated.length} post${result.updated.length !== 1 ? "s" : ""} to ${bulkStatusValue}`,
        error: (e: any) => e?.message || "Failed to bulk update posts",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setIsBulkActing(false);
    }
  };

  const handleBulkCategory = async () => {
    setIsBulkActing(true);
    const postIds = [...selectedIds];
    try {
      const work = (async () => {
        const result = await apiClient.post<{ updated: unknown[]; skipped: unknown[] }>("/admin/blog/posts/bulk-category", {
          postIds,
          category_id: bulkCategoryValue === "none" ? null : bulkCategoryValue,
        });
        setSelectedIds(new Set());
        await fetchPosts();
        return result;
      })();
      toast.promise(work, {
        loading: `Moving ${postIds.length} post${postIds.length !== 1 ? "s" : ""}…`,
        success: (result) => `Moved ${result.updated.length} post${result.updated.length !== 1 ? "s" : ""}`,
        error: (e: any) => e?.message || "Failed to bulk move posts",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setIsBulkActing(false);
    }
  };

  const handleCoverFileSelect = (file: File) => {
    if (!selectedPost) {
      setCoverPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(file);
      });
      setPendingCoverFile(file);
      return;
    }
    handleCoverUpload(selectedPost.id, file);
  };

  const filterFields = useMemo<FilterFieldConfig<string>[]>(
    () => [
      {
        key: "q",
        label: "Search",
        type: "text",
        placeholder: "Title or slug…",
        operators: [{ value: "contains", label: "contains" }],
      },
      {
        key: "status",
        label: "Status",
        type: "select",
        searchable: false,
        operators: [{ value: "is", label: "is" }],
        options: [
          { value: "draft", label: "Draft" },
          { value: "published", label: "Published" },
          { value: "scheduled", label: "Scheduled" },
          { value: "archived", label: "Archived" },
        ],
      },
      {
        key: "category",
        label: "Category",
        type: "select",
        operators: [{ value: "is", label: "is" }],
        options: categories.map((category) => ({
          value: category.id,
          label: category.name,
        })),
      },
    ],
    [categories],
  );

  const activeFilters = useMemo<ReuiFilter<string>[]>(() => {
    const next: ReuiFilter<string>[] = [];
    if (searchQuery.trim()) {
      next.push(createFilter("q", "contains", [searchQuery]));
    }
    if (statusFilter !== "all") {
      next.push(createFilter("status", "is", [statusFilter]));
    }
    if (categoryFilter !== "all") {
      next.push(createFilter("category", "is", [categoryFilter]));
    }
    return next;
  }, [categoryFilter, searchQuery, statusFilter]);

  const handleFiltersChange = (next: ReuiFilter<string>[]) => {
    setSearchQuery(next.find((filter) => filter.field === "q")?.values[0] ?? "");
    setStatusFilter(
      next.find((filter) => filter.field === "status")?.values[0] ?? "all",
    );
    setCategoryFilter(
      next.find((filter) => filter.field === "category")?.values[0] ?? "all",
    );
    setPagination((previous) => ({ ...previous, currentPage: 1 }));
  };

  const columns: ColumnDef<BlogPost>[] = [
    {
      id: "select",
      header: () => (
        <Checkbox
          aria-label="Select all posts on this page"
          checked={
            allOnPageSelected
              ? true
              : someOnPageSelected
                ? "indeterminate"
                : false
          }
          onCheckedChange={toggleSelectAllOnPage}
        />
      ),
      cell: ({ row }) => (
        <Checkbox
          aria-label={`Select ${row.original.title}`}
          checked={selectedIds.has(row.original.id)}
          onCheckedChange={() => toggleSelect(row.original.id)}
        />
      ),
      enableSorting: false,
      size: 44,
      meta: { className: "w-11 min-w-[44px]" },
    },
    {
      accessorKey: "title",
      header: "Title",
      cell: ({ row }) => (
        <div className="flex min-w-[280px] items-center gap-3">
          {row.original.cover_image_url ? (
            <img
              src={row.original.cover_image_url}
              alt=""
              className="h-10 w-14 rounded-sm border object-cover"
            />
          ) : (
            <div className="flex h-10 w-14 items-center justify-center rounded-sm border bg-muted">
              <FileText className="size-4 text-muted-foreground" />
            </div>
          )}
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{row.original.title}</p>
            <p className="truncate text-xs text-muted-foreground">/{row.original.slug}</p>
          </div>
        </div>
      ),
      meta: { skeleton: <div className="h-10 w-56 rounded-sm bg-muted/60" /> },
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const status = row.original.computed_status ?? row.original.status;
        const variant =
          status === "published"
            ? "success-light"
            : status === "scheduled"
              ? "info-light"
              : status === "archived"
                ? "warning-light"
                : "secondary";
        return (
          <Badge variant={variant} size="sm" className="capitalize">
            {status}
          </Badge>
        );
      },
      meta: { skeleton: <div className="h-4.5 w-16 rounded-sm bg-muted/60" /> },
    },
    {
      accessorKey: "category_name",
      header: "Category",
      cell: ({ row }) =>
        row.original.category_name || (
          <span className="text-muted-foreground">Uncategorized</span>
        ),
      meta: { skeleton: <div className="h-4 w-20 rounded-sm bg-muted/60" /> },
    },
    {
      accessorKey: "author_name",
      header: "Author",
      cell: ({ row }) =>
        row.original.author_name || <span className="text-muted-foreground">—</span>,
      meta: { skeleton: <div className="h-4 w-20 rounded-sm bg-muted/60" /> },
    },
    {
      id: "date",
      header: "Date",
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-sm text-muted-foreground">
          {new Date(
            row.original.published_at || row.original.created_at,
          ).toLocaleDateString()}
        </span>
      ),
      meta: { skeleton: <div className="h-4 w-20 rounded-sm bg-muted/60" /> },
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => handleToggleStatus(row.original)}
            aria-label={
              row.original.status === "published"
                ? `Unpublish ${row.original.title}`
                : `Publish ${row.original.title}`
            }
          >
            <Eye className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => openEditDialog(row.original)}
            aria-label={`Edit ${row.original.title}`}
          >
            <Pencil className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => openDeleteDialog(row.original)}
            className="text-destructive hover:text-destructive"
            aria-label={`Delete ${row.original.title}`}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ),
      meta: {
        className: "w-[120px]",
        skeleton: <div className="ml-auto h-7 w-24 rounded-sm bg-muted/60" />,
      },
    },
  ];

  const table = useReactTable({
    data: posts,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.id,
  });

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    statusFilter !== "all" ||
    categoryFilter !== "all";

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Filters
            filters={activeFilters}
            fields={filterFields}
            onChange={handleFiltersChange}
            size="sm"
            allowMultiple={false}
            trigger={
              <Button variant="outline" size="sm">
                <ListFilter className="size-4" />
                Filter
                {activeFilters.length > 0 && (
                  <Badge variant="secondary" size="xs" className="ml-1 tabular-nums">
                    {activeFilters.length}
                  </Badge>
                )}
              </Button>
            }
          />
          <Button
            variant="outline"
            size="sm"
            onClick={fetchPosts}
            disabled={loading}
          >
            <RefreshCw className={cn("size-4", loading && "animate-spin")} />
            Refresh
          </Button>
          <Button onClick={openCreateDialog} className="gap-2" size="sm">
            <Plus className="h-4 w-4" />
            New Post
          </Button>
        </div>

        {selectedIds.size > 0 && (
          <div className="flex flex-col gap-3 rounded-lg border border-primary/25 bg-primary/5 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-primary-foreground text-sm font-bold">
                {selectedIds.size}
              </div>
              <p className="font-medium">
                {selectedIds.size} post{selectedIds.size !== 1 ? "s" : ""} selected
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Select value={bulkStatusValue} onValueChange={(v) => setBulkStatusValue(v as BlogPostStatus)}>
                <SelectTrigger className="w-[130px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="draft">Draft</SelectItem>
                  <SelectItem value="published">Published</SelectItem>
                  <SelectItem value="archived">Archived</SelectItem>
                </SelectContent>
              </Select>
              <Button variant="outline" size="sm" onClick={handleBulkStatus} disabled={isBulkActing} className="gap-1">
                <Check className="h-3.5 w-3.5" />
                Set Status
              </Button>
              <Select value={bulkCategoryValue} onValueChange={setBulkCategoryValue}>
                <SelectTrigger className="w-[150px]">
                  <SelectValue placeholder="Category" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No category</SelectItem>
                  {categories.map((cat) => (
                    <SelectItem key={cat.id} value={cat.id}>
                      {cat.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button variant="outline" size="sm" onClick={handleBulkCategory} disabled={isBulkActing} className="gap-1">
                <Check className="h-3.5 w-3.5" />
                Move
              </Button>
              <Button variant="destructive" size="sm" onClick={() => setBulkDeleteDialogOpen(true)} disabled={isBulkActing} className="gap-1">
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </Button>
              <Button variant="outline" size="sm" onClick={handleClearSelection} disabled={isBulkActing} className="gap-1">
                <X className="h-3.5 w-3.5" />
                Clear
              </Button>
            </div>
          </div>
        )}
        <DataGrid
          table={table}
          recordCount={pagination.totalItems}
          isLoading={loading}
          loadingMode="skeleton"
          tableLayout={{
            dense: true,
            rowBorder: true,
            headerBackground: true,
            headerSticky: true,
            width: "auto",
          }}
          tableClassNames={{
            header: "text-xs font-medium text-muted-foreground",
            body: "text-sm",
          }}
          emptyMessage={
            hasActiveFilters ? (
              <Empty className="bg-transparent py-10">
                <EmptyHeader>
                  <EmptyTitle>No posts match</EmptyTitle>
                  <EmptyDescription>
                    Remove or adjust the active filters.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <Empty className="bg-transparent py-12">
                <EmptyHeader>
                  <EmptyMedia>
                    <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
                      <FileText className="size-5 text-primary" />
                    </IconStack>
                  </EmptyMedia>
                  <EmptyTitle>No blog posts yet</EmptyTitle>
                  <EmptyDescription>
                    Create your first post to start publishing.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )
          }
        >
          <Frame className="w-full border-l-2 border-l-primary/40" stacked dense>
            <FrameHeader className="flex w-full flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <FrameTitle>Posts</FrameTitle>
                <Badge variant="secondary" size="sm" className="tabular-nums">
                  {pagination.totalItems}
                </Badge>
              </div>
            </FrameHeader>
            <FramePanel className="p-0 shadow-none">
              <DataGridScrollArea>
                <DataGridTable />
              </DataGridScrollArea>
            </FramePanel>
            <FrameFooter className="py-1.5 pr-2 pl-2.5">
              <Pagination
                currentPage={pagination.currentPage}
                totalItems={pagination.totalItems}
                itemsPerPage={pagination.itemsPerPage}
                onPageChange={(page) =>
                  setPagination((previous) => ({
                    ...previous,
                    currentPage: page,
                  }))
                }
                onItemsPerPageChange={(items) =>
                  setPagination((previous) => ({
                    ...previous,
                    itemsPerPage: items,
                    currentPage: 1,
                  }))
                }
                className="w-full border-0 bg-transparent p-0"
              />
            </FrameFooter>
          </Frame>
        </DataGrid>
      </div>

      <BlogPostWizard
        open={editDialogOpen}
        onOpenChange={setEditDialogOpen}
        mode={selectedPost ? "edit" : "create"}
        selectedPost={
          selectedPost
            ? {
                id: selectedPost.id,
                title: selectedPost.title,
                cover_image_url: selectedPost.cover_image_url,
              }
            : null
        }
        formData={formData}
        setFormData={setFormData}
        categories={categories}
        allTags={allTags}
        newTagName={newTagName}
        setNewTagName={setNewTagName}
        onCreateTag={handleCreateTag}
        onToggleTag={toggleTag}
        coverPreviewUrl={coverPreviewUrl}
        coverFileInputKey={coverFileInputKey}
        uploadingCover={uploadingCover}
        saving={saving}
        onClearPendingCover={clearPendingCover}
        onCoverFileSelect={handleCoverFileSelect}
        onCoverDelete={handleCoverDelete}
        onSave={handleSave}
      />

      {/* Delete Confirmation */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Post</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete &quot;{selectedPost?.title}&quot;? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk Delete Confirmation */}
      <AlertDialog open={bulkDeleteDialogOpen} onOpenChange={setBulkDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete {selectedIds.size} post{selectedIds.size !== 1 ? "s" : ""}
            </AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete the selected post{selectedIds.size !== 1 ? "s" : ""}? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isBulkActing}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void handleBulkDelete();
              }}
              disabled={isBulkActing}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isBulkActing ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
