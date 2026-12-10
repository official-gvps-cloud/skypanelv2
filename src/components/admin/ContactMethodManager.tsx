import React, { useState, useEffect, useMemo } from 'react';
import { Mail, Ticket, Phone, MapPin, Save, Plus, Trash2, MessageCircle, GripVertical, Loader2, Edit } from 'lucide-react';
import { toast } from "@/lib/toast";
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { apiClient } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import type { ContactMethod, EmailConfig, TicketConfig, PhoneConfig, OfficeConfig, CustomContactConfig } from '@/types/contact';

const BUILT_IN_METHOD_TYPES = ['email', 'ticket', 'phone', 'office'] as const;

function slugFromTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

function customUrlFromConfig(config: ContactMethod['config']): string {
  const cfg = (config || {}) as CustomContactConfig & Record<string, unknown>;
  if (typeof cfg.url === 'string' && cfg.url.trim()) return cfg.url.trim();
  if (typeof cfg.chat_url === 'string' && cfg.chat_url.trim()) return cfg.chat_url.trim();
  return '';
}

// Validation schemas for each method type
const emailSchema = z.object({
  title: z.string().min(1, 'Title is required').max(255),
  description: z.string().optional(),
  is_active: z.boolean(),
  config: z.object({
    email_address: z.string().email('Invalid email address'),
    response_time: z.string().min(1, 'Response time is required'),
  }),
});

const ticketSchema = z.object({
  title: z.string().min(1, 'Title is required').max(255),
  description: z.string().optional(),
  is_active: z.boolean(),
  config: z.object({
    dashboard_link: z.string()
      .regex(/^\/[a-zA-Z0-9\-_/]*$/, 'Must be a valid internal route starting with /'),
    priority_queues: z.array(z.object({
      label: z.string().min(1, 'Label is required'),
      response_time: z.string().min(1, 'Response time is required'),
    })).min(1, 'At least one priority queue is required'),
  }),
});

const phoneSchema = z.object({
  title: z.string().min(1, 'Title is required').max(255),
  description: z.string().optional(),
  is_active: z.boolean(),
  config: z.object({
    phone_number: z.string()
      .regex(/^\+?[0-9\s().-]+$/, 'Invalid phone number format'),
    availability_text: z.string().min(1, 'Availability text is required'),
  }),
});

const officeSchema = z.object({
  title: z.string().min(1, 'Title is required').max(255),
  description: z.string().optional(),
  is_active: z.boolean(),
  config: z.object({
    address_line1: z.string().min(1, 'Address line 1 is required'),
    address_line2: z.string().optional(),
    city: z.string().min(1, 'City is required'),
    state: z.string().min(1, 'State is required'),
    postal_code: z.string().min(1, 'Postal code is required'),
    country: z.string().min(1, 'Country is required'),
    appointment_required: z.string().min(1, 'Appointment information is required'),
  }),
});

interface ContactMethodManagerProps {
  /** @deprecated Cookie auth; kept for call-site compatibility. */
  token?: string;
}

type EmailFormData = z.infer<typeof emailSchema>;
type TicketFormData = z.infer<typeof ticketSchema>;
type PhoneFormData = z.infer<typeof phoneSchema>;
type OfficeFormData = z.infer<typeof officeSchema>;

export const ContactMethodManager: React.FC<ContactMethodManagerProps> = () => {
  const { user } = useAuth();
  const [methods, setMethods] = useState<ContactMethod[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);

  // Fetch all contact methods
  const fetchMethods = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const data = await apiClient.get<{ methods: ContactMethod[] }>('/admin/contact/methods');
      setMethods(data.methods || []);
    } catch (error: any) {
      toast.errorDescribed('Failed to load contact methods', error.message || "Unknown error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMethods();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // Get method by type
  const getMethod = (type: string): ContactMethod | undefined => {
    return methods.find(m => m.method_type === type);
  };

  const orderedMethods = useMemo(
    () =>
      [...methods].sort(
        (a, b) =>
          (a.display_order ?? 0) - (b.display_order ?? 0) ||
          a.method_type.localeCompare(b.method_type),
      ),
    [methods],
  );

  const persistOrder = async (nextOrder: ContactMethod[]) => {
    setReordering(true);
    try {
      const payload = {
        methods: nextOrder.map((m, index) => ({
          method_type: m.method_type,
          display_order: index,
        })),
      };
      const data = await apiClient.post<{ methods: ContactMethod[] }>(
        '/admin/contact/methods/reorder',
        payload,
      );
      setMethods(data.methods || []);
      toast.success('Contact method order updated');
    } catch (error: any) {
      console.error('[ContactMethodManager] Reorder failed', error);
      toast.error(error?.message || 'Failed to reorder contact methods');
      await fetchMethods();
    } finally {
      setReordering(false);
    }
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleOrderDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = orderedMethods.findIndex((m) => m.id === active.id);
    const newIndex = orderedMethods.findIndex((m) => m.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    const next = arrayMove(orderedMethods, oldIndex, newIndex).map((m, index) => ({
      ...m,
      display_order: index,
    }));
    setMethods(next);
    void persistOrder(next);
  };

  // Update method
  const updateMethod = async (methodType: string, data: any) => {
    setSubmitting(methodType);
    try {
      const responseData = await apiClient.put<{ method: ContactMethod }>(
        `/admin/contact/methods/${methodType}`,
        data
      );

      // Update local state with the new method data
      setMethods(prev => prev.map(m => m.method_type === methodType ? responseData.method : m));

      // Show success message with method name
      toast.successDescribed(
        `${data.title || methodType} contact method updated successfully`,
        'Changes have been saved and will appear on the public contact page',
      );

    } catch (error: any) {
      console.error('[ContactMethodManager] Error updating method', { methodType }, error);
      toast.errorDescribed(
        `Failed to update ${methodType} contact method`,
        error.message || 'Please check your input and try again',
      );
    } finally {
      setSubmitting(null);
    }
  };

  // Custom (admin-added) methods beyond the seeded email/ticket/phone/office set
  const customMethods = methods.filter(
    (m) => !(BUILT_IN_METHOD_TYPES as readonly string[]).includes(m.method_type),
  );

  const createCustomMethod = async (data: {
    method_type: string;
    title: string;
    description: string;
    is_active: boolean;
    config: CustomContactConfig;
  }) => {
    setSubmitting('__create__');
    try {
      const responseData = await apiClient.post<{ method: ContactMethod }>('/admin/contact/methods', data);
      setMethods(prev => [...prev, responseData.method]);
      toast.successDescribed(
        `${data.title} contact method created`,
        'It will appear on the public contact page when active.',
      );
      return true;
    } catch (error: any) {
      toast.errorDescribed('Failed to create contact method', error.message || 'Please check your input and try again');
      return false;
    } finally {
      setSubmitting(null);
    }
  };

  const deleteCustomMethod = async (methodType: string) => {
    setSubmitting(methodType);
    try {
      await apiClient.delete(`/admin/contact/methods/${methodType}`);
      setMethods(prev => prev.filter(m => m.method_type !== methodType));
      toast.short('Contact method deleted');
    } catch (error: any) {
      toast.errorDescribed('Failed to delete contact method', error.message || 'Unknown error');
    } finally {
      setSubmitting(null);
    }
  };

  if (loading) {
    return (
      <div className="py-10 text-center text-muted-foreground">
        Loading contact methods...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Card className="border-l-2 border-l-primary/40">
        <CardHeader className="border-b border-border">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
              <GripVertical className="h-5 w-5 text-primary" />
            </div>
            <div>
              <CardTitle className="text-lg">Display Order</CardTitle>
              <CardDescription>
                Drag the handle to change the order on the public contact page
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-6 space-y-2">
          {orderedMethods.length === 0 ? (
            <p className="text-sm text-muted-foreground">No contact methods to reorder.</p>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleOrderDragEnd}
            >
              <SortableContext
                items={orderedMethods.map((m) => m.id)}
                strategy={verticalListSortingStrategy}
              >
                {orderedMethods.map((method, index) => (
                  <SortableOrderRow
                    key={method.id}
                    method={method}
                    index={index}
                    disabled={reordering}
                  />
                ))}
              </SortableContext>
            </DndContext>
          )}
          {reordering && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground pt-1">
              <Loader2 className="h-4 w-4 animate-spin" />
              Saving order…
            </div>
          )}
        </CardContent>
      </Card>

      <EmailMethodForm
        method={getMethod('email')}
        onSave={(data) => updateMethod('email', data)}
        isSubmitting={submitting === 'email'}
      />

      <TicketMethodForm
        method={getMethod('ticket')}
        onSave={(data) => updateMethod('ticket', data)}
        isSubmitting={submitting === 'ticket'}
      />

      <PhoneMethodForm
        method={getMethod('phone')}
        onSave={(data) => updateMethod('phone', data)}
        isSubmitting={submitting === 'phone'}
      />

      <OfficeMethodForm
        method={getMethod('office')}
        onSave={(data) => updateMethod('office', data)}
        isSubmitting={submitting === 'office'}
      />

      <CustomMethodsManager
        methods={customMethods}
        onCreate={createCustomMethod}
        onUpdate={(methodType, data) => updateMethod(methodType, data)}
        onDelete={deleteCustomMethod}
        isSubmitting={submitting}
      />
    </div>
  );
};

function isBuiltInMethodType(type: string): boolean {
  return (BUILT_IN_METHOD_TYPES as readonly string[]).includes(type);
}

const LINK_URL_RE = /^(https?:\/\/|mailto:|tel:)/i;

interface SortableOrderRowProps {
  method: ContactMethod;
  index: number;
  disabled: boolean;
}

const SortableOrderRow: React.FC<SortableOrderRowProps> = ({ method, index, disabled }) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: method.id, disabled });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="flex items-center justify-between gap-3 border border-border p-3"
    >
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          className="cursor-grab touch-none text-muted-foreground hover:text-foreground disabled:cursor-not-allowed"
          disabled={disabled}
          aria-label={`Drag to reorder ${method.title}`}
          {...attributes}
          {...listeners}
        >
          <GripVertical className="h-4 w-4" />
        </button>
        <span className="w-6 shrink-0 text-center text-xs font-mono text-muted-foreground">
          {index + 1}
        </span>
        <div className="min-w-0">
          <p className="font-medium truncate">{method.title}</p>
          <p className="text-xs text-muted-foreground truncate">
            {method.method_type}
            {!method.is_active ? ' · inactive' : ''}
          </p>
        </div>
        {isBuiltInMethodType(method.method_type) ? (
          <Badge variant="outline" className="shrink-0 text-xs">built-in</Badge>
        ) : (
          <Badge variant="secondary" className="shrink-0 text-xs">custom</Badge>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// CUSTOM METHODS MANAGER (admin-defined method types beyond the seeded set)
// ============================================================================

interface CustomMethodPayload {
  method_type: string;
  title: string;
  description: string;
  is_active: boolean;
  config: CustomContactConfig;
}

interface CustomMethodsManagerProps {
  methods: ContactMethod[];
  onCreate: (data: CustomMethodPayload) => Promise<boolean>;
  onUpdate: (methodType: string, data: Omit<CustomMethodPayload, 'method_type'>) => Promise<void>;
  onDelete: (methodType: string) => Promise<void>;
  isSubmitting: string | null;
}

const CustomMethodsManager: React.FC<CustomMethodsManagerProps> = ({
  methods,
  onCreate,
  onUpdate,
  onDelete,
  isSubmitting,
}) => {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ContactMethod | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ContactMethod | null>(null);
  const [methodType, setMethodType] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [url, setUrl] = useState('');
  const [buttonLabel, setButtonLabel] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  const resetForm = () => {
    setEditing(null);
    setMethodType('');
    setSlugTouched(false);
    setTitle('');
    setDescription('');
    setUrl('');
    setButtonLabel('');
    setIsActive(true);
    setFormError(null);
  };

  const openCreate = () => {
    resetForm();
    setDialogOpen(true);
  };

  const openEdit = (method: ContactMethod) => {
    const cfg = (method.config || {}) as CustomContactConfig;
    setEditing(method);
    setMethodType(method.method_type);
    setSlugTouched(true);
    setTitle(method.title);
    setDescription(method.description || '');
    setUrl(customUrlFromConfig(method.config));
    setButtonLabel(typeof cfg.button_label === 'string' ? cfg.button_label : '');
    setIsActive(method.is_active);
    setFormError(null);
    setDialogOpen(true);
  };

  const handleTitleChange = (value: string) => {
    setTitle(value);
    if (!editing && !slugTouched) {
      setMethodType(slugFromTitle(value));
    }
  };

  const buildConfig = (): CustomContactConfig => {
    const config: CustomContactConfig = { url: url.trim() };
    if (buttonLabel.trim()) config.button_label = buttonLabel.trim();
    return config;
  };

  const handleSave = async () => {
    const trimmedTitle = title.trim();
    const slug = methodType.trim();
    if (!trimmedTitle) {
      setFormError('Title is required');
      return;
    }
    if (!editing) {
      if (!/^[a-z0-9_-]+$/.test(slug)) {
        setFormError('Method type must be lowercase letters, numbers, hyphens, and underscores only (e.g. "live_chat")');
        return;
      }
      if (isBuiltInMethodType(slug)) {
        setFormError('That type is reserved for a built-in method. Pick a different slug.');
        return;
      }
    }
    if (!url.trim() || !LINK_URL_RE.test(url.trim())) {
      setFormError('Link URL must start with https://, http://, mailto:, or tel:');
      return;
    }
    setFormError(null);
    const config = buildConfig();
    if (editing) {
      await onUpdate(editing.method_type, {
        title: trimmedTitle,
        description: description.trim(),
        is_active: isActive,
        config,
      });
      resetForm();
      setDialogOpen(false);
      return;
    }
    const ok = await onCreate({
      method_type: slug,
      title: trimmedTitle,
      description: description.trim(),
      is_active: true,
      config,
    });
    if (ok) {
      resetForm();
      setDialogOpen(false);
    }
  };

  const saving = isSubmitting === '__create__' || (editing != null && isSubmitting === editing.method_type);

  return (
    <Card className="border-l-2 border-l-primary/40">
      <CardHeader className="border-b border-border">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
              <MessageCircle className="h-5 w-5 text-primary" />
            </div>
            <div>
              <CardTitle className="text-lg">Custom Contact Methods</CardTitle>
              <CardDescription>
                Additional contact methods beyond email, ticket, phone, and office (e.g. live chat)
              </CardDescription>
            </div>
          </div>
          <Button size="sm" onClick={openCreate} className="gap-2">
            <Plus className="h-4 w-4" />
            Add Method
          </Button>
        </div>
      </CardHeader>
      <CardContent className="pt-6 space-y-3">
        {methods.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No custom contact methods yet. Add one for a contact channel not covered above (e.g. live chat, Discord, WhatsApp).
          </p>
        ) : (
          methods.map((method) => (
            <div
              key={method.method_type}
              className="flex items-center justify-between gap-4 border border-border p-3"
            >
              <div className="min-w-0">
                <p className="font-medium truncate">{method.title}</p>
                <p className="text-xs text-muted-foreground truncate">
                  {method.method_type}
                  {method.is_active ? '' : ' · inactive'}
                  {customUrlFromConfig(method.config) ? ` — ${customUrlFromConfig(method.config)}` : ''}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1"
                  onClick={() => openEdit(method)}
                  disabled={isSubmitting === method.method_type}
                >
                  <Edit className="h-4 w-4" />
                  Edit
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-red-600 dark:text-red-400 hover:text-red-600 dark:hover:text-red-400 shrink-0"
                  onClick={() => setDeleteTarget(method)}
                  disabled={isSubmitting === method.method_type}
                >
                  <Trash2 className="h-4 w-4 mr-1" />
                  Delete
                </Button>
              </div>
            </div>
          ))
        )}
      </CardContent>

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) resetForm();
        }}
      >
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit Contact Method' : 'Add Contact Method'}</DialogTitle>
            <DialogDescription>
              {editing
                ? 'Update how this method appears on the public contact page.'
                : 'Add a channel not covered by email, ticket, phone, or office.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="custom-method-title">Title *</Label>
              <Input
                id="custom-method-title"
                value={title}
                onChange={(e) => handleTitleChange(e.target.value)}
                placeholder="e.g., Live Chat"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="custom-method-type">Method Type *</Label>
              <Input
                id="custom-method-type"
                value={methodType}
                onChange={(e) => {
                  setSlugTouched(true);
                  setMethodType(e.target.value.toLowerCase());
                }}
                placeholder="live_chat"
                disabled={!!editing}
              />
              <p className="text-xs text-muted-foreground">
                Lowercase slug used as the API key. Auto-filled from the title.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="custom-method-desc">Description</Label>
              <Textarea
                id="custom-method-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief description of this contact method"
                rows={2}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="custom-method-url">Link URL *</Label>
              <Input
                id="custom-method-url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://discord.gg/…"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="custom-method-cta">Button label</Label>
              <Input
                id="custom-method-cta"
                value={buttonLabel}
                onChange={(e) => setButtonLabel(e.target.value)}
                placeholder="Open"
              />
            </div>
            {editing && (
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="custom-method-active">Active</Label>
                <Switch
                  id="custom-method-active"
                  checked={isActive}
                  onCheckedChange={setIsActive}
                />
              </div>
            )}
            {formError && <p className="text-sm text-destructive">{formError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void handleSave()} disabled={saving} className="gap-2">
              <Save className="h-4 w-4" />
              {saving ? (editing ? 'Saving...' : 'Creating...') : editing ? 'Save Changes' : 'Create'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Contact Method</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete "{deleteTarget?.title}"? This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (deleteTarget) await onDelete(deleteTarget.method_type);
                setDeleteTarget(null);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
};

// ============================================================================
// EMAIL METHOD FORM
// ============================================================================

interface EmailMethodFormProps {
  method?: ContactMethod;
  onSave: (data: EmailFormData) => Promise<void>;
  isSubmitting: boolean;
}

const EmailMethodForm: React.FC<EmailMethodFormProps> = ({ method, onSave, isSubmitting }) => {
  const form = useForm<EmailFormData>({
    resolver: zodResolver(emailSchema),
    defaultValues: {
      title: method?.title || 'Email our team',
      description: method?.description || '',
      is_active: method?.is_active ?? true,
      config: {
        email_address: (method?.config as EmailConfig)?.email_address || '',
        response_time: (method?.config as EmailConfig)?.response_time || '',
      },
    },
  });

  useEffect(() => {
    if (method) {
      form.reset({
        title: method.title,
        description: method.description || '',
        is_active: method.is_active,
        config: method.config as EmailConfig,
      });
    }
  }, [method, form]);

  const handleSubmit = async (data: EmailFormData) => {

    try {
      await onSave(data);
    } catch (error) {
      console.error('[EmailMethodForm] Submission error:', error);
    }
  };

  return (
    <Card className="border-l-2 border-l-primary/40">
      <CardHeader className="border-b border-border">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
              <Mail className="h-5 w-5 text-primary" />
            </div>
            <div>
              <CardTitle className="text-lg">Email Contact Method</CardTitle>
              <CardDescription>Configure email contact information</CardDescription>
            </div>
          </div>
          <Switch
            checked={form.watch('is_active')}
            onCheckedChange={(checked) => form.setValue('is_active', checked)}
            disabled={isSubmitting}
          />
        </div>
      </CardHeader>
      <CardContent className="pt-6">
        <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="email-title">Title *</Label>
              <Input
                id="email-title"
                {...form.register('title')}
                placeholder="e.g., Email our team"
                disabled={isSubmitting}
              />
              {form.formState.errors.title && (
                <p className="text-sm text-destructive">{form.formState.errors.title.message}</p>
              )}
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="email-address">Email Address *</Label>
              <Input
                id="email-address"
                type="email"
                {...form.register('config.email_address')}
                placeholder="support@example.com"
                disabled={isSubmitting}
              />
              {form.formState.errors.config?.email_address && (
                <p className="text-sm text-destructive">{form.formState.errors.config.email_address.message}</p>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="email-description">Description</Label>
            <Textarea
              id="email-description"
              {...form.register('description')}
              placeholder="Brief description of this contact method"
              disabled={isSubmitting}
              rows={2}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="email-response-time">Response Time *</Label>
            <Input
              id="email-response-time"
              {...form.register('config.response_time')}
              placeholder="e.g., Within 24 hours"
              disabled={isSubmitting}
            />
            {form.formState.errors.config?.response_time && (
              <p className="text-sm text-destructive">{form.formState.errors.config.response_time.message}</p>
            )}
          </div>

          <Separator />

          <div className="flex justify-end">
            <Button type="submit" disabled={isSubmitting} className="gap-2">
              <Save className="h-4 w-4" />
              {isSubmitting ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
};

// ============================================================================
// TICKET METHOD FORM
// ============================================================================

interface TicketMethodFormProps {
  method?: ContactMethod;
  onSave: (data: TicketFormData) => Promise<void>;
  isSubmitting: boolean;
}

const TicketMethodForm: React.FC<TicketMethodFormProps> = ({ method, onSave, isSubmitting }) => {
  const form = useForm<TicketFormData>({
    resolver: zodResolver(ticketSchema),
    defaultValues: {
      title: method?.title || 'Submit a ticket',
      description: method?.description || '',
      is_active: method?.is_active ?? true,
      config: {
        dashboard_link: (method?.config as TicketConfig)?.dashboard_link || '/support',
        priority_queues: (method?.config as TicketConfig)?.priority_queues || [
          { label: 'High Priority', response_time: '2-4 hours' },
          { label: 'Normal Priority', response_time: '24 hours' },
        ],
      },
    },
  });

  useEffect(() => {
    if (method) {
      form.reset({
        title: method.title,
        description: method.description || '',
        is_active: method.is_active,
        config: method.config as TicketConfig,
      });
    }
  }, [method, form]);

  const addPriorityQueue = () => {
    const currentQueues = form.getValues('config.priority_queues');
    form.setValue('config.priority_queues', [
      ...currentQueues,
      { label: '', response_time: '' },
    ]);
  };

  const removePriorityQueue = (index: number) => {
    const currentQueues = form.getValues('config.priority_queues');
    form.setValue('config.priority_queues', currentQueues.filter((_, i) => i !== index));
  };

  const handleSubmit = async (data: TicketFormData) => {

    try {
      await onSave(data);
    } catch (error) {
      console.error('[TicketMethodForm] Submission error:', error);
    }
  };

  return (
    <Card className="border-l-2 border-l-primary/40">
      <CardHeader className="border-b border-border">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
              <Ticket className="h-5 w-5 text-primary" />
            </div>
            <div>
              <CardTitle className="text-lg">Ticket Contact Method</CardTitle>
              <CardDescription>Configure support ticket system</CardDescription>
            </div>
          </div>
          <Switch
            checked={form.watch('is_active')}
            onCheckedChange={(checked) => form.setValue('is_active', checked)}
            disabled={isSubmitting}
          />
        </div>
      </CardHeader>
      <CardContent className="pt-6">
        <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="ticket-title">Title *</Label>
              <Input
                id="ticket-title"
                {...form.register('title')}
                placeholder="e.g., Submit a ticket"
                disabled={isSubmitting}
              />
              {form.formState.errors.title && (
                <p className="text-sm text-destructive">{form.formState.errors.title.message}</p>
              )}
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="ticket-dashboard-link">Dashboard Link *</Label>
              <Input
                id="ticket-dashboard-link"
                {...form.register('config.dashboard_link')}
                placeholder="/support"
                disabled={isSubmitting}
              />
              {form.formState.errors.config?.dashboard_link && (
                <p className="text-sm text-destructive">{form.formState.errors.config.dashboard_link.message}</p>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="ticket-description">Description</Label>
            <Textarea
              id="ticket-description"
              {...form.register('description')}
              placeholder="Brief description of this contact method"
              disabled={isSubmitting}
              rows={2}
            />
          </div>

          <Separator />

          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <Label>Priority Queues *</Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addPriorityQueue}
                disabled={isSubmitting}
              >
                Add Queue
              </Button>
            </div>

            {form.watch('config.priority_queues').map((_, index) => (
              <div key={index} className="grid gap-4 rounded-lg border border-border p-4 md:grid-cols-[1fr,1fr,auto]">
                <div className="space-y-2">
                  <Label htmlFor={`queue-label-${index}`}>Label *</Label>
                  <Input
                    id={`queue-label-${index}`}
                    {...form.register(`config.priority_queues.${index}.label`)}
                    placeholder="e.g., High Priority"
                    disabled={isSubmitting}
                  />
                  {form.formState.errors.config?.priority_queues?.[index]?.label && (
                    <p className="text-sm text-destructive">
                      {form.formState.errors.config.priority_queues[index]?.label?.message}
                    </p>
                  )}
                </div>
                
                <div className="space-y-2">
                  <Label htmlFor={`queue-response-${index}`}>Response Time *</Label>
                  <Input
                    id={`queue-response-${index}`}
                    {...form.register(`config.priority_queues.${index}.response_time`)}
                    placeholder="e.g., 2-4 hours"
                    disabled={isSubmitting}
                  />
                  {form.formState.errors.config?.priority_queues?.[index]?.response_time && (
                    <p className="text-sm text-destructive">
                      {form.formState.errors.config.priority_queues[index]?.response_time?.message}
                    </p>
                  )}
                </div>

                <div className="flex items-end">
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={() => removePriorityQueue(index)}
                    disabled={isSubmitting || form.watch('config.priority_queues').length === 1}
                  >
                    Remove
                  </Button>
                </div>
              </div>
            ))}
            
            {form.formState.errors.config?.priority_queues && (
              <p className="text-sm text-destructive">
                {form.formState.errors.config.priority_queues.message}
              </p>
            )}
          </div>

          <Separator />

          <div className="flex justify-end">
            <Button type="submit" disabled={isSubmitting} className="gap-2">
              <Save className="h-4 w-4" />
              {isSubmitting ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
};

// ============================================================================
// PHONE METHOD FORM
// ============================================================================

interface PhoneMethodFormProps {
  method?: ContactMethod;
  onSave: (data: PhoneFormData) => Promise<void>;
  isSubmitting: boolean;
}

const PhoneMethodForm: React.FC<PhoneMethodFormProps> = ({ method, onSave, isSubmitting }) => {
  const form = useForm<PhoneFormData>({
    resolver: zodResolver(phoneSchema),
    defaultValues: {
      title: method?.title || 'Call us',
      description: method?.description || '',
      is_active: method?.is_active ?? true,
      config: {
        phone_number: (method?.config as PhoneConfig)?.phone_number || '',
        availability_text: (method?.config as PhoneConfig)?.availability_text || '',
      },
    },
  });

  useEffect(() => {
    if (method) {
      form.reset({
        title: method.title,
        description: method.description || '',
        is_active: method.is_active,
        config: method.config as PhoneConfig,
      });
    }
  }, [method, form]);

  const handleSubmit = async (data: PhoneFormData) => {

    try {
      await onSave(data);
    } catch (error) {
      console.error('[PhoneMethodForm] Submission error:', error);
    }
  };

  return (
    <Card className="border-l-2 border-l-primary/40">
      <CardHeader className="border-b border-border">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
              <Phone className="h-5 w-5 text-primary" />
            </div>
            <div>
              <CardTitle className="text-lg">Phone Contact Method</CardTitle>
              <CardDescription>Configure phone contact information</CardDescription>
            </div>
          </div>
          <Switch
            checked={form.watch('is_active')}
            onCheckedChange={(checked) => form.setValue('is_active', checked)}
            disabled={isSubmitting}
          />
        </div>
      </CardHeader>
      <CardContent className="pt-6">
        <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="phone-title">Title *</Label>
              <Input
                id="phone-title"
                {...form.register('title')}
                placeholder="e.g., Call us"
                disabled={isSubmitting}
              />
              {form.formState.errors.title && (
                <p className="text-sm text-destructive">{form.formState.errors.title.message}</p>
              )}
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="phone-number">Phone Number *</Label>
              <Input
                id="phone-number"
                type="tel"
                {...form.register('config.phone_number')}
                placeholder="+1 (555) 123-4567"
                disabled={isSubmitting}
              />
              {form.formState.errors.config?.phone_number && (
                <p className="text-sm text-destructive">{form.formState.errors.config.phone_number.message}</p>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="phone-description">Description</Label>
            <Textarea
              id="phone-description"
              {...form.register('description')}
              placeholder="Brief description of this contact method"
              disabled={isSubmitting}
              rows={2}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="phone-availability">Availability Text *</Label>
            <Input
              id="phone-availability"
              {...form.register('config.availability_text')}
              placeholder="e.g., Available Monday-Friday, 9 AM - 5 PM EST"
              disabled={isSubmitting}
            />
            {form.formState.errors.config?.availability_text && (
              <p className="text-sm text-destructive">{form.formState.errors.config.availability_text.message}</p>
            )}
          </div>

          <Separator />

          <div className="flex justify-end">
            <Button type="submit" disabled={isSubmitting} className="gap-2">
              <Save className="h-4 w-4" />
              {isSubmitting ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
};

// ============================================================================
// OFFICE METHOD FORM
// ============================================================================

interface OfficeMethodFormProps {
  method?: ContactMethod;
  onSave: (data: OfficeFormData) => Promise<void>;
  isSubmitting: boolean;
}

const OfficeMethodForm: React.FC<OfficeMethodFormProps> = ({ method, onSave, isSubmitting }) => {
  const form = useForm<OfficeFormData>({
    resolver: zodResolver(officeSchema),
    defaultValues: {
      title: method?.title || 'Visit our office',
      description: method?.description || '',
      is_active: method?.is_active ?? true,
      config: {
        address_line1: (method?.config as OfficeConfig)?.address_line1 || '',
        address_line2: (method?.config as OfficeConfig)?.address_line2 || '',
        city: (method?.config as OfficeConfig)?.city || '',
        state: (method?.config as OfficeConfig)?.state || '',
        postal_code: (method?.config as OfficeConfig)?.postal_code || '',
        country: (method?.config as OfficeConfig)?.country || '',
        appointment_required: (method?.config as OfficeConfig)?.appointment_required || '',
      },
    },
  });

  useEffect(() => {
    if (method) {
      form.reset({
        title: method.title,
        description: method.description || '',
        is_active: method.is_active,
        config: method.config as OfficeConfig,
      });
    }
  }, [method, form]);

  const handleSubmit = async (data: OfficeFormData) => {

    try {
      await onSave(data);
    } catch (error) {
      console.error('[OfficeMethodForm] Submission error:', error);
    }
  };

  return (
    <Card className="border-l-2 border-l-primary/40">
      <CardHeader className="border-b border-border">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
              <MapPin className="h-5 w-5 text-primary" />
            </div>
            <div>
              <CardTitle className="text-lg">Office Contact Method</CardTitle>
              <CardDescription>Configure office location information</CardDescription>
            </div>
          </div>
          <Switch
            checked={form.watch('is_active')}
            onCheckedChange={(checked) => form.setValue('is_active', checked)}
            disabled={isSubmitting}
          />
        </div>
      </CardHeader>
      <CardContent className="pt-6">
        <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="office-title">Title *</Label>
            <Input
              id="office-title"
              {...form.register('title')}
              placeholder="e.g., Visit our office"
              disabled={isSubmitting}
            />
            {form.formState.errors.title && (
              <p className="text-sm text-destructive">{form.formState.errors.title.message}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="office-description">Description</Label>
            <Textarea
              id="office-description"
              {...form.register('description')}
              placeholder="Brief description of this contact method"
              disabled={isSubmitting}
              rows={2}
            />
          </div>

          <Separator />

          <div className="space-y-4">
            <Label>Address Information</Label>
            
            <div className="space-y-2">
              <Label htmlFor="office-address1">Address Line 1 *</Label>
              <Input
                id="office-address1"
                {...form.register('config.address_line1')}
                placeholder="123 Main Street"
                disabled={isSubmitting}
              />
              {form.formState.errors.config?.address_line1 && (
                <p className="text-sm text-destructive">{form.formState.errors.config.address_line1.message}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="office-address2">Address Line 2</Label>
              <Input
                id="office-address2"
                {...form.register('config.address_line2')}
                placeholder="Suite 100 (optional)"
                disabled={isSubmitting}
              />
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="office-city">City *</Label>
                <Input
                  id="office-city"
                  {...form.register('config.city')}
                  placeholder="San Francisco"
                  disabled={isSubmitting}
                />
                {form.formState.errors.config?.city && (
                  <p className="text-sm text-destructive">{form.formState.errors.config.city.message}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="office-state">State/Province *</Label>
                <Input
                  id="office-state"
                  {...form.register('config.state')}
                  placeholder="CA"
                  disabled={isSubmitting}
                />
                {form.formState.errors.config?.state && (
                  <p className="text-sm text-destructive">{form.formState.errors.config.state.message}</p>
                )}
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="office-postal">Postal Code *</Label>
                <Input
                  id="office-postal"
                  {...form.register('config.postal_code')}
                  placeholder="94102"
                  disabled={isSubmitting}
                />
                {form.formState.errors.config?.postal_code && (
                  <p className="text-sm text-destructive">{form.formState.errors.config.postal_code.message}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="office-country">Country *</Label>
                <Input
                  id="office-country"
                  {...form.register('config.country')}
                  placeholder="United States"
                  disabled={isSubmitting}
                />
                {form.formState.errors.config?.country && (
                  <p className="text-sm text-destructive">{form.formState.errors.config.country.message}</p>
                )}
              </div>
            </div>
          </div>

          <Separator />

          <div className="space-y-2">
            <Label htmlFor="office-appointment">Appointment Information *</Label>
            <Textarea
              id="office-appointment"
              {...form.register('config.appointment_required')}
              placeholder="e.g., Please schedule an appointment in advance"
              disabled={isSubmitting}
              rows={2}
            />
            {form.formState.errors.config?.appointment_required && (
              <p className="text-sm text-destructive">{form.formState.errors.config.appointment_required.message}</p>
            )}
          </div>

          <Separator />

          <div className="flex justify-end">
            <Button type="submit" disabled={isSubmitting} className="gap-2">
              <Save className="h-4 w-4" />
              {isSubmitting ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
};
