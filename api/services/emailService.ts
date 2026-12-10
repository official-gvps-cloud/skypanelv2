import nodemailer, { type SendMailOptions, type Transporter } from "nodemailer";
import { Resend } from "resend";
import { config, type EmailProvider } from "../config/index.js";
import { query } from "../lib/database.js";
import {
  renderTemplateForDelivery,
  type DeliveredEmail,
  type EmailInlineAttachment,
} from "./emailTemplateService.js";
import type { QueuedEmailPayload } from "./notificationQueueService.js";

export interface EmailQueueOptions {
  organizationId?: string | null;
  template?: string;
  maxAttempts?: number;
  expiresAt?: Date | string | null;
  /**
   * Persist the message first, then synchronously trigger its initial queue
   * attempt. Reserved for short-lived authentication codes and explicit admin
   * test sends; retries still remain durable.
   */
  immediate?: boolean;
}

export type QueuedSendMailOptions = SendMailOptions & {
  queue?: EmailQueueOptions;
};

/**
 * Mask an email address for safe logging: keep the first char of the local
 * part and the full domain (e.g. "alice@example.com" -> "a***@example.com").
 * Handles array recipients by masking each, joined with ", ".
 */
function maskEmail(recipient: SendMailOptions["to"]): string {
  const mask = (addr: string): string => {
    const [local, domain] = addr.split("@");
    if (!domain) return "***";
    const localMasked = local.length <= 1 ? "*" : `${local[0]}***`;
    return `${localMasked}@${domain}`;
  };
  if (!recipient) return "***";
  if (Array.isArray(recipient)) {
    return recipient.map((r) => mask(String(r))).join(", ");
  }
  return mask(String(recipient));
}

let transporter: Transporter | null = null;

const logPrefix = "[EmailService]";

function ensureTransporter(): Transporter {
  if (transporter) {
    return transporter;
  }

  const host = config.SMTP_HOST;
  const port = config.SMTP_PORT || 587;
  const user = config.SMTP_USERNAME;
  const pass = config.SMTP_PASSWORD;

  console.log('[EmailService] Initializing SMTP transporter with config:', {
    host,
    port,
    hasUsername: !!user,
    hasPassword: !!pass,
    secure: config.SMTP_SECURE,
    requireTLS: config.SMTP_REQUIRE_TLS,
  });

  if (!host || !user || !pass) {
    const error = new Error(
      "SMTP credentials are not fully configured. Please set SMTP_HOST, SMTP_USERNAME, and SMTP_PASSWORD environment variables.",
    );
    console.error('[EmailService] SMTP Configuration Error:', error.message);
    throw error;
  }

  transporter = nodemailer.createTransport({
    host,
    port,
    secure: config.SMTP_SECURE,
    requireTLS: config.SMTP_REQUIRE_TLS,
    auth: {
      user,
      pass,
    },
    debug: config.NODE_ENV !== "production",
    logger: config.NODE_ENV !== "production",
  });

  console.log(`${logPrefix} SMTP transporter created successfully`);
  return transporter;
}

function normalizeRecipients(
  recipients: SendMailOptions["to"],
): string[] {
  if (!recipients) {
    return [];
  }
  return Array.isArray(recipients)
    ? (recipients as string[])
    : [recipients as string];
}

type ResendAttachment = {
  content?: string | Buffer;
  filename?: string | false;
  path?: string;
  contentType?: string;
  contentId?: string;
};

const mapResendAttachments = (attachments: SendMailOptions["attachments"]): ResendAttachment[] | undefined => {
  if (!attachments?.length) return undefined;
  return attachments.flatMap((attachment) => {
    if (attachment.content && typeof attachment.content !== "string" && !Buffer.isBuffer(attachment.content)) {
      return [];
    }
    return [{
      content: typeof attachment.content === "string" || Buffer.isBuffer(attachment.content)
        ? attachment.content
        : undefined,
      filename: attachment.filename,
      path: typeof attachment.path === "string" ? attachment.path : undefined,
      contentType: attachment.contentType,
      contentId: attachment.cid,
    }];
  });
};

const toNodemailerAttachment = (attachment: EmailInlineAttachment) => ({
  filename: attachment.filename,
  content: attachment.content,
  contentType: attachment.contentType,
  cid: attachment.cid,
});

const toMailOptions = (rendered: DeliveredEmail): SendMailOptions => ({
  subject: rendered.subject,
  html: rendered.html,
  text: rendered.text,
  ...(rendered.attachments.length
    ? { attachments: rendered.attachments.map(toNodemailerAttachment) }
    : {}),
});

const sendRenderedEmail = async (
  to: string,
  rendered: DeliveredEmail,
  options?: Omit<
    QueuedSendMailOptions,
    "to" | "subject" | "html" | "text" | "attachments" | "queue"
  >,
  queue?: EmailQueueOptions,
): Promise<void> => {
  await sendEmail({ to, ...toMailOptions(rendered), ...options, queue });
};

const serializeAddress = (
  value: SendMailOptions["to"],
): string | string[] | undefined => {
  if (!value) return undefined;
  return Array.isArray(value)
    ? value.map((entry) => String(entry))
    : String(value);
};

const serializeForQueue = (options: SendMailOptions): QueuedEmailPayload => ({
  ...(options.from ? { from: String(options.from) } : {}),
  ...(typeof options.html === "string" ? { html: options.html } : {}),
  ...(typeof options.text === "string" ? { text: options.text } : {}),
  ...(options.cc ? { cc: serializeAddress(options.cc) } : {}),
  ...(options.bcc ? { bcc: serializeAddress(options.bcc) } : {}),
  ...(options.replyTo ? { replyTo: serializeAddress(options.replyTo) } : {}),
  ...(options.headers
    ? { headers: options.headers as Record<string, string> }
    : {}),
  ...(options.attachments?.length
    ? {
        attachments: options.attachments.map((attachment) => {
          if (
            attachment.content !== undefined &&
            typeof attachment.content !== "string" &&
            !Buffer.isBuffer(attachment.content)
          ) {
            throw new Error(
              "Queued email attachments must use string or Buffer content",
            );
          }
          return {
            filename: attachment.filename,
            ...(Buffer.isBuffer(attachment.content)
              ? { contentBase64: attachment.content.toString("base64") }
              : typeof attachment.content === "string"
                ? { contentText: attachment.content }
                : {}),
            ...(attachment.contentType
              ? { contentType: attachment.contentType }
              : {}),
            ...(attachment.cid ? { cid: attachment.cid } : {}),
            ...(typeof attachment.path === "string"
              ? { path: attachment.path }
              : {}),
          };
        }),
      }
    : {}),
});

async function sendViaResend(mailOptions: SendMailOptions): Promise<void> {
  if (!config.RESEND_API_KEY) {
    throw new Error("RESEND_API_KEY is not configured");
  }

  const resend = new Resend(config.RESEND_API_KEY);
  console.log('[EmailService] Attempting to send via Resend', {
    to: maskEmail(mailOptions.to),
  });

  const { data, error } = await resend.emails.send({
    from: mailOptions.from as string,
    to: normalizeRecipients(mailOptions.to),
    subject: (mailOptions.subject as string) || "",
    html: (mailOptions.html as string) || "",
    text: (mailOptions.text as string) || "",
    ...(mailOptions.cc ? { cc: mailOptions.cc as string | string[] } : {}),
    ...(mailOptions.bcc ? { bcc: mailOptions.bcc as string | string[] } : {}),
    ...(mailOptions.replyTo ? { replyTo: mailOptions.replyTo as string | string[] } : {}),
    ...(mailOptions.headers ? { headers: mailOptions.headers as Record<string, string> } : {}),
    ...(mapResendAttachments(mailOptions.attachments)
      ? { attachments: mapResendAttachments(mailOptions.attachments) }
      : {}),
  });

  if (error) {
    throw error;
  }

  console.log('[EmailService] Email sent via Resend successfully', data);
}

async function sendViaSmtp(mailOptions: SendMailOptions): Promise<void> {
  console.log('[EmailService] Attempting to send via SMTP', {
    to: maskEmail(mailOptions.to),
    from: maskEmail(mailOptions.from as SendMailOptions["to"]),
    subject: mailOptions.subject,
    hasHtml: !!mailOptions.html,
    hasText: !!mailOptions.text,
  });

  const transport = ensureTransporter();
  const info = await transport.sendMail(mailOptions);
  // Do not log the SMTP server `response` (may echo server banners / details).
  console.log('[EmailService] Email sent via SMTP successfully', {
    messageId: info.messageId,
    to: maskEmail(mailOptions.to),
  });
}

async function attemptProvider(
  provider: EmailProvider,
  mailOptions: SendMailOptions,
): Promise<void> {
  if (provider === "resend") {
    if (!config.RESEND_API_KEY) {
      throw new Error("Resend provider selected but RESEND_API_KEY is missing");
    }
    await sendViaResend(mailOptions);
    return;
  }

  if (provider === "smtp") {
    if (!config.SMTP_HOST || !config.SMTP_USERNAME || !config.SMTP_PASSWORD) {
      throw new Error(
        "SMTP provider selected but SMTP_HOST/SMTP_USERNAME/SMTP_PASSWORD are missing",
      );
    }
    await sendViaSmtp(mailOptions);
    return;
  }

  throw new Error(`Unsupported email provider: ${provider}`);
}

export async function sendEmailImmediately(options: SendMailOptions): Promise<void> {
  // Test-mode guardrail: never make real email provider calls from the test
  // suite. Tests that need to assert on email dispatch should vi.mock the
  // specific sender (sendWelcomeEmail, sendPasswordResetEmail, etc.) or spy on
  // this function directly. Rationale: unconfigured/misconfigured providers in
  // CI machines can block for 10+ seconds, producing flaky, slow test runs.
  if (config.NODE_ENV === "test") {
    console.log('[EmailService] [test-mode] Suppressed email send', {
      to: maskEmail(options.to),
      subject: options.subject,
    });
    return;
  }

  const senderEmail =
    config.FROM_EMAIL ||
    config.CONTACT_FORM_RECIPIENT ||
    config.SMTP_USERNAME;
  if (!senderEmail) {
    const error = new Error(
      "FROM_EMAIL is not configured. Please set FROM_EMAIL environment variable.",
    );
    console.error("Email Configuration Error:", error.message);
    throw error;
  }

  const senderName = config.FROM_NAME || config.COMPANY_BRAND_NAME;
  const mailOptions: SendMailOptions = {
    from: options.from || `${senderName} <${senderEmail}>`,
    ...options,
  };

  const attempts: { provider: EmailProvider; error: unknown }[] = [];
  for (const provider of config.EMAIL_PROVIDER_PRIORITY) {
    try {
      await attemptProvider(provider, mailOptions);
      return;
    } catch (error) {
      attempts.push({ provider, error });
      console.error('[EmailService] Provider failed:', {
        message: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
        provider
      });
    }
  }

  const errorSummary = attempts
    .map(({ provider, error }) => `${provider}: ${error instanceof Error ? error.message : String(error)}`)
    .join(" | ");

  throw new Error(`All email providers failed. Details: ${errorSummary}`);
}

export async function deliverQueuedEmail(input: {
  toEmail: string;
  subject: string;
  payload: QueuedEmailPayload;
}): Promise<void> {
  const { payload } = input;
  await sendEmailImmediately({
    to: input.toEmail,
    subject: input.subject,
    ...(payload.from ? { from: payload.from } : {}),
    ...(payload.html !== undefined ? { html: payload.html } : {}),
    ...(payload.text !== undefined ? { text: payload.text } : {}),
    ...(payload.cc ? { cc: payload.cc } : {}),
    ...(payload.bcc ? { bcc: payload.bcc } : {}),
    ...(payload.replyTo ? { replyTo: payload.replyTo } : {}),
    ...(payload.headers ? { headers: payload.headers } : {}),
    ...(payload.attachments?.length
      ? {
          attachments: payload.attachments.map((attachment) => ({
            filename: attachment.filename,
            ...(attachment.contentBase64
              ? { content: Buffer.from(attachment.contentBase64, "base64") }
              : attachment.contentText !== undefined
                ? { content: attachment.contentText }
                : {}),
            ...(attachment.contentType
              ? { contentType: attachment.contentType }
              : {}),
            ...(attachment.cid ? { cid: attachment.cid } : {}),
            ...(attachment.path ? { path: attachment.path } : {}),
          })),
        }
      : {}),
  });
}

/**
 * Persist outbound mail before delivery. Most callers return as soon as the
 * durable row exists; authentication codes and admin test sends can request an
 * immediate first attempt without bypassing queue status/retry tracking.
 */
export async function sendEmail(options: QueuedSendMailOptions): Promise<void> {
  const { queue: queueOptions, ...mailOptions } = options;

  // Keep the historical test-mode short-circuit so existing unit tests that
  // call sendWelcomeEmail / sendEmail do not require a notification_queue table.
  if (config.NODE_ENV === "test") {
    console.log('[EmailService] [test-mode] Suppressed email send', {
      to: maskEmail(mailOptions.to),
      subject: mailOptions.subject,
    });
    return;
  }

  const recipients = normalizeRecipients(mailOptions.to);
  if (recipients.length === 0) {
    throw new Error("Email recipient is required");
  }

  const subject = String(mailOptions.subject || "").trim();
  if (!subject) {
    throw new Error("Email subject is required");
  }

  const { enqueue, processQueuedNotification } = await import(
    "./notificationQueueService.js"
  );
  const queued = await enqueue({
    organizationId: queueOptions?.organizationId ?? null,
    toEmail: recipients.join(", "),
    subject,
    template: queueOptions?.template || "custom",
    payload: serializeForQueue(mailOptions),
    maxAttempts: queueOptions?.maxAttempts,
    expiresAt: queueOptions?.expiresAt,
  });

  if (queueOptions?.immediate) {
    await processQueuedNotification(queued.id);
  }
}

export async function sendWelcomeEmail(
  to: string,
  name?: string,
): Promise<void> {
  const displayName = name || "there";
  const companyName = config.COMPANY_BRAND_NAME;
  
  const rendered = await renderTemplateForDelivery("welcome", {
    displayName,
    companyName,
  });

  await sendRenderedEmail(to, rendered, undefined, { template: "welcome" });
}

export async function sendEnhanceCredentialsEmail(input: {
  to: string;
  displayName?: string;
  firstName?: string;
  organizationName: string;
  password: string;
  panelUrl?: string;
}): Promise<void> {
  const displayName = input.displayName || input.firstName || "there";
  const companyName = config.COMPANY_BRAND_NAME;
  const panelUrl = (input.panelUrl || config.ENHANCE_API_URL || "").replace(/\/$/, "");

  await sendTemplate("hosting_credentials", input.to, {
    companyName,
    displayName,
    organizationName: input.organizationName,
    panelUrl,
    to: input.to,
    password: input.password,
  });
}

export async function resolveUserEmailAndName(
  userId: string,
): Promise<{ email: string; displayName: string } | null> {
  const result = await query("SELECT email, name FROM users WHERE id = $1 LIMIT 1", [userId]);
  if (result.rows.length === 0) {
    return null;
  }
  const user = result.rows[0];
  const email = typeof user.email === "string" ? user.email.trim() : "";
  if (!email) {
    return null;
  }
  const displayName =
    typeof user.name === "string" && user.name.trim().length > 0
      ? user.name.trim()
      : "there";
  return { email, displayName };
}

export async function sendHostingWelcomeEmail(options: {
  to: string;
  displayName?: string;
  domain: string;
  planName: string;
  primaryIp?: string | null;
  panelUrl?: string;
}): Promise<void> {
  const companyName = config.COMPANY_BRAND_NAME;
  const panelUrl = (options.panelUrl || config.ENHANCE_API_URL || "").replace(/\/$/, "");

  await sendTemplate("hosting_welcome", options.to, {
    companyName,
    displayName: options.displayName || "there",
    domain: options.domain,
    planName: options.planName,
    primaryIp: options.primaryIp || null,
    panelUrl,
  });
}

export async function sendHostingTrialStartedEmail(options: {
  to: string;
  displayName?: string;
  domain: string;
  planName: string;
  trialEndsAt: string;
  priceMonthly: number;
  currency?: string;
  primaryIp?: string | null;
  panelUrl?: string;
}): Promise<void> {
  const companyName = config.COMPANY_BRAND_NAME;
  const panelUrl = (options.panelUrl || config.ENHANCE_API_URL || "").replace(/\/$/, "");

  await sendTemplate("hosting_trial_started", options.to, {
    companyName,
    displayName: options.displayName || "there",
    domain: options.domain,
    planName: options.planName,
    trialEndsAt: options.trialEndsAt,
    priceMonthly: options.priceMonthly,
    currency: options.currency || "USD",
    primaryIp: options.primaryIp || null,
    panelUrl,
  });
}

export async function sendHostingTrialConvertedEmail(options: {
  to: string;
  displayName?: string;
  domain: string;
  planName: string;
  priceMonthly: number;
  currency?: string;
  nextBillingAt: string;
}): Promise<void> {
  const companyName = config.COMPANY_BRAND_NAME;

  await sendTemplate("hosting_trial_converted", options.to, {
    companyName,
    displayName: options.displayName || "there",
    domain: options.domain,
    planName: options.planName,
    priceMonthly: options.priceMonthly,
    currency: options.currency || "USD",
    nextBillingAt: options.nextBillingAt,
  });
}

export async function sendHostingTrialExpiredEmail(options: {
  to: string;
  displayName?: string;
  domain: string;
  planName: string;
}): Promise<void> {
  const companyName = config.COMPANY_BRAND_NAME;

  await sendTemplate("hosting_trial_expired", options.to, {
    companyName,
    displayName: options.displayName || "there",
    domain: options.domain,
    planName: options.planName,
  });
}

export async function sendHostingSuspendedEmail(options: {
  to: string;
  displayName?: string;
  domain: string;
  planName?: string;
  reason: string;
}): Promise<void> {
  const companyName = config.COMPANY_BRAND_NAME;

  await sendTemplate("hosting_suspended", options.to, {
    companyName,
    displayName: options.displayName || "there",
    domain: options.domain,
    planName: options.planName || "your plan",
    reason: options.reason,
  });
}

export async function sendHostingRecoveryEmail(options: {
  to: string;
  displayName?: string;
  domain: string;
  planName?: string;
}): Promise<void> {
  const companyName = config.COMPANY_BRAND_NAME;

  await sendTemplate("hosting_recovered", options.to, {
    companyName,
    displayName: options.displayName || "there",
    domain: options.domain,
    planName: options.planName || "your plan",
  });
}

export async function sendHostingCancelledEmail(options: {
  to: string;
  displayName?: string;
  domain: string;
  refundAmount?: number | null;
  refundCurrency?: string;
}): Promise<void> {
  const companyName = config.COMPANY_BRAND_NAME;

  await sendTemplate("hosting_cancelled", options.to, {
    companyName,
    displayName: options.displayName || "there",
    domain: options.domain,
    refundAmount: options.refundAmount ?? null,
    refundCurrency: options.refundCurrency || "USD",
  });
}

export async function sendPlatformWelcomeEmail(options: {
  to: string;
  displayName?: string;
  serverLabel: string;
  planName: string;
  hostname?: string | null;
  deployType?: string;
}): Promise<void> {
  const companyName = config.COMPANY_BRAND_NAME;
  await sendTemplate("platform_welcome", options.to, {
    companyName,
    displayName: options.displayName || "there",
    serverLabel: options.serverLabel,
    planName: options.planName,
    hostname: options.hostname || null,
    deployType: options.deployType || "docker",
    panelUrl: config.CLIENT_URL,
  });
}

export async function sendPlatformRenewalFailedEmail(options: {
  to: string;
  displayName?: string;
  serverLabel: string;
  reason: string;
}): Promise<void> {
  const companyName = config.COMPANY_BRAND_NAME;
  await sendTemplate("platform_renewal_failed", options.to, {
    companyName,
    displayName: options.displayName || "there",
    serverLabel: options.serverLabel,
    reason: options.reason,
  });
}

export async function sendPlatformCancelledEmail(options: {
  to: string;
  displayName?: string;
  serverLabel: string;
}): Promise<void> {
  const companyName = config.COMPANY_BRAND_NAME;
  await sendTemplate("platform_cancelled", options.to, {
    companyName,
    displayName: options.displayName || "there",
    serverLabel: options.serverLabel,
  });
}

export async function sendHostingRenewalEmail(options: {
  to: string;
  displayName?: string;
  domain: string;
  amount: number;
  currency: string;
  nextBillingDate: string;
  invoiceId?: string | null;
}): Promise<void> {
  const companyName = config.COMPANY_BRAND_NAME;

  await sendTemplate("hosting_renewal", options.to, {
    companyName,
    displayName: options.displayName || "there",
    domain: options.domain,
    amount: options.amount,
    currency: options.currency,
    nextBillingDate: options.nextBillingDate,
    invoiceId: options.invoiceId || null,
  });
}

export async function sendHostingSuspensionWarningEmail(options: {
  to: string;
  displayName?: string;
  domain: string;
  currentBalance: number;
  requiredAmount: number;
  currency: string;
  nextBillingDate: string;
}): Promise<void> {
  const companyName = config.COMPANY_BRAND_NAME;

  await sendTemplate("hosting_suspension_warning", options.to, {
    companyName,
    displayName: options.displayName || "there",
    domain: options.domain,
    currentBalance: options.currentBalance,
    requiredAmount: options.requiredAmount,
    currency: options.currency,
    nextBillingDate: options.nextBillingDate,
  });
}

export async function sendHostingAdminActionEmail(options: {
  to: string;
  displayName?: string;
  domain: string;
  action: "suspended" | "unsuspended" | "updated";
  reason?: string | null;
}): Promise<void> {
  const companyName = config.COMPANY_BRAND_NAME;

  await sendTemplate("hosting_admin_action", options.to, {
    companyName,
    displayName: options.displayName || "there",
    domain: options.domain,
    action: options.action,
    reason: options.reason || null,
  });
}

export async function sendPaymentReceivedEmail(options: {
  to: string;
  displayName?: string;
  amount: number;
  currency?: string;
  referenceId?: string | null;
  newBalance?: number | null;
  invoiceNumber?: string | null;
}): Promise<void> {
  const companyName = config.COMPANY_BRAND_NAME;

  await sendTemplate("payment_received", options.to, {
    companyName,
    displayName: options.displayName || "there",
    amount: options.amount.toFixed(2),
    currency: options.currency || "USD",
    referenceId: options.referenceId || null,
    newBalance: options.newBalance != null ? options.newBalance.toFixed(2) : null,
    invoiceNumber: options.invoiceNumber || null,
    billingUrl: `${config.CLIENT_URL.replace(/\/$/, "")}/billing`,
  });
}

export async function sendTemplate(
  templateName: string,
  to: string,
  data: Record<string, any>,
  queue?: Omit<EmailQueueOptions, "template">,
): Promise<void> {
  const rendered = await renderTemplateForDelivery(templateName, data);
  await sendRenderedEmail(to, rendered, undefined, {
    ...queue,
    template: templateName,
  });
}

export interface InvitationEmailData {
  organizationName: string;
  inviterName: string;
  inviterEmail: string;
  role: string;
  token: string;
  invitedEmail: string;
  expiresAt: string;
}

export async function sendInvitationEmail(
  invitationData: InvitationEmailData
): Promise<void> {
  const baseUrl = (config.CLIENT_URL || "http://localhost:5173").replace(/\/$/, "");
  const invitationLink = `${baseUrl}/organizations/invitations/${invitationData.token}`;
  const acceptLink = `${baseUrl}/organizations/invitations/${invitationData.token}`;
  const declineLink = `${baseUrl}/organizations/invitations/${invitationData.token}?action=decline`;
  const formattedExpiresAt = new Date(invitationData.expiresAt).toLocaleDateString();
  const companyName = config.COMPANY_BRAND_NAME;

  const rendered = await renderTemplateForDelivery("invitation", {
    ...invitationData,
    invitationLink,
    acceptLink,
    declineLink,
    expiresAt: formattedExpiresAt,
    companyName,
  });

  await sendRenderedEmail(invitationData.invitedEmail, rendered, undefined, {
    template: "invitation",
  });
}

export async function sendLoginNotificationEmail(
  to: string,
  name?: string,
): Promise<void> {
  const displayName = name || "there";
  const companyName = config.COMPANY_BRAND_NAME;
  
  const rendered = await renderTemplateForDelivery("login_notification", {
    displayName,
    companyName,
  });

  await sendRenderedEmail(to, rendered, undefined, {
    template: "login_notification",
  });
}

export async function sendPasswordResetEmail(
  to: string,
  token: string,
  name?: string,
): Promise<void> {
  const baseUrl = (config.CLIENT_URL || "http://localhost:5173").replace(
    /\/$/,
    "",
  );
  const resetPageUrl = `${baseUrl}/reset-password`;
  const displayName = name || "there";
  const companyName = config.COMPANY_BRAND_NAME;
  
  const rendered = await renderTemplateForDelivery("password_reset", {
    displayName,
    token,
    resetPageUrl,
    email: to,
    companyName,
  });

  await sendRenderedEmail(to, rendered, undefined, {
    template: "password_reset",
    immediate: true,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
}

export async function sendEmailVerificationEmail(
  to: string,
  token: string,
  name?: string,
): Promise<void> {
  const baseUrl = (config.CLIENT_URL || "http://localhost:5173").replace(
    /\/$/,
    "",
  );
  const verifyPageUrl = `${baseUrl}/verify-email`;
  const displayName = name || "there";
  const companyName = config.COMPANY_BRAND_NAME;

  const rendered = await renderTemplateForDelivery("email_verification", {
    displayName,
    token,
    verifyPageUrl,
    email: to,
    companyName,
  });

  await sendRenderedEmail(to, rendered, undefined, {
    template: "email_verification",
    immediate: true,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
}
export interface ContactEmailOptions {
  to: string;
  from: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
}

/**
 * @deprecated Use sendContactFormEmail for contact form submissions.
 */
export async function sendContactEmail({
  to,
  from,
  subject,
  text,
  html,
  replyTo,
}: ContactEmailOptions): Promise<void> {
  await sendEmail({
    to,
    from,
    subject,
    text,
    html,
    replyTo,
    queue: { template: "contact" },
  });
}

export interface ContactFormEmailData {
  name: string;
  email: string;
  category: string;
  subject: string;
  message: string;
  sentAt: string;
}

export async function sendContactFormEmail(
  to: string,
  data: ContactFormEmailData,
  replyTo?: string,
): Promise<void> {
  const companyName = config.COMPANY_BRAND_NAME;
  const rendered = await renderTemplateForDelivery("contact_form", {
    ...data,
    submittedAt: data.sentAt,
    companyName,
  });

  const senderEmail = config.FROM_EMAIL || config.CONTACT_FORM_RECIPIENT;
  const senderName = config.FROM_NAME || config.COMPANY_BRAND_NAME;
  const from = `${senderName} Contact Form <${senderEmail}>`;

  await sendRenderedEmail(to, rendered, { from, replyTo }, {
    template: "contact_form",
  });
}

export interface AccountNotificationEmailOptions {
  to: string;
  name?: string;
  category: "general" | "security" | "billing" | "maintenance";
  title: string;
  message: string;
  eventType: string;
  occurredAt?: string;
}

export async function sendAccountNotificationEmail({
  to,
  name,
  category,
  title,
  message,
  eventType,
  occurredAt,
}: AccountNotificationEmailOptions): Promise<void> {
  const displayName = name || "there";
  const companyName = config.COMPANY_BRAND_NAME;
  
  const rendered = await renderTemplateForDelivery("account_notification", {
    displayName,
    category,
    title,
    message,
    eventType,
    occurredAt: occurredAt || new Date().toISOString(),
    companyName,
  });

  await sendRenderedEmail(to, rendered, undefined, {
    template: "account_notification",
  });
}
