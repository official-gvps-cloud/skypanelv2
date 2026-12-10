# Admin Dashboard Components

Reference for the admin-facing React components in SkyPanelV2. This document
describes the components that **actually exist** in the codebase and how they
fit together. For the live, canonical list, browse [`src/components/admin/`](../src/components/admin/)
and the barrel at [`src/components/admin/index.ts`](../src/components/admin/index.ts).

## Component locations

Admin UI lives in two places:

- **`src/components/admin/`** — presentational components and feature panels
  (the bulk of the admin dashboard).
- **`src/pages/admin/`** — top-level section pages that compose the panels
  into routes under `/admin/*`.

The admin route tree and navigation are configured centrally in
`src/lib/adminNavigation.ts` and `src/App.tsx` (`<AdminRoute>` guard).

## Inventory by area

> Components are grouped by purpose. Unless noted, each is a single `.tsx` file
> under `src/components/admin/`.

### User & organization management
- `UserManagement.tsx` / `UserManagementSkeleton.tsx` — admin user list + skeleton with bulk role/status actions.
- `AdminUserDetail` page (`src/pages/admin/AdminUserDetail.tsx`) — single-user detail view; composes the `User*` cards below.
- `UserProfileCard.tsx`, `UserProfileModal.tsx` — user profile display/edit.
- `UserVPSList.tsx`, `UserHostingList.tsx`, `UserHostingSubscriptions.tsx`, `UserBillingInfo.tsx` — per-user resource panels used by the detail page.
- `UserEditModal.tsx` — edit a user account.
- `UserActionMenu.tsx` — per-row action menu in the user table.
- `OrganizationManagement.tsx` — organizations + members (see [Organization & member management](#organization--member-management) below).
- `AdminPage.tsx` — standard section wrapper (description-led `PageHero`; title lives in TerminalPanel chrome). Prefer this over the deprecated `AdminHeroCard`.
- `AdminHeroCard.tsx` — legacy hero banner (deprecated; do not use on new sections).
- `ApiKeysPanel.tsx` — admin API key management, permissions assignment, and key rotation (`POST /api/auth/api-keys/:id/rotate`).

### VPS plans, regions & servers
- `VPSPlanWizard.tsx` — create/edit a VPS plan.
- `VPSPlanRegionWizard.tsx` — assign plans to regions.
- `AdminServersSection` page (`src/pages/admin/AdminServersSection.tsx`) — server/region admin page with bulk reboot/shutdown/delete.
- `AdminProvidersSection` page — provider integration admin page.
- `CategoryMappingManager.tsx` — white-label category mapping manager for VPS plan display categories.

### Hosting & Fleet Management (Enhance)
- `EnhanceIntegrationCard.tsx` — Enhance enablement / connection status card.
- `EnhancePlans.tsx` — manage synced hosting plans.
- `EnhancePlanResourcesDialog.tsx` — view/edit resources for synced hosting plans.
- `enhance-fleet/` — multi-server Enhance cluster management:
  - `EnhanceFleetSection.tsx` — cluster section entry; server list and role distribution.
  - `EnhanceServerDetail.tsx` — single server detail view (ModSecurity, OWASP, spam controls, role toggles).
  - `EnhanceLoginPolicyPanel.tsx` — control panel login policy configuration.
- `FeatureTogglesPanel.tsx` — feature-flag toggles (hosting, VPS, maintenance).

### Security & Fraud Protection
- `SecurityControls.tsx` — rate limits, account overrides, FraudLabsPro workspace, org rate limits, API keys. Composes `FraudCheckList`, `OrgRateLimitsPanel`, and `ApiKeysPanel` as tabs.
- `FraudCheckList.tsx` — FraudLabsPro workspace: overview, checks, IP decisions, configuration (Allow / Block / Trust). Embedded under SecurityControls → FraudLabsPro.
- `security/IpActivityPanel.tsx` — IP activity table; `ipRuleStatus` is enriched from `fraud_ip_decisions` (trusted/blocked/none).
- `rate-limit-monitoring/` — rate-limit monitoring dashboard (tabbed):
  - `OverviewTab`, `StatusCards`, `UserTypesTab`, `ConfigurationTab`, `OverridesTab`, `ViolationsTab`. Entry point: `index.tsx`.
- `OrgRateLimitsPanel.tsx` — organization-level rate limit overrides manager (also a SecurityControls tab).
- `ApiKeysPanel.tsx` — also exposed as a SecurityControls tab (primary entry under User & organization management above).

### Networking & infrastructure
- `AdminNetworkingSection` page — composes the networking panels.
- `networking/` — `NetworkingDashboard`, `IPAddressTable`, `AllocateIPDialog`, `EditRDNSDialog`, `IPAssignPanel`, `IPSharePanel`, `IPv6RangeRdnsEditor`, `VLANTable`, `FirewallManager`.
- `RegionAccessManager.tsx`, `RegionLabelManager.tsx` — region access control & label management.
- `PlatformAvailabilityManager.tsx` — platform feature availability toggles.
- `MaintenanceManager.tsx` — maintenance-mode control & bypass code generator.

### Billing, egress & volumes
- `billing/BillingDashboard.tsx`, `BillingOverview.tsx`, `BillingClientList.tsx`, `BillingInvoices.tsx`, `BillingTransactions.tsx` — admin billing views.
- `billing/AdminInvoicePreviewDialog.tsx` — invoice preview dialog used by `BillingInvoices` and `BillingTransactions`.
- `billing/EgressBilling.tsx`, `billing/VolumePricing.tsx` — egress-transfer and block-storage volume pricing.
- `EgressCreditManager.tsx`, `EgressPackSettings.tsx` — egress credit/packs management.
- `RefundList.tsx` — refund review list.

### Content, support & communications
- `blog/BlogPostManager.tsx`, `blog/BlogCategoryManager.tsx` — blog management (CMS).
- `blog/BlogPostWizard.tsx` — create/edit blog post wizard dialog used by `BlogPostManager`.
- `CategoryManager.tsx` — general content category management.
- `documentation/DocumentationManager.tsx`, `DocumentationArticleManager.tsx`, `DocumentationCategoryManager.tsx` — knowledge-base/docs management.
- `AnnouncementsManager.tsx`, `FAQItemManager.tsx` — announcements & FAQ management.
- `ContactCategoryManager.tsx`, `ContactMethodManager.tsx` — contact metadata & response options.
- `AdminSupportView.tsx`, `SupportInbox.tsx`, `SupportInboxToolbar.tsx` — support ticket inbox, macro execution, and thread management.
- `email/EmailTemplatesManager.tsx`, `email/EmailTemplateList.tsx`, `email/EmailTemplateEditor.tsx` — transactional email templates.

### SSH keys, updates & activity
- `SSHKeyManagement.tsx` — admin SSH key management across servers.
- `UpdatesManager.tsx` — platform update checker & version reporting.
- `AdminActivityLog.tsx` — system activity log viewer.
- `DiscordWebhooksManager.tsx` — Discord webhook configuration for event notifications. Webhook URLs are encrypted at rest with `WEBHOOK_URL_SECRET` (falls back to `SSH_CRED_SECRET`); see `api/lib/crypto.ts`.

### Section pages (`src/pages/admin/`)

`AdminLayout.tsx` is the nested-route shell (`<Outlet />` + legacy hash redirect).
`AdminDashboardOpsConsole.tsx` is the `/admin` index. Each `Admin*Section.tsx` is a
real React Router child under `/admin/*` (lazy-loaded from `src/App.tsx`).

Canonical paths are defined in [`src/lib/adminNavigation.ts`](../src/lib/adminNavigation.ts).
Legacy `/admin#hash` bookmarks are rewritten by `AdminLegacyHashRedirect` using
[`src/lib/adminLegacyRedirects.ts`](../src/lib/adminLegacyRedirects.ts).
`/admin/user/:id` redirects to `/admin/customers/users/:id`.

Examples:
- `/admin` — ops console
- `/admin/support` — tickets (`?ticketId=` deep-link)
- `/admin/customers/users` / `/admin/customers/users/:id`
- `/admin/compute/networking?tab=rdns|ips|vlans|firewalls|assign|share`
- `/admin/compute/regions?tab=access|labels`
- `/admin/compute/app-platform`
- `/admin/hosting` / `fleet` / `plans` / `subscriptions`
- `/admin/system/security?tab=…`
- `/admin/system/product-availability`

When adding a section: create `Admin*Section.tsx` (default export, mount with
zero props, wrap with `AdminPage`), register the route in `src/App.tsx` under
the `/admin` parent, and add the leaf to `ADMIN_NAV_GROUPS` in
`adminNavigation.ts`.

### Billing panels (`src/components/admin/billing/`)
- `BillingDashboard.tsx`, `BillingOverview.tsx`, `BillingClientList.tsx` — top-level billing surfaces.
- `BillingInvoices.tsx`, `BillingTransactions.tsx` — invoice and transaction tables.
- `AdminInvoicePreviewDialog.tsx` — shared invoice preview dialog for invoices/transactions.
- `BillingAnalytics.tsx` — revenue/usage analytics.
- `BillingDisputes.tsx` — dispute queue backed by the `billing_disputes` table (migration 100).
- `BillingDunning.tsx` — dunning / overdue collection workflow.
- `CreateRefundDialog.tsx` — refund creation dialog.
- `EgressBilling.tsx`, `VolumePricing.tsx` — egress and volume pricing controls.

### Shared utilities & primitives
- `ConfirmationDialog.tsx` — reusable confirm dialog.
- `LoadingSpinner.tsx`, `ProgressIndicator.tsx`, `OptimizedList.tsx` — shared loading & list helpers.
- `ImpersonationLoadingOverlay.tsx` — overlay shown during user impersonation.
- `ErrorBoundary.tsx` — admin component error boundary.

## Barrel exports

[`src/components/admin/index.ts`](../src/components/admin/index.ts) re-exports
the `User*` components consumed by the user-detail page:

```ts
export { UserProfileCard } from './UserProfileCard';
export { UserVPSList } from './UserVPSList';
export { UserHostingList } from './UserHostingList';
export { UserHostingSubscriptions } from './UserHostingSubscriptions';
export { UserBillingInfo } from './UserBillingInfo';
export { UserEditModal } from './UserEditModal';
export { UserManagement } from './UserManagement';
```

Other components are imported directly from their file paths (`@/components/admin/<Name>`).

## Organization & member management

All organization and member management flows are implemented **inline** within a single file:
[`src/components/admin/OrganizationManagement.tsx`](../src/components/admin/OrganizationManagement.tsx) (~1300 lines).

- **Organization create + edit**: Shared inline `<Dialog>`, toggled by `organizationDialogMode`.
- **Organization delete**: Inline `<AlertDialog>` gated by `organizationPendingDelete`.
- **Add member**: Inline `<Dialog>` with user search and role assignment.
- **Edit member role**: Inline per-row `<Select>` in the members table.
- **Remove member**: Inline `<AlertDialog>` gated by `memberPendingRemoval`.

## Adding a new admin component

1. Create the file under `src/components/admin/` (or the relevant subdir).
2. Follow existing patterns: shadcn/ui primitives + Tailwind v4, TanStack Query for server state, `apiClient` for HTTP.
3. If it is part of the user-detail surface, re-export it from `src/components/admin/index.ts`; otherwise import it directly by path.
4. For a new section: add the section key to the `AdminSection` union and its render branch in `src/pages/Admin.tsx`, then register the nav entry in `src/lib/adminNavigation.ts`. Do **not** add a route to `src/App.tsx` — sections are hash-dispatched, not routed.

## Styling & design tokens

Components use shadcn/ui primitives built on Radix UI and Tailwind CSS v4. Theme tokens (colors, card borders, popovers, radius) are configured via CSS variables in `src/index.css` and multi-color theme presets in `src/theme/presets.ts`. Light mode renders on tinted surfaces (off-white background, white cards/popovers, darker hairlines) defined by the mono preset baseline that all non-brand-kit presets inherit — visible in the admin theme preview; see the "Light-mode surface tint" rules in `git-docs/FRONTEND.md`.

**Soft geometry (global brand constant):** `--radius` is `0.5rem` and the `@theme` scale runs `--radius-sm…4xl` = `0.375 / 0.5 / 0.625 / 0.75 / 1 / 1.5 / 2rem`; every preset's shared `radius` is `"0.5rem"`. Admin chrome follows the shared rules in `git-docs/FRONTEND.md` ("Soft radius" and "Panel & card recipe"): `rounded-md` for controls, `rounded-lg` for cards/dialogs/popovers, `rounded-full` for intentional circles only. Cards carry the dashboard left accent (`border-l-2 border-l-primary/40` on top-level panels/stat tiles; nested cards stay plain). The opt-in `uiStyle: neobrutalism` overlay intentionally zeroes radius and adds 2px ink borders while enabled — do not "fix" it back in TSX.
