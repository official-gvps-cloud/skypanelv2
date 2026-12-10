-- Migration 112: Tidy whitespace left behind by migration 111
--
-- Migration 111 (Fix 1b) removed the redundant `<li>Click <strong>Firewalls</strong></li>`
-- step from the `firewalls` article by replacing it with an empty string, which
-- left the line's trailing CRLF in place. The result is a blank line inside the
-- "Attaching a Firewall" <ol>. Browsers ignore inter-item whitespace so nothing
-- renders differently, but the stored HTML should not carry the artifact.
--
-- Forward-only and idempotent: 111 is already applied and must not be edited.
-- Guarded so it is a no-op once the collapse has happened, and on environments
-- that never received 111.

UPDATE documentation_articles
SET content = REPLACE(
      content,
      '<li>Open the <strong>Firewalls</strong> tab</li>'
        || chr(13) || chr(10) || chr(13) || chr(10) ||
      '<li>Select a firewall configuration to attach</li>',
      '<li>Open the <strong>Firewalls</strong> tab</li>'
        || chr(13) || chr(10) ||
      '<li>Select a firewall configuration to attach</li>'
    ),
    updated_at = NOW()
WHERE slug = 'firewalls'
  AND content LIKE '%<li>Open the <strong>Firewalls</strong> tab</li>' || chr(13) || chr(10) || chr(13) || chr(10) || '<li>Select a firewall configuration to attach</li>%';
