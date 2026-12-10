-- Migration 150: App Platform extra published ports + dedicated firewall id.
-- extra_ports is the operator-declared loopback publish list (service +
-- container port, optional host port / protocol). web_service/web_port stay
-- as the Caddy primary. firewall_id is the Linode Cloud Firewall created at
-- provision so customers can edit rules without guessing account-wide ids.

ALTER TABLE platform_templates
  ADD COLUMN IF NOT EXISTS extra_ports jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE platform_apps
  ADD COLUMN IF NOT EXISTS extra_ports jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE platform_servers
  ADD COLUMN IF NOT EXISTS firewall_id integer;

-- Store-first create: chosen compose template or server stack, installed after agent hello.
ALTER TABLE platform_servers
  ADD COLUMN IF NOT EXISTS pending_install jsonb;

UPDATE platform_templates
SET extra_ports = jsonb_build_array(
  jsonb_build_object(
    'service', web_service,
    'target', web_port,
    'protocol', 'tcp'
  )
)
WHERE extra_ports = '[]'::jsonb
  AND web_service IS NOT NULL
  AND web_port IS NOT NULL;

UPDATE platform_apps
SET extra_ports = jsonb_build_array(
  jsonb_build_object(
    'service', web_service,
    'target', web_port,
    'protocol', 'tcp'
  )
)
WHERE extra_ports = '[]'::jsonb
  AND web_service IS NOT NULL
  AND web_port IS NOT NULL;
