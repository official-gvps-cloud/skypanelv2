import React, { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  ImagePlus,
  Loader2,
  Plus,
  Send,
  Tag,
  Type,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/reui/badge";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  selectItems,
} from "@/components/ui/select";
import RichTextEditor from "@/components/ui/rich-text-editor";
import {
  Stepper,
  StepperContent,
  StepperIndicator,
  StepperItem,
  StepperNav,
  StepperPanel,
  StepperSeparator,
  StepperTitle,
  StepperTrigger,
} from "@/components/reui/stepper";

/** Matches server multer limit used by BlogPostManager. */
const MAX_COVER_SIZE = 10 * 1024 * 1024;

export type BlogPostWizardStatus = "draft" | "published" | "archived";

export interface BlogPostWizardCategory {
  id: string;
  name: string;
  slug: string;
  description?: string;
}

export interface BlogPostWizardTag {
  id: string;
  name: string;
  slug: string;
  post_count?: number;
}

export interface BlogPostWizardFormData {
  title: string;
  slug: string;
  content: string;
  excerpt: string;
  category_id: string;
  status: BlogPostWizardStatus;
  publish_at: string;
  meta_title: string;
  meta_description: string;
  og_image_url: string;
  tag_ids: string[];
}

export interface BlogPostWizardSelectedPost {
  id: string;
  title: string;
  cover_image_url: string | null;
}

const STEPS = [
  { id: 1, title: "Basics", icon: Type },
  { id: 2, title: "Content", icon: FileText },
  { id: 3, title: "Media & SEO", icon: ImagePlus },
  { id: 4, title: "Publish", icon: Send },
] as const;

const TOTAL_STEPS = STEPS.length;

function generateSlugFromTitle(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export interface BlogPostWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "create" | "edit";
  selectedPost: BlogPostWizardSelectedPost | null;
  formData: BlogPostWizardFormData;
  setFormData: React.Dispatch<React.SetStateAction<BlogPostWizardFormData>>;
  categories: BlogPostWizardCategory[];
  allTags: BlogPostWizardTag[];
  newTagName: string;
  setNewTagName: (value: string) => void;
  onCreateTag: () => void;
  onToggleTag: (tagId: string) => void;
  coverPreviewUrl: string | null;
  coverFileInputKey: number;
  uploadingCover: boolean;
  saving: boolean;
  onClearPendingCover: () => void;
  onCoverFileSelect: (file: File) => void;
  onCoverDelete: (postId: string) => void;
  onSave: () => void;
}

export function BlogPostWizard({
  open,
  onOpenChange,
  mode,
  selectedPost,
  formData,
  setFormData,
  categories,
  allTags,
  newTagName,
  setNewTagName,
  onCreateTag,
  onToggleTag,
  coverPreviewUrl,
  coverFileInputKey,
  uploadingCover,
  saving,
  onClearPendingCover,
  onCoverFileSelect,
  onCoverDelete,
  onSave,
}: BlogPostWizardProps) {
  const [step, setStep] = useState(1);

  useEffect(() => {
    if (open) setStep(1);
  }, [open]);

  const canProceedFromBasics = formData.title.trim().length > 0;

  const categoryName = useMemo(() => {
    if (!formData.category_id) return "None";
    return categories.find((c) => c.id === formData.category_id)?.name ?? "None";
  }, [categories, formData.category_id]);

  const selectedTagNames = useMemo(() => {
    if (formData.tag_ids.length === 0) return [] as string[];
    const byId = new Map(allTags.map((t) => [t.id, t.name]));
    return formData.tag_ids.map((id) => byId.get(id) ?? id);
  }, [allTags, formData.tag_ids]);

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      onClearPendingCover();
      setStep(1);
    }
    onOpenChange(next);
  };

  const goNext = () => {
    if (step === 1 && !canProceedFromBasics) {
      toast.error("Title is required");
      return;
    }
    setStep((prev) => Math.min(prev + 1, TOTAL_STEPS));
  };

  const goBack = () => {
    if (step === 1) {
      handleOpenChange(false);
      return;
    }
    setStep((prev) => Math.max(prev - 1, 1));
  };

  const handleStepChange = (next: number) => {
    if (next > step && step === 1 && !canProceedFromBasics) {
      toast.error("Title is required");
      return;
    }
    // Allow free navigation only to current/previous steps, or one step ahead
    // once basics are valid.
    if (next > step + 1) return;
    if (next > step && !canProceedFromBasics) return;
    setStep(next);
  };

  const handleTitleChange = (title: string) => {
    setFormData((prev) => ({
      ...prev,
      title,
      slug:
        prev.slug === generateSlugFromTitle(prev.title) || !prev.slug
          ? generateSlugFromTitle(title)
          : prev.slug,
    }));
  };

  const handleCoverInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_COVER_SIZE) {
      toast.error("Image must be 10MB or smaller");
      return;
    }
    onCoverFileSelect(file);
  };

  const statusLabel =
    formData.status === "published"
      ? "Published"
      : formData.status === "archived"
        ? "Archived"
        : "Draft";

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className={cn(
          "flex h-[min(90vh,880px)] w-full flex-col gap-0 overflow-hidden p-0",
          "max-w-[calc(100%-2rem)] sm:max-w-4xl sm:rounded-sm",
        )}
      >
        <DialogHeader className="shrink-0 space-y-1 border-b border-border px-6 pb-4 pt-6 pr-14 text-left">
          <DialogTitle className="text-base sm:text-lg">
            {mode === "edit" ? "Edit Post" : "Create New Post"}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {mode === "edit"
              ? "Update title, content, category, tags, cover image, and SEO fields for this post."
              : "Create a new blog post with title, content, optional cover image, and optional SEO metadata."}
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col">
          <Stepper
            value={step}
            onValueChange={handleStepChange}
            className="flex min-h-0 flex-1 flex-col"
            indicators={{
              completed: <Check className="size-3.5" />,
            }}
          >
            <div className="shrink-0 border-b border-border px-6 py-4">
              <StepperNav className="w-full">
                {STEPS.map((s, index) => (
                  <StepperItem
                    key={s.id}
                    step={s.id}
                    className="relative not-last:flex-1"
                    completed={step > s.id}
                    disabled={
                      s.id > step + 1 ||
                      (s.id > 1 && !canProceedFromBasics && s.id > step)
                    }
                  >
                    <StepperTrigger className="flex flex-col items-center gap-1.5 rounded-sm sm:flex-row sm:gap-2">
                      <StepperIndicator>{s.id}</StepperIndicator>
                      <StepperTitle className="text-[11px] sm:text-sm">
                        {s.title}
                      </StepperTitle>
                    </StepperTrigger>
                    {index < STEPS.length - 1 && (
                      <StepperSeparator className="group-data-[state=completed]/step:bg-primary" />
                    )}
                  </StepperItem>
                ))}
              </StepperNav>
            </div>

            <div
              className={cn(
                "min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5",
                "[scrollbar-width:thin]",
                "[scrollbar-color:color-mix(in oklab, var(--muted-foreground) 35%, transparent)_transparent]",
                "[&::-webkit-scrollbar]:w-2",
                "[&::-webkit-scrollbar-track]:bg-transparent",
                "[&::-webkit-scrollbar-thumb]:rounded-full",
                "[&::-webkit-scrollbar-thumb]:bg-muted-foreground/25",
                "[&::-webkit-scrollbar-thumb:hover]:bg-muted-foreground/45",
              )}
            >
              <StepperPanel>
                {/* Step 1 — Basics */}
                <StepperContent value={1} className="space-y-6">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="post-title">Title *</Label>
                      <Input
                        id="post-title"
                        value={formData.title}
                        onChange={(e) => handleTitleChange(e.target.value)}
                        placeholder="Post title"
                        autoFocus
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="post-slug">Slug</Label>
                      <Input
                        id="post-slug"
                        value={formData.slug}
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            slug: e.target.value,
                          }))
                        }
                        placeholder="post-url-slug"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label>Category</Label>
                    <Select
                      items={[
                        { value: "none", label: "No category" },
                        ...selectItems(
                          categories,
                          (cat) => cat.id,
                          (cat) => cat.name,
                        ),
                      ]}
                      value={formData.category_id || "none"}
                      onValueChange={(v) =>
                        setFormData((prev) => ({
                          ...prev,
                          category_id: v === "none" ? "" : v,
                        }))
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select category" />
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
                  </div>

                  <div className="space-y-3">
                    <Label className="flex items-center gap-2">
                      <Tag className="h-4 w-4" />
                      Tags
                    </Label>
                    <div className="flex flex-wrap gap-2">
                      {allTags.length === 0 ? (
                        <p className="text-sm text-muted-foreground">
                          No tags yet. Create one below.
                        </p>
                      ) : (
                        allTags.map((tag) => (
                          <Badge
                            key={tag.id}
                            variant={
                              formData.tag_ids.includes(tag.id)
                                ? "default"
                                : "outline"
                            }
                            className="cursor-pointer select-none"
                            onClick={() => onToggleTag(tag.id)}
                          >
                            {tag.name}
                          </Badge>
                        ))
                      )}
                    </div>
                    <div className="flex gap-2">
                      <Input
                        value={newTagName}
                        onChange={(e) => setNewTagName(e.target.value)}
                        placeholder="New tag name"
                        className="max-w-[200px]"
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            onCreateTag();
                          }
                        }}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={onCreateTag}
                        disabled={!newTagName.trim()}
                      >
                        <Plus className="mr-1 h-3 w-3" />
                        Add Tag
                      </Button>
                    </div>
                  </div>
                </StepperContent>

                {/* Step 2 — Content */}
                <StepperContent value={2} className="space-y-6">
                  <div className="space-y-2">
                    <Label>Content</Label>
                    <RichTextEditor
                      value={formData.content}
                      onChange={(html) =>
                        setFormData((prev) => ({ ...prev, content: html }))
                      }
                      placeholder="Write your blog post content..."
                      height={420}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="post-excerpt">Excerpt</Label>
                    <Textarea
                      id="post-excerpt"
                      value={formData.excerpt}
                      onChange={(e) =>
                        setFormData((prev) => ({
                          ...prev,
                          excerpt: e.target.value,
                        }))
                      }
                      placeholder="A brief summary of the post (optional)"
                      rows={3}
                    />
                  </div>
                </StepperContent>

                {/* Step 3 — Media & SEO */}
                <StepperContent value={3} className="space-y-6">
                  <div className="space-y-3 rounded-sm border border-primary/20 bg-muted/10 p-4">
                    <div className="flex items-center gap-2">
                      <ImagePlus
                        className="h-4 w-4 shrink-0 text-muted-foreground"
                        aria-hidden
                      />
                      <Label className="text-sm font-medium leading-none">
                        Cover Image
                      </Label>
                    </div>
                    <div className="flex flex-col gap-3">
                      {coverPreviewUrl ? (
                        <div className="relative w-fit max-w-full">
                          <img
                            src={coverPreviewUrl}
                            alt="Cover preview"
                            className="h-36 w-full max-w-[min(100%,288px)] rounded-sm border border-border object-cover"
                          />
                          <Button
                            type="button"
                            variant="destructive"
                            size="icon"
                            className="absolute -right-2 -top-2 h-7 w-7 rounded-sm shadow-sm"
                            onClick={onClearPendingCover}
                          >
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      ) : selectedPost?.cover_image_url ? (
                        <div className="relative w-fit max-w-full">
                          <img
                            src={selectedPost.cover_image_url}
                            alt="Cover"
                            className="h-36 w-full max-w-[min(100%,288px)] rounded-sm border border-border object-cover"
                          />
                          <Button
                            type="button"
                            variant="destructive"
                            size="icon"
                            className="absolute -right-2 -top-2 h-7 w-7 rounded-sm shadow-sm"
                            onClick={() => onCoverDelete(selectedPost.id)}
                          >
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      ) : (
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                          <label className="cursor-pointer">
                            <Button
                              variant="outline"
                              size="sm"
                              className="gap-2 rounded-sm border-primary/25"
                              asChild
                            >
                              <span>
                                <ImagePlus className="h-4 w-4" />
                                {uploadingCover ? "Uploading..." : "Upload Cover"}
                              </span>
                            </Button>
                            <input
                              key={`cover-${selectedPost?.id ?? "new"}-${coverFileInputKey}`}
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={handleCoverInputChange}
                              disabled={uploadingCover}
                            />
                          </label>
                          {mode === "create" && (
                            <span className="text-xs text-muted-foreground">
                              Attached when you create the post (immediate upload
                              when editing).
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="space-y-4 rounded-sm border border-primary/20 bg-muted/5 p-4">
                    <div>
                      <p className="text-sm font-medium">SEO Settings</p>
                      <p className="text-xs text-muted-foreground">
                        Optional — improves how the post appears in search and
                        social previews.
                      </p>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="meta-title">Meta Title</Label>
                      <Input
                        id="meta-title"
                        value={formData.meta_title}
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            meta_title: e.target.value,
                          }))
                        }
                        placeholder="Override title for search engines"
                        className="rounded-sm border-primary/20"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="meta-description">Meta Description</Label>
                      <Textarea
                        id="meta-description"
                        value={formData.meta_description}
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            meta_description: e.target.value,
                          }))
                        }
                        placeholder="Description for search engines"
                        rows={2}
                        className="rounded-sm border-primary/20"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="og-image-url">Open Graph image URL</Label>
                      <Input
                        id="og-image-url"
                        value={formData.og_image_url}
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            og_image_url: e.target.value,
                          }))
                        }
                        placeholder="https://… (optional; falls back to cover image)"
                        className="rounded-sm border-primary/20"
                      />
                    </div>
                  </div>
                </StepperContent>

                {/* Step 4 — Publish & review */}
                <StepperContent value={4} className="space-y-6">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="space-y-2">
                      <Label>Status</Label>
                      <Select
                        items={[
                          { value: "draft", label: "Draft" },
                          { value: "published", label: "Published" },
                          { value: "archived", label: "Archived" },
                        ]}
                        value={formData.status}
                        onValueChange={(v) =>
                          setFormData((prev) => ({
                            ...prev,
                            status: v as BlogPostWizardStatus,
                          }))
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="draft">Draft</SelectItem>
                          <SelectItem value="published">Published</SelectItem>
                          <SelectItem value="archived">Archived</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="publish-at">Schedule publish (optional)</Label>
                      <Input
                        id="publish-at"
                        type="datetime-local"
                        value={formData.publish_at}
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            publish_at: e.target.value,
                          }))
                        }
                      />
                      <p className="text-xs text-muted-foreground">
                        Leave empty to publish immediately when status is
                        Published.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-3 rounded-sm border border-border bg-muted/10 p-4">
                    <p className="text-sm font-medium">Review</p>
                    <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
                      <div>
                        <dt className="text-muted-foreground">Title</dt>
                        <dd className="font-medium break-words">
                          {formData.title.trim() || "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Slug</dt>
                        <dd className="font-mono text-xs break-all">
                          {formData.slug || "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Category</dt>
                        <dd>{categoryName}</dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Status</dt>
                        <dd>{statusLabel}</dd>
                      </div>
                      <div className="sm:col-span-2">
                        <dt className="text-muted-foreground">Tags</dt>
                        <dd>
                          {selectedTagNames.length > 0
                            ? selectedTagNames.join(", ")
                            : "None"}
                        </dd>
                      </div>
                      <div className="sm:col-span-2">
                        <dt className="text-muted-foreground">Content</dt>
                        <dd className="text-muted-foreground">
                          {formData.content?.replace(/<[^>]+>/g, "").trim()
                            ? `${formData.content.replace(/<[^>]+>/g, "").trim().slice(0, 160)}${
                                formData.content.replace(/<[^>]+>/g, "").trim()
                                  .length > 160
                                  ? "…"
                                  : ""
                              }`
                            : "Empty"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Cover</dt>
                        <dd>
                          {coverPreviewUrl || selectedPost?.cover_image_url
                            ? "Set"
                            : "None"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">SEO</dt>
                        <dd>
                          {formData.meta_title ||
                          formData.meta_description ||
                          formData.og_image_url
                            ? "Customized"
                            : "Defaults"}
                        </dd>
                      </div>
                    </dl>
                  </div>
                </StepperContent>
              </StepperPanel>
            </div>
          </Stepper>
        </div>

        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border bg-background px-6 py-4">
          <Button type="button" variant="outline" onClick={goBack}>
            {step === 1 ? (
              "Cancel"
            ) : (
              <>
                <ChevronLeft className="mr-1 h-4 w-4" />
                Back
              </>
            )}
          </Button>

          {step < TOTAL_STEPS ? (
            <Button
              type="button"
              onClick={goNext}
              disabled={step === 1 && !canProceedFromBasics}
            >
              Next
              <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          ) : (
            <Button
              type="button"
              onClick={onSave}
              disabled={saving || uploadingCover || !canProceedFromBasics}
            >
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {mode === "edit" ? "Update Post" : "Create Post"}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
