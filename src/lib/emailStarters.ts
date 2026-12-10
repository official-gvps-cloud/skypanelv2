/**
 * Handlebars-ready body fragments derived from EmailCN transactional blocks
 * (`src/emails/onboarding-default.tsx`, `auth-password-reset-default.tsx`,
 * `notification-default.tsx`). Theme chrome is applied at send time when
 * `use_default_theme` is on — these are inner-body only.
 */

export interface EmailStarter {
  id: string;
  label: string;
  description: string;
  subject: string;
  html: string;
  text: string;
  variables: string[];
}

const CTA_STYLE =
  "display:inline-block;padding:12px 24px;background:{{emailTheme.primary}};color:{{emailTheme.primaryForeground}};text-decoration:none;border-radius:6px;font-size:14px;font-weight:500;";

const HEADING_STYLE =
  "margin:0 0 16px;font-size:20px;font-weight:600;color:{{emailTheme.foreground}};";

const BODY_STYLE =
  "margin:0 0 16px;font-size:16px;line-height:1.6;color:{{emailTheme.muted}};";

export const EMAIL_STARTERS: EmailStarter[] = [
  {
    id: "blank",
    label: "Blank",
    description: "Empty body with a greeting placeholder",
    subject: "{{companyName}} update",
    html: `<p style="${BODY_STYLE}">Hi {{displayName}},</p>
<p style="${BODY_STYLE}"></p>`,
    text: `Hi {{displayName}},

`,
    variables: ["displayName", "companyName"],
  },
  {
    id: "onboarding",
    label: "Onboarding",
    description: "Welcome email with a get-started CTA (EmailCN onboarding)",
    subject: "Welcome to {{companyName}} — let's get you started",
    html: `<h1 style="${HEADING_STYLE}">Welcome, {{displayName}}</h1>
<p style="${BODY_STYLE}">We're excited to have you on board at {{companyName}}. Let's get you set up for success.</p>
<p style="margin:0 0 24px;"><a href="{{actionUrl}}" style="${CTA_STYLE}">Get Started</a></p>
<p style="${BODY_STYLE}">Ready to dive in? Start building from your dashboard.</p>
<p style="margin:0;font-size:14px;color:{{emailTheme.muted}};">Sent by {{companyName}}</p>`,
    text: `Welcome, {{displayName}}

We're excited to have you on board at {{companyName}}. Let's get you set up for success.

Get started: {{actionUrl}}

Ready to dive in? Start building from your dashboard.

Sent by {{companyName}}`,
    variables: ["displayName", "companyName", "actionUrl"],
  },
  {
    id: "auth",
    label: "Auth",
    description: "Password reset / magic-link style (EmailCN auth)",
    subject: "Reset your password for {{companyName}}",
    html: `<h1 style="${HEADING_STYLE}">Reset your password</h1>
<p style="${BODY_STYLE}">Hi {{displayName}}, we received a request to reset your password for your {{companyName}} account. Click the button below to choose a new password.</p>
<p style="margin:0 0 24px;"><a href="{{actionUrl}}" style="${CTA_STYLE}">Reset password</a></p>
<p style="margin:0;font-size:14px;color:{{emailTheme.muted}};">If you didn't request this, you can safely ignore this email.</p>`,
    text: `Reset your password

Hi {{displayName}}, we received a request to reset your password for your {{companyName}} account.

Reset password: {{actionUrl}}

If you didn't request this, you can safely ignore this email.`,
    variables: ["displayName", "companyName", "actionUrl"],
  },
  {
    id: "notification",
    label: "Notification",
    description: "Generic alert with a view CTA (EmailCN notification)",
    subject: "{{title}}",
    html: `<h1 style="${HEADING_STYLE}">{{title}}</h1>
<p style="${BODY_STYLE}">Hi {{displayName}},</p>
<p style="${BODY_STYLE}">{{message}}</p>
<p style="margin:0;"><a href="{{actionUrl}}" style="${CTA_STYLE}">View</a></p>`,
    text: `{{title}}

Hi {{displayName}},

{{message}}

View: {{actionUrl}}`,
    variables: ["displayName", "title", "message", "actionUrl"],
  },
];

export const DEFAULT_STARTER_ID = "blank";

export function getEmailStarter(id: string): EmailStarter {
  return EMAIL_STARTERS.find((starter) => starter.id === id) ?? EMAIL_STARTERS[0];
}

/** TipTap / HTML export often encodes `{` `}` — restore Handlebars tokens. */
export function unescapeHandlebarsTokens(html: string): string {
  return html
    .replace(/&#123;/g, "{")
    .replace(/&#125;/g, "}")
    .replace(/&lbrace;/gi, "{")
    .replace(/&rbrace;/gi, "}")
    .replace(/&lcub;/gi, "{")
    .replace(/&rcub;/gi, "}");
}

/** Visual editor export is a full email document; send path wants the body fragment. */
export function extractEmailBodyFragment(html: string): string {
  const trimmed = html.trim();
  const bodyMatch = trimmed.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  if (bodyMatch) return bodyMatch[1].trim();
  return trimmed
    .replace(/^\s*<!DOCTYPE[\s\S]*?>/i, "")
    .replace(/<\/?html[^>]*>/gi, "")
    .replace(/<head[\s\S]*?<\/head>/gi, "")
    .trim();
}

export function normalizeVisualExport(html: string): string {
  return unescapeHandlebarsTokens(extractEmailBodyFragment(html));
}
