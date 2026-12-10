-- 153: mark the two migration-145-seeded catalog templates (nginx, whoami) as
-- built-ins so their admin Store "Source" badge is accurate and the
-- "Reset built-ins to defaults" path can manage them. Safe against admin
-- rows: UNIQUE(slug, version) means no admin-authored row can exist at these
-- keys (custom clones always get MAX(version)+1 or a fresh version).
UPDATE platform_templates
SET is_builtin = true,
    builtin_version = version,
    updated_at = now()
WHERE (slug, version) IN (('nginx', 1), ('whoami', 1))
  AND is_builtin = false;
