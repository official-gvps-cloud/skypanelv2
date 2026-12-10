import api from '@/lib/api';

export interface EmailTemplate {
  id: number;
  name: string;
  subject: string;
  html_body: string;
  text_body: string;
  use_default_theme?: boolean;
  variables?: string[];
  /** True for templates referenced by literal name in application code — cannot be deleted. */
  is_system?: boolean;
  created_at: string;
  updated_at: string;
}

export interface UpdateEmailTemplateData {
  subject: string;
  html_body: string;
  text_body: string;
  use_default_theme?: boolean;
}

export interface CreateEmailTemplateData {
  name: string;
  subject: string;
  html_body: string;
  text_body: string;
  use_default_theme?: boolean;
}

export interface PreviewEmailTemplateData {
  name?: string;
  subject?: string;
  html?: string;
  text?: string;
  data?: Record<string, any>;
  use_default_theme?: boolean;
}

export const adminEmailTemplateService = {
  getAllTemplates: async (): Promise<EmailTemplate[]> => {
    const response = await api.get<EmailTemplate[]>('/admin/email-templates');
    // If the response is wrapped in an object with a 'templates' key (future proofing/safety)
    if (response && 'templates' in (response as any)) {
        return (response as any).templates;
    }
    // Otherwise assume it's the array directly
    return Array.isArray(response) ? response : [];
  },

  getTemplate: async (name: string): Promise<EmailTemplate> => {
    const response = await api.get<EmailTemplate>(`/admin/email-templates/${name}`);
    return response;
  },

  updateTemplate: async (name: string, data: UpdateEmailTemplateData): Promise<EmailTemplate> => {
    const response = await api.put<EmailTemplate>(`/admin/email-templates/${name}`, data);
    return response;
  },

  createTemplate: async (data: CreateEmailTemplateData): Promise<EmailTemplate> => {
    const response = await api.post<EmailTemplate>('/admin/email-templates', data);
    return response;
  },

  deleteTemplate: async (name: string): Promise<void> => {
    await api.delete(`/admin/email-templates/${name}`);
  },

  sendTestEmail: async (name: string): Promise<{ success: boolean; sentTo: string }> => {
    const response = await api.post<{ success: boolean; sentTo: string }>(
      `/admin/email-templates/${name}/send-test`,
      {}
    );
    return response;
  },

  previewTemplate: async (data: PreviewEmailTemplateData): Promise<{ subject: string; html: string; text: string }> => {
    const response = await api.post<{ subject: string; html: string; text: string }>('/admin/email-templates/preview', data);
    return response;
  }
};
