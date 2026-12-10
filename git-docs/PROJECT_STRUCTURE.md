# Project Structure

Complete directory tree for the SkyPanelV2 repository.

> **Back to**: [Docs index](README.md)

---

```
skypanelv2/
├── api/                                      # Backend API (Express 4 + TypeScript, ESM)
│   ├── config/
│   │   ├── dotenv.ts
│   │   └── index.ts
│   ├── lib/
│   │   ├── activityFilters.ts                  # Activity log filter logic
│   │   ├── animalSuffix.ts                     # Random label generation
│   │   ├── authCookies.ts
│   │   ├── caddyfileSafe.ts                    # App Platform Caddyfile token allowlists
│   │   ├── clientBaseUrl.ts                    # Client base URL resolution
│   │   ├── contentType.ts
│   │   ├── crypto.ts                           # AES-256 encrypt/decrypt
│   │   ├── database.ts                         # PostgreSQL query/transaction helpers (raw pg)
│   │   ├── diagnostics.ts                      # System diagnostics
│   │   ├── errorHandling.ts
│   │   ├── hostingBackups.ts                   # Hosting backup helpers
│   │   ├── hostingDatabaseQuota.ts
│   │   ├── hostingEnhanceOrg.ts                # Enhance org resolution helpers
│   │   ├── hostingRouteHelpers.ts              # Hosting route shared logic
│   │   ├── htmlNonce.ts
│   │   ├── ipDetection.ts                      # Client IP resolution
│   │   ├── ipv6.ts                             # IPv6 address utilities
│   │   ├── pgListenHeartbeat.ts                # PG LISTEN heartbeat
│   │   ├── platformAgentProtocol.ts            # Frozen agent job/event contract
│   │   ├── platformCompose.ts                  # Shared compose rewrite (control plane + agent)
│   │   ├── providerRegions.ts                  # Region filtering logic
│   │   ├── rdnsHostname.ts                     # VPS PTR + App Platform hostname zone (DB then env)
│   │   ├── providerTokens.ts                   # Provider API token resolution
│   │   ├── rescueKey.ts                        # Rescue-mode SSH keypair generation/encryption
│   │   ├── secureRandom.ts                     # Cryptographically secure random generation
│   │   ├── security.ts
│   │   ├── spaSocialMeta.ts                    # SPA social meta tag injection
│   │   ├── ticketAttachmentConfig.ts
│   │   ├── unwrapItems.ts                      # Response item unwrapping
│   │   ├── validation.ts
│   │   ├── whiteLabel.ts                       # White-label category mapping
│   │   └── wsAuth.ts
│   ├── middleware/
│   │   ├── auth.ts
│   │   ├── csrfProtection.ts                   # CSRF token middleware
│   │   ├── fraudGate.ts                        # Per-request source-block gate (fraud_ip_decisions)
│   │   ├── hostUtils.ts
│   │   ├── hosting.ts                          # Hosting feature gating middleware
│   │   ├── permissions.ts                      # Organization-based RBAC
│   │   ├── rateLimiting.ts                     # Tiered rate limiting + headers (user/org/API-key; IP blocks live in fraudGate)
│   │   ├── requireHttps.ts                     # Force HTTPS in production
│   │   ├── security.ts
│   │   ├── sseAuth.ts
│   │   └── vpsHosting.ts
│   ├── routes/
│   │   ├── admin/
│   │   │   ├── activity.ts
│   │   │   ├── announcements.ts
│   │   │   ├── appPlatform.ts                  # App Platform admin (plans, store, fleet, health, GitHub, rDNS)
│   │   │   ├── apiKeys.ts
│   │   │   ├── automation.ts                   # Panel cron catalog (list/pause/run/history/self-test)
│   │   │   ├── billing.ts                      # Admin billing management
│   │   │   ├── invoiceLedger.ts                # Invoice line items / payments
│   │   │   ├── blog.ts
│   │   │   ├── categoryMappings.ts             # White-label category CRUD
│   │   │   ├── contact.ts
│   │   │   ├── dashboard-widgets.ts            # Per-staff cockpit layout, summary, items
│   │   │   ├── documentation.ts
│   │   │   ├── egress.ts
│   │   │   ├── emailTemplates.ts               # Email template CRUD
│   │   │   ├── notificationsQueue.ts           # Outbound email queue (not /api/notifications SSE)
│   │   │   ├── enhance.ts                      # Admin Enhance hosting operations
│   │   │   ├── enhanceServers.ts
│   │   │   ├── faq.ts
│   │   │   ├── fraud.ts                        # Fraud detection management
│   │   │   ├── github.ts                       # Admin GitHub integration
│   │   │   ├── index.ts
│   │   │   ├── linode.ts
│   │   │   ├── networking.ts
│   │   │   ├── organizations.ts
│   │   │   ├── plans.ts
│   │   │   ├── platform.ts                     # Platform settings
│   │   │   ├── providers.ts
│   │   │   ├── rateLimits.ts                   # Rate limit configuration
│   │   │   ├── refunds.ts                      # Refund management
│   │   │   ├── coupons.ts                      # Promotional coupon CRUD
│   │   │   ├── taxRules.ts                     # Tax rule CRUD
│   │   │   ├── reports.ts                      # Period-over-period admin reports
│   │   │   ├── securityParity.ts               # 2FA policy, admin IP allowlist, panel backup
│   │   │   ├── reservedIpPricing.ts            # Reserved IP pricing admin
│   │   │   ├── servers.ts                      # Admin server operations
│   │   │   ├── serviceRequests.ts              # Staff service work queues
│   │   │   ├── provisioning.ts                 # Provisioning job queue (retry)
│   │   │   ├── sessions.ts
│   │   │   ├── slack-webhooks.ts               # Slack webhook CRUD
│   │   │   ├── sshKeys.ts
│   │   │   ├── stackscripts.ts
│   │   │   ├── supportChat.ts                  # Support chat sessions (AI)
│   │   │   ├── theme.ts
│   │   │   ├── tickets.ts                      # Admin support operations
│   │   │   ├── upstream.ts                     # Upstream provider config
│   │   │   ├── users.ts                        # Admin users + impersonation
│   │   │   ├── volumePricing.ts                # Admin volume billing operations
│   │   │   └── webhooks.ts
│   │   ├── apiKeys/                            # User API key routes
│   │   │   ├── create.ts                       # API key creation
│   │   │   ├── delete.ts                       # API key deletion
│   │   │   ├── index.ts
│   │   │   ├── list.ts                         # API key listing
│   │   │   └── middleware.ts                   # API key auth middleware
│   │   ├── platform/                           # App Platform customer + agent routes
│   │   │   ├── agent.ts                        # Enroll, bootstrap, bundle, unit
│   │   │   ├── apps.ts
│   │   │   ├── backups.ts                      # Linode backups enable/schedule/snapshot/restore
│   │   │   ├── billing.ts
│   │   │   ├── crons.ts
│   │   │   ├── deployments.ts
│   │   │   ├── domains.ts
│   │   │   ├── firewalls.ts                    # Per-server Cloud Firewall rules
│   │   │   ├── github.ts                       # Install URL, callback, webhook HMAC
│   │   │   ├── index.ts
│   │   │   ├── jobs.ts
│   │   │   ├── metrics.ts
│   │   │   ├── public.ts
│   │   │   ├── servers.ts
│   │   │   ├── store.ts
│   │   │   ├── volumes.ts                      # Host block storage volumes
│   │   │   └── webhooks.ts                     # Deploy webhook token management
│   │   ├── hosting/                            # Hosting route handlers
│   │   │   ├── apps.ts                         # Hosting applications
│   │   │   ├── backups.ts
│   │   │   ├── cron.ts                         # Cron job management
│   │   │   ├── databaseNormalizers.ts
│   │   │   ├── dns.ts                          # DNS management
│   │   │   ├── email.ts                        # Email account management
│   │   │   ├── ftp.ts                          # FTP account management
│   │   │   ├── joomla.ts                       # Joomla site management
│   │   │   ├── mysql.ts                        # MySQL database management
│   │   │   ├── node.ts                         # Node.js app management
│   │   │   ├── openclaw.ts                     # OpenClaw Gateway instance management + chat bridge init
│   │   │   ├── postgresql.ts
│   │   │   ├── public.ts                       # Public hosting status
│   │   │   ├── ssh.ts                          # Hosting SSH management
│   │   │   ├── ssl.ts                          # SSL certificate management
│   │   │   ├── store.ts                        # Hosting purchase/store
│   │   │   ├── web.ts                          # Website management
│   │   │   └── wordpress.ts                    # WordPress site management
│   │   ├── vps/                                # VPS route modules
│   │   │   ├── shared/
│   │   │   │   ├── types.ts
│   │   │   │   └── utils.ts
│   │   │   ├── activity.ts
│   │   │   ├── backups.ts
│   │   │   ├── disks.ts                        # Disk management
│   │   │   ├── firewalls.ts                    # Firewall management
│   │   │   ├── index.ts
│   │   │   ├── instances.ts                    # VPS CRUD, power, rebuild
│   │   │   ├── networking.ts
│   │   │   ├── plans.ts
│   │   │   ├── providers.ts
│   │   │   ├── rescue.ts                       # Rescue mode boot/exit
│   │   │   ├── stackscripts.ts
│   │   │   ├── stats.ts                        # VPS stats/endpoints
│   │   │   └── volumes.ts                      # Block storage volume CRUD/attach/detach/resize
│   │   ├── activities.ts                       # Activity logging
│   │   ├── activity.ts
│   │   ├── announcements.ts
│   │   ├── auth.ts
│   │   ├── blog.ts
│   │   ├── changelog.ts
│   │   ├── contact.ts
│   │   ├── documentation.ts
│   │   ├── egress.ts
│   │   ├── faq.ts
│   │   ├── firewalls/                           # Org-wide Cloud Firewall catalog (cross-product)
│   │   ├── health.ts                           # Health check endpoint
│   │   ├── invoices.ts                         # Invoice listing/detail
│   │   ├── notes.ts
│   │   ├── notifications.ts                    # SSE notification stream
│   │   ├── organizations.ts
│   │   ├── payments.ts                         # PayRam top-up intents + webhook
│   │   ├── pricing.ts                          # Public pricing data
│   │   ├── reservedIps.ts                      # Reserved IP management
│   │   ├── siteStatus.ts                       # Site status endpoint
│   │   ├── sshHttp.ts
│   │   ├── sshKeys.ts
│   │   ├── support.ts                          # Ticket CRUD, replies
│   │   ├── supportChat.ts                      # Support chat (AI SSE)
│   │   └── theme.ts
│   ├── services/
│   │   ├── egress/
│   │   │   └── egressUtils.ts                  # Egress calculation utilities
│   │   ├── providers/                          # Cloud provider abstraction layer
│   │   │   ├── API_DOCUMENTATION.md            # Provider API reference
│   │   │   ├── ARCHITECTURE.md                 # Provider architecture docs
│   │   │   ├── BaseProviderService.ts          # Shared provider logic
│   │   │   ├── CACHING.md                      # Provider caching strategy
│   │   │   ├── IProviderService.ts             # Provider interface contract
│   │   │   ├── LinodeProviderService.ts        # Linode implementation
│   │   │   ├── ProviderFactory.ts              # Provider instantiation
│   │   │   ├── README.md
│   │   │   ├── errorNormalizer.ts              # Provider error normalization
│   │   │   └── index.ts
│   │   ├── activityEmailService.ts             # Activity email notifications
│   │   ├── activityFeed.ts                     # Activity feed queries
│   │   ├── activityLogger.ts                   # Activity log recording
│   │   ├── adminDashboardItemService.ts        # Per-staff reminders, tasks, notes
│   │   ├── adminDashboardWidgetService.ts      # Per-staff cockpit layout + summary aggregates
│   │   ├── adminReportsService.ts              # Period-over-period admin reports
│   │   ├── apiKeyRateLimitOverrideService.ts
│   │   ├── authService.ts                      # JWT token management
│   │   ├── automationService.ts                # Panel cron catalog + run history
│   │   ├── betterStackService.ts               # Better Stack uptime integration
│   │   ├── billingCronService.ts               # 24h billing reminder cron
│   │   ├── billingService.ts                   # Hourly billing engine
│   │   ├── orderPricingService.ts              # Coupon + tax first-order pricing
│   │   ├── bruteForceProtectionService.ts      # Brute force lockout
│   │   ├── categoryMappingService.ts           # White-label categories
│   │   ├── changelogService.ts
│   │   ├── changelogSyncService.ts
│   │   ├── discordWebhookService.ts
│   │   ├── egressBillingService.ts             # Transfer pool tracking (monthly)
│   │   ├── egressCreditService.ts              # Pre-paid egress credit management
│   │   ├── egressHourlyBillingService.ts       # Hourly egress billing
│   │   ├── emailService.ts                     # Email with provider fallback
│   │   ├── notificationQueueService.ts         # Durable outbound email queue + worker
│   │   ├── emailTemplateService.ts             # Handlebars template rendering
│   │   ├── enhanceOnboardingService.ts         # Enhance site onboarding
│   │   ├── enhanceService.ts                   # Enhance API integration
│   │   ├── enhanceToggle.ts                    # Enhance feature toggle
│   │   ├── fraudIpDecisionService.ts           # Trusted/blocked FLP IP decisions (fraud_ip_decisions)
│   │   ├── fraudLabsProService.ts              # Fraud detection integration (v2 POST screen + feedback)
│   │   ├── githubService.ts                    # GitHub API integration
│   │   ├── hostingBillingService.ts            # Hosting subscription billing
│   │   ├── invitations.ts                      # Organization invitation logic
│   │   ├── invoiceService.ts                   # Invoice generation
│   │   ├── invoiceLedgerService.ts             # AR line items / tax / payments (no wallet debit)
│   │   ├── ipService.ts                        # IP address management
│   │   ├── linodeService.ts                    # Linode REST API wrapper
│   │   ├── linodeToggle.ts
│   │   ├── notes.ts
│   │   ├── notificationService.ts              # PG LISTEN/NOTIFY → EventEmitter
│   │   ├── openclawChatBridge.ts               # WebSocket bridge for OpenClaw Gateway chat
│   │   ├── openclawGateway.ts                  # OpenClaw Gateway protocol v4 client
│   │   ├── organizationRateLimitOverrideService.ts
│   │   ├── panelBackupService.ts               # Optional scheduled panel pg_dump
│   │   ├── platformAgentBridge.ts              # App Platform agent WSS (device token)
│   │   ├── platformAppService.ts
│   │   ├── platformBillingService.ts
│   │   ├── platformExecBridge.ts               # App console WS (cookie wsAuth)
│   │   ├── platformGithubService.ts            # GitHub App resolve (DB then env)
│   │   ├── platformHostLogHub.ts               # Single SSE hub for host log streaming
│   │   ├── platformJobs.ts
│   │   ├── platformProvisionService.ts
│   │   ├── platformSettingsService.ts          # Platform settings service
│   │   ├── platformStoreService.ts
│   │   ├── platformToggle.ts                   # App Platform runtime enable gate
│   │   ├── platformStatsService.ts             # Admin dashboard stats
│   │   ├── providerResourceCache.ts            # Cached provider data
│   │   ├── providerService.ts                  # Provider CRUD
│   │   ├── rateLimitConfigValidator.ts         # Rate limit config validation
│   │   ├── rateLimitMetrics.ts                 # Rate limit metrics collection
│   │   ├── rateLimitOverrideService.ts         # Per-user rate limit overrides
│   │   ├── refundService.ts                    # Refund processing
│   │   ├── resizePollerService.ts
│   │   ├── roles.ts                            # Role/permission management
│   │   ├── serviceRequestService.ts            # Service work queues
│   │   ├── provisioningQueueService.ts         # Durable provider job queue
│   │   ├── provisioningHandlers.ts             # Linode/Enhance lifecycle handlers
│   │   ├── securityParityService.ts            # 2FA policy, admin IP allowlist, panel backup settings
│   │   ├── sessionService.ts
│   │   ├── sshBridge.ts                        # WebSocket SSH terminal bridge
│   │   ├── sshHostKeys.ts
│   │   ├── supportDeskService.ts               # Departments, CSAT, guest tokens, avg first-response
│   │   ├── themeService.ts                     # Theme configuration
│   │   ├── ticketNotificationService.ts        # Ticket email notifications
│   │   ├── tokenBlacklistService.js            # Legacy JS token blacklist
│   │   ├── tokenBlacklistService.ts            # JWT token blacklist
│   │   ├── userNotificationPreferences.ts      # User notification settings
│   │   ├── volumeBillingService.ts             # Hourly volume billing engine
│   │   ├── volumeHelpers.ts                    # Volume create/attach/detach/resize/delete helpers
│   │   └── volumePricingService.ts             # Singleton volume_pricing config + rate math
│   ├── types/                                  # TypeScript type definitions
│   │   ├── linode-openapi.ts                   # Linode API type definitions
│   │   └── vercel.d.ts                         # Vercel type declarations
│   ├── app.ts                                  # Express app wiring, middleware, route registration
│   ├── index.ts
│   └── server.ts                               # HTTP server bootstrap, SSH/agent/console/OpenClaw-chat bridges, billing scheduler
│
├── agent/                                    # App Platform host agent (esbuild → dist/agent.mjs)
│   ├── src/index.ts                            # Jobs, Caddy rebuild, enroll
│   ├── stackscript.sh                          # First-boot StackScript body (no APP_PLATFORM_TAG UDF)
│   ├── skypanel-agent.service                  # Unit template; installed as gvpscloud-agent.service
│   └── package.json
│
├── src/                                      # Frontend (React 18 + Vite + TypeScript)
│   ├── assets/
│   │   └── react.svg
│   ├── components/
│   │   ├── Activity/
│   │   ├── AppServers/                         # App Platform components (table, wizard, deploy/GitHub/webhook cards, exec terminal)
│   │   ├── Dashboard/
│   │   │   ├── ActivityFeed3.tsx
│   │   │   └── MonthlyResetIndicator.tsx
│   │   ├── Hosting/
│   │   │   ├── HostingListToolbar.tsx
│   │   │   ├── HostingServiceExpansion.tsx
│   │   │   └── HostingServicesTable.tsx
│   │   ├── SSHKeys/
│   │   │   ├── DeleteSSHKeyDialog.tsx
│   │   │   └── SSHKeyForm.tsx
│   │   ├── VPS/                                # VPS creation wizard, SSH terminal
│   │   │   ├── ActiveHoursDisplay.tsx
│   │   │   ├── BackupConfiguration.tsx
│   │   │   ├── BulkDeleteModal.tsx
│   │   │   ├── CostSummary.tsx
│   │   │   ├── CreateVPSSteps.tsx
│   │   │   ├── LazyDeploymentSelection.tsx
│   │   │   ├── LazyOSSelection.tsx
│   │   │   ├── LazyStackScriptConfig.tsx
│   │   │   ├── LinodeConfiguration.tsx
│   │   │   ├── OSAccordionSelect.tsx
│   │   │   ├── PlanAccordionSelect.tsx
│   │   │   ├── ProviderAccordionSelect.tsx
│   │   │   ├── ProviderErrorDisplay.tsx
│   │   │   ├── ProviderSelector.tsx
│   │   │   ├── RebuildOSSelect.tsx
│   │   │   ├── RegionAccordionSelect.tsx
│   │   │   ├── RegionMultiSelect.tsx
│   │   │   ├── RegionSelector.tsx
│   │   │   ├── SSHKeyAccordionSelect.tsx
│   │   │   ├── SSHTerminal.tsx
│   │   │   ├── SearchableOptionSelect.tsx
│   │   │   ├── StackScriptAccordionSelect.tsx
│   │   │   ├── VpsBulkActionBar.tsx
│   │   │   ├── VpsListStats.tsx
│   │   │   ├── VpsListToolbar.tsx
│   │   │   ├── VpsTable.tsx
│   │   │   ├── sshHttpTransport.ts
│   │   │   └── sshTerminalUrl.ts
│   │   ├── admin/
│   │   │   ├── dashboard/                      # WiseCP cockpit widgets + stat strip
│   │   │   ├── billing/                        # Admin billing views (incl. AdminInvoicePreviewDialog)
│   │   │   ├── blog/                           # Blog admin (BlogPostManager, BlogPostWizard, BlogCategoryManager)
│   │   │   ├── documentation/                  # Documentation admin (3 files)
│   │   │   ├── email/                          # Email template admin (3 files)
│   │   │   ├── enhance-fleet/                  # Enhance multi-server cluster management (3 files)
│   │   │   ├── networking/                     # Networking admin (9 files)
│   │   │   ├── rate-limit-monitoring/          # Rate limit dashboard (12 files)
│   │   │   ├── AdminActivityLog.tsx
│   │   │   ├── AdminReportsPanel.tsx
│   │   │   ├── AdminHeroCard.tsx
│   │   │   ├── AdminSupportView.tsx
│   │   │   ├── TicketDepartmentManager.tsx
│   │   │   ├── AnnouncementsManager.tsx
│   │   │   ├── ApiKeysPanel.tsx
│   │   │   ├── CategoryManager.tsx
│   │   │   ├── CategoryMappingManager.tsx
│   │   │   ├── ConfirmationDialog.tsx
│   │   │   ├── ContactCategoryManager.tsx
│   │   │   ├── ContactMethodManager.tsx
│   │   │   ├── DiscordWebhooksManager.tsx
│   │   │   ├── EgressCreditManager.tsx
│   │   │   ├── EgressPackSettings.tsx
│   │   │   ├── EnhanceIntegrationCard.tsx
│   │   │   ├── EnhancePlanResourcesDialog.tsx
│   │   │   ├── EnhancePlans.tsx
│   │   │   ├── ErrorBoundary.tsx               # Error boundary wrapper
│   │   │   ├── FAQItemManager.tsx
│   │   │   ├── FeatureTogglesPanel.tsx
│   │   │   ├── FraudCheckList.tsx
│   │   │   ├── ImpersonationLoadingOverlay.tsx
│   │   │   ├── LoadingSpinner.tsx
│   │   │   ├── MaintenanceManager.tsx
│   │   │   ├── OptimizedList.tsx
│   │   │   ├── OrgRateLimitsPanel.tsx
│   │   │   ├── OrganizationManagement.tsx
│   │   │   ├── PlatformAvailabilityManager.tsx
│   │   │   ├── ProgressIndicator.tsx
│   │   │   ├── RefundList.tsx
│   │   │   ├── RegionAccessManager.tsx
│   │   │   ├── RegionLabelManager.tsx
│   │   │   ├── SSHKeyManagement.tsx
│   │   │   ├── SecurityControls.tsx            # Security workspace (rate limits, FraudLabsPro, org limits, API keys)
│   │   │   ├── security/                       # Security rails; IP Activity status from fraud_ip_decisions
│   │   │   │   ├── AccountsPanel.tsx
│   │   │   │   ├── IpActivityPanel.tsx
│   │   │   │   ├── SecurityMetricsRail.tsx     # FraudLabsPro today + registration/funding
│   │   │   │   ├── SecurityNavRail.tsx
│   │   │   │   ├── TrafficPanel.tsx
│   │   │   │   └── config.ts                   # Legacy ip-rules tab redirects to fraudlabspro
│   │   │   ├── SupportInbox.tsx
│   │   │   ├── SupportInboxToolbar.tsx
│   │   │   ├── UpdatesManager.tsx
│   │   │   ├── UserActionMenu.tsx
│   │   │   ├── UserBillingInfo.tsx
│   │   │   ├── UserEditModal.tsx
│   │   │   ├── UserHostingList.tsx
│   │   │   ├── UserHostingSubscriptions.tsx
│   │   │   ├── UserManagement.tsx
│   │   │   ├── UserManagementSkeleton.tsx
│   │   │   ├── UserProfileCard.tsx
│   │   │   ├── UserProfileModal.tsx
│   │   │   ├── UserVPSList.tsx
│   │   │   ├── VPSPlanRegionWizard.tsx
│   │   │   ├── VPSPlanWizard.tsx
│   │   │   └── index.ts
│   │   ├── api-docs/                           # Authenticated /api-docs helpers (RequestBuilder, …)
│   │   │   ├── ApiKeyInput.tsx
│   │   │   ├── RequestBuilder.tsx
│   │   │   └── ResponseViewer.tsx
│   │   ├── auth/
│   │   │   ├── AuthShell.tsx
│   │   │   └── PasswordField.tsx
│   │   ├── billing/                            # Customer portal billing (wallet, invoices, PayRam)
│   │   │   ├── BillingActions.tsx
│   │   │   ├── BillingHistoryTab.tsx
│   │   │   ├── BillingOverviewTab.tsx
│   │   │   ├── BillingStatCards.tsx
│   │   │   ├── BillingTransactionsTab.tsx
│   │   │   ├── BillingVolumesTab.tsx
│   │   │   ├── BillingVolumesTable.tsx
│   │   │   ├── InvoiceDocument.tsx
│   │   │   ├── CheckoutAdjustments.tsx         # Coupon code + tax country at checkout
│   │   │   ├── PurchaseEgressCreditsDialog.tsx
│   │   │   ├── VpsUptimeGrid.tsx
│   │   │   ├── billingStatus.tsx
│   │   │   └── useBillingData.ts
│   │   ├── data-grid/
│   │   │   ├── data-grid-column-filter.tsx
│   │   │   ├── data-grid-column-header.tsx
│   │   │   ├── data-grid-column-visibility.tsx
│   │   │   ├── data-grid-pagination.tsx
│   │   │   ├── data-grid-scroll-area.tsx
│   │   │   ├── data-grid-table-dnd-rows.tsx
│   │   │   ├── data-grid-table-dnd.tsx
│   │   │   ├── data-grid-table-virtual.tsx
│   │   │   ├── data-grid-table.tsx
│   │   │   └── data-grid.tsx
│   │   ├── data-table/                         # Shared DataTable primitive
│   │   │   ├── DataTable.tsx
│   │   │   ├── FilterSidebar.tsx
│   │   │   ├── BulkActionBar.tsx
│   │   │   ├── data-table-pagination.tsx
│   │   │   ├── data-table-skeleton.tsx
│   │   │   ├── data-table.tsx                  # re-exports DataTable
│   │   │   └── index.ts
│   │   ├── docs/                               # (empty — public explorer retired; CMS UI is under pages/docs/)
│   │   ├── home/                               # Landing page components
│   │   │   ├── illustrations/
│   │   │   ├── HomeAppArtifact.tsx
│   │   │   ├── HomeCatalogRack.tsx
│   │   │   ├── HomeConsoleStage.tsx
│   │   │   ├── HomeFaq.tsx
│   │   │   ├── HomeFeatures.tsx
│   │   │   ├── HomeFinalCta.tsx
│   │   │   ├── HomeHeroGlobe.tsx
│   │   │   ├── HomeHowItWorks.tsx
│   │   │   ├── HomeIntegrations.tsx
│   │   │   ├── HomePlatformCallout.tsx
│   │   │   ├── HomePricing.tsx
│   │   │   ├── HomeStackStrip.tsx
│   │   │   ├── HomeStage.tsx
│   │   │   ├── HomeStats.tsx
│   │   │   ├── HomeTestimonials.tsx
│   │   │   ├── HomeWriting.tsx
│   │   │   ├── HudStat.tsx
│   │   │   ├── homeScroller.ts
│   │   │   ├── illustrations/
│   │   │   └── motion.ts
│   │   ├── hosting/                            # Hosting route handlers
│   │   │   ├── app-managers/
│   │   │   ├── HostingHero.tsx
│   │   │   ├── Markdown.tsx
│   │   │   ├── OpenclawChat.tsx
│   │   │   └── OpenclawChatSidebar.tsx
│   │   ├── layouts/                            # Layout wrappers
│   │   │   ├── ContentCard.tsx
│   │   │   ├── PageHeader.tsx
│   │   │   ├── PageHero.tsx
│   │   │   ├── StatsGrid.tsx
│   │   │   └── index.ts
│   │   ├── marketing/
│   │   │   ├── CPFenceSecuredBadge.tsx
│   │   │   ├── BrandHero.tsx
│   │   │   ├── FraudLabsProSecuredBadge.tsx
│   │   │   ├── HostingPlanCard.tsx
│   │   │   ├── HostingPlanTable.tsx
│   │   │   ├── MarketingHero.tsx
│   │   │   ├── PlatformPlanTable.tsx
│   │   │   ├── PricingDataTable.tsx
│   │   │   └── VpsPlanTable.tsx
│   │   ├── notes/
│   │   │   ├── NotesBoard.tsx
│   │   │   └── OrganizationNotesSection.tsx
│   │   ├── organizations/
│   │   │   ├── OrganizationDetailView.tsx
│   │   │   ├── OrganizationEgressSection.tsx
│   │   │   ├── OrganizationResourceTables.tsx
│   │   │   ├── OrganizationsListView.tsx
│   │   │   └── columns.tsx
│   │   ├── regions/                            # Public /regions globe
│   │   │   ├── RegionGlobeCanvas.tsx
│   │   │   └── countryFlags.tsx
│   │   ├── reui/
│   │   │   ├── alert.tsx
│   │   │   ├── badge.tsx
│   │   │   ├── filters.tsx
│   │   │   ├── frame.tsx
│   │   │   ├── icon-tile.tsx
│   │   │   ├── number-field.tsx
│   │   │   ├── stepper.tsx
│   │   │   └── timeline.tsx
│   │   ├── settings/
│   │   │   ├── CreateRoleWizard.tsx
│   │   │   └── TeamSettings.tsx
│   │   ├── shared/
│   │   │   ├── frame.tsx
│   │   │   ├── icon-stack.tsx
│   │   │   ├── scrollspy.tsx
│   │   │   ├── stat-card.tsx
│   │   │   ├── stepper.tsx
│   │   │   └── timeline.tsx
│   │   ├── site/
│   │   │   └── SiteTopBar.tsx
│   │   ├── status/
│   │   │   └── StatusHistoryCard.tsx
│   │   ├── support/                            # Ticket management components
│   │   │   ├── shared/
│   │   │   ├── TicketDetailSheet.tsx
│   │   │   └── UserSupportView.tsx
│   │   ├── terminal/                           # Terminal/SSH components
│   │   │   ├── TerminalEmptyState.tsx
│   │   │   ├── TerminalErrorScreen.tsx
│   │   │   ├── TerminalLoadingScreen.tsx
│   │   │   ├── TerminalPageHeader.tsx
│   │   │   ├── TerminalPanel.tsx
│   │   │   ├── TerminalPromptLabel.tsx
│   │   │   ├── TerminalRule.tsx
│   │   │   └── index.ts
│   │   ├── ui/                                 # shadcn/ui base components (~50 files)
│   │   │   ├── AccordionSelect.tsx
│   │   │   ├── Pagination.tsx
│   │   │   ├── accordion.tsx
│   │   │   ├── alert-dialog.tsx
│   │   │   ├── alert.tsx
│   │   │   ├── avatar.tsx
│   │   │   ├── badge.tsx
│   │   │   ├── breadcrumb.tsx
│   │   │   ├── bubble.tsx
│   │   │   ├── button-group.tsx
│   │   │   ├── button-variants.ts
│   │   │   ├── button.tsx
│   │   │   ├── calendar.tsx
│   │   │   ├── card.tsx
│   │   │   ├── chart.tsx
│   │   │   ├── checkbox.tsx
│   │   │   ├── collapsible.tsx
│   │   │   ├── command.tsx
│   │   │   ├── date-picker.tsx
│   │   │   ├── dialog-stack.tsx
│   │   │   ├── dialog.tsx
│   │   │   ├── dropdown-menu.tsx
│   │   │   ├── empty.tsx
│   │   │   ├── field.tsx
│   │   │   ├── input-group.tsx
│   │   │   ├── input-otp.tsx
│   │   │   ├── input.tsx
│   │   │   ├── kbd.tsx
│   │   │   ├── label.tsx
│   │   │   ├── marker.tsx
│   │   │   ├── message-scroller.tsx
│   │   │   ├── message.tsx
│   │   │   ├── mobile-loading.tsx
│   │   │   ├── mobile-step-navigation.tsx
│   │   │   ├── navigation-menu.tsx
│   │   │   ├── popover.tsx
│   │   │   ├── progress.tsx
│   │   │   ├── rich-text-editor.tsx
│   │   │   ├── scroll-area.tsx
│   │   │   ├── select.tsx
│   │   │   ├── separator.tsx
│   │   │   ├── sheet.tsx
│   │   │   ├── sidebar.tsx
│   │   │   ├── skeleton.tsx
│   │   │   ├── sonner.tsx
│   │   │   ├── spinner.tsx
│   │   │   ├── status.tsx
│   │   │   ├── switch.tsx
│   │   │   ├── table.tsx
│   │   │   ├── tabs.tsx
│   │   │   ├── textarea.tsx
│   │   │   └── tooltip.tsx
│   │   ├── ActivityFeed.tsx                    # Activity feed component
│   │   ├── AnnouncementBanner.tsx              # Top announcement banner
│   │   ├── AppLayout.tsx                       # Main app shell with sidebar
│   │   ├── AppSidebar.tsx                      # Navigation sidebar
│   │   ├── BackToTopButton.tsx                 # Scroll-to-top button
│   │   ├── Empty.tsx                           # Empty state component
│   │   ├── ErrorBoundary.tsx                   # Error boundary wrapper
│   │   ├── FooterPartnerLinks.tsx              # Footer partner links
│   │   ├── GlobalTrackingScript.tsx            # Analytics tracking
│   │   ├── ImpersonationSidebarPanel.tsx       # Admin impersonation panel
│   │   ├── Logo.tsx                            # Brand logo component
│   │   ├── MarketingFooter.tsx                 # Public footer
│   │   ├── MarketingPageShell.tsx              # Marketing page wrapper
│   │   ├── NotFound.tsx                        # 404 page component
│   │   ├── NotificationDropdown.tsx            # Notification bell dropdown
│   │   ├── PublicLayout.tsx                    # Public page layout
│   │   ├── ScrollToTop.tsx                     # Route scroll reset
│   │   ├── VPSInfrastructureCard.tsx           # VPS infrastructure card
│   │   ├── ai-chat-block.tsx
│   │   ├── app-shell-block.tsx
│   │   ├── auth-block.tsx
│   │   ├── command-palette-block.tsx
│   │   ├── cta-block.tsx
│   │   ├── dashboard-block.tsx
│   │   ├── empty-states-block.tsx
│   │   ├── error-block.tsx
│   │   ├── faqs-block.tsx
│   │   ├── features-block.tsx
│   │   ├── footer-block.tsx
│   │   ├── header-block.tsx
│   │   ├── hero-block.tsx
│   │   ├── nav-user.tsx                        # User menu nav
│   │   ├── page-header-block.tsx
│   │   ├── pricing-block.tsx
│   │   ├── stats-block.tsx
│   │   └── status-block.tsx
│   ├── contexts/
│   │   ├── AuthContext.tsx                     # Authentication state + JWT
│   │   ├── BreadcrumbContext.tsx               # Navigation breadcrumbs
│   │   ├── ImpersonationContext.tsx            # Admin impersonation state
│   │   └── ThemeContext.tsx                    # Theme management
│   ├── hooks/                                  # Reusable React hooks
│   │   ├── use-copy-to-clipboard.ts
│   │   ├── use-form-persistence.tsx
│   │   ├── use-mobile-animations.tsx
│   │   ├── use-mobile-navigation.tsx
│   │   ├── use-mobile-performance.tsx
│   │   ├── use-mobile.ts
│   │   ├── use-mobile.tsx
│   │   ├── use-orientation.tsx
│   │   ├── use-virtual-keyboard.tsx
│   │   ├── useCategoryMappings.ts
│   │   ├── useEnhanceAdmin.ts
│   │   ├── useEnhanceFleetAdmin.ts
│   │   ├── useHosting.ts
│   │   ├── useLinodeCapacity.ts
│   │   ├── useNetworkingQueries.ts
│   │   ├── useNotes.ts
│   │   ├── useOpenclawChat.ts
│   │   ├── usePrefersReducedMotion.ts
│   │   ├── useSiteStatus.ts
│   │   ├── useSupportTickets.ts
│   │   └── useTheme.ts
│   ├── lib/
│   │   ├── activeHoursUtils.ts                 # Active hours calculation
│   │   ├── activityVisuals.ts
│   │   ├── adminNavigation.ts
│   │   ├── api.ts                              # Axios API client + auto-logout
│   │   ├── apiDocsShared.tsx                   # Shared API docs data/components
│   │   ├── apiDocsTryIt.ts                     # API docs try-it functionality
│   │   ├── apiRouteManifest.ts                 # Auto-generated API route catalog
│   │   ├── authCookies.ts
│   │   ├── billingUtils.ts                     # Billing calculation helpers
│   │   ├── brand.ts                            # Branding utilities
│   │   ├── breadcrumbs.ts                      # Breadcrumb helpers
│   │   ├── color.ts                            # Color utilities
│   │   ├── csv.ts
│   │   ├── errorHandling.ts
│   │   ├── formatters.ts                       # Number/date formatters
│   │   ├── generatePassword.ts
│   │   ├── hostingDatabaseLimit.ts
│   │   ├── hostingPlanFeatures.ts              # Hosting plan feature maps
│   │   ├── hostingTabs.ts
│   │   ├── impersonationSession.ts             # Impersonation session helpers
│   │   ├── invoiceTheme.ts                     # Invoice PDF theming
│   │   ├── metricsFormat.ts
│   │   ├── osGroupUtils.ts                     # OS grouping utilities
│   │   ├── pricingFormat.ts
│   │   ├── providerErrors.ts                   # Provider error mapping
│   │   ├── regionCoordinates.ts                # Region coordinate data
│   │   ├── runtimeBootstrap.ts                 # Runtime bootstrap data
│   │   ├── supportAdminTickets.ts              # Support admin ticket helpers
│   │   ├── supportTicketDisplay.ts             # Ticket display utilities
│   │   ├── timezones.ts                        # Timezone utilities
│   │   ├── toast.ts
│   │   ├── utils.ts
│   │   ├── validation.ts
│   │   ├── vpsLabelGenerator.ts                # VPS name/label generation
│   │   ├── vpsStepConfiguration.ts             # VPS wizard step config
│   │   └── vpsTabs.ts
│   ├── pages/                                  # Route page components
│   │   ├── VPSDetail/                          # VPS detail sub-components
│   │   │   ├── ActivityTab.tsx
│   │   │   ├── BackupsTab.tsx
│   │   │   ├── FirewallTab.tsx
│   │   │   ├── NetworkingTab.tsx
│   │   │   ├── NotesTab.tsx
│   │   │   ├── OverviewTab.tsx
│   │   │   └── types.ts
│   │   ├── admin/
│   │   │   ├── AdminAppPlatformSection.tsx
│   │   │   ├── AdminAutomationSection.tsx
│   │   │   ├── appplatform/                    # Plans, Store, Fleet, Billing, Health
│   │   │   ├── AdminActivityLogSection.tsx
│   │   │   ├── AdminAnnouncementsSection.tsx
│   │   │   ├── AdminBillingSection.tsx
│   │   │   ├── AdminInvoicesSection.tsx
│   │   │   ├── AdminInvoiceDetail.tsx
│   │   │   ├── AdminBlogCategoriesSection.tsx
│   │   │   ├── AdminBlogPostsSection.tsx
│   │   │   ├── AdminCategoryMappingsSection.tsx
│   │   │   ├── AdminContactManagementSection.tsx
│   │   │   ├── AdminDashboardOpsConsole.tsx
│   │   │   ├── AdminDiscordWebhooksSection.tsx
│   │   │   ├── AdminDocumentationSection.tsx
│   │   │   ├── AdminEgressCreditsSection.tsx
│   │   │   ├── AdminEmailTemplatesSection.tsx
│   │   │   ├── AdminNotificationQueueSection.tsx
│   │   │   ├── AdminEnhanceHostingSection.tsx
│   │   │   ├── AdminEnhancePlansSection.tsx
│   │   │   ├── AdminEnhanceSubscriptionsSection.tsx
│   │   │   ├── AdminFaqSection.tsx
│   │   │   ├── AdminFeatureTogglesSection.tsx
│   │   │   ├── AdminLinodeAccountSection.tsx
│   │   │   ├── AdminMaintenanceSection.tsx
│   │   │   ├── AdminNetworkingSection.tsx
│   │   │   ├── AdminOrganizationsSection.tsx
│   │   │   ├── AdminPlatformSection.tsx
│   │   │   ├── AdminProvidersSection.tsx
│   │   │   ├── AdminRefundSection.tsx
│   │   │   ├── AdminCouponsSection.tsx
│   │   │   ├── AdminTaxRulesSection.tsx
│   │   │   ├── AdminRegionLabelsSection.tsx
│   │   │   ├── AdminRegionsSection.tsx
│   │   │   ├── AdminReportsSection.tsx
│   │   │   ├── AdminSecuritySection.tsx
│   │   │   ├── AdminServersSection.tsx
│   │   │   ├── AdminServiceRequestsSection.tsx
│   │   │   ├── AdminProvisioningSection.tsx
│   │   │   ├── AdminSshKeysSection.tsx
│   │   │   ├── AdminStackScriptsSection.tsx
│   │   │   ├── AdminSupportSection.tsx
│   │   │   ├── AdminTicketDepartmentsSection.tsx
│   │   │   ├── AdminThemeSection.tsx
│   │   │   ├── AdminUserDetail.tsx
│   │   │   ├── AdminUsersSection.tsx
│   │   │   ├── AdminVolumePricingSection.tsx
│   │   │   └── AdminVpsPlansSection.tsx
│   │   ├── blog/                               # Public blog pages
│   │   │   ├── components/
│   │   │   ├── lib/
│   │   │   ├── Blog.tsx
│   │   │   ├── BlogPost.tsx
│   │   │   └── BlogShell.tsx
│   │   ├── docs/                               # Operational & feature documentation
│   │   │   ├── components/
│   │   │   ├── lib/
│   │   │   ├── DocsShell.tsx
│   │   │   └── Documentation.tsx
│   │   ├── hosting-detail/                     # Hosting detail tabs
│   │   │   ├── ssl-tab/                        # SSL sub-components
│   │   │   ├── web-tab/                        # Web sub-components (17 files)
│   │   │   ├── AppsTab.tsx
│   │   │   ├── BackupsTab.tsx
│   │   │   ├── CronJobDialog.tsx
│   │   │   ├── CronTab.tsx
│   │   │   ├── DatabaseConnectionInfo.tsx
│   │   │   ├── DatabaseTab.tsx
│   │   │   ├── DnsTab.tsx
│   │   │   ├── EmailTab.tsx
│   │   │   ├── FtpTab.tsx
│   │   │   ├── MysqlTab.tsx
│   │   │   ├── NodeTab.tsx
│   │   │   ├── OverviewTab.tsx
│   │   │   ├── PostgresqlPanel.tsx
│   │   │   ├── RuntimeTab.tsx
│   │   │   ├── SshKeysTab.tsx
│   │   │   ├── SslTab.tsx
│   │   │   ├── WebTab.tsx
│   │   │   └── cronUtils.ts
│   │   ├── vps-detail/                         # VPS detail sub-components (lowercase dir)
│   │   │   ├── RecoveryCheatsheet.tsx          # Rescue-mode recovery command cheatsheet
│   │   │   ├── VPSDisksTab.tsx
│   │   │   └── VolumesTab.tsx                  # Per-VPS block storage volumes tab
│   │   ├── AboutUs.tsx
│   │   ├── AcceptInvitation.tsx
│   │   ├── Activity.tsx
│   │   ├── app-platform/                        # App Platform portal (list, new, store, server + app detail)
│   │   ├── Admin.tsx
│   │   ├── ApiDocs.tsx
│   │   ├── Billing.tsx
│   │   ├── BillingPaymentCancel.tsx
│   │   ├── BillingPaymentSuccess.tsx
│   │   ├── Blocked.tsx                         # Account-blocked / fraud-gate page
│   │   ├── Changelog.tsx
│   │   ├── Contact.tsx
│   │   ├── Dashboard.tsx
│   │   ├── Documentation.tsx
│   │   ├── EgressCredits.tsx
│   │   ├── FAQ.tsx
│   │   ├── ForgotPassword.tsx
│   │   ├── Homepage.tsx
│   │   ├── Hosting.tsx
│   │   ├── HostingDetail.tsx
│   │   ├── HostingMarketing.tsx
│   │   ├── HostingStore.tsx
│   │   ├── InvoiceDetail.tsx
│   │   ├── Login.tsx
│   │   ├── Maintenance.tsx
│   │   ├── Notes.tsx
│   │   ├── Organizations.tsx
│   │   ├── Pricing.tsx
│   │   ├── PrivacyPolicy.tsx
│   │   ├── Regions.tsx
│   │   ├── Register.tsx
│   │   ├── ResetPassword.tsx
│   │   ├── SSHKeys.tsx
│   │   ├── Settings.tsx
│   │   ├── Status.tsx
│   │   ├── Support.tsx
│   │   ├── TermsOfService.tsx
│   │   ├── TransactionDetail.tsx
│   │   ├── VPS.tsx                             # VPS list
│   │   ├── VPSDetail.tsx                       # VPS detail view
│   │   ├── VerifyEmail.tsx
│   │   └── Volumes.tsx                         # Cross-VPS block storage volumes page
│   ├── services/
│   │   ├── adminEmailTemplateService.ts
│   │   ├── categoryMappingService.ts           # White-label categories
│   │   ├── egressService.ts
│   │   ├── ipamService.ts
│   │   ├── notesService.ts
│   │   ├── paymentService.ts
│   │   └── supportTicketsService.ts
│   ├── styles/                                 # Page-specific CSS
│   │   ├── auth.css
│   │   ├── dashboard.css
│   │   ├── home.css
│   │   └── terminal-fx.css
│   ├── theme/
│   │   └── presets.ts                          # Theme preset definitions (shared radius: "0" — global square corners)
│   ├── types/                                  # TypeScript type definitions
│   │   ├── api.ts                              # Axios API client + auto-logout
│   │   ├── categoryMappings.ts                 # White-label category CRUD
│   │   ├── changelog.ts
│   │   ├── contact.ts
│   │   ├── documentation.ts
│   │   ├── faq.ts
│   │   ├── notes.ts
│   │   ├── organizations.ts
│   │   ├── provider.ts
│   │   ├── react-table.d.ts
│   │   ├── support.ts                          # Ticket CRUD, replies
│   │   └── vps.ts
│   ├── App.tsx
│   ├── index.css                               # Global styles + Tailwind imports (--radius / --radius-* = 0)
│   ├── main.tsx                                # React DOM entry point
│   └── vite-env.d.ts                           # Vite type declarations
│
├── migrations/                               # Sequential PostgreSQL migrations (001–189; 180–181 reserved)
│   ├── 001_initial_schema.sql
│   ├── 002_relax_activity_logs_constraint.sql
│   ├── 003_remove_legacy_container_artifacts.sql
│   ├── …                                        # 004–166 — see DATABASE.md for the full migration table
│   └── 167_platform_wallet_doc_rewording.sql
│
├── scripts/                                  # Node.js utility scripts
│   ├── lib/
│   │   ├── api-docs-surface.mjs                # Customer API allowlist (audit / OpenAPI)
│   │   └── database.js                         # Shared script DB helper
│   ├── README.md
│   ├── apply-single-migration.js               # Apply one migration file
│   ├── apply-stackscript-migration.js          # StackScript data migration
│   ├── audit-api-docs.mjs                      # API docs coverage audit
│   ├── check-admin-users.js                    # Verify admin users
│   ├── check-migration.js                      # Migration status check
│   ├── check-platform-settings.js              # Check platform settings
│   ├── clean-migration.js                      # Clean up migration state
│   ├── create-test-admin.js                    # Create test admin user
│   ├── ensure-admin-user.js                    # Ensure admin exists
│   ├── fix-provider-encryption.js              # Re-encrypt provider tokens
│   ├── gen-openapi.mjs
│   ├── generate-encryption-key.js              # Generate AES encryption key
│   ├── generate-ssh-secret.js                  # Generate SSH encryption key
│   ├── migrate-backup-pricing-data.js          # Backup pricing migration
│   ├── migrate-vps-plan-type-class.js          # VPS plan type migration
│   ├── migrate-vps-provider-data.js            # VPS provider data migration
│   ├── promote-to-admin.js                     # Promote user to admin
│   ├── reseed-faq.js                           # Reseed FAQ content
│   ├── reset-database.js                       # Interactive DB reset
│   ├── run-migration.js                        # Apply pending migrations
│   ├── seed-branding.js                        # Seed brand configuration
│   ├── update-admin-password.js                # Update admin password
│   ├── verify-active-org-column.js             # Verify active org column
│   ├── verify-admin-status.js                  # Check admin status
│   └── verify-env.js                           # Validate environment config
│
├── tests/                                    # Vitest unit + integration specs
│   ├── fixtures/
│   │   └── fraudResponses.ts
│   ├── integration/
│   │   ├── admin.fraud-review.test.ts
│   │   ├── auth.fraud.test.ts
│   │   └── payments.fraud.test.ts
│   ├── unit/                                  # 101 specs — fraud suite plus platform, tickets, egress, auth, …
│   │   ├── adminTicketMacrosRouteOrder.test.ts
│   │   ├── authSecurityHardening.test.ts
│   │   ├── bruteForceProtectionService.test.ts
│   │   ├── cronValidation.test.ts
│   │   ├── fraudGate.test.ts
│   │   ├── fraudIpDecisionService.test.ts
│   │   ├── fraudLabsProService.test.ts
│   │   ├── handleProviderErrorStatusMapping.test.ts
│   │   ├── platformDeployWebhook.test.ts
│   │   ├── platformHostLogHub.test.ts
│   │   ├── platformHostLogs.test.ts
│   │   ├── platformHostLogStreamFreeze.test.ts
│   │   ├── scrubProviderErrorMessage.test.ts
│   │   ├── ticketAttachmentConfig.test.ts
│   │   └── walletRace.test.ts
│   └── setup.ts
│
├── cli/                                      # `skypanel` admin TUI (Bun + Ink)
│   ├── components/
│   │   ├── App.tsx
│   │   ├── ConfirmDialog.tsx                   # Destructive action confirmation
│   │   ├── DataTable.tsx                       # Scrollable list with columns and search
│   │   ├── DetailPanel.tsx                     # Key-value detail view with action buttons
│   │   ├── FormDialog.tsx                      # Modal form for inputs
│   │   ├── Sidebar.tsx                         # Navigation sidebar (1-9 screen keys)
│   │   ├── StatusBar.tsx                       # Connection info bar
│   │   └── Toast.tsx                           # Success/error notifications
│   ├── lib/
│   │   ├── client.ts
│   │   └── config.ts
│   ├── screens/
│   │   ├── BillingScreen.tsx                   # Billing and transactions
│   │   ├── BlogScreen.tsx                      # Blog CMS
│   │   ├── HostingScreen.tsx                   # Hosting subscription management
│   │   ├── MetricsScreen.tsx                   # Dashboard / platform overview
│   │   ├── OrgsScreen.tsx                      # Organization management
│   │   ├── PlatformScreen.tsx                  # Platform controls
│   │   ├── TicketsScreen.tsx                   # Support ticket management
│   │   ├── UsersScreen.tsx                     # User management
│   │   └── VpsScreen.tsx                       # Server power control
│   ├── bun.lock
│   ├── package.json
│   ├── skypanel.tsx                            # Entry point: validate config, test API, boot renderer
│   ├── theme.ts
│   └── tsconfig.json
│
├── git-docs/                                 # Internal engineering documentation
│   ├── dependency/
│   │   ├── analysis.md
│   │   └── review.md
│   ├── features/                               # Feature deep-dive specifications
│   │   ├── api-key-rotation.md
│   │   ├── enhance-hosting-coverage.md
│   │   ├── linode-coverage-matrix.md
│   │   ├── linode-feature-roadmap.md
│   │   ├── notification-consolidation.md
│   │   ├── session-management.md
│   │   ├── ticket-attachment-malware-scanning.md
│   │   ├── volumes-user-flow.md
│   │   └── vps-rescue-mode.md
│   ├── operational/
│   │   ├── infrastructure-verification.md
│   │   ├── migration-verification.md
│   │   ├── pre-release-verification.md
│   │   ├── production-checklist.md
│   │   └── rollout-checklist.md
│   ├── security/
│   │   ├── POLICY.md
│   │   └── XSS_PROTECTION.md
│   ├── ARCHITECTURE.md                         # Provider architecture docs
│   ├── BACKEND.md
│   ├── CLI.md
│   ├── DATABASE.md
│   ├── DEPLOYMENT.md
│   ├── DEVELOPMENT.md
│   ├── EGRESS_BILLING.md
│   ├── FEATURES.md
│   ├── FRONTEND.md
│   ├── PROJECT_STRUCTURE.md                    # This file
│   ├── README.md
│   └── SECURITY.md
│
├── repo-docs/                                # Vendor API dumps and integration notes
│   ├── shadcn-ui-docs/                         # shadcn/ui reference docs (~20 .mdx files)
│   │   └── … (10 files)
│   ├── ADMIN_COMPONENTS.md
│   ├── ADMIN_TROUBLESHOOTING.md
│   ├── ENVIRONMENT_VARIABLES.md
│   ├── enhance-integration.md
│   ├── enhance-oas3-api.yaml                   # Enhance API spec (OAS 3)
│   └── linode-openapi.json                     # Linode API spec
│
├── docs/                                     # Public-facing material (legal, generated OpenAPI spec)
│   ├── legal/
│   │   ├── privacy-policy.txt
│   │   └── terms-of-service.txt
│   ├── README.md
│   ├── openapi.json
│   └── openapi.yaml
│
├── public/                                   # Static assets served by Vite
│   ├── OpenCode Brand Assets/
│   │   ├── Logo/                               # (4 files: dark/light PNG+SVG)
│   │   ├── Wordmark/                           # (4 files: dark/light PNG+SVG)
│   │   └── Wordmark Simple/
│   ├── files/
│   │   ├── gvps-logo-black.svg
│   │   └── gvps-logo-white.svg
│   ├── new-logo/
│   │   ├── apple-touch-icon.png
│   │   ├── favicon-96x96.png
│   │   ├── favicon.ico
│   │   ├── favicon.svg                         # Brand favicon (logo source of truth)
│   │   ├── site.webmanifest
│   │   ├── web-app-manifest-192x192.png
│   │   └── web-app-manifest-512x512.png
│   ├── apple-touch-icon.png
│   ├── favicon-96x96.png
│   ├── favicon.ico
│   ├── favicon.svg                             # Brand favicon (logo source of truth)
│   ├── og-default.png                          # Default Open Graph image
│   ├── site.webmanifest
│   ├── theme-init.js
│   ├── vps-server.png
│   ├── web-app-manifest-192x192.png
│   └── web-app-manifest-512x512.png
│
├── config/                                   # Auxiliary tool configuration
│   └── mcporter.json
│
├── AGENTS.md                               # Canonical coding-convention reference for AI coding agents
├── CLAUDE.md                               # Claude Code entry point (imports AGENTS.md)
├── Dockerfile                              # Production app container image (docker-compose.yml app service)
├── LICENSE
├── MEMORY.md                               # Agent workspace config (untracked) — not project documentation
├── Procfile                                # Heroku process definition
├── README.md                               # Project overview and documentation index
├── components.json                         # shadcn/ui component registry
├── docker-compose.dev.yml                  # Localhost-only Postgres 17 + Redis for local development
├── docker-compose.yml                      # Production Compose stack (Uncloud: app + Postgres + Redis)
├── ecosystem.config.cjs                    # PM2 process configuration
├── eslint.config.js                        # ESLint flat config
├── index.html                              # Vite HTML entry point
├── nodemon.json                            # Nodemon dev configuration
├── opencode.json                           # OpenCode.ai workspace config
├── package-lock.json                       # npm lockfile
├── package.json                            # Dependencies and scripts (npm only — never pnpm/yarn)
├── postcss.config.js                       # PostCSS configuration
├── skills-lock.json                        # Agent skill lockfile
├── tailwind.config.js                      # Legacy no-op (Tailwind v4 zero-config via src/index.css @theme + @tailwindcss/vite)
├── tsconfig.json                           # TypeScript configuration
├── vercel.json                             # Vercel deployment config
├── vite.config.ts                          # Vite build configuration
└── vitest.config.ts
```

## Key Statistics

| Area | Count |
|------|-------|
| SQL Migrations | 167 |
| API Route Files | 119 |
| API Service Files | 83 |
| Admin Route Files | 40 |
| shadcn/ui Components | 54 |
| Utility Scripts | 29 |
| Vitest Specs | 104 |
| Hosting Detail Tabs | 14 |
| VPS Detail Tabs | 8 |
| Admin Sections (`src/pages/admin/`) | 46 |

## Excluded Directories

These directories exist but are excluded from the tree:
- `node_modules/` — npm dependencies
- `dist/` — build output (gitignored)
- `.git/` — Git repository data
- `uploads/` — runtime user uploads (gitignored)
- `memory/`, `analysis/`, `.remember/`, `.zcode/`, `.grok/`, `.agents/` — agent workspace state, not project source
- `.github/` — CI config and the path-scoped instruction files
- Large vendor dumps are collapsed rather than expanded: `repo-docs/shadcn-ui-docs/`
