-- Hosting plan trials: per-plan trial length and per-subscription trial window.

ALTER TABLE hosting_plans
  ADD COLUMN IF NOT EXISTS trial_days integer NOT NULL DEFAULT 0;

ALTER TABLE hosting_plans
  DROP CONSTRAINT IF EXISTS hosting_plans_trial_days_check;

ALTER TABLE hosting_plans
  ADD CONSTRAINT hosting_plans_trial_days_check CHECK (trial_days >= 0);

ALTER TABLE hosting_subscriptions
  ADD COLUMN IF NOT EXISTS trial_ends_at timestamptz;

ALTER TABLE hosting_subscriptions
  ADD COLUMN IF NOT EXISTS trial_converted_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_hosting_subscriptions_trial_expiry
  ON hosting_subscriptions (trial_ends_at)
  WHERE trial_ends_at IS NOT NULL AND trial_converted_at IS NULL AND status = 'active';

INSERT INTO email_templates (name, subject, html_body, text_body) VALUES
(
  'hosting_trial_started',
  'Your {{companyName}} hosting trial for {{domain}} has started',
  '<p>Hi {{displayName}},</p><p>Your <strong>{{planName}}</strong> hosting trial for <strong>{{domain}}</strong> is now active. This trial is free until <strong>{{trialEndsAt}}</strong>.</p><p>After the trial you can pay <strong>{{priceMonthly}} {{currency}}</strong>/month to keep the site, or cancel anytime during the trial. If you do neither, the site is removed when the trial ends.</p>{{#if primaryIp}}<p><strong>Primary IP:</strong> {{primaryIp}}</p>{{/if}}{{#if panelUrl}}<p>Manage hosting in the panel: <a href="{{panelUrl}}">{{panelUrl}}</a></p>{{/if}}<p>Thanks,<br/>The {{companyName}} Team</p>',
  'Hi {{displayName}},

Your {{planName}} hosting trial for {{domain}} is now active. This trial is free until {{trialEndsAt}}.

After the trial you can pay {{priceMonthly}} {{currency}}/month to keep the site, or cancel anytime during the trial. If you do neither, the site is removed when the trial ends.
{{#if primaryIp}}
Primary IP: {{primaryIp}}
{{/if}}
{{#if panelUrl}}
Manage hosting in the panel: {{panelUrl}}
{{/if}}

Thanks,
The {{companyName}} Team'
),
(
  'hosting_trial_converted',
  'Your {{companyName}} hosting trial for {{domain}} is now a paid plan',
  '<p>Hi {{displayName}},</p><p>Your <strong>{{planName}}</strong> hosting trial for <strong>{{domain}}</strong> is now a paid subscription. We charged <strong>{{priceMonthly}} {{currency}}</strong> to your hosting wallet.</p><p><strong>Next billing date:</strong> {{nextBillingAt}}</p><p>Thanks,<br/>The {{companyName}} Team</p>',
  'Hi {{displayName}},

Your {{planName}} hosting trial for {{domain}} is now a paid subscription. We charged {{priceMonthly}} {{currency}} to your hosting wallet.

Next billing date: {{nextBillingAt}}

Thanks,
The {{companyName}} Team'
),
(
  'hosting_trial_expired',
  'Your {{companyName}} hosting trial for {{domain}} has ended',
  '<p>Hi {{displayName}},</p><p>Your <strong>{{planName}}</strong> hosting trial for <strong>{{domain}}</strong> ended without conversion, so the site has been removed and the subscription cancelled.</p><p>You can start a new paid plan anytime from the hosting store.</p><p>Thanks,<br/>The {{companyName}} Team</p>',
  'Hi {{displayName}},

Your {{planName}} hosting trial for {{domain}} ended without conversion, so the site has been removed and the subscription cancelled.

You can start a new paid plan anytime from the hosting store.

Thanks,
The {{companyName}} Team'
)
ON CONFLICT (name) DO NOTHING;
