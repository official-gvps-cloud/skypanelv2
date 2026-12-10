# Egress Billing System

> **Back to**: [Docs index](README.md)

---

## Overview

The SkyPanelV2 egress billing system implements a **pre-paid credit model with hourly enforcement** to prevent abuse and ensure the reseller never incurs unpayable debt for consumed network transfer.

**IMPORTANT: Egress credits are organization-scoped, not user-scoped. All members of an organization share the same credit pool.**

### Problem Statement

Previous monthly-only billing had a critical vulnerability:
- Users could create VPS instances, consume excess transfer (e.g., 500GB+ overage), and delete the VPS before the monthly billing cycle (1st of month)
- When billing ran, if the user's wallet was empty, billing failed
- The reseller remained liable to Linode for the consumed transfer
- No real-time enforcement prevented accumulation of unpayable debt

### Solution

**Hourly polling with pre-paid credits**:
- Poll Linode transfer API every 60 minutes
- Calculate delta from previous reading
- Deduct credits **immediately** when transfer is consumed
- Auto-shutdown VPS when organization's credit balance is insufficient
- Pre-payment model prevents debt accumulation

**Monthly pool overage vs hourly credits (no double charge):**
- Hourly prepaid credits are the **live enforcement** path.
- The optional monthly Linode pool finalization (`EgressBillingService.executeLiveBilling`) voids preview cycles for any org that already had `credits_deducted_gb > 0` in that billing month (`void_reason: covered_by_hourly_egress_credits`).
- `persistProjection` never deletes `billed` / `failed` / `void` cycles for a month — only replaces `preview` / `pending` — so re-running live usage after billing cannot recreate chargeable preview rows for already-billed org+pool keys.
- Re-insert uses `INSERT … ON CONFLICT (billing_month, pool_id, organization_id) DO NOTHING` so a lingering void/terminal unique key cannot crash projection with `23505`.
- Failed monthly charges stick until an admin resets them: `POST /api/admin/egress/retry-failed` (`failed` → `preview`), then re-run `POST /api/admin/egress/execute`.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              HOURLY BILLING LOOP                             │
│                    (runs every 60 minutes in server.ts)                       │
└─────────────────────────────────────────────────────────────────────────────┘
                                      │
                                      ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                  EgressHourlyBillingService.runHourlyBilling()              │
│  ┌────────────────────────────────────────────────────────────────────────┐ │
│  │ 1. Get all active VPS instances (status IN ('running', 'provisioning',  │ │
│  │    'rebooting', 'migrating'))                                          │ │
│  │ 2. For each VPS:                                                       │ │
│  │    a. Fetch current transfer from Linode API                           │ │
│  │    b. Get last hourly reading from database                            │ │
│  │    c. Calculate delta = current - last                                 │ │
│  │    d. If delta > included quota, deduct credits                        │ │
│  │    e. If insufficient credits, suspend VPS                             │ │
│  │    f. Record hourly reading                                            │
│  └────────────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## Database Schema

### Migration 030: `migrations/030_add_egress_credits_system.sql`

#### Table: `organization_egress_credits`
Stores pre-paid egress credit balance per organization.

| Column | Type | Description |
|--------|------|-------------|
| `id` | UUID | Primary key |
| `organization_id` | UUID | FK to organizations (unique) |
| `credits_gb` | DECIMAL(18,6) | Available credits (CHECK >= 0) |
| `created_at` | TIMESTAMPTZ | Creation timestamp |
| `updated_at` | TIMESTAMPTZ | Last update timestamp |

#### Table: `egress_credit_packs`
Records credit pack purchases.

| Column | Type | Description |
|--------|------|-------------|
| `id` | UUID | Primary key |
| `organization_id` | UUID | FK to organizations |
| `pack_id` | VARCHAR(50) | Pack identifier (100GB, 1TB, 5TB, 10TB) |
| `credits_gb` | DECIMAL(18,6) | Credits purchased |
| `amount_paid` | DECIMAL(12,6) | Price paid (USD) |
| `payment_transaction_id` | UUID | FK to payment_transactions (unique when non-null — migration 120) |
| `adjustment_type` | VARCHAR(20) | `purchase` / `admin_add` / `admin_remove` / `customer_refund` |
| `refund_rate_usd_per_gb` | DECIMAL(18,10) | Purchase-time USD/GB rate for customer wallet refunds (migration 121) |
| `reason` | TEXT | Admin adjustment / refund reason |
| `created_at` | TIMESTAMPTZ | Purchase timestamp |

#### Table: `vps_egress_hourly_readings`
Stores hourly transfer readings for delta calculation.

| Column | Type | Description |
|--------|------|-------------|
| `id` | UUID | Primary key |
| `vps_instance_id` | UUID | FK to vps_instances |
| `organization_id` | UUID | FK to organizations |
| `provider_instance_id` | INT | Linode instance ID |
| `transfer_used_gb` | DECIMAL(18,6) | Total transfer used (from provider) |
| `delta_gb` | DECIMAL(18,6) | New transfer since last reading |
| `credits_deducted_gb` | DECIMAL(18,6) | Credits deducted for delta |
| `reading_at` | TIMESTAMPTZ | When reading was taken |

---

## Credit Pack Configuration

Credit packs are stored in `platform_settings` under key `egress_credit_packs`:

```json
[
  {"id": "100GB", "gb": 100, "price": 0.50},
  {"id": "1TB", "gb": 1000, "price": 5.00},
  {"id": "5TB", "gb": 5000, "price": 25.00},
  {"id": "10TB", "gb": 10000, "price": 50.00}
]
```

**Pricing Formula**: $0.005 per GB (5 GB per cent)

### Configurable Settings

| Setting Key | Type | Default | Description |
|-------------|------|---------|-------------|
| `egress_credit_packs` | JSON array | `[...]` | Available credit packs with pricing |
| `egress_warning_threshold_gb` | Number | `200` | Warning threshold in GB - shows warning when balance below this |

---

## Organization-Scoped Architecture

**Egress credits are organization-scoped, not user-scoped.**

### Key Points

1. **Shared Pool**: All members of an organization share the same credit balance
2. **Organization Context**: All credit operations use `organization_id` as the primary key
3. **Permission-Based Access**: Fine-grained permissions control who can view and manage credits
4. **Multi-Org Support**: Users can belong to multiple organizations with separate credit pools

### Role Permissions

| Permission | Description | Owner | Admin | Member |
|------------|-------------|:-------:|:-----:|:------|
| `egress_view` | View egress credits and usage | ✓ | ✓ | ✓ |
| `egress_manage` | Purchase/add egress credits | ✓ | - | - |

---

## API Routes

### Egress Routes (`/api/egress/*`)

| Method | Route | Permission | Description |
|--------|-------|-----------|-------------|
| `GET` | `/credits` | `egress_view` | Balance + `warning`, `refundRateUsdPerGb`, provenance `maxRefundableUsd` |
| `GET` | `/credits/history` | `egress_view` | Get organization's credit purchase history |
| `GET` | `/credits/packs` | `egress_view` | Get available credit packs |
| `POST` | `/credits/purchase/wallet` | `egress_manage` | Purchase a credit pack with main-wallet balance (wallet debited atomically; short balance → `409 insufficient_balance`) |
| `GET` | `/credits/wallet-balance` | `egress_view` | Current wallet balance for the purchase dialog |
| `POST` | `/credits/refund/wallet` | `billing_manage` | Refund unconsumed **purchased** credits to main wallet |

### VPS Usage Routes (`/api/egress/usage/:vpsId`)

| Method | Route | Permission | Description |
|--------|-------|-----------|-------------|
| `GET` | `/usage/:vpsId` | `egress_view` | Get hourly usage readings for specific VPS |
| `GET` | `/usage/:vpsId/summary` | `egress_view` | Get VPS monthly usage summary |

### Admin Routes (`/api/admin/egress/*`)

| Method | Route | Description |
|--------|-------|-------------|
| `GET` | `/pricing` | List region egress pricing |
| `POST` | `/pricing/sync` | Sync pricing from provider |
| `PUT` | `/pricing/:regionId` | Update region upcharge / billing_enabled |
| `GET` | `/live-usage` | Build live monthly pool projection |
| `POST` | `/execute` | Charge `preview` monthly cycles |
| `POST` | `/retry-failed` | Reset `failed` → `preview` for retry (month required) |
| `GET` | `/history` | List monthly billing cycles |

Admin credit add/remove lives on this router at `POST/DELETE /api/egress/admin/credits/:orgId`; the customer-facing balance/history view lives at `/api/organizations/:id/egress/credits`.

---

## Customer wallet refunds (provenance)

`POST /api/egress/credits/refund/wallet` converts credits back to main-wallet USD.

**Refundable pool (never includes `admin_add` as USD):**
- `unconsumedPurchasedGb = max(0, purchased_gb − refunded_gb − SUM(vps_egress_hourly_readings.credits_deducted_gb))`
- `refundableGb = min(current_balance, unconsumedPurchasedGb)`
- Rate from purchase-time `refund_rate_usd_per_gb` (fallback `amount_paid / credits_gb`); `maxRefundableUsd` uses the same helper as `GET /credits`

Attack closed: buy → consume via hourly → `admin_add` → refund USD against leftover purchased-value while deducting admin GB.

---

## Backend Services

### `api/services/egressCreditService.ts`

Core service for credit management operations.

#### Key Functions

| Function | Description |
|----------|-------------|
| `getEgressCreditBalance(organizationId)` | Get current balance in GB |
| `getEgressCreditBalanceDetails(organizationId)` | Balance, warning, provenance `maxRefundableUsd` / rate |
| `computeEgressRefundableLimits(...)` | Shared purchased-only refundable GB/USD math |
| `refundEgressCreditsToMainWallet(orgId, userId, amountUsd)` | Customer refund under wallet + credit locks |
| `purchaseEgressCredits(orgId, packId, paymentTxnId, userId)` | Add credits from payment (stores refund rate) |
| `deductEgressCredits(orgId, gb, vpsInstanceId?)` | Deduct credits, throws InsufficientCreditsError if low |
| `deductEgressCreditsAndRecordReading(...)` | Atomic deduct + hourly reading insert (same txn) |
| `withEgressVpsBillingLock(client, vpsId, fn)` | Per-VPS `pg_advisory_xact_lock` for hourly work |
| `addEgressCredits(orgId, gb, adminUserId, reason?)` | Admin manual credit addition (not USD-refundable) |
| `suspendVPSForInsufficientCredits(vpsId, orgId)` | Shutdown VPS and mark as suspended |

### `api/services/egressHourlyBillingService.ts`

Hourly billing orchestrator.

#### Exported Service

```typescript
export const EgressHourlyBillingService = {
  runHourlyBilling,        // Run billing for all organizations (alias of runHourlyEgressBilling)
  runForOrg,               // Run billing for a specific organization (alias of runHourlyEgressBillingForOrg)
};
```

#### Main Functions

```typescript
export async function runHourlyEgressBilling(): Promise<{
  success: boolean;
  billedCount: number;
  suspendedCount: number;
  skippedCount: number;
  errorCount: number;
  errors: string[];
}>

export async function runHourlyEgressBillingForOrg(organizationId: string): Promise<{
  success: boolean;
  billedCount: number;
  suspendedCount: number;
  skippedCount: number;
  errorCount: number;
  errors: string[];
}>
```

---

## Frontend Components

### Organization Egress Tab (`src/pages/Organizations.tsx`)

**Primary location for egress credit management.**

**Route**: `/organizations/:id` → "Egress" tab

**Features**:
- **Egress Billing Overview** - Monthly egress usage and overage charges
- **Egress Credits Section** - Shows organization's credit balance
- **"Shared Pool" Banner** - Clearly indicates credits are shared across all org members
- **Purchase Credits Button** - Only shown if user has `egress_manage` permission
- **Purchase History** - Recent credit pack purchases
- **Permission-Based Access** - Members can view but not purchase (without permission)

### VPS Detail Page (`src/pages/VPSDetail.tsx`)

Enhanced with egress usage section in Networking tab.

**Features**:
- Display organization's remaining credit balance
- Show current month's credits used by this VPS
- Warning when balance is low
- Link to purchase credits (redirects to organization's Egress tab)

### Admin Component

#### `src/components/admin/EgressCreditManager.tsx`

Admin interface for managing organization credits.

**Features**:
- Search organizations by name or ID
- View organization's credit balance and purchase history
- Manually add credits with optional reason
- View detailed purchase history in dialog

**Access**: Admin Dashboard → Egress Credits section

---

## Purchase Flow

### Organization Credit Purchase Flow

```
1. User navigates to /organizations/:id and clicks "Egress" tab
2. User clicks "Purchase Credits" button (requires egress_manage permission)
3. System checks if viewing active organization:
   - If yes: Proceed with purchase
   - If no: Switch organization context first, then redirect
4. POST /api/egress/credits/purchase/wallet
   → Locks the org wallet row (FOR UPDATE) + the pack
   → Verifies balance covers the pack price (else 409 insufficient_balance →
     user is pointed at /billing to top up via PayRam first)
   → Debits wallet, records payment_transactions debit, inserts egress_credit_ledger row
   → Adds credits to organization
8. Balance updates, purchase recorded, activity logged
```

---

## Abuse Prevention Mechanism

### How Abuse Is Prevented

1. **Pre-payment Required**
   - Organizations must purchase credits before consuming overage
   - No credit = no overage usage possible

2. **Hourly Enforcement**
   - Billing runs every 60 minutes, not monthly
   - Maximum exposure window: 1 hour of usage

3. **Auto-Shutoff**
   - VPS instances automatically suspended when credits exhausted
   - Prevents continued consumption without payment

4. **No Debt Accumulation**
   - System throws InsufficientCreditsError if balance insufficient
   - Database CHECK constraint prevents negative balances
   - Transaction safety with row-level locking (`FOR UPDATE`) plus per-VPS `pg_advisory_xact_lock` so concurrent hourly runs cannot race the same instance
   - Credit deduct and hourly reading insert run in the **same** transaction

---

## Activity Logging

All credit operations are logged to `activity_logs`:

| Event Type | Description |
|------------|-------------|
| `egress.credits.purchased` | Organization purchased credit pack |
| `egress.credits.admin_added` | Admin manually added credits to organization |
| `egress.settings.packs_updated` | Admin updated credit pack configuration |
| `vps.suspended` | VPS suspended due to insufficient credits |
| `egress.billing.admin_run` | Admin manually triggered billing |

---

## Migration Notes

### Migration Notes

Migration 030 (`migrations/030_add_egress_credits_system.sql`) introduced the core egress tables. Subsequent migrations (031–033) added configuration and permissions. Egress-related history also includes `048` (RLS), `067` (customer_refund adjustment type), **`120`** (unique `payment_transaction_id` on packs), **`121`** (`refund_rate_usd_per_gb` provenance), and **`122`** (six-decimal money columns on wallets/refunds/billing). The repo currently has **167** sequential migrations (`001`–`167`).

### Default Configuration

After migration, credit packs are automatically seeded into `platform_settings`.

### Role Permissions Migration

Existing organizations will need to have their roles updated to include the new egress permissions. The `RoleService.initializeDefaultRoles()` function handles this automatically when first accessed.

---

## Troubleshooting

### Common Issues

| Issue | Cause | Solution |
|-------|-------|----------|
| VPS suspended despite credits | Credits exhausted during hourly billing | Admin adds credits, user restarts VPS |
| Can't see egress credits | Missing `egress_view` permission | Admin updates organization role |
| Can't purchase credits | Missing `egress_manage` permission | Admin updates organization role |
| Credits not showing for org | No credit row exists | Admin adds credits or user purchases pack |
| "Not a member of this organization" | Trying to access other org's credits | Navigate to correct organization |

### Log Locations

- Server logs: Console output from `server.ts`
- Activity logs: `activity_logs` table
- Billing results: Check console for `EgressHourlyBillingService` output

---

## Testing Checklist

### Manual Testing

- [ ] Organization owner purchases 100GB credit pack via Organizations → Egress tab
- [ ] Credits appear in balance after purchase
- [ ] Hourly billing deducts credits when overage consumed
- [ ] VPS suspends when credits exhausted
- [ ] Admin can add credits manually via admin interface
- [ ] Suspended VPS can be restarted after adding credits
- [ ] Purchase history displays correctly in organization Egress tab
- [ ] Warning banner shows when balance < 200GB
- [ ] Organization members with `egress_view` can see credits but not purchase
- [ ] Organization members with `egress_manage` can purchase credits
- [ ] Different organizations have separate credit pools

### Permission Testing

- [ ] Create user with no egress permissions - should not see credits section
- [ ] Grant `egress_view` only - can see balance, no purchase button
- [ ] Grant `egress_manage` - can see balance and purchase button
- [ ] Owner has both permissions by default
