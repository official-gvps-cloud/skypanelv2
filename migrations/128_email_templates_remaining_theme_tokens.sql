-- Replace remaining legacy hardcoded email colors with active theme tokens.
-- Guarded to avoid changing templates explicitly opting out of the default theme.

UPDATE email_templates
SET html_body = replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(html_body, '#f5f5f5', '{{emailTheme.muted}}'), '#f9fafb', '{{emailTheme.background}}'), '#ffffff', '{{emailTheme.card}}'), '#fff', '{{emailTheme.card}}'), '#0066cc', '{{emailTheme.primary}}'), '#007bff', '{{emailTheme.primary}}'), '#3b82f6', '{{emailTheme.primary}}'), '#1f2937', '{{emailTheme.cardForeground}}'), '#374151', '{{emailTheme.cardForeground}}'), '#666', '{{emailTheme.mutedForeground}}'), '#6b7280', '{{emailTheme.mutedForeground}}'), '#4b5563', '{{emailTheme.mutedForeground}}'), '#d1d5db', '{{emailTheme.border}}'), '#e0e0e0', '{{emailTheme.border}}'),
    updated_at = CURRENT_TIMESTAMP
WHERE name IN ('invitation', 'password_reset', 'email_verification', 'account_notification', 'low_balance')
  AND use_default_theme IS DISTINCT FROM false
  AND (html_body LIKE '%#f5f5f5%' OR html_body LIKE '%#f9fafb%' OR html_body LIKE '%#ffffff%' OR html_body LIKE '%#fff%' OR html_body LIKE '%#0066cc%' OR html_body LIKE '%#007bff%' OR html_body LIKE '%#3b82f6%' OR html_body LIKE '%#1f2937%' OR html_body LIKE '%#374151%' OR html_body LIKE '%#666%' OR html_body LIKE '%#6b7280%' OR html_body LIKE '%#4b5563%' OR html_body LIKE '%#d1d5db%' OR html_body LIKE '%#e0e0e0%');
