-- Migration 192: Linode credential is admin-managed, not env-managed
--
-- The Linode API token now lives exclusively in service_providers
-- (encrypted, managed at /admin/compute/providers). Strip the stale
-- LINODE_API_TOKEN entry from the platform_integrations.env_required
-- metadata so the feature-toggle UI stops demanding an env var that no
-- longer exists. App Platform keeps its RDNS_BASE_DOMAIN requirement.

UPDATE platform_integrations
SET env_required = ARRAY_REMOVE(env_required, 'LINODE_API_TOKEN'),
    updated_at = NOW()
WHERE env_required @> ARRAY['LINODE_API_TOKEN']::text[];
