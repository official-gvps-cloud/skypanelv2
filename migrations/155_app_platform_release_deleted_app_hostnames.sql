-- 155: release hostnames held by soft-deleted App Platform apps.
-- Deleting an app only flipped platform_apps.status = 'deleted' and left
-- platform_app_domains rows in place. UNIQUE (hostname) then blocked
-- reinstalling the same slug ("Hostname already in use").
-- Slug uniqueness is already live-only (146: platform_apps_server_slug_live_uidx).
-- Idempotent: the DELETE is a no-op once those ghost rows are gone.

DELETE FROM platform_app_domains
WHERE app_id IN (SELECT id FROM platform_apps WHERE status = 'deleted');
