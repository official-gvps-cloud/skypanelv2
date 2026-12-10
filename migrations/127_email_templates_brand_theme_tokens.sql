-- Replace hardcoded blues/greys in stock email templates with brand theme tokens.
-- Guarded by LIKE checks so admin-customized bodies that no longer contain the
-- original hex colors are left untouched.

-- invitation: primary CTA + accent rail used #3b82f6
UPDATE email_templates
SET
  html_body = '<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;"><h2 style="color: {{emailTheme.foreground}}; margin-top: 0;">You''ve been invited to join {{organizationName}}</h2><p>Hi there,</p><p><strong>{{inviterName}}</strong> ({{inviterEmail}}) has invited you to join <strong>{{organizationName}}</strong> as a <strong>{{role}}</strong>.</p>{{#if organizationName}}<div style="background-color: {{emailTheme.muted}}; border-left: 4px solid {{emailTheme.primary}}; padding: 15px; margin: 20px 0;"><p style="margin: 0; color: {{emailTheme.cardForeground}};"><strong>Organization:</strong> {{organizationName}}<br><strong>Role:</strong> {{role}}<br><strong>Invited by:</strong> {{inviterName}}</p></div>{{/if}}<p>You have two options:</p><table role="presentation" style="width: 100%; border-collapse: separate; border-spacing: 0 10px; margin: 20px 0;"><tr><td style="text-align: center;"><a href="{{acceptLink}}" style="display: inline-block; background-color: {{emailTheme.primary}}; color: {{emailTheme.primaryForeground}}; padding: 12px 24px; text-decoration: none; border-radius: 0; font-weight: 600;">View Invitation &amp; Accept</a></td></tr><tr><td style="text-align: center;"><a href="{{declineLink}}" style="display: inline-block; background-color: {{emailTheme.card}}; color: {{emailTheme.mutedForeground}}; padding: 12px 24px; text-decoration: none; border: 1px solid {{emailTheme.border}}; border-radius: 0; font-weight: 600;">Decline Invitation</a></td></tr></table><p style="color: {{emailTheme.mutedForeground}}; font-size: 14px;">This invitation will expire on <strong>{{expiresAt}}</strong> (7 days from now).</p><p style="color: {{emailTheme.mutedForeground}}; font-size: 14px;">If the buttons above don''t work, you can copy and paste these links into your browser:</p><p style="color: {{emailTheme.mutedForeground}}; font-size: 12px; word-break: break-all;">View Invitation: {{invitationLink}}<br>Decline Directly: {{declineLink}}</p><p style="color: {{emailTheme.mutedForeground}}; font-size: 14px;">If you didn''t expect this invitation, you can safely ignore this email.</p><p style="margin-top: 30px;">Thanks,<br/><strong>The {{companyName}} Team</strong></p></div>',
  updated_at = CURRENT_TIMESTAMP
WHERE name = 'invitation'
  AND html_body LIKE '%#3b82f6%';

-- password_reset: link used #0066cc
UPDATE email_templates
SET
  html_body = '<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;"><p>Hi {{displayName}},</p><p>We received a request to reset your {{companyName}} password.</p><p>Enter this 8-digit reset code on the password reset page:</p><div style="background: {{emailTheme.muted}}; border: 1px solid {{emailTheme.border}}; border-radius: 0; padding: 20px; margin: 20px 0; text-align: center;"><p style="font-size: 28px; font-weight: 700; letter-spacing: 0.2em; margin: 0; font-family: ''Courier New'', monospace; color: {{emailTheme.cardForeground}};">{{token}}</p></div><p>This code will expire in <strong>one hour</strong>.</p><p>Go to <a href="{{resetPageUrl}}" style="color: {{emailTheme.primary}};">{{resetPageUrl}}</a> and enter:</p><ol style="line-height: 1.8;"><li>Your email address: <strong>{{email}}</strong></li><li>The 8-digit code above</li><li>Your new password</li></ol><p style="color: {{emailTheme.mutedForeground}}; font-size: 14px; margin-top: 30px;">If you did not request this password reset, you can safely ignore this email. Your password will not be changed.</p><p style="margin-top: 30px;">Thanks,<br/><strong>The {{companyName}} Team</strong></p></div>',
  updated_at = CURRENT_TIMESTAMP
WHERE name = 'password_reset'
  AND html_body LIKE '%#0066cc%';

-- email_verification: link used #0066cc
UPDATE email_templates
SET
  html_body = '<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;"><p>Hi {{displayName}},</p><p>Welcome to {{companyName}}! To finish creating your account, please verify your email address.</p><p>Enter this 8-digit verification code on the email verification page:</p><div style="background: {{emailTheme.muted}}; border: 1px solid {{emailTheme.border}}; border-radius: 0; padding: 20px; margin: 20px 0; text-align: center;"><p style="font-size: 28px; font-weight: 700; letter-spacing: 0.2em; margin: 0; font-family: ''Courier New'', monospace; color: {{emailTheme.cardForeground}};">{{token}}</p></div><p>This code will expire in <strong>one hour</strong>.</p><p>Go to <a href="{{verifyPageUrl}}" style="color: {{emailTheme.primary}};">{{verifyPageUrl}}</a> and enter:</p><ol style="line-height: 1.8;"><li>Your email address: <strong>{{email}}</strong></li><li>The 8-digit code above</li></ol><p style="color: {{emailTheme.mutedForeground}}; font-size: 14px; margin-top: 30px;">If you did not create an account, you can safely ignore this email. No account will be created until the code is verified.</p><p style="margin-top: 30px;">Thanks,<br/><strong>The {{companyName}} Team</strong></p></div>',
  updated_at = CURRENT_TIMESTAMP
WHERE name = 'email_verification'
  AND html_body LIKE '%#0066cc%';
