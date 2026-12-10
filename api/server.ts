/**
 * local server entry file, for local development
 * Updated to trigger restart
 */
import app from "./app.js";
import { initSSHBridge } from "./services/sshBridge.js";
import { initOpenclawChatBridge } from "./services/openclawChatBridge.js";
import { initPlatformAgentBridge } from "./services/platformAgentBridge.js";
import { initPlatformExecBridge } from "./services/platformExecBridge.js";
import { BillingService } from "./services/billingService.js";
import { EgressBillingService } from "./services/egressBillingService.js";
import { EgressHourlyBillingService } from "./services/egressHourlyBillingService.js";
import { HostingBillingService } from "./services/hostingBillingService.js";
import { PlatformBillingService } from "./services/platformBillingService.js";
import { runPlatformMaintenance } from "./services/platformJobs.js";
import { seedBuiltinTemplates } from "./services/platformStoreService.js";
import { VolumeBillingService } from "./services/volumeBillingService.js";
import { ReservedIpBillingService } from "./services/reservedIpBillingService.js";
import { reconcileReservedIpsWithProvider } from "./services/reservedIpService.js";
import { runResizeCompletionPoll, runPlatformResizeCompletionPoll, runPlatformPowerTransitionPoll } from "./services/resizePollerService.js";
import { AGENT_WATCHDOG_INTERVAL_MS, runPlatformAgentWatchdog } from "./services/platformAgentWatchdog.js";
import { runPlatformDomainVerifySweep } from "./services/platformAppService.js";
import { runChangelogSync, logChangelogSyncConfiguration } from "./services/changelogSyncService.js";
import { notificationService } from "./services/notificationService.js";
import {
  processPendingProvisioningJobs,
  startProvisioningQueueWorker,
} from "./services/provisioningQueueService.js";
import { startDiscordWebhookDispatcher } from "./services/discordWebhookService.js";
import { startSlackWebhookDispatcher } from "./services/slackWebhookService.js";
import { ticketNotificationService } from "./services/ticketNotificationService.js";
import { runPanelBackup } from "./services/panelBackupService.js";
import { logActivity } from "./services/activityLogger.js";
import { BillingCronService } from "./services/billingCronService.js";
import { generateDailyUsageStatements } from "./services/usageStatementService.js";
import { persistMetricsToDatabase } from "./services/rateLimitMetrics.js";
import {
  startNotificationQueueWorker,
  stopNotificationQueueWorker,
} from "./services/notificationQueueService.js";
import { query } from "./lib/database.js";
import { resolveActiveProviderToken } from "./lib/providerTokens.js";
import { config } from "./config/index.js";
import {
  BILLING_TICK_ADVISORY_LOCK_KEY,
  executeAutomationTask,
  pruneAutomationRunHistory,
  registerAutomationTask,
  startAutomationScheduler,
  stopAutomationScheduler,
} from "./services/automationService.js";

/**
 * Sync env-driven config into the database on startup.
 * This ensures .env values (like RDNS_BASE_DOMAIN) are reflected in the
 * networking_config table, which the admin UI reads from.
 */
async function syncEnvConfigToDatabase() {
  try {
    const envDomain = config.RDNS_BASE_DOMAIN?.trim();
    if (!envDomain) return;

    const existing = await query(
      "SELECT id, rdns_base_domain FROM networking_config ORDER BY updated_at DESC LIMIT 1",
    );
    const row = existing.rows?.[0];

    if (row) {
      // A DB row exists — the admin's saved value is the source of truth.
      // Do not overwrite it with the .env value on restart.
    } else {
      await query(
        "INSERT INTO networking_config (rdns_base_domain, created_at, updated_at) VALUES ($1, NOW(), NOW())",
        [envDomain],
      );
      console.log(
        `🔄 Created networking_config from .env: RDNS_BASE_DOMAIN=${envDomain}`,
      );
    }
  } catch (error) {
    console.warn(
      "⚠️ Could not sync RDNS_BASE_DOMAIN to database:",
      (error as Error).message,
    );
  }
}

/**
 * start server with port
 */
// Use config.PORT (number) — process.env.PORT is string | undefined and breaks
// Express listen(port, hostname) overload typing under tsc -b (Docker builds).
const PORT = config.PORT;
// Docker / Uncloud: bind all interfaces so Caddy on the mesh can reach :3001.
// Local non-Docker keeps Node's default bind when HOST is unset.
const HOST =
  process.env.HOST || (process.env.IN_DOCKER ? "0.0.0.0" : undefined);
let lastScheduledEgressMonth: string | null = null;
const startupSideEffectsEnabled = config.STARTUP_SIDE_EFFECTS_ENABLED;

async function onListen() {
  console.log(
    HOST
      ? `Server ready on ${HOST}:${PORT}`
      : `Server ready on port ${PORT}`,
  );

  // Register every panel cron as a catalog task (definition rows only).
  // Timers + initial bursts start only when side effects are enabled.
  registerAutomationCatalog();

  if (!startupSideEffectsEnabled) {
    console.log(
      "Startup side effects disabled; skipping notification listeners and schedulers.",
    );
  } else {
    notificationService.start().catch((error) => {
      console.error("Failed to start notification service:", error);
    });

    ticketNotificationService.start().catch((error) => {
      console.error("Failed to start ticket notification service:", error);
    });

    // Start the Discord webhook dispatcher (subscribes to notificationService
    // 'notification' events). A failure here must never block boot.
    try {
      startDiscordWebhookDispatcher();
    } catch (error) {
      console.error("Failed to start Discord webhook dispatcher:", error);
    }

    // Start the Slack webhook dispatcher (subscribes to notificationService
    // 'notification' events). A failure here must never block boot.
    try {
      startSlackWebhookDispatcher();
    } catch (error) {
      console.error("Failed to start Slack webhook dispatcher:", error);
    }

    // Sync .env config (RDNS_BASE_DOMAIN, etc.) into database on startup
    syncEnvConfigToDatabase();

    // The Linode credential lives in service_providers (admin-managed), not
    // the environment — surface a loud warning instead of failing per-call.
    resolveActiveProviderToken("linode")
      .then((credential) => {
        if (!credential?.token) {
          console.warn(
            "⚠️ No active Linode provider configured — VPS and App Platform API calls will fail until one is added at /admin/compute/providers.",
          );
        }
      })
      .catch((error) => {
        console.error("Failed to check active Linode provider at startup:", error);
      });

    // Plaintext-at-rest secrets are a migration aid only; warn loudly while
    // enabled so nobody forgets it is on.
    if (["true", "1", "yes", "on"].includes(
      String(process.env.ALLOW_LEGACY_PLAINTEXT_SECRETS ?? "").trim().toLowerCase(),
    )) {
      console.warn(
        "⚠️ ALLOW_LEGACY_PLAINTEXT_SECRETS is enabled — secrets that fail decryption are treated as plaintext at rest. Disable it once legacy rows are re-encrypted.",
      );
    }

    startAutomationScheduler();

    // Durable provisioning queue worker (Linode/Enhance lifecycle jobs with
    // backoff retry). Kick an initial drain shortly after boot to pick up jobs
    // left pending by a previous run, staggered from the billing burst.
    startProvisioningQueueWorker();
    setTimeout(() => {
      processPendingProvisioningJobs().catch((err) => {
        console.error("❌ Initial provisioning queue drain failed:", err);
      });
    }, 10000);

    // Durable outbound email delivery (B3). Password reset / verify still
    // attempt immediately via sendEmail({ queue: { immediate: true } }).
    startNotificationQueueWorker();

    // App Platform: seed missing built-in store templates (INSERT-only —
    // never overwrites admin edits; the DB is the catalog's source of truth).
    // Failure never blocks boot.
    seedBuiltinTemplates()
      .then(({ synced, skipped }) => {
        console.log(`🛍️  App Platform catalog seeded: ${synced} templates${skipped.length ? `, ${skipped.length} skipped` : ""}`);
        if (skipped.length) console.warn("App Platform catalog skipped entries:", skipped);
      })
      .catch((error) => {
        console.error("Failed to seed App Platform built-in catalog:", error);
      });
  }
}

const server = HOST
  ? app.listen(PORT, HOST, onListen)
  : app.listen(PORT, onListen);

// Initialize websocket SSH bridge on same HTTP server.
// This is request-time functionality, not an optional startup side effect.
initSSHBridge(server);
initPlatformAgentBridge(server);
initPlatformExecBridge(server);

// Initialize the OpenClaw chat WebSocket bridge (proxies browser ↔ gateway).
initOpenclawChatBridge(server);

/**
 * Register panel crons on the automation catalog.
 * Timers start only when startAutomationScheduler() runs (side-effects on).
 */
const HOSTING_BALANCE_WARNING_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours
const RESIZE_POLL_INTERVAL_MS = 3 * 60 * 1000; // 3 minutes
// Platform resize completion finalizes the full-page lock on the server detail
// view, so it runs on a fast cadence — unlock lands ~15s after Linode finishes.
const PLATFORM_RESIZE_POLL_INTERVAL_MS = 15 * 1000;
const CHANGELOG_SYNC_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
const DOMAIN_VERIFY_SWEEP_INTERVAL_MS = 5 * 60 * 1000;
const RESERVED_IP_RECONCILE_INTERVAL_MS = 6 * 60 * 60 * 1000;
const METRICS_PERSIST_INTERVAL_MS = 15 * 60 * 1000;
const LOW_BALANCE_REMINDER_INTERVAL_MS = 24 * 60 * 60 * 1000;
const RUN_HISTORY_PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000;

function billingRunType(
  trigger: "scheduled" | "manual" | "initial" | "self_test",
): "initial" | "scheduled" {
  return trigger === "initial" ? "initial" : "scheduled";
}

async function runHourlyBillingTick(trigger: "scheduled" | "manual" | "initial" | "self_test") {
  const results = await Promise.allSettled([
    executeAutomationTask("billing.vps_hourly", { trigger }),
    executeAutomationTask("billing.egress_monthly", { trigger }),
    executeAutomationTask("billing.egress_hourly", { trigger }),
    executeAutomationTask("billing.hosting_monthly", { trigger }),
    executeAutomationTask("billing.platform_monthly", { trigger }),
    executeAutomationTask("platform.maintenance", { trigger }),
    executeAutomationTask("billing.volume_hourly", { trigger }),
    executeAutomationTask("billing.reserved_ip_hourly", { trigger }),
    executeAutomationTask("billing.daily_usage_statements", { trigger }),
  ]);
  const failed = results.filter((result) => result.status === "rejected");
  for (const result of failed) {
    if (result.status === "rejected") {
      console.error("❌ Billing sub-task failed:", result.reason);
    }
  }
  if (failed.length > 0) {
    throw new Error(`${failed.length} billing sub-task(s) failed`);
  }
}

async function runPanelBackupTask() {
  const result = await runPanelBackup({ trigger: "scheduled" });
  if (result.status === "error") {
    throw new Error(result.error || "Panel backup failed");
  }
  return result;
}

function registerAutomationCatalog() {
  registerAutomationTask({
    key: "billing.hourly_tick",
    name: "Hourly billing tick",
    description:
      "Advisory-locked batch that drives VPS/egress/hosting/platform/volume/reserved-IP billing plus platform maintenance.",
    scheduleLabel: "every 1 hour",
    intervalMs: 60 * 60 * 1000,
    initialDelayMs: 5000,
    advisoryLockKey: BILLING_TICK_ADVISORY_LOCK_KEY,
    run: ({ trigger }) => runHourlyBillingTick(trigger),
  });

  registerAutomationTask({
    key: "billing.vps_hourly",
    name: "VPS hourly billing",
    description: "Debit org wallets for running VPS instances.",
    scheduleLabel: "driven by hourly tick",
    intervalMs: null,
    advisoryLockKey: BILLING_TICK_ADVISORY_LOCK_KEY,
    run: ({ trigger }) => runHourlyBilling(billingRunType(trigger)),
  });

  registerAutomationTask({
    key: "billing.egress_monthly",
    name: "Monthly egress finalization",
    description: "Finalize the previous UTC month of transfer usage on the 1st.",
    scheduleLabel: "driven by hourly tick (1st of month)",
    intervalMs: null,
    advisoryLockKey: BILLING_TICK_ADVISORY_LOCK_KEY,
    run: ({ trigger }) => runMonthlyEgressBillingIfDue(billingRunType(trigger)),
  });

  registerAutomationTask({
    key: "billing.egress_hourly",
    name: "Hourly egress billing",
    description: "Poll transfer usage and debit prepaid egress credits.",
    scheduleLabel: "driven by hourly tick",
    intervalMs: null,
    advisoryLockKey: BILLING_TICK_ADVISORY_LOCK_KEY,
    run: ({ trigger }) => runHourlyEgressBilling(billingRunType(trigger)),
  });

  registerAutomationTask({
    key: "billing.hosting_monthly",
    name: "Hosting monthly billing",
    description: "Renew Enhance hosting subscriptions from the shared wallet.",
    scheduleLabel: "driven by hourly tick",
    intervalMs: null,
    advisoryLockKey: BILLING_TICK_ADVISORY_LOCK_KEY,
    run: ({ trigger }) =>
      HostingBillingService.runMonthlyHostingBilling(billingRunType(trigger)),
  });

  registerAutomationTask({
    key: "billing.platform_monthly",
    name: "App Platform monthly billing",
    description: "Renew App Platform servers from the shared wallet.",
    scheduleLabel: "driven by hourly tick",
    intervalMs: null,
    advisoryLockKey: BILLING_TICK_ADVISORY_LOCK_KEY,
    run: ({ trigger }) =>
      PlatformBillingService.runMonthlyBilling(billingRunType(trigger)),
  });

  registerAutomationTask({
    key: "platform.maintenance",
    name: "App Platform maintenance",
    description: "Reconcile App Platform jobs and host state.",
    scheduleLabel: "driven by hourly tick",
    intervalMs: null,
    advisoryLockKey: BILLING_TICK_ADVISORY_LOCK_KEY,
    run: () => runPlatformMaintenance(),
  });

  registerAutomationTask({
    key: "billing.volume_hourly",
    name: "Volume hourly billing",
    description: "Debit wallets for attached and detached block storage.",
    scheduleLabel: "driven by hourly tick",
    intervalMs: null,
    advisoryLockKey: BILLING_TICK_ADVISORY_LOCK_KEY,
    run: ({ trigger }) => runHourlyVolumeBilling(billingRunType(trigger)),
  });

  registerAutomationTask({
    key: "billing.reserved_ip_hourly",
    name: "Reserved IP hourly billing",
    description: "Debit wallets for reserved IPv4 addresses.",
    scheduleLabel: "driven by hourly tick",
    intervalMs: null,
    advisoryLockKey: BILLING_TICK_ADVISORY_LOCK_KEY,
    run: ({ trigger }) => runHourlyReservedIpBilling(billingRunType(trigger)),
  });

  registerAutomationTask({
    key: "billing.daily_usage_statements",
    name: "Daily usage statements",
    description:
      "Materialize one paid invoice per org per completed UTC day for wallet debits that have no other invoice, so the admin AR ledger covers every customer. Idempotent; backfills up to 30 days.",
    scheduleLabel: "driven by hourly tick",
    intervalMs: null,
    advisoryLockKey: BILLING_TICK_ADVISORY_LOCK_KEY,
    run: ({ trigger }) => runDailyUsageStatements(trigger === "manual" ? "admin" : "automation"),
  });

  registerAutomationTask({
    key: "compute.resize_poll",
    name: "VPS resize completion poll",
    description: "Finalize VPS resizes that finished while nobody was on the detail page.",
    scheduleLabel: "every 3 minutes",
    intervalMs: RESIZE_POLL_INTERVAL_MS,
    initialDelayMs: 15_000,
    run: () => runResizeCompletionPoll(),
  });

  registerAutomationTask({
    key: "platform.power_transition_poll",
    name: "App Platform power transition poll",
    description: "Finalize booting/rebooting App Platform servers.",
    scheduleLabel: "every 3 minutes",
    intervalMs: RESIZE_POLL_INTERVAL_MS,
    run: () => runPlatformPowerTransitionPoll(),
  });

  registerAutomationTask({
    key: "platform.resize_poll",
    name: "App Platform resize completion poll",
    description: "Unlock the App Platform resize UI after Linode finishes migrating.",
    scheduleLabel: "every 15 seconds",
    intervalMs: PLATFORM_RESIZE_POLL_INTERVAL_MS,
    initialDelayMs: 15_000,
    run: () => runPlatformResizeCompletionPoll(),
  });

  registerAutomationTask({
    key: "platform.agent_watchdog",
    name: "App Platform agent watchdog",
    description: "SSH-restart the agent unit on ready/degraded hosts with a stale heartbeat.",
    scheduleLabel: "every 2 minutes",
    intervalMs: AGENT_WATCHDOG_INTERVAL_MS,
    initialDelayMs: 20_000,
    run: () => runPlatformAgentWatchdog(),
  });

  registerAutomationTask({
    key: "platform.domain_verify_sweep",
    name: "Custom domain verify sweep",
    description: "Re-verify pending/errored App Platform domains after DNS propagation.",
    scheduleLabel: "every 5 minutes",
    intervalMs: DOMAIN_VERIFY_SWEEP_INTERVAL_MS,
    initialDelayMs: 45_000,
    run: () => runPlatformDomainVerifySweep(),
  });

  logChangelogSyncConfiguration();
  registerAutomationTask({
    key: "changelog.sync",
    name: "Changelog sync",
    description: "Poll GitHub, persist new commits, and AI-summarize changelog entries.",
    scheduleLabel: "every 5 minutes",
    intervalMs: CHANGELOG_SYNC_INTERVAL_MS,
    initialDelayMs: 30_000,
    run: () => runChangelogSync(),
  });

  registerAutomationTask({
    key: "network.reserved_ip_reconcile",
    name: "Reserved IP reconcile",
    description: "Release reservations the provider no longer holds.",
    scheduleLabel: "every 6 hours",
    intervalMs: RESERVED_IP_RECONCILE_INTERVAL_MS,
    initialDelayMs: 45_000,
    run: () => reconcileReservedIpsWithProvider(),
  });

  registerAutomationTask({
    key: "hosting.balance_warnings",
    name: "Hosting balance warnings",
    description: "Email org owners when hosting would fail to renew.",
    scheduleLabel: "every 6 hours",
    intervalMs: HOSTING_BALANCE_WARNING_INTERVAL_MS,
    initialDelayMs: 60_000,
    run: () => HostingBillingService.checkHostingBalanceWarnings(),
  });

  registerAutomationTask({
    key: "billing.low_balance_reminders",
    name: "Low-balance reminders",
    description: "Email org owners with active VPS and wallet balance under $5.",
    scheduleLabel: "every 24 hours",
    intervalMs: LOW_BALANCE_REMINDER_INTERVAL_MS,
    run: () => BillingCronService.processBillingReminders(),
  });

  registerAutomationTask({
    key: "system.metrics_persistence",
    name: "Rate-limit metrics persistence",
    description: "Write the last 15 minutes of rate-limit metrics to PostgreSQL.",
    scheduleLabel: "every 15 minutes",
    intervalMs: METRICS_PERSIST_INTERVAL_MS,
    run: () => persistMetricsToDatabase(),
  });

  registerAutomationTask({
    key: "system.panel_backup",
    name: "Panel database backup",
    description:
      "Optional pg_dump of the panel database. Runs only when enabled in Admin → Security.",
    scheduleLabel: "every 24 hours (when enabled)",
    intervalMs: Math.max(60_000, config.PANEL_BACKUP_INTERVAL_MS || LOW_BALANCE_REMINDER_INTERVAL_MS),
    initialDelayMs: 60_000,
    run: () => runPanelBackupTask(),
  });

  registerAutomationTask({
    key: "automation.run_history_prune",
    name: "Automation run-history prune",
    description: "Drop catalog run rows older than 14 days and keep the newest 1000 per task.",
    scheduleLabel: "every 24 hours",
    intervalMs: RUN_HISTORY_PRUNE_INTERVAL_MS,
    run: () => pruneAutomationRunHistory(),
  });

  registerAutomationTask({
    key: "automation.self_test",
    name: "Catalog self-test",
    description: "No-op probe used by Admin → System → Automation self-test.",
    scheduleLabel: "on demand",
    intervalMs: null,
    run: async () => ({ ok: true }),
  });
}

/**
 * Run hourly billing for all active VPS instances
 */
async function runHourlyBilling(runType: "initial" | "scheduled") {
  try {
    console.log('🔄 Starting hourly VPS billing process', { runType });
    const result = await BillingService.runHourlyBilling();
    console.log('✅ Billing completed', {
      billedInstances: result.billedInstances,
      totalAmount: result.totalAmount.toFixed(6),
    });

    if (result.failedInstances.length > 0) {
      console.warn(
        '⚠️ Instances failed billing',
        {
          runType,
          failedCount: result.failedInstances.length,
          errors: result.errors,
        },
      );
    }
  } catch (error) {
    console.error('❌ Error in hourly billing', { runType }, error);
  }
}

/**
 * Materialize daily usage statement invoices for every organization with
 * otherwise-uninvoiced wallet debits (completed UTC days only, idempotent).
 */
async function runDailyUsageStatements(generatedBy: "automation" | "admin" = "automation") {
  try {
    const result = await generateDailyUsageStatements({ generatedBy });
    if (result.created.length > 0) {
      const organizationCount = new Set(result.created.map((s) => s.organizationId)).size;
      console.log('🧾 Daily usage statements generated', {
        count: result.created.length,
        organizations: organizationCount,
        totalAmount: result.created
          .reduce((sum, statement) => sum + statement.totalAmount, 0)
          .toFixed(6),
      });
      await logActivity({
        userId: "",
        organizationId: null,
        eventType: "invoice.statements_generated",
        entityType: "invoice",
        entityId: null,
        message: `Generated ${result.created.length} daily usage statement invoice(s) for ${organizationCount} organization(s)`,
        status: "success",
        metadata: {
          generatedBy,
          statements: result.created.map((statement) => ({
            organizationId: statement.organizationId,
            statementDay: statement.statementDay,
            invoiceNumber: statement.invoiceNumber,
            totalAmount: statement.totalAmount,
          })),
        },
      });
    }
  } catch (error) {
    console.error('❌ Error generating daily usage statements', error);
  }
}

function getPreviousBillingMonth(referenceDate = new Date()): string {
  const year = referenceDate.getUTCFullYear();
  const month = referenceDate.getUTCMonth();
  const previousMonthDate = new Date(Date.UTC(year, month - 1, 1));
  return previousMonthDate.toISOString().slice(0, 7);
}

function shouldRunMonthlyEgressBilling(now = new Date()): boolean {
  return now.getUTCDate() === 1;
}

async function runMonthlyEgressBillingIfDue(runType: "initial" | "scheduled") {
  const now = new Date();
  if (!shouldRunMonthlyEgressBilling(now)) {
    return;
  }

  const billingMonth = getPreviousBillingMonth(now);
  if (lastScheduledEgressMonth === billingMonth) {
    return;
  }

  try {
    console.log('🌐 Starting monthly egress billing finalization', {
      runType,
      billingMonth,
    });
    await EgressBillingService.getLiveUsage(billingMonth);
    const result = await EgressBillingService.executeLiveBilling(billingMonth);
    console.log('✅ Egress billing completed', {
      billingMonth,
      billedCount: result.billedCount,
      failedCount: result.failedCount,
      invoiceCount: result.invoiceCount,
    });
    if (result.errors.length > 0) {
      console.warn(
        '⚠️ Egress billing completed with errors',
        {
          runType,
          billingMonth,
          errorCount: result.errors.length,
          errors: result.errors,
        },
      );
    }
    lastScheduledEgressMonth = billingMonth;
  } catch (error) {
    console.error(
      '❌ Error in monthly egress billing',
      { runType, billingMonth },
      error,
    );
  }
}

/**
 * Run hourly egress billing for all active VPS instances
 * Polls Linode for transfer usage and deducts pre-paid credits
 */
async function runHourlyEgressBilling(runType: "initial" | "scheduled") {
  try {
    console.log('🌐 Starting hourly egress billing process', { runType });
    const result = await EgressHourlyBillingService.runHourlyBilling();
    console.log('✅ Hourly egress billing completed', {
      billedCount: result.billedCount,
      suspendedCount: result.suspendedCount,
      skippedCount: result.skippedCount,
      errorCount: result.errorCount,
    });

    if (result.errors.length > 0) {
      console.warn(
        '⚠️ Hourly egress billing completed with errors',
        {
          runType,
          errorCount: result.errors.length,
          errors: result.errors,
        },
      );
    }
  } catch (error) {
    console.error('❌ Error in hourly egress billing', { runType }, error);
  }
}

/**
 * Run hourly volume billing for all active Block Storage volumes.
 * Charges from creation until deletion, mirroring how Linode bills the platform.
 */
async function runHourlyVolumeBilling(runType: "initial" | "scheduled") {
  try {
    console.log('Volume billing process', { runType });
    const result = await VolumeBillingService.runHourlyBilling();
    console.log('Volume billing completed', {
      billedVolumes: result.billedVolumes,
      totalAmount: result.totalAmount.toFixed(6),
    });
    if (result.failedVolumes.length > 0) {
      console.warn('Volumes failed billing', {
        runType,
        failedCount: result.failedVolumes.length,
        errors: result.errors,
      });
    }
  } catch (error) {
    console.error('Error in hourly volume billing', { runType }, error);
  }
}

async function runHourlyReservedIpBilling(runType: "initial" | "scheduled") {
  try {
    console.log("Reserved IP billing process", { runType });
    const result = await ReservedIpBillingService.runHourlyBilling();
    console.log("Reserved IP billing completed", {
      billedCount: result.billedCount,
      totalAmount: result.totalAmount.toFixed(6),
    });
    if (result.failedIds.length > 0) {
      console.warn("Reserved IPs failed billing", {
        runType,
        failedCount: result.failedIds.length,
        errors: result.errors,
      });
    }
  } catch (error) {
    console.error("Error in hourly reserved IP billing", { runType }, error);
  }
}

/**
 * close server
 */
process.on("SIGTERM", async () => {
  console.log("SIGTERM signal received");
  stopAutomationScheduler();
  void notificationService.stop();
  void ticketNotificationService.stop();
  stopNotificationQueueWorker();
  // Tear down rate-limit infra (clear the in-memory RequestCounter
  // cleanup interval + best-effort Redis client quit) BEFORE closing
  // the HTTP server so background timers can't keep the event loop alive
  // after the server stops accepting connections.
  try {
    const { shutdownRateLimitInfrastructure } = await import(
      "./middleware/rateLimiting.js"
    );
    await shutdownRateLimitInfrastructure();
  } catch (error) {
    console.warn(
      "Rate-limit shutdown failed:",
      (error as Error).message,
    );
  }
  server.close(() => {
    console.log("Server closed");
    process.exit(0);
  });
});

process.on("SIGINT", async () => {
  console.log("SIGINT signal received");
  stopAutomationScheduler();
  void notificationService.stop();
  void ticketNotificationService.stop();
  stopNotificationQueueWorker();
  try {
    const { shutdownRateLimitInfrastructure } = await import(
      "./middleware/rateLimiting.js"
    );
    await shutdownRateLimitInfrastructure();
  } catch (error) {
    console.warn(
      "Rate-limit shutdown failed:",
      (error as Error).message,
    );
  }
  server.close(() => {
    console.log("Server closed");
    process.exit(0);
  });
});

export default app;
