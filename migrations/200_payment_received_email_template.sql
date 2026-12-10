-- Migration 200: payment_received email template
--
-- Proper receipt email for wallet top-ups (PayRam card/crypto checkout).
-- Sent by payramService.applyPaymentStatus when a credit lands; replaces the
-- generic account_notification alert (billing.payment.completed was removed
-- from the activity email-eligible set for this reason). Sender:
-- emailService.sendPaymentReceivedEmail. Branding (logo header, themed
-- wrapper, footer) is injected automatically by the template renderer.

INSERT INTO email_templates (name, subject, html_body, text_body) VALUES
(
  'payment_received',
  'Payment received - {{companyName}}',
  '<p>Hi {{displayName}},</p><p>We received your payment of <strong>{{amount}} {{currency}}</strong> and credited it to your wallet.</p>{{#if newBalance}}<p><strong>New balance:</strong> {{newBalance}} {{currency}}</p>{{/if}}{{#if invoiceNumber}}<p><strong>Receipt:</strong> {{invoiceNumber}}</p>{{/if}}{{#if referenceId}}<p><strong>Payment reference:</strong> {{referenceId}}</p>{{/if}}<p>You can review the transaction and its receipt on the <a href="{{billingUrl}}">Billing page</a>.</p><p>Thanks,<br/>The {{companyName}} Team</p>',
  'Hi {{displayName}},

We received your payment of {{amount}} {{currency}} and credited it to your wallet.
{{#if newBalance}}
New balance: {{newBalance}} {{currency}}
{{/if}}
{{#if invoiceNumber}}
Receipt: {{invoiceNumber}}
{{/if}}
{{#if referenceId}}
Payment reference: {{referenceId}}
{{/if}}
You can review the transaction and its receipt on the Billing page: {{billingUrl}}

Thanks,
The {{companyName}} Team'
)
ON CONFLICT (name) DO NOTHING;
