-- 160: Bind a reserved IP to an App Platform server at create time.
--
-- App Platform provisions through the same Linode instance API as /vps, so a
-- customer-held reserved IPv4 can be passed as the create-time `ipv4` just like
-- the VPS path does. Until now `reserved_ips` could only point at a VPS.
--
-- A platform server does have a shadow `vps_instances` row, but it is marked
-- configuration->>'billingMode' = 'platform_included' and is filtered out of the
-- customer VPS list — reusing vps_instance_id would render a /vps/:id link on
-- /reserved-ips that 404s. Hence a first-class link column.
--
-- Mirrors reserved_ips.vps_instance_id from 141: ON DELETE SET NULL, cleared on
-- destroy so the reservation (and its hourly billing) survives the server.
--
-- Additive only. Do not edit 140/141/142.

ALTER TABLE reserved_ips
    ADD COLUMN IF NOT EXISTS platform_server_id UUID
        REFERENCES platform_servers(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_reserved_ips_platform_server_id
    ON reserved_ips(platform_server_id);

COMMENT ON COLUMN reserved_ips.platform_server_id IS
    'App Platform server that selected this IP as primary public IPv4 at create; NULL = not bound to a platform server; cleared on destroy (reservation retained).';
