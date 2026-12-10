/**
 * Email Template Editor Component
 *
 * Visual composer (@react-email/editor) plus HTML/text fallbacks.
 * SECURITY: Uses DOMPurify to sanitize HTML preview content before rendering
 * to prevent XSS attacks via malicious email template content.
 */

import React, { useRef, useState, useEffect } from "react";
import DOMPurify from "dompurify";
import { EmailEditor, type EmailEditorRef } from "@react-email/editor";
import "@react-email/editor/themes/default.css";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  adminEmailTemplateService,
  type EmailTemplate,
  type UpdateEmailTemplateData,
} from "@/services/adminEmailTemplateService";
import { toast } from "@/lib/toast";
import { Eye, Save, Send, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  EMAIL_STARTERS,
  getEmailStarter,
  normalizeVisualExport,
} from "@/lib/emailStarters";

export type EmailTemplateEditorMode = "create" | "edit";

export interface EmailTemplateSaveData extends UpdateEmailTemplateData {
  name?: string;
}

interface EmailTemplateEditorProps {
  mode?: EmailTemplateEditorMode;
  template?: EmailTemplate | null;
  initialStarterId?: string;
  onSave: (data: EmailTemplateSaveData) => Promise<void>;
  onCancel: () => void;
  isSaving?: boolean;
}

type BodyTab = "visual" | "html" | "text";

export const EmailTemplateEditor: React.FC<EmailTemplateEditorProps> = ({
  mode = "edit",
  template,
  initialStarterId = "blank",
  onSave,
  onCancel,
  isSaving,
}) => {
  const isCreate = mode === "create";
  const editorRef = useRef<EmailEditorRef>(null);
  const [starterId, setStarterId] = useState(initialStarterId);
  const [name, setName] = useState(template?.name ?? "");
  const [formData, setFormData] = useState<UpdateEmailTemplateData>(() => {
    if (isCreate) {
      const starter = getEmailStarter(initialStarterId);
      return {
        subject: starter.subject,
        html_body: starter.html,
        text_body: starter.text,
        use_default_theme: true,
      };
    }
    return {
      subject: template?.subject ?? "",
      html_body: template?.html_body ?? "",
      text_body: template?.text_body ?? "",
      use_default_theme: template?.use_default_theme ?? true,
    };
  });
  const [bodyTab, setBodyTab] = useState<BodyTab>("visual");
  const [lastEdited, setLastEdited] = useState<BodyTab>(
    isCreate ? "visual" : "html",
  );
  const [editorKey, setEditorKey] = useState(0);
  const skipVisualUpdateRef = useRef(true);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewContent, setPreviewContent] = useState<{
    subject: string;
    html: string;
    text: string;
  } | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [isSendingTest, setIsSendingTest] = useState(false);

  const starter = getEmailStarter(starterId);
  const availableVariables = isCreate
    ? starter.variables
    : template?.variables ?? starter.variables;

  useEffect(() => {
    if (isCreate || !template) return;
    setName(template.name);
    setFormData({
      subject: template.subject,
      html_body: template.html_body,
      text_body: template.text_body,
      use_default_theme: template.use_default_theme ?? true,
    });
    setEditorKey((key) => key + 1);
    setLastEdited("html");
    setBodyTab("visual");
    skipVisualUpdateRef.current = true;
  }, [isCreate, template]);

  const applyStarter = (id: string) => {
    const next = getEmailStarter(id);
    setStarterId(id);
    setFormData({
      subject: next.subject,
      html_body: next.html,
      text_body: next.text,
      use_default_theme: true,
    });
    setEditorKey((key) => key + 1);
    setLastEdited("visual");
    setBodyTab("visual");
    skipVisualUpdateRef.current = true;
  };

  const flushVisual = async (): Promise<UpdateEmailTemplateData> => {
    if (lastEdited !== "visual" || !editorRef.current) return formData;
    try {
      const exported = await editorRef.current.getEmail();
      const html_body = normalizeVisualExport(exported.html || formData.html_body);
      const text_body = exported.text?.trim()
        ? exported.text
        : formData.text_body;
      const next = { ...formData, html_body, text_body };
      setFormData(next);
      return next;
    } catch (error) {
      console.error("Failed to export visual email:", error);
      return formData;
    }
  };

  const handleBodyTabChange = async (value: string) => {
    const nextTab = value as BodyTab;
    if (bodyTab === "visual" && nextTab !== "visual") {
      await flushVisual();
    }
    if (nextTab === "visual" && bodyTab !== "visual") {
      skipVisualUpdateRef.current = true;
      setEditorKey((key) => key + 1);
    }
    setBodyTab(nextTab);
  };

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    const { name: field, value } = e.target;
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (field === "html_body") setLastEdited("html");
    if (field === "text_body") setLastEdited("text");
  };

  const resolvePayload = async (): Promise<UpdateEmailTemplateData> => {
    if (lastEdited === "visual") return flushVisual();
    return formData;
  };

  const handlePreview = async () => {
    setIsPreviewLoading(true);
    try {
      const payload = await resolvePayload();
      const result = await adminEmailTemplateService.previewTemplate({
        name: name || template?.name,
        subject: payload.subject,
        html: payload.html_body,
        text: payload.text_body,
        use_default_theme: payload.use_default_theme,
      });
      setPreviewContent(result);
      setPreviewOpen(true);
    } catch (error) {
      console.error("Failed to generate preview:", error);
      toast.error("Failed to generate preview");
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const payload = await resolvePayload();
    await onSave(isCreate ? { ...payload, name } : payload);
  };

  const handleSendTest = async () => {
    if (isCreate || !template?.name) return;
    setIsSendingTest(true);
    try {
      const work = adminEmailTemplateService.sendTestEmail(template.name);
      toast.promise(work, {
        loading: "Sending test email…",
        success: (result) => `Test email sent to ${result.sentTo}`,
        error: (err: { message?: string }) =>
          err?.message || "Failed to send test email",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setIsSendingTest(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">
            {isCreate
              ? "New Email Template"
              : `Edit Template: ${template?.name ?? ""}`}
          </h2>
          <p className="text-muted-foreground">
            {isCreate
              ? "Pick a starter, then compose the body. Handlebars variables stay as {{name}}."
              : "Make changes to the email template below."}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={onCancel}>
            <X className="mr-2 h-4 w-4" /> Cancel
          </Button>
          <Button
            variant="secondary"
            onClick={handlePreview}
            disabled={isPreviewLoading}
          >
            <Eye className="mr-2 h-4 w-4" /> Preview
          </Button>
          {!isCreate ? (
            <Button
              variant="secondary"
              onClick={handleSendTest}
              disabled={isSendingTest}
            >
              <Send className="mr-2 h-4 w-4" />
              {isSendingTest ? "Sending..." : "Send Test"}
            </Button>
          ) : null}
          <Button onClick={() => handleSubmit()} disabled={isSaving}>
            <Save className="mr-2 h-4 w-4" />
            {isCreate ? "Create Template" : "Save Changes"}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-6">
          <Card className="border-l-2 border-l-primary/40">
            <CardHeader>
              <CardTitle>Template Content</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {isCreate ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="template-name">Name</Label>
                    <Input
                      id="template-name"
                      value={name}
                      onValueChange={setName}
                      placeholder="e.g. vps_snapshot_ready"
                    />
                    <p className="text-xs text-muted-foreground">
                      Lowercase snake_case — the unique key used to look the
                      template up.
                    </p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="template-starter">Starter</Label>
                    <Select value={starterId} onValueChange={applyStarter}>
                      <SelectTrigger id="template-starter">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent position="popper">
                        {EMAIL_STARTERS.map((item) => (
                          <SelectItem key={item.id} value={item.id}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">
                      {starter.description}
                    </p>
                  </div>
                </div>
              ) : null}

              <div className="space-y-2">
                <Label htmlFor="subject">Subject Line</Label>
                <Input
                  id="subject"
                  name="subject"
                  value={formData.subject}
                  onChange={handleChange}
                  placeholder="Email subject line..."
                />
              </div>

              <div className="space-y-2 rounded-lg border bg-muted/30 px-4 py-3">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <Label className="text-sm">Use default email theme</Label>
                    <p className="text-xs text-muted-foreground">
                      Wraps the HTML body with a brand header, card chrome, and
                      footer from{" "}
                      <span className="font-medium">Admin → Theme</span>{" "}
                      (primary color, site name, logo).
                    </p>
                  </div>
                  <Switch
                    checked={formData.use_default_theme ?? true}
                    onCheckedChange={(checked) =>
                      setFormData((prev) => ({
                        ...prev,
                        use_default_theme: Boolean(checked),
                      }))
                    }
                  />
                </div>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  Brand color tokens for inline styles:{" "}
                  <code className="bg-muted px-1 py-0.5 font-mono text-[10px]">
                    {"{{emailTheme.primary}}"}
                  </code>
                  ,{" "}
                  <code className="bg-muted px-1 py-0.5 font-mono text-[10px]">
                    {"{{emailTheme.primaryForeground}}"}
                  </code>
                  ,{" "}
                  <code className="bg-muted px-1 py-0.5 font-mono text-[10px]">
                    {"{{emailTheme.muted}}"}
                  </code>
                  ,{" "}
                  <code className="bg-muted px-1 py-0.5 font-mono text-[10px]">
                    {"{{emailTheme.border}}"}
                  </code>
                  ,{" "}
                  <code className="bg-muted px-1 py-0.5 font-mono text-[10px]">
                    {"{{emailTheme.card}}"}
                  </code>
                  ,{" "}
                  <code className="bg-muted px-1 py-0.5 font-mono text-[10px]">
                    {"{{companyName}}"}
                  </code>
                  . Shortcuts:{" "}
                  <code className="bg-muted px-1 py-0.5 font-mono text-[10px]">
                    {"{{themePrimary}}"}
                  </code>
                  .
                </p>
              </div>

              <Tabs
                value={bodyTab}
                onValueChange={handleBodyTabChange}
                className="w-full"
              >
                <TabsList variant="raised" className="grid w-full grid-cols-3">
                  <TabsTrigger value="visual">Visual</TabsTrigger>
                  <TabsTrigger value="html">HTML</TabsTrigger>
                  <TabsTrigger value="text">Text</TabsTrigger>
                </TabsList>
                <TabsContent value="visual" className="mt-4">
                  <div className="space-y-2">
                    <Label>Visual editor</Label>
                    <p className="text-xs text-muted-foreground">
                      Type Handlebars as literal text, e.g.{" "}
                      <code className="font-mono">{"{{displayName}}"}</code>.
                      Slash commands insert blocks; existing table-heavy
                      templates can use the HTML tab if the visual view
                      simplifies them.
                    </p>
                    <div className="min-h-[400px] overflow-hidden rounded-lg border bg-background">
                      <EmailEditor
                        key={editorKey}
                        ref={editorRef}
                        content={formData.html_body}
                        theme="basic"
                        placeholder="Start writing, or type / for blocks…"
                        onReady={() => {
                          skipVisualUpdateRef.current = true;
                        }}
                        onUpdate={() => {
                          if (skipVisualUpdateRef.current) {
                            skipVisualUpdateRef.current = false;
                            return;
                          }
                          setLastEdited("visual");
                        }}
                        className="min-h-[400px]"
                      />
                    </div>
                  </div>
                </TabsContent>
                <TabsContent value="html" className="mt-4">
                  <div className="space-y-2">
                    <Label htmlFor="html_body">HTML Content (Handlebars)</Label>
                    <Textarea
                      id="html_body"
                      name="html_body"
                      value={formData.html_body}
                      onChange={handleChange}
                      className="min-h-[400px] font-mono text-sm"
                      placeholder="<p>Hi {{displayName}}, ...</p>"
                    />
                  </div>
                </TabsContent>
                <TabsContent value="text" className="mt-4">
                  <div className="space-y-2">
                    <Label htmlFor="text_body">Text Content (Handlebars)</Label>
                    <Textarea
                      id="text_body"
                      name="text_body"
                      value={formData.text_body}
                      onChange={handleChange}
                      className="min-h-[400px] font-mono text-sm"
                      placeholder="Plain text content..."
                    />
                  </div>
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="border-l-2 border-l-primary/40">
            <CardHeader>
              <CardTitle>Available Variables</CardTitle>
              <CardDescription>
                Click to copy variable to clipboard
              </CardDescription>
            </CardHeader>
            <CardContent>
              {availableVariables && availableVariables.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {availableVariables.map((variable) => (
                    <Button
                      key={variable}
                      variant="outline"
                      size="sm"
                      className="font-mono text-xs"
                      onClick={() => {
                        navigator.clipboard.writeText(`{{${variable}}}`);
                        toast.short(`Copied {{${variable}}} to clipboard`);
                      }}
                    >
                      {variable}
                    </Button>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No specific variables defined for this template.
                </p>
              )}
            </CardContent>
            <CardFooter className="text-xs text-muted-foreground">
              Standard Handlebars syntax is supported.
            </CardFooter>
          </Card>

          <Card className="border-l-2 border-l-primary/40">
            <CardHeader>
              <CardTitle>Tips</CardTitle>
            </CardHeader>
            <CardContent className="text-sm space-y-2 text-muted-foreground">
              <p>
                • Use <code>{"{{variable}}"}</code> to insert dynamic content.
              </p>
              <p>
                • Use <code>{"{{#if variable}}...{{/if}}"}</code> for
                conditional content.
              </p>
              <p>
                • Use <code>{"{{#each list}}...{{/each}}"}</code> to loop over
                lists.
              </p>
              <p>
                • Prefer the HTML tab for existing table-heavy system templates
                if the visual editor simplifies them.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="flex h-[min(85vh,900px)] max-h-[90dvh] w-full max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
          <DialogHeader className="shrink-0 px-4 pt-4 sm:px-6 sm:pt-6">
            <DialogTitle>Email Preview</DialogTitle>
          </DialogHeader>
          <ScrollArea className="min-h-0 flex-1 px-4 pb-4 sm:px-6 sm:pb-6">
            {previewContent && (
              <div className="space-y-4">
                <div className="border-b pb-4">
                  <p className="text-sm font-medium text-muted-foreground">
                    Subject
                  </p>
                  <p className="text-lg font-semibold">
                    {previewContent.subject}
                  </p>
                </div>
                <Tabs defaultValue="preview-html">
                  <TabsList variant="raised">
                    <TabsTrigger value="preview-html">HTML Preview</TabsTrigger>
                    <TabsTrigger value="preview-text">Text Preview</TabsTrigger>
                  </TabsList>
                  <TabsContent
                    value="preview-html"
                    className="mt-4 min-h-[300px] max-w-full overflow-x-auto border bg-background"
                  >
                    <div
                      className="min-w-0 max-w-full"
                      dangerouslySetInnerHTML={{
                        __html: DOMPurify.sanitize(previewContent.html),
                      }}
                    />
                  </TabsContent>
                  <TabsContent
                    value="preview-text"
                    className="mt-4 min-h-[300px] whitespace-pre-wrap border p-4 font-mono text-sm"
                  >
                    {previewContent.text}
                  </TabsContent>
                </Tabs>
              </div>
            )}
          </ScrollArea>
        </DialogContent>
      </Dialog>
    </div>
  );
};
