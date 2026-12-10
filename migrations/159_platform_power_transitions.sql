-- 159: Transitional power states for App Platform servers.
--
-- Power on / reboot used to leave platform_servers.status unchanged (boot kept
-- 'stopped', reboot kept the prior status) until an agent heartbeat flipped it,
-- so the portal had no transitional state to render — unlike /vps/:uuid, which
-- shows a full-screen progress card during 'rebooting'.
--
-- 'booting'   set by powerPlatformServer on boot; finalized to ready by the
--             agent hello/heartbeat, or by the power-transition poller when the
--             agent fails to reconnect.
-- 'rebooting' set by powerPlatformServer on reboot; finalized the same way.
--
-- The power-transition poller also finalizes booting rows whose Linode went
-- offline back to 'stopped' (boot request lost / powered off out-of-band).
--
-- Append-only. Do not edit 144/156/157.

ALTER TYPE platform_server_status ADD VALUE IF NOT EXISTS 'booting';
ALTER TYPE platform_server_status ADD VALUE IF NOT EXISTS 'rebooting';
