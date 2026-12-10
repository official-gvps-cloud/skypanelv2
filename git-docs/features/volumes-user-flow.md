# Block Storage Volumes User Flow

How VPS Block Storage volumes are created, attached, billed, and managed in SkyPanelV2.

> **Status: Shipped.** Both admin pricing configuration and the customer-facing
> volume lifecycle (create / attach / detach / resize / delete) are implemented
> and mounted. Earlier drafts of this document described the customer routes as
> "planned / not mounted" and an `api/routes/volumes.ts` mount point — both are
> obsolete. The real customer routes live under `/api/vps/...` (see below).

## Overview

Block Storage Volumes are additional persistent storage volumes that can be
attached to VPS instances **or App Platform servers** and moved between
same-region targets. They are billed hourly from the org **VPS `wallets`**
row, from creation until deletion, regardless of VM power or attach state —
the same way Linode bills the underlying platform volumes. App Platform
monthly plan charges never pay for volumes (both draw from the main wallet).

Volumes are **provider-neutral**: pricing, validation, and the per-provider cap
are all keyed off a single global `volume_pricing` config row rather than a
provider-specific table, so the feature works for any VPS provider adapter.

## Volume Lifecycle

### 1. Pricing configuration (Admin)

Admins configure volumes at **Billing → Volume Pricing**:

- **Base price / Markup (per GB / month):** the customer rate is `base + markup`.
- **Size range:** min/max size in GB.
- **Max volumes per provider:** cap on concurrent non-deleted volumes per org.
- **Active toggle:** when disabled, volume creation is blocked and the hourly
  billing cron skips entirely.
- **Notes:** free-form admin annotation.

Pricing is read live from the singleton `volume_pricing` row on every request
and at every billing cycle, so admin edits propagate immediately to customer
previews and to subsequent billing runs. When the base/markup changes, the
denormalized `volumes.hourly_price` is recomputed for all non-deleted rows so
downstream readers (admin overview, customer preview) stay fresh.

### 2. Volume creation (Customer)

Users with `vps_manage` (VPS) or `platform_manage` (App Platform) create
volumes from the instance Volumes tab or `/volumes`:

1. Select size (within configured min/max) and optional encryption.
2. Region is inherited from the target VPS (volumes are region-scoped).
3. Wallet balance is checked up front — the first hour is charged at creation
   time, matching VPS billing behavior. Insufficient balance returns
   `400 INSUFFICIENT_BALANCE`.
4. The volume is created on the provider and attached to the VPS in one step
   (`createAttachedVolume`), and a `volumes` row is inserted.
5. `VolumeBillingService.chargeVolumeCreation()` debits the wallet, writes a
   `payment_transactions` + `volume_billing` ledger row, and advances the
   billing cursor to `NOW()`.
6. Activity event `volume.created` is logged (pinned to the VPS).

### 3. Volume attachment

A detached (portable) volume can be attached to a VPS or App Platform server
in the same region. The `/volumes` picker labels App Platform targets as
`{label} · App Platform` and never as a VPS. Attach/create against an App
Platform host uses `/api/platform/servers/:id/volumes*` so the hidden
`platform_included` instance stays off `/api/vps`. `/volumes` and `/firewalls`
share `LinodeProductRoute` and the Cloud sidebar (Firewalls + Volumes when
either product is on).

1. Region must match — `attachVolume()` pre-validates and returns a clean `400`
   on mismatch (Linode Block Storage can only attach within the same region).
2. Provider attach is called; `volumes.vps_id` is set.
3. Activity event `volume.attached` is logged.

### 4. Volume detachment

Detaching makes a volume portable — still billed, not attached to any instance:

1. `detachVolume()` polls the provider until the detach fully transitions.
2. `volumes.vps_id` is cleared; the volume remains `active` and billable.
3. Activity event `volume.detached` is logged.

### 5. Volume resize (grow-only)

Volumes can only grow (never shrink), enforced by `resizeVolumeGrow()`:

- New size must be ≤ configured `max_size_gb`.
- The provider resize is called and `volumes.size_gb` + denormalized
  `hourly_price` are updated.
- Activity event `volume.resized` is logged.

### 6. Volume deletion

`deleteVolumeFinalize()` runs the full teardown in order:

1. Detach if currently attached.
2. Provider-delete the volume.
3. Settle the final partial billing period (`finalizeVolume`).
4. Mark the `volumes` row `deleted` (soft delete; excluded from all listings).
5. Activity event `volume.deleted` is logged.

## Billing

Volumes are billed hourly based on the customer rate × size, using the same
`/730` (hours in a 30-day month) convention as `vps_plans`:

```
per_gb_month   = volume_pricing.base_price_per_gb_month + markup_price_per_gb_month
per_gb_hour    = per_gb_month / 730
hourly_charge  = per_gb_hour × volumes.size_gb
```

Billing is handled by `VolumeBillingService` (`api/services/volumeBillingService.ts`):

- **Creation charge** — the first hour is charged at creation time.
- **Hourly cron** — `runHourlyBilling()` bills every `active` volume whose
  billing cursor is ≥ 1 hour stale. Only fully-elapsed hours are ever charged;
  the run is idempotent (safe to run multiple times per hour). Wallet debit +
  ledger insert + cursor advance all run inside a single transaction with a
  `FOR UPDATE` wallet lock, so concurrent billing for the same org serializes.
- **Finalization** — on delete, `finalizeVolume()` settles any remaining
  elapsed full hours and advances the cursor so the deleted volume is never
  re-billed.
- **Insufficient funds** — when the wallet can't cover a cycle, a `failed`
  ledger row is written and the cursor is intentionally **not** advanced, so
  the same hours are retried next cycle (no revenue silently lost).

Ledger rows live in the `volume_billing` table and are linked to
`payment_transactions`.

## Permissions

- VPS volume operations reuse `vps_manage` / `vps_view`. App Platform volume
  operations use `platform_manage` / `platform_view` so a platform-only org
  member does not need the VPS permission. There is no separate
  `volume_manage` permission.

## Database Schema

### `volume_pricing` (singleton, `WHERE id = TRUE`)
Global provider-neutral pricing + limits config. Seeded by migration 078.

- `base_price_per_gb_month`, `markup_price_per_gb_month`
- `min_size_gb`, `max_size_gb`
- `max_volumes_per_provider` (canonical) + `max_volumes_per_linode` (legacy,
  mirrored during the migration 079 transition window)
- `is_active`, `notes`, timestamps

### `volumes`
Per-organization volume instances.

- `organization_id`, `vps_id` (NULL if detached), `provider_volume_id`
- `label`, `region`, `size_gb`, `storage_type`, `status`
- `encryption_enabled`, `filesystem_path`
- `hourly_price` (denormalized, recomputed on price change)
- `last_billed_at` (billing cursor), timestamps

### `volume_billing`
Per-volume hourly billing ledger rows, linked to `payment_transactions`.

- `volume_id`, `organization_id`, `size_gb`, `price_per_gb_hour`
- `hours_billed`, `total_amount`, `billing_period_start/end`
- `status` (`billed` | `failed`), `payment_transaction_id`, `metadata`

## Provider API Endpoints Used (Linode)

| Action | Method | Endpoint |
|--------|--------|----------|
| List volumes | GET | `/v4/volumes` |
| Create volume | POST | `/v4/volumes` |
| Get volume | GET | `/v4/volumes/{volumeId}` |
| Update volume | PUT | `/v4/volumes/{volumeId}` |
| Delete volume | DELETE | `/v4/volumes/{volumeId}` |
| Attach volume | POST | `/v4/volumes/{volumeId}/attach` |
| Detach volume | POST | `/v4/volumes/{volumeId}/detach` |
| Resize volume | POST | `/v4/volumes/{volumeId}/resize` |
| Clone volume | POST | `/v4/volumes/{volumeId}/clone` |
| List volume types | GET | `/v4/volumes/types` |

## Route Structure

### Customer routes — mounted under `/api/vps` (`api/routes/vps/volumes.ts`)
and `/api/platform` (`api/routes/platform/volumes.ts`)

All org-scoped (`authenticateToken` + `requireOrganization` on the parent
router; per-row org membership enforced via `resolveVpsContext`).

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/vps/volumes` | Cross-VPS list of all org volumes (powers `/dashboard/volumes`); reconciles orphan rows first |
| DELETE | `/api/vps/volumes/:volId` | Cross-VPS delete (attached OR detached) |
| POST | `/api/vps/volumes/:volId/resize` | Cross-VPS grow-only resize (attached OR detached) |
| GET | `/api/vps/:id/volumes` | List volumes attached to a VPS |
| POST | `/api/vps/:id/volumes` | Create + attach a volume to a VPS |
| POST | `/api/vps/:id/volumes/:volId/resize` | Grow-only resize on a VPS |
| DELETE | `/api/vps/:id/volumes/:volId` | Detach + provider-delete + finalize |
| POST | `/api/vps/:id/volumes/:volId/detach` | Detach without deleting (portable) |
| POST | `/api/vps/:id/volumes/attach` | Attach a detached volume (`{ volume_id }`) |
| GET | `/api/platform/volumes` | Same org volume list for platform-only orgs; decorated with `platform_server_id` / `target_kind` |
| GET | `/api/platform/servers/:id/volumes` | Volumes attached to this App Platform server's hidden `vps_instance_id` |
| POST | `/api/platform/servers/:id/volumes` | Create + attach; first-hour debit of the VPS wallet |
| POST | `/api/platform/servers/:id/volumes/attach` | Attach a detached same-region volume (`{ volume_id }`) |
| POST | `/api/platform/servers/:id/volumes/:volId/detach` | Detach without deleting (portable, still billed) |
| POST | `/api/platform/servers/:id/volumes/:volId/resize` | Grow-only resize |
| DELETE | `/api/platform/servers/:id/volumes/:volId` | Detach + provider-delete + finalize |

> The cross-VPS routes (`/api/vps/volumes`, `/api/vps/volumes/:volId`, …) are
> registered **before** the per-VPS `GET /:id/volumes` so the literal segment
> matches first at the same depth, and use a different segment depth from
> `DELETE /:id/volumes/:volId` so there is no Express route conflict.

### Admin routes — mounted under `/api/admin/volume-billing` (`api/routes/admin/volumePricing.ts`)

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/admin/volume-billing/volume-types` | (Legacy) list volume types |
| POST/PUT/DELETE | `/api/admin/volume-billing/volume-types/...` | (Legacy) volume type CRUD |
| GET | `/api/admin/volume-billing/volumes` | List all volumes (all orgs) |
| GET | `/api/admin/volume-billing/volumes/overview` | Volume billing overview |
| GET | `/api/admin/volume-billing/volumes/:id/billing` | Volume billing history |
| GET/PATCH | `/api/admin/volume-billing/config` | Read / update the singleton pricing config |

## Frontend

- `src/pages/Volumes.tsx` — the `/volumes` page (VPS + App Platform picker).
- `src/pages/vps-detail/VolumesTab.tsx` — the per-VPS volumes tab.
- `src/pages/app-platform/AppServerVolumesTab.tsx` — the per-App-Platform-server volumes tab.
- `src/components/admin/billing/VolumePricing.tsx` — the admin pricing UI.

## Activity Events

`volume.created`, `volume.attached`, `volume.detached`, `volume.resized`,
`volume.deleted` (all `entityType: "volumes"`).

## Linode Coverage

See [Linode Coverage Matrix](linode-coverage-matrix.md) for the Linode API coverage matrix.
See [Linode Feature Roadmap](linode-feature-roadmap.md) for the feature roadmap (volumes are now Implemented).
