import React, { useState, useEffect, lazy, Suspense } from 'react';
import {
  adminEmailTemplateService,
  type EmailTemplate,
  type UpdateEmailTemplateData,
} from '@/services/adminEmailTemplateService';
import { EmailTemplateList } from './EmailTemplateList';
import type { EmailTemplateSaveData } from './EmailTemplateEditor';
import { Button } from '@/components/ui/button';
import { Plus } from 'lucide-react';
import { toast } from "@/lib/toast";

// The visual email editor (@react-email/editor) drags in react-email + the
// tailwindcss compiler + prismjs (~1.9MB min). Lazy-mount it so the template
// list only pays that cost when an admin actually opens the editor.
const EmailTemplateEditor = lazy(() =>
  import('./EmailTemplateEditor').then((m) => ({
    default: m.EmailTemplateEditor,
  })),
);

const TEMPLATE_NAME_PATTERN = /^[a-z][a-z0-9_]{0,99}$/;

export const EmailTemplatesManager: React.FC = () => {
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [selectedTemplate, setSelectedTemplate] = useState<EmailTemplate | null>(
    null
  );
  const [editorMode, setEditorMode] = useState<'create' | 'edit' | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const fetchTemplates = async () => {
    setIsLoading(true);
    try {
      const data = await adminEmailTemplateService.getAllTemplates();
      setTemplates(data);
    } catch (error) {
      console.error('Failed to fetch templates:', error);
      toast.error('Failed to load email templates');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchTemplates();
  }, []);

  const handleEdit = (template: EmailTemplate) => {
    setSelectedTemplate(template);
    setEditorMode('edit');
  };

  const handleCancel = () => {
    setSelectedTemplate(null);
    setEditorMode(null);
  };

  const handleUpdate = async (data: UpdateEmailTemplateData) => {
    if (!selectedTemplate) return;

    setIsSaving(true);
    try {
      const work = (async () => {
        const updatedTemplate = await adminEmailTemplateService.updateTemplate(
          selectedTemplate.name,
          data
        );
        setTemplates((prev) =>
          prev.map((t) => (t.id === updatedTemplate.id ? updatedTemplate : t))
        );
        return updatedTemplate;
      })();
      toast.promise(work, {
        loading: "Saving email template…",
        success: () => {
          handleCancel();
          return "Email template updated";
        },
        error: (e: { message?: string }) => e?.message || "Failed to update email template",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreate = async (data: EmailTemplateSaveData) => {
    const name = (data.name ?? '').trim();
    if (!TEMPLATE_NAME_PATTERN.test(name)) {
      toast.error('Lowercase snake_case only (letters, digits, underscores), starting with a letter');
      return;
    }
    if (!data.subject.trim() || !data.html_body.trim() || !data.text_body.trim()) {
      toast.error('Subject, HTML body, and text body are all required');
      return;
    }

    setIsSaving(true);
    try {
      const work = (async () => {
        const created = await adminEmailTemplateService.createTemplate({
          name,
          subject: data.subject,
          html_body: data.html_body,
          text_body: data.text_body,
          use_default_theme: data.use_default_theme,
        });
        setTemplates((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
        return created;
      })();
      toast.promise(work, {
        loading: 'Creating email template…',
        success: () => {
          handleCancel();
          return 'Email template created';
        },
        error: (e: { message?: string }) => e?.message || 'Failed to create email template',
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setIsSaving(false);
    }
  };

  const handleSave = async (data: EmailTemplateSaveData) => {
    if (editorMode === 'create') {
      await handleCreate(data);
      return;
    }
    await handleUpdate(data);
  };

  const handleDelete = async (template: EmailTemplate) => {
    setIsDeleting(true);
    try {
      const work = (async () => {
        await adminEmailTemplateService.deleteTemplate(template.name);
        setTemplates((prev) => prev.filter((t) => t.id !== template.id));
      })();
      toast.promise(work, {
        loading: `Deleting "${template.name}"…`,
        success: 'Email template deleted',
        error: (e: { message?: string }) => e?.message || 'Failed to delete email template',
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setIsDeleting(false);
    }
  };

  if (editorMode) {
    return (
      <Suspense
        fallback={
          <div className="flex h-[50vh] items-center justify-center text-sm text-muted-foreground">
            Loading editor…
          </div>
        }
      >
        <EmailTemplateEditor
          mode={editorMode}
          template={selectedTemplate}
          onSave={handleSave}
          onCancel={handleCancel}
          isSaving={isSaving}
        />
      </Suspense>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <Button onClick={() => setEditorMode('create')}>
          <Plus className="mr-2 h-4 w-4" />
          New Template
        </Button>
      </div>

      <EmailTemplateList
        templates={templates}
        onEdit={handleEdit}
        onDelete={handleDelete}
        isLoading={isLoading}
        isDeleting={isDeleting}
      />
    </div>
  );
};
