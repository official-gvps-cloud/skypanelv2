import express, { type Request, type Response } from "express";
import { authenticateToken } from "../../middleware/auth.js";
import { adminSecurityHeaders, requestSizeLimit } from "../../middleware/security.js";
import { adminMutationRateLimiter } from "../../middleware/rateLimiting.js";

import themeRouter from "./theme.js";
import rateLimitsRouter from "./rateLimits.js";
import ticketsRouter from "./tickets.js";
import plansRouter from "./plans.js";
import providersRouter from "./providers.js";
import networkingRouter from "./networking.js";
import usersRouter, { handleAdminImpersonationExit } from "./users.js";
import organizationsRouter from "./organizations.js";
import egressRouter from "./egress.js";
import serversRouter from "./servers.js";
import stackscriptsRouter from "./stackscripts.js";
import upstreamRouter from "./upstream.js";
import billingRouter from "./billing.js";
import invoiceLedgerRouter from "./invoiceLedger.js";
import volumePricingRouter from "./volumePricing.js";
import reservedIpPricingRouter from "./reservedIpPricing.js";
import emailTemplatesRouter from "./emailTemplates.js";
import notificationsQueueRouter from "./notificationsQueue.js";
import contactRouter from "./contact.js";
import activityRouter from "./activity.js";
import announcementsRouter from "./announcements.js";
import sshKeysRouter from "./sshKeys.js";
import categoryMappingsRouter from "./categoryMappings.js";
import platformRouter from "./platform.js";
import faqRouter from "./faq.js";
import documentationRouter from "./documentation.js";
import githubRouter from "./github.js";
import enhanceAdminRouter from "./enhance.js";
import linodeAdminRouter from "./linode.js";
import supportChatAdminRouter from "./supportChat.js";
import refundsRouter from "./refunds.js";
import fraudRouter from "./fraud.js";
import ipLedgerRouter from "./ipLedger.js";
import blogRouter from "./blog.js";
import webhooksRouter from "./webhooks.js";
import slackWebhooksRouter from "./slack-webhooks.js";
import sessionsRouter from "./sessions.js";
import apiKeysRouter from "./apiKeys.js";
import enhanceServersRouter from "./enhanceServers.js";
import appPlatformAdminRouter from "./appPlatform.js";
import dashboardWidgetsRouter from "./dashboard-widgets.js";
import couponsRouter from "./coupons.js";
import taxRulesRouter from "./taxRules.js";
import serviceRequestsRouter from "./serviceRequests.js";
import provisioningRouter from "./provisioning.js";
import reportsRouter from "./reports.js";
import securityParityRouter from "./securityParity.js";
import automationRouter from "./automation.js";

const router = express.Router();

router.use(adminSecurityHeaders);
router.use(requestSizeLimit(500));

// API keys inherit the owner's role but are never appropriate for admin UI
// mutations (impersonation, billing, platform settings). Block them here so a
// leaked admin API key cannot drive /api/admin/* (S-01).
router.use((req: Request, res: Response, next) => {
  if ((req as Request & { user?: { isApiKey?: boolean } }).user?.isApiKey) {
    res.status(403).json({
      success: false,
      error:
        "API keys cannot access admin endpoints. Use an interactive admin session.",
      code: "API_KEY_ADMIN_DENIED",
    });
    return;
  }
  next();
});

// Populate req.user / req.auth before the impersonation gate (route-level
// authenticateToken alone runs too late for a router-wide check).
router.use(authenticateToken);

// While impersonating, block all admin APIs except exit. Frontend AdminRoute
// alone is not sufficient — server must enforce this.
router.use((req: Request, res: Response, next) => {
  const authReq = req as Request & {
    auth?: { isImpersonating?: boolean };
    user?: { isImpersonating?: boolean };
  };
  const isImpersonating =
    Boolean(authReq.auth?.isImpersonating) ||
    Boolean(authReq.user?.isImpersonating);
  if (!isImpersonating) {
    next();
    return;
  }

  const path = (req.path || "").replace(/\/+$/, "") || "/";
  const isExit =
    req.method.toUpperCase() === "POST" &&
    (path === "/impersonation/exit" || path.endsWith("/impersonation/exit"));

  if (isExit) {
    next();
    return;
  }

  res.status(403).json({
    success: false,
    error: "Admin APIs are unavailable while impersonating. Exit impersonation first.",
    code: "IMPERSONATION_ADMIN_DENIED",
  });
});

router.use((req: Request, res: Response, next) => {
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method.toUpperCase())) {
    adminMutationRateLimiter(req, res, next);
    return;
  }
  next();
});

router.use("/", themeRouter);
router.use("/", rateLimitsRouter);
router.use("/", ticketsRouter);
router.use("/", plansRouter);
router.use("/", providersRouter);
router.use("/networking", networkingRouter);
router.post("/impersonation/exit", authenticateToken, handleAdminImpersonationExit);
router.use("/users", usersRouter);
router.use("/", organizationsRouter);
router.use("/", egressRouter);
router.use("/", serversRouter);
router.use("/", stackscriptsRouter);
router.use("/", upstreamRouter);
router.use("/billing", billingRouter);
router.use("/billing", invoiceLedgerRouter);
router.use("/volume-billing", volumePricingRouter);
router.use("/reserved-ip-pricing", reservedIpPricingRouter);
router.use("/email-templates", emailTemplatesRouter);
router.use("/notification-queue", notificationsQueueRouter);
router.use("/contact", contactRouter);
router.use("/activity", activityRouter);
router.use("/announcements", announcementsRouter);
router.use("/ssh-keys", sshKeysRouter);
router.use("/", categoryMappingsRouter);
router.use("/platform", platformRouter);
router.use("/faq", faqRouter);
router.use("/documentation", documentationRouter);
router.use("/github", githubRouter);
router.use("/enhance", enhanceAdminRouter);
router.use("/enhance", enhanceServersRouter);
router.use("/linode", linodeAdminRouter);
router.use("/app-platform", appPlatformAdminRouter);
router.use("/service-requests", serviceRequestsRouter);
router.use("/provisioning", provisioningRouter);
router.use("/support-chat", supportChatAdminRouter);
router.use("/refunds", refundsRouter);
router.use("/coupons", couponsRouter);
router.use("/tax-rules", taxRulesRouter);
router.use("/fraud-checks", fraudRouter);
router.use("/security/ip-ledger", ipLedgerRouter);
router.use("/blog", blogRouter);
router.use("/webhooks", webhooksRouter);
router.use("/slack-webhooks", slackWebhooksRouter);
router.use("/sessions", sessionsRouter);
router.use("/api-keys", apiKeysRouter);
router.use("/dashboard-widgets", dashboardWidgetsRouter);
router.use("/reports", reportsRouter);
router.use("/security-parity", securityParityRouter);
router.use("/automation", automationRouter);

export default router;
