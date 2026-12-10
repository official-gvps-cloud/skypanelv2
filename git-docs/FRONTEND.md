## Design system

SkyPanelV2 frontend UI is built on **shadcn/ui radix-nova (Radix UI primitives)**, **Tailwind CSS v4**, compat shims mapping legacy Base UI props onto Radix (`asChild`, `onValueChange`), and sanctioned **7ovr** & **ReUI** (`@reui`) building blocks. Theme presets remain multi-color via `src/theme/presets.ts` + `ThemeContext`. Typography: Geist (UI) + Geist Mono (code).

**Soft geometry:** Corner radius is a global brand constant (`--radius: 0.5rem`). Shared chrome uses `rounded-md` for controls and `rounded-lg` for cards/dialogs/popovers; multi-color theme presets change brand colors only — they do **not** vary radius.

# Frontend Architecture

React SPA technology stack, routing, context providers, and key components.

> **Back to**: [Docs index](README.md)

---

## Technology Stack

| Technology                | Purpose                                                   |
| ------------------------- | --------------------------------------------------------- |
| **React 18**              | Component-based UI framework                              |
| **TypeScript**            | Type-safe development                                     |
| **Vite**                  | Build tool and HMR dev server                             |
| **React Router v7**       | Client-side routing with route guards                     |
| **TanStack Query**        | Server state management with caching & optimistic updates |
| **shadcn/ui**             | Accessible component library (Radix UI asChild pattern)        |
| **Tailwind CSS**          | Utility-first styling                                     |
| **React Hook Form + Zod** | Form validation with schema-based validation              |
| **Framer Motion**         | Animations and transitions                                |
| **Recharts**              | Data visualization and charts                             |
| **@xterm/xterm (v6)**      | Browser-based terminal emulator — scoped packages (`@xterm/xterm`, `@xterm/addon-fit`, `@xterm/addon-search`, `@xterm/addon-web-links`) |
| **cmdk**                  | Command palette (Ctrl/Cmd + K)                            |
| **@dnd-kit**              | Drag and drop (sortable lists)                            |
| **@tiptap**               | Rich text editor (code blocks, tables, images, links)     |
| **dompurify**             | HTML sanitization                                         |
| **date-fns**              | Date formatting and manipulation                          |
| **input-otp**             | OTP input component for 2FA                               |
| **react-day-picker**      | Date picker component                                     |
| **sonner**                | Toast notifications                                       |
| **qrcode**                | QR code generation (2FA setup)                            |
| **lucide-react**          | Icon library                                              |

---

## Route Map

```text
FRONTEND ROUTE MAP
-----------------------------------------------------------------------------
Public (no auth)
  /           /pricing    /faq        /about
  /contact    /status     /terms      /privacy
  /docs       /docs/:categorySlug        /docs/:categorySlug/:articleSlug
  /regions    /changelog
  /blog       /blog/:year/:slug
  /cloud                  (VPS marketing)
  /platform               (App Platform marketing)
  /web-hosting            (/hosting-web redirects here)
  /maintenance
  /support/guest/:token   (public guest ticket return)

Auth (redirect if logged in)
  /login      /register   /forgot-password   /reset-password
  /verify-email

Protected (auth required)
  /dashboard              /vps              /vps/:id
  /vps/:id/:tab           (overview, networking, disks, volumes, activity, notes, ssh)
  /volumes                (VPS + App Platform block storage; `LinodeProductRoute`)
  /firewalls              (VPS + App Platform Cloud Firewalls; `LinodeProductRoute`)
  /hosting                /hosting/store    /hosting/:id
  /hosting/:id/:tab
  /app-platform            /app-platform/new
  /app-platform/store      (?serverId= required; not a create shortcut)
  /app-platform/github/callback
  /app-platform/:id/:tab   (overview, apps, deploys, domains, logs, ssh, firewalls, volumes, images, backups, settings)
  /app-platform/:id/apps/:appId/:tab
                      (overview, environment, deployments, domains, logs, console, crons, settings)
  /ssh-keys               /organizations    /organizations/:id
  /billing                /billing/invoice/:id
  /billing/transaction/:id
  /billing/payment/success   /billing/payment/cancel
  /egress-credits
  /notes                  (/notes/personal and /notes/organizations redirect here)
  /support                /settings         /activity
  /api-docs
  /blocked                (fraud-gated / account-status block page)

Admin (admin role)
  /admin
  /admin/support              /admin/support/contact|departments
  /admin/customers/users      /admin/customers/users/:id
  /admin/customers/organizations  /admin/customers/ssh-keys
  /admin/compute/servers      /admin/compute/networking
  /admin/compute/stackscripts /admin/compute/regions
  /admin/compute/category-mappings /admin/compute/providers
  /admin/compute/linode-account    /admin/compute/app-platform
  /admin/compute/service-requests  /admin/compute/provisioning
  /admin/catalog/vps-plans    /admin/catalog/volume-pricing
  /admin/catalog/reserved-ip-pricing
  /admin/hosting              /admin/hosting/fleet|plans|subscriptions
  /admin/billing              /admin/billing/invoices/:id|egress-credits|refunds|coupons|tax-rules|transactions/:id
  /admin/content/blog         /admin/content/blog/categories|tags
  /admin/content/documentation /admin/content/faq
  /admin/comms/announcements  /admin/comms/email-templates
  /admin/comms/notification-queue
  /admin/comms/discord        /admin/comms/slack
  /admin/system/product-availability /admin/system/security
  /admin/system/maintenance   /admin/system/theme /admin/system/automation
  /admin/system/reports /admin/system/activity
  /admin/user/:id → redirect to /admin/customers/users/:id
  (legacy /admin#hash → nested paths via AdminLegacyHashRedirect)

Invitation
  /organizations/invitations/:token
  /organizations/invitations/:token/accept
  /organizations/invitations/:token/decline

Fallback
  *                       (NotFound)
```

> The SSH console is a tab on the VPS detail page (`/vps/:id/ssh` resolves via the `:tab` route), not a standalone layout. App Platform reuses the same WebSocket (`/api/vps/:vpsInstanceId/ssh`) from `/app-platform/:id/ssh`.

---

## Frontend Authoring Conventions

Rules that apply to every file under `src/**`.

### API calls

**Preferred** — the `apiClient` singleton from `@/lib/api`. It handles the CSRF token (`X-CSRF-Token`, read from the `skypanel_csrf_token` cookie), the `X-Organization-ID` header, and 401 auto-logout:

```typescript
import { apiClient } from '@/lib/api';

const data = await apiClient.get<MyType>('/vps');
await apiClient.post('/ssh-keys', { name, publicKey });
await apiClient.delete(`/ssh-keys/${id}`);
```

`apiClient` authenticates via the HttpOnly `skypanel_auth_token` cookie (`credentials: "include"`). Do **not** manually attach an `Authorization` header when using it.

**Alternative** (raw `fetch`, as in older pages like `SSHKeys.tsx`): use `API_BASE_URL` from `@/lib/api`, attach `Authorization: Bearer ${token}` (from `useAuth()`) plus `X-CSRF-Token` from the `skypanel_csrf_token` cookie. Avoid this in new code.

Both patterns throw on `!response.ok`; prefer `err.error || \`HTTP ${response.status}\`` as the message.

### TanStack Query

- Export a query key factory: `export const fooKeys = { all: ['foo'] as const, detail: (id: string) => ['foo', id] as const }`.
- In `queryFn`, throw on API or business-logic failure rather than returning `null`/`undefined`.
- On success, `queryClient.invalidateQueries({ queryKey: fooKeys.all })`.
- Default `staleTime` is 5 minutes (`5 * 60 * 1000`); use 10 min+ for read-only public data.

### Class names

Use `cn()` from `@/lib/utils` for all conditional or composed Tailwind class names.

### Route guards

Defined in `src/App.tsx`:

| Guard | Applies to |
|---|---|
| *(none)* | Public pages, rendered via the public route list |
| `<PublicRoute>` | Auth pages — redirects to the dashboard if already signed in |
| `<ProtectedRoute>` | Authenticated pages; renders `AppLayout` with the sidebar |
| `<AdminRoute>` | Admin pages; requires `user.role === 'admin'` |
| `<HostingEnabledRoute>` | Hosting pages; gated on the hosting feature flag |
| `<VpsEnabledRoute>` | VPS pages; gated on the VPS product status |
| `<LinodeProductRoute>` | `/volumes` and `/firewalls`; VPS **or** App Platform enabled |
| `<HostingMarketingGate>` | Hosting marketing; redirects to `/` when hosting is disabled |
| `<VpsMarketingGate>` | VPS marketing (`/cloud`, `/regions`); redirects to `/` when VPS is disabled |
| `<PlatformMarketingGate>` | App Platform marketing (`/platform`); redirects to `/` when the product is disabled |
| `<RegistrationEnabledRoute>` | Registration; redirects to `/login` when registration is disabled |
| `<MaintenanceGuard>` | Redirects non-admins to `/maintenance` |

### Theming

Read `src/contexts/ThemeContext.tsx` and `src/theme/` before changing theme behavior. Use theme CSS variables (`--color-*`) rather than hardcoded color values.

#### Soft radius (brand geometry)

Corner radius is a **global brand constant**, not a per-preset choice:

| Token / source | Value |
|---|---|
| `src/index.css` `:root` `--radius` | `0.5rem` |
| `src/index.css` `@theme` `--radius-sm` … `--radius-4xl` | `0.375 / 0.5 / 0.625 / 0.75 / 1 / 1.5 / 2rem` |
| `src/theme/presets.ts` `sharedTokens.radius` | `"0.5rem"` (applied to every preset via `withShared`) |

`ThemeContext` injects `radius` (and fonts) as raw CSS values alongside HSL color channels. Shared UI primitives under `src/components/ui/` (buttons, cards, inputs, dialogs, tabs, badges, …) and ReUI/shared frames use **`rounded-md`** for controls and **`rounded-lg`** for cards, dialogs, and popovers.

**Authoring rules:**

- Prefer `rounded-md` (controls) and `rounded-lg` (cards/dialogs/popovers) for new chrome — portal, admin, and marketing.
- Do **not** re-zero radius tokens or default new chrome to `rounded-none`.
- **Allowed exceptions:** `rounded-full` for intentional circles only (avatars, progress dots, scrollbar thumbs); `rounded-none` only where joining requires it (button-group seams, calendar range-middle, flush mobile sheets).
- Color presets (teal, mono, violet, …) may change accents freely; they must keep `radius: "0.5rem"` in shared tokens.

#### Panel & card recipe (dashboard accent)

Every panel/card in the customer portal and admin inherits the dashboard's card language (`src/components/Dashboard/*` is the reference):

- **Top-level section panel** — `rounded-lg border border-border border-l-2 border-l-primary/40` on `bg-card` (hero-style summary cards add `ring-1 ring-foreground/10 p-5 sm:p-6`); well/toolbar shells use the same border recipe on `bg-muted/30 p-1` wrapping inner `rounded-md` chips or `rounded-lg bg-card` list cards. Panel headers are `border-b border-border px-4 py-3` with `text-xs font-bold uppercase tracking-widest text-muted-foreground` titles.
- **Standalone stat tiles** — `shared/stat-card` (`Card` + `border-l-2 border-l-primary/40`) is the single source of truth; small metric chips are `rounded-lg border border-border bg-muted/30 px-4 py-3`.
- **Nested cards stay plain** — cards inside a panel (list cards, rows, metric cells, picker tiles) are `rounded-lg border border-border` with **no** left accent; the accent marks sections, not depth. Interactive tiles may add `hover:border-primary/40`.
- **Semantic tone accents** — a left border may carry meaning (`border-l-destructive/50`, warning via `var(--warning)`); never as raw palette literals (`amber-200`, `green-500`, …).
- **No gradients or shadow-as-elevation on functional cards** — elevation is the Card's `ring-1 ring-foreground/10` or the `border-border` hairline; decorative gradients are marketing-only (`home.css`).
- **`border-primary/25` is not an accent idiom** — on the ring-based `Card` it sets border color with zero border width and renders nothing; use the left accent instead.

#### Neobrutalism overlay (admin Interface Style)

`uiStyle: "neobrutalism"` is a **global CSS overlay**, not a second component kit. Admin → Theme → Interface Style stores the flag in `platform_settings.theme`; `ThemeContext` + `public/theme-init.js` set `html[data-ui-style="neobrutalism"]`; [`src/styles/neobrutalism.css`](../src/styles/neobrutalism.css) (imported **unlayered** from `src/index.css`) restyles the existing radix-nova / ReUI chrome.

When the skin is on it:

- Zeros `--radius` / `--radius-sm…4xl`, `--frame-radius`, `--frame-panel-radius`, `--cell-radius`, and `--home-radius*`
- Applies 2px ink borders, hard offset shadows, and square corners via `data-slot` (plus a `.rounded-*` fallback)
- Flattens glass: no `backdrop-filter`, no `.home-aurora` / `.home-orb` / auth orbs, no soft primary glows
- Leaves color presets and light/dark alone; `.rounded-full` stays circular (avatars, status dots, scrollbar thumbs)

**Authoring rules (still write the default skin):**

- Keep using `rounded-md` / `rounded-lg` on new chrome. Do not hard-code `rounded-none` “for neo.”
- Give new chrome a stable `data-slot` so the overlay can see it. Variable-radius pieces (`rounded-(--frame-panel-radius)`, `rounded-(--cell-radius)`, icon-tile) must expose a token or `data-radius` the overlay can zero without going negative.
- Do not restyle ReUI / shadcn primitives in TSX to look neo — extend `neobrutalism.css` instead.
- Sonner toast radius/shadow is overridden in that same file (the `index.css` toast block uses `!important`).

#### Light-mode surface tint (brand baseline)

Light mode is intentionally tinted, never pure white — a pure `#fff` app surface reads as glare and makes 90%-lightness borders invisible. The mono light values are the brand baseline:

| Token (light) | Value |
|---|---|
| `--background`, `--sidebar-background` | `hsl(240 5% 97%)` |
| `--muted`, `--secondary`, `--accent` | `hsl(240 5% 93%)` |
| `--muted-foreground` | `hsl(240 4% 40%)` |
| `--border`, `--input` | `hsl(240 6% 84%)` |
| `--card`, `--popover` | `hsl(0 0% 100%)` — white, so elevated surfaces pop on the tinted page |

These values live in **two places that must change together**: the `:root` block in `src/index.css` (pre-hydration fallback) and the **mono** preset light block in `src/theme/presets.ts` (the runtime source — `applyNeutralSurfaces()` flattens every preset except the `motionfit` brand kit onto mono's surfaces, and `generateCustomTheme` inherits them too). Editing mono's light block retunes every preset at once.

**Authoring rules:**

- Do not restore `0 0% 100%` backgrounds or ≥90%-lightness borders in light mode; if a surface feels too bright, the fix is the token, not a per-component overlay.
- Change light surfaces in `src/index.css` and the mono light block **in the same commit**, keeping them identical.

### Marketing pages

- Shared design system: `@/styles/home.css` classes (`.storefront`, `.storefront-kicker`, `.storefront-table`, `.home-feature-card`, `.home-glass-panel`, etc.). Public marketing defaults to **dark** (`getDefaultThemeForPath` in `src/hooks/useTheme.ts` + `public/theme-init.js`) and uses the A0 soft radius scale (`--radius: 0.5rem`, plus `--home-radius` / `--home-radius-lg` at 8px / 10px).
- Storefront chrome: `SiteTopBar` is a catalog mega-nav (Products + Resources) with Log in / Create account. Homepage, `MarketingPageShell`, `BlogShell`, and `DocsShell` wrap in `.storefront` so leftover `rounded-none` utilities on cards/buttons/badges pick up soft radii. Do not add terminal kickers (`font-mono` + tracking-wide) or cyber/matrix FX on these pages.
- Decoration light variants: `.home-aurora`, `.home-orb--*`, `.home-hero-radial`, and `.home-hero-bloom` use low `--primary` tints (6–10%) in light mode; their `--muted`-white predecessors were white-on-white on the tinted background. Keep light-mode glows primary-tinted.
- Layout: `MarketingPageShell` composes `SiteTopBar` (`src/components/site/SiteTopBar.tsx`) + main + `MarketingFooter`. Homepage inlines the same top bar + footer inside a viewport scroller.
- The top bar's visible chrome is a floating rounded card inside a sticky full-width header (row still `h-14`); total occupied height (viewport inset + card + gap) is exported as the responsive `--topbar-height` (5rem/5.25rem @sm/5.75rem @lg, defined in `src/index.css` beside `--announcement-banner-height`), and rails offset with `calc(var(--announcement-banner-height, 0px) + var(--topbar-height, 5rem))`.
- `SiteTopBar` layout contract: when a `searchSlot` is injected (blog/docs shells), the centered search + desktop nav cluster appear at **`lg`** (not `md`), the mobile cluster — with its icon-only search button — covers the md–lg band, the section crumb renders at `lg+`, the brand link truncates (`min-w-0` + `truncate`), and the header carries `overflow-x-clip`. Reason: the md desktop right cluster (~570px min of nav + currency + CTA) plus brand plus a centered search doesn't fit before ~1k px; earlier breakpoints made the brand spill under the semi-transparent search trigger. Non-search shells keep the plain `md` breakpoints.
- Never name the upstream VPS provider (Linode / Akamai) in public marketing or customer UI. Admin surfaces and the privacy-policy subprocessor list are the exceptions.

### Vite proxy

`vite.config.ts` proxies `/api/` to `localhost:3001` in dev and carries special handling for the SSE stream at `/api/notifications/stream` so it is forwarded unbuffered.

### Production build

The Vite build runs a `removeMockData` plugin (`vite.config.ts:8`) that strips example emails, passwords, and API tokens from production bundles. Do not add sensitive-looking defaults to `src/` expecting them to ship.

### Portal list UI checklist (ReUI)

Canonical reference: `/vps` (`src/pages/VPS.tsx`, `VpsListToolbar`, `VpsTable`, `VpsListStats`). Frames, cards, and toolbars inherit **soft radius** from the design system (`rounded-md` / `rounded-lg` / `--radius: 0.5rem`). Every customer-portal list page should follow this vertical rhythm (`space-y-6`):

1. **PageHero** — description-led lead strip (+ optional watermark decoration at `opacity-5`, one lucide `h-32 w-32 rotate-12`). Page title comes from AppLayout’s route-aware `h1` — do **not** duplicate badge/`h1` title in PageHero inside the workspace. Prefer toolbar CTA over hero CTA.
2. **StatCard grid** — `shared/stat-card` in `grid gap-3 sm:grid-cols-2 lg:grid-cols-3` (or 4). Omit icons by default. Left accent `border-l-2 border-l-primary/40`. Context may use ReUI `Badge`.
3. **Filters toolbar** — ReUI `Filters` (`src/components/reui/filters.tsx`, pattern from `@reui` c-filters-7) + Clear on the left; primary `Button size="sm"` CTA on the right.
4. **Content** — either full-page empty **or** DataGrid in Frame:
   - Full empty: `Empty` + `IconStack` + domain icon; shell `border-0 border-solid border-l-2 border-l-primary/40 ring-1 ring-foreground/10 bg-card py-14`.
   - Table: `DataGrid` + `Frame stacked dense` with `border-l-2 border-l-primary/40` (pattern from `@reui` c-data-grid-23); mono dense headers; `DataGridPagination` sizes `[10, 20, 50]`; mobile card stack under `lg`.
   - Filter-miss: compact `Empty` inside DataGrid `emptyMessage` (no IconStack).

**Header chrome choice:**

| Surface | Header |
|---------|--------|
| Most portal lists (VPS, Volumes, SSH, Hosting, Notes, Orgs) | AppLayout page title (route-aware) + `PageHero` description strip |
| Billing / Activity / Hosting Store / invoice & transaction detail | AppLayout page title + description-only `TerminalPageHeader` (no duplicate `h1`) + inner `TerminalPanel` panes where used |
| Support dual Workspace/Table | AppLayout page title + `SupportHeader` toggle/CTA only (no page `h1`) |
| Settings | AppLayout page title + description strip (no page `h1`) |
| Dashboard | Frame sections + Frame metric strip (`BillingStatCards` / c-card-15 density, no PageHero) |

**Install rule:** free `@reui` components/examples only. Always:

```bash
npx shadcn@latest add @reui/<name> --yes
```

Use **npm** / `npx` — never pnpm. Premium blocks and Motion Icons are not licensed. Adapt installed `c-*` examples; do not hand-roll tables or filter bars.

**Actually on disk (do not claim “17 installed”):**

| Path | Contents |
|------|----------|
| `src/components/data-grid/` | DataGrid, pagination, column header/filter/visibility, scroll area, dnd/virtual variants |
| `src/components/reui/` | `alert`, `badge`, `filters`, `frame`, `icon-tile`, `number-field`, `stepper`, `timeline` |
| `src/components/shared/` | `frame`, `icon-stack`, `metric-cell`, `stat-card`, `stepper`, `timeline`, `scrollspy` |
| `src/components/ui/empty.tsx` | Empty composition used with IconStack |
| `src/components/layouts/PageHero.tsx` | Portal lead strip (description; title from AppLayout) |

Prefer `components/reui/badge` and `reui/alert` on surfaces that already mix both; prefer `shared/stat-card` over legacy `layouts/StatsGrid` for new work.

---

## React Context Providers

```text
REACT CONTEXT PROVIDER STACK (nesting order)
-----------------------------------------------------------------------------
QueryClientProvider (TanStack Query)
  ↓ ThemeProvider (theme presets, branding, uiStyle / neobrutalism overlay; light/dark is src/hooks/useTheme.ts)
    ↓ AuthProvider (JWT token, user state, logout)
      ↓ ImpersonationProvider (admin acting-as state)
        ↓ BrowserRouter (React Router)
          ↓ AppRoutes
```

> `BreadcrumbContext` provides navigation breadcrumbs throughout the app for page-level wayfinding. App Platform trails are `Dashboard > App Platform > {server label} > Apps > {app name}`. The list crumb stays “App Platform”; the server crumb is the server label (fallback “App Server”), never a second “App Platform”. Per-app tabs (`overview`, `environment`, …) are not crumbs — even when `name === slug`.

---

## Key Frontend Components

| Directory                       | Contents                                                                                           |
| ------------------------------- | -------------------------------------------------------------------------------------------------- |
| `src/components/ui/`            | Base shadcn/ui primitives (Radix UI asChild pattern, Button, ButtonGroup, Dialog, Input, Table, etc.)           |
| `src/components/shared/`        | Shared primitives — frame, icon-stack, metric-cell, scrollspy, stat-card, stepper, timeline                    |
| `src/components/admin/`         | Admin dashboard panels (UserManagement with bulk operations, VPSPlanWizard, CategoryManager, etc.) |
| `src/components/admin/enhance-fleet/` | Enhance fleet management (EnhanceFleetSection, EnhanceLoginPolicyPanel) |
| `src/pages/admin/`              | Nested `/admin/*` section pages (`Admin*Section.tsx`) + `AdminLayout.tsx` + `AdminDashboardOpsConsole.tsx` + `AdminUserDetail.tsx`; IA in `src/lib/adminNavigation.ts` |
| `src/components/VPS/`           | VPS creation wizard steps, SSH terminal, provider/region selectors, backup config                  |
| `src/components/billing/`       | Payment forms, transaction history, invoice views, PurchaseEgressCreditsDialog                     |
| `src/components/support/`       | Ticket creation, conversation threads (including internal notes, copy/mark-private, CSAT, and attachments), admin macros/departments, status/priority badges, admin ticket view |
| `src/components/organizations/` | Org management, member lists, resource tables, invitation flows                    |
| `src/components/settings/`      | User profile, 2FA setup, API key management & rotation, role wizard, team settings, session/device management (the Sessions panel lives in `src/pages/Settings.tsx` → Security tab) |
| `src/components/Dashboard/`     | Dashboard widgets (Frame metric strip, Frame quick actions / fleet DataGrid / hosting Items / Timeline activity, MonthlyResetIndicator) |
| `src/components/layouts/`       | Page layout wrappers — PageHero, ContentCard, PageHeader, StatsGrid (legacy; prefer shared/stat-card) |
| `src/components/api-docs/`      | Helpers for authenticated `/api-docs` — RequestBuilder, ResponseViewer, ApiKeyInput |
| `src/pages/docs/`               | Public documentation CMS UI (DocsShell, article views); API explorer lives at `/api-docs` |
| `src/components/home/`          | Landing page sections — HomeHeroGlobe, HomeStage, HomeConsoleStage, HomeFeatures, HomeStats, motion, etc. |
| `src/components/marketing/`     | Marketing page components — MarketingHero                                          |
| `src/components/terminal/`      | Terminal workspace — TerminalPanel (plain Card header), TerminalEmptyState, TerminalErrorScreen, TerminalLoadingScreen, TerminalPageHeader |
| `src/components/notes/`         | Notes board — NotesBoard (kanban-style), OrganizationNotesSection                  |
| `src/components/regions/`       | Public `/regions` globe + ranking — RegionGlobeCanvas, country flags |
| `src/components/data-table/`    | Shared DataTable primitive — `DataTable.tsx`, FilterSidebar, BulkActionBar; TanStack Table + shadcn. Memoize row data (no `data ?? []` per render); Selects in overflow containers use `position="popper"` |
| `src/components/data-grid/`     | ReUI data-grid — column header/filter/visibility, pagination, virtualized and dnd table variants   |
| `src/components/reui/`          | ReUI primitives adopted app-wide — alert, badge, filters, frame, icon-tile, number-field, stepper, timeline |
| `src/components/*-block.tsx`    | Root-level composition tier (~17 files) — hero, header, footer, pricing, stats, dashboard, auth, error, empty-states, command-palette, ai-chat, cta, faqs, features, page-header, status, app-shell |
| `src/components/SSHKeys/`       | SSH key management, Linode sync                                                    |
| `src/components/admin/blog/`    | Blog admin CMS — BlogCategoryManager, BlogPostManager (with @7ovr/blog-3 layout integration) |
| `src/components/admin/billing/` | Admin billing panels — BillingDashboard, BillingOverview, BillingInvoices, BillingTransactions, EgressBilling, VolumePricing, BillingDisputes, BillingDunning, BillingAnalytics, CreateRefundDialog |
| `src/components/admin/email/`   | Email template management — EmailTemplateEditor, EmailTemplateList, EmailTemplatesManager |
| `src/components/admin/documentation/` | Documentation admin — DocumentationArticleManager, DocumentationCategoryManager, DocumentationManager |
| `src/components/admin/networking/` | Networking admin — FirewallManager, IPAddressTable, IPAssignPanel, IPSharePanel, VLANTable, IPv6RangeRdnsEditor |
| `src/components/admin/rate-limit-monitoring/` | Rate limit admin — OverviewTab, OverridesTab, ConfigurationTab, ViolationsTab, UserTypesTab |
| `src/components/admin/security/` | Security workspace rails (metrics, IP activity, traffic, accounts). IP Activity status is `fraud_ip_decisions`, not rate-limit IP rules |
| `src/components/admin/FraudCheckList.tsx` | FraudLabsPro workspace — Overview, Checks, IP Decisions, Configuration (Allow / Block / Trust) |
| `src/components/hosting/`    | Hosting detail UI — HostingHero and pluggable app managers (WordPress, Joomla, Generic) routed via `AppManagerRouter` |

> The admin sidebar is driven by `src/lib/adminNavigation.ts` (path-based section groups + icons). Support includes Tickets, Departments, and Contact Management; Compute includes Servers, Networking, StackScripts, Regions (Access/Labels/Assignment tabs), Category Mappings, Providers, Linode Account, App Platform, Service Requests, and Provisioning Queue; Communications includes Announcements, Email Templates, Notification Queue, Discord, and Slack; System covers Product Availability, Security, Maintenance, Theme, Automation, Reports, Activity. Consumed by `src/components/AppSidebar.tsx`. Customer portal: **Cloud** is the Linode compute group (VPS, App Platform, Firewalls, Volumes, Reserved IPs, SSH Keys). App Platform is a Cloud sibling, not a top-level rail item. Web Hosting stays its own product.

---

## Key Frontend Hooks

| Hook                          | Purpose                                  |
| ----------------------------- | ---------------------------------------- |
| `use-mobile.ts` / `.tsx`      | Mobile device detection                  |
| `use-orientation.tsx`         | Screen orientation tracking              |
| `use-virtual-keyboard.tsx`    | Virtual keyboard detection               |
| `use-mobile-animations.tsx`   | Reduced-motion-aware mobile animations   |
| `use-mobile-navigation.tsx`   | Mobile-specific navigation patterns      |
| `use-mobile-performance.tsx`  | Performance optimization for mobile      |
| `usePrefersReducedMotion.ts`  | Reduced-motion media-query preference    |
| `usePublicRegions.ts`         | Public `/pricing/public-regions` catalog (10 min staleTime) |
| `use-copy-to-clipboard.ts`    | Clipboard copy with feedback state       |
| `use-form-persistence.tsx`    | Form state persistence across navigation |
| `useCategoryMappings.ts`      | White-label category mapping hooks       |
| `useEnhanceAdmin.ts`          | Enhance admin status hooks               |
| `useEnhanceFleetAdmin.ts`     | Enhance fleet administration hooks       |
| `useHosting.ts`               | Hosting subscription hooks               |
| `useLinodeCapacity.ts`        | Linode region/plan capacity lookups      |
| `useNetworkingQueries.ts`     | Centralized VPS networking queries (keeps tab panels mounted) |
| `useNotes.ts`                 | Personal/org notes hooks                 |
| `useOpenclawChat.ts`          | OpenClaw hosting chat bridge             |
| `useSupportTickets.ts`        | Support ticket queries and mutations     |
| `useAutoRefreshInterval.ts`   | Persisted auto-refresh cadence for admin polling surfaces (support queue, operations cockpit) |
| `useTheme.ts`                 | Theme preference hooks                   |
| `useSiteStatus.ts`            | Site status and maintenance mode hooks   |

### Motion / page transitions

- **Homepage:** scroll reveals via `src/components/home/motion.ts` + framer-motion.
- **`/regions`:** informational region directory + globe rotate-to-pin via `RegionGlobeCanvas`; select a city from the list/directory/globe to focus it. The browser RTT speed test was removed (Akamai retired the `speedtest.*.linode.com` probe fleet in 2026 — every probe host stopped answering).
- **Routes:** no route-level page transitions — pathname swaps are instant for guest and portal.
- **Support chat:** open/close has no cover/reveal overlay; panel still uses a light spring mount.

---

> **Back to**: [Docs index](README.md)
