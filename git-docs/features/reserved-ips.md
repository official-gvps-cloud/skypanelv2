# Reserved public IPv4 addresses

Customers can reserve static public IPv4 addresses in admin-enabled regions, then select one as the **primary public IPv4** when creating a new VPS in that same region.

This matches upstream behavior (one public IPv4 per instance by default): reserved IPs are **not** attached onto existing VPS instances after create.

## Customer flow

1. **Reserve** an IP on `/reserved-ips` (region must be enabled under `/admin/compute/regions`).
2. **Create a VPS** in the same region and choose that reserved address under **Public IPv4** on the finalize step (or keep Automatic for an ephemeral address).
3. **Delete the VPS** — the reservation stays (billing continues); the IP becomes available again for a later create.
4. **Release** the IP from `/reserved-ips` when unused to stop billing (cannot release while linked to a VPS).

## Billing

- Global Catalog pricing: `base_price_monthly + markup_price_monthly`, hourly = monthly / 730.
- Charged while `status = active` (held), whether or not a VPS currently uses the address.
- Wallet debit on reserve (first hour) and hourly thereafter (same pattern as volumes).

## APIs

| Method | Path | Purpose |
|--------|------|---------|
| `GET` | `/api/reserved-ips` | List org IPs + rates |
| `GET` | `/api/reserved-ips/regions` | Enabled regions for reserve |
| `POST` | `/api/reserved-ips` | `{ region }` reserve |
| `DELETE` | `/api/reserved-ips/:id` | Release (must not be in use by a VPS) |
| `POST` | `/api/vps` | Optional `reservedIpId` — create with that address as primary public IPv4 |

There are **no** customer assign/unassign endpoints. Linking happens only at VPS create (`claimReservedIpForCreate` + Linode `POST /linode/instances` with top-level `ipv4: ["<reserved>"]`). On VPS delete, `clearAssignmentsForVps` clears `vps_instance_id` and logs `ip.unbound` (reservation kept). Create link logs `ip.bound`.

## Schema

- Introduced in migrations `138`–`140` (pricing, inventory, billing, notify, live unique index).
- Migration `141` drops and recreates those tables for the create-time model (safe when inventory is empty): partial unique on live `(provider, address)`, comments for create-time `vps_instance_id`, activity notify uses `ip.bound` / `ip.unbound` instead of assign/unassign.

## Admin

- Catalog → **Reserved IP Pricing** (`/admin/catalog/reserved-ip-pricing`): sync base from provider types, edit markup, enable/disable sales.

## Provider notes

- Create with a reserved IP uses the official Linode create field `ipv4: ["x.x.x.x"]` (must be an unassigned reserved address in the same region). Automatic creates omit `ipv4` so Linode assigns an ephemeral address.
- After create, SkyPanel asserts the returned instance `ipv4` list includes the reserved address; on mismatch the Linode is deleted and the API returns `502 RESERVED_IP_NOT_APPLIED` (no local VPS row / link).
- Private IPv4 remains available alongside a reserved public IPv4 (legacy config create path).
