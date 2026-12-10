-- Migration 085: Email verification during signup
--
-- Adds strict 8-digit email verification to the signup flow (mirrors the
-- existing password-reset code pattern in migrations/001_initial_schema.sql).
-- New registrations are created with email_verified=false and must enter the
-- 8-digit code emailed to them before they can log in.
--
-- email_verified defaults to true so all EXISTING users are backfilled and
-- unaffected; only AuthService.register explicitly inserts false for new
-- accounts.
--
-- Idempotent: safe to re-run.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS email_verification_token VARCHAR(255);

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS email_verification_expires TIMESTAMP;

-- Partial index mirrors idx_users_reset_token (001_initial_schema.sql).
CREATE INDEX IF NOT EXISTS idx_users_email_verification_token
  ON users (email_verification_token)
  WHERE email_verification_token IS NOT NULL;

-- Seed the email_verification template (idempotent upsert, mirrors
-- migrations/020_create_email_templates.sql). Variables available to the
-- Handlebars template: {{displayName}}, {{companyName}}, {{token}} (8-digit
-- code), {{verifyPageUrl}}, {{email}}. The default email theme wrapper is
-- applied automatically by emailTemplateService.renderTemplate unless
-- use_default_theme is false.
INSERT INTO email_templates (name, subject, html_body, text_body) VALUES
(
  'email_verification',
  'Verify your {{companyName}} email',
  '<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;"><p>Hi {{displayName}},</p><p>Welcome to {{companyName}}! To finish creating your account, please verify your email address.</p><p>Enter this 8-digit verification code on the email verification page:</p><div style="background: #f5f5f5; border-radius: 8px; padding: 20px; margin: 20px 0; text-align: center;"><p style="font-size: 28px; font-weight: 700; letter-spacing: 0.2em; margin: 0; font-family: ''Courier New'', monospace;">{{token}}</p></div><p>This code will expire in <strong>one hour</strong>.</p><p>Go to <a href="{{verifyPageUrl}}" style="color: #0066cc;">{{verifyPageUrl}}</a> and enter:</p><ol style="line-height: 1.8;"><li>Your email address: <strong>{{email}}</strong></li><li>The 8-digit code above</li></ol><p style="color: #666; font-size: 14px; margin-top: 30px;">If you did not create an account, you can safely ignore this email. No account will be created until the code is verified.</p><p style="margin-top: 30px;">Thanks,<br/><strong>The {{companyName}} Team</strong></p></div>',
  'Hi {{displayName}},\n\nWelcome to {{companyName}}! To finish creating your account, please verify your email address.\n\nYour 8-digit verification code (valid for 1 hour):\n\n{{token}}\n\nTo verify your email:\n1. Go to {{verifyPageUrl}}\n2. Enter your email address: {{email}}\n3. Enter the 8-digit code above\n\nIf you did not create an account, you can safely ignore this email. No account will be created until the code is verified.\n\nThanks,\nThe {{companyName}} Team'
)
ON CONFLICT (name) DO UPDATE SET
  subject = EXCLUDED.subject,
  html_body = EXCLUDED.html_body,
  text_body = EXCLUDED.text_body,
  updated_at = CURRENT_TIMESTAMP;
