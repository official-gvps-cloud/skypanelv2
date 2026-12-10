import express, { type Request, type Response } from "express";
import { authenticateToken } from "../../middleware/auth.js";
import { requireOrganization } from "../../middleware/auth.js";
import { requireHostingEnabledForUsers, requireOrgPermission } from "../../middleware/hosting.js";
import { getEnhanceWebsiteOrgId, getHostingSubscriptionForOrganization } from "../../lib/hostingEnhanceOrg.js";
import { EnhanceService } from "../../services/enhanceService.js";
import type { AuthenticatedRequest } from "../../middleware/auth.js";
import { query } from "../../lib/database.js";

const router = express.Router();

router.use(authenticateToken, requireOrganization, requireHostingEnabledForUsers);

import { unwrapItems } from "../../lib/unwrapItems.js";
import { sendSafeErrorResponse } from "../../lib/errorHandling.js";
import { assertMappableCustomerDomain } from "../../lib/hostingCustomerDomain.js";

function normalizeDnsRecord(record: any) {
  return {
    id: record?.id ?? undefined,
    type: record?.kind ?? record?.type ?? "",
    name: record?.name ?? "",
    value: record?.value ?? "",
    ttl: typeof record?.ttl === "number" ? record.ttl : (typeof record?.ttl === "string" ? parseInt(record.ttl, 10) : 3600),
    proxy: record?.proxy ?? false,
  };
}

function toEnhanceDnsRecord(body: any) {
  const { type, ...rest } = body;
  return {
    ...rest,
    kind: type ?? body.kind,
  };
}

function normalizeCloudflareToken(key: any) {
  return {
    id: String(key?.id ?? ""),
    token: typeof key?.token === "string" ? key.token : "",
    friendlyName: String(key?.friendlyName ?? key?.friendly_name ?? ""),
    updatedAt: key?.updatedAt ?? key?.updated_at ?? null,
    lastSync: key?.lastSync ?? key?.last_sync ?? null,
    lastMessage: key?.lastMessage ?? key?.last_message ?? null,
    domains: Array.isArray(key?.domains) ? key.domains.map(String) : undefined,
  };
}

function normalizeDomainMapping(domain: any) {
  const cert = domain?.cert ?? null;
  const cloudflareStatus = typeof domain?.cloudflareStatus === "string"
    ? domain.cloudflareStatus
    : typeof domain?.cloudflare_status === "string"
      ? domain.cloudflare_status
      : null;
  return {
    id: String(domain?.id ?? domain?.domainId ?? domain?.domain_id ?? ""),
    domain: String(domain?.domain ?? domain?.name ?? ""),
    is_primary: Boolean(domain?.is_primary ?? domain?.mappingKind === "primary"),
    mappingKind: domain?.mappingKind ?? null,
    documentRoot: domain?.documentRoot ?? domain?.document_root ?? null,
    cert,
    sslActive: Boolean(cert),
    forceSsl: Boolean(cert?.forceHttps ?? cert?.force_https),
    cloudflareStatus,
    cloudflareFriendlyName:
      domain?.cloudflareFriendlyName
      ?? domain?.cloudflareTokenFriendlyName
      ?? domain?.cloudflare_friendly_name
      ?? null,
    cloudflareTokenId: domain?.cloudflareTokenId ?? domain?.cloudflare_token_id ?? null,
  };
}

async function resolveSubscription(req: Request, res: Response) {
  const { organizationId } = (req as AuthenticatedRequest).user;
  const { id } = req.params;
  const subscription = await getHostingSubscriptionForOrganization(id, organizationId);
  if (!subscription) {
    res.status(404).json({ error: "Service not found" });
    return null;
  }
  return subscription;
}

function requireWebsiteId(subscription: any, res: Response): string | null {
  if (!subscription.enhance_website_id) {
    res.status(400).json({ error: "Website not yet provisioned" });
    return null;
  }

  return String(subscription.enhance_website_id);
}

async function isDomainCloudflareConnected(
  enhanceWebsiteOrgId: string,
  websiteId: string,
  domainId: string,
): Promise<boolean> {
  const domain = await EnhanceService.getWebsiteDomainMapping(enhanceWebsiteOrgId, websiteId, domainId);
  const status = domain?.cloudflareStatus ?? domain?.cloudflare_status ?? null;
  return status === "Connected";
}

// Domain Mappings
router.get("/:id/domains", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  const websiteId = requireWebsiteId(sub, res);
  if (!websiteId) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const domains = await EnhanceService.getWebsiteDomainMappings(
      enhanceWebsiteOrgId,
      websiteId,
      { withSsl: req.query.withSsl === "true" },
    );
    res.json({ domains: unwrapItems(domains).map(normalizeDomainMapping) });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to get domains" });
  }
});

router.post("/:id/domains", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  const websiteId = requireWebsiteId(sub, res);
  if (!websiteId) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const mapped = await assertMappableCustomerDomain(enhanceWebsiteOrgId, req.body?.domain, {
      allowWebsiteId: websiteId,
    });
    if (!mapped.ok) {
      return res.status(400).json({
        error: "error" in mapped ? mapped.error : "Invalid domain",
      });
    }
    const result = await EnhanceService.createWebsiteMappedDomain(enhanceWebsiteOrgId, websiteId, {
      domain: mapped.hostname,
    });
    res.json(result);
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to add domain" });
  }
});

// DNS Zone
router.get("/:id/domains/:domainId/dns", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  const websiteId = requireWebsiteId(sub, res);
  if (!websiteId) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const zone = await EnhanceService.getWebsiteDomainDnsZone(enhanceWebsiteOrgId, websiteId, req.params.domainId);
    res.json({
      domain: zone?.domain ?? zone?.origin ?? "",
      origin: zone?.origin ?? zone?.domain ?? "",
      soa: zone?.soa ?? null,
      dnssecDsRecords: zone?.dnssecDsRecords ?? null,
      dnssecDnskeyRecords: zone?.dnssecDnskeyRecords ?? null,
      records: Array.isArray(zone?.records) ? zone.records.map(normalizeDnsRecord) : [],
    });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to get DNS zone" });
  }
});

router.patch("/:id/domains/:domainId/dns", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  const websiteId = requireWebsiteId(sub, res);
  if (!websiteId) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    await EnhanceService.updateWebsiteDomainDnsZone(enhanceWebsiteOrgId, websiteId, req.params.domainId, req.body);
    res.json({ success: true });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to update DNS zone" });
  }
});

router.get("/:id/domains/:domainId/dns-query", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  const websiteId = requireWebsiteId(sub, res);
  if (!websiteId) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const result = await EnhanceService.getWebsiteDomainDnsQuery(enhanceWebsiteOrgId, websiteId, req.params.domainId, {
      resolveDepth: typeof req.query.resolveDepth === "string" ? req.query.resolveDepth : undefined,
    });
    res.json(result);
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to query DNS" });
  }
});

router.post("/:id/domains/:domainId/dnssec", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  const websiteId = requireWebsiteId(sub, res);
  if (!websiteId) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const result = await EnhanceService.enableWebsiteDomainDnssec(enhanceWebsiteOrgId, websiteId, req.params.domainId);
    res.json(result ?? { success: true });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to enable DNSSEC" });
  }
});

router.delete("/:id/domains/:domainId/dnssec", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  const websiteId = requireWebsiteId(sub, res);
  if (!websiteId) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const result = await EnhanceService.disableWebsiteDomainDnssec(enhanceWebsiteOrgId, websiteId, req.params.domainId);
    res.json(result ?? { success: true });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to disable DNSSEC" });
  }
});

router.post("/:id/domains/:domainId/dns/records", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  const websiteId = requireWebsiteId(sub, res);
  if (!websiteId) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    if (req.body?.proxy) {
      const connected = await isDomainCloudflareConnected(enhanceWebsiteOrgId, websiteId, req.params.domainId);
      if (!connected) {
        return res.status(400).json({ error: "Connect Cloudflare for this domain before enabling proxy" });
      }
    }
    const result = await EnhanceService.createWebsiteDomainDnsZoneRecord(enhanceWebsiteOrgId, websiteId, req.params.domainId, toEnhanceDnsRecord(req.body));
    res.json(normalizeDnsRecord(result));
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to create DNS record" });
  }
});

router.patch("/:id/domains/:domainId/dns/records/:recordId", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  const websiteId = requireWebsiteId(sub, res);
  if (!websiteId) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    if (req.body?.proxy) {
      const connected = await isDomainCloudflareConnected(enhanceWebsiteOrgId, websiteId, req.params.domainId);
      if (!connected) {
        return res.status(400).json({ error: "Connect Cloudflare for this domain before enabling proxy" });
      }
    }
    const result = await EnhanceService.updateWebsiteDomainDnsZoneRecord(
      enhanceWebsiteOrgId, websiteId, req.params.domainId, req.params.recordId, toEnhanceDnsRecord(req.body),
    );
    res.json(result ? normalizeDnsRecord(result) : { success: true });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to update DNS record" });
  }
});

router.delete("/:id/domains/:domainId/dns/records/:recordId", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  const websiteId = requireWebsiteId(sub, res);
  if (!websiteId) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    await EnhanceService.deleteWebsiteDomainDnsZoneRecord(
      enhanceWebsiteOrgId, websiteId, req.params.domainId, req.params.recordId,
    );
    res.json({ success: true });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to delete DNS record" });
  }
});

router.delete("/:id/domains/:domainId", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  const websiteId = requireWebsiteId(sub, res);
  if (!websiteId) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    await EnhanceService.deleteWebsiteDomainMapping(enhanceWebsiteOrgId, websiteId, req.params.domainId);
    res.json({ success: true });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to delete domain" });
  }
});

router.put("/:id/domains/primary", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  const websiteId = requireWebsiteId(sub, res);
  if (!websiteId) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const domainId = String(req.body?.domainId ?? "").trim();
    if (!domainId) {
      return res.status(400).json({ error: "Domain ID is required" });
    }

    const domainMapping = await EnhanceService.getWebsiteDomainMapping(enhanceWebsiteOrgId, websiteId, domainId);
    await EnhanceService.updateWebsitePrimaryDomain(enhanceWebsiteOrgId, websiteId, req.body);

    const primaryDomain = String(domainMapping?.domain ?? "").trim();
    if (primaryDomain) {
      await query(
        `UPDATE hosting_subscriptions SET domain = $1, updated_at = NOW() WHERE id = $2 AND organization_id = $3`,
        [primaryDomain, sub.id, sub.organization_id],
      );
    }

    res.json({ success: true, domain: primaryDomain || null });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to set primary domain" });
  }
});

// ============================================================
// Cloudflare
// ============================================================

router.get("/:id/cloudflare", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const keys = await EnhanceService.getCloudflareApiKeys(enhanceWebsiteOrgId);
    const items = Array.isArray(keys) ? keys : unwrapItems(keys);
    res.json({ keys: items.map(normalizeCloudflareToken) });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to list Cloudflare tokens" });
  }
});

router.post("/:id/cloudflare", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  try {
    const token = String(req.body?.token ?? "").trim();
    const friendlyName = String(req.body?.friendlyName ?? "").trim();
    if (!token || !friendlyName) {
      return res.status(400).json({ error: "token and friendlyName are required" });
    }
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const keyId = await EnhanceService.createCloudflareApiKey(enhanceWebsiteOrgId, { token, friendlyName });
    res.status(201).json({ id: typeof keyId === "string" ? keyId : String(keyId ?? "") });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to add Cloudflare token" });
  }
});

router.put("/:id/cloudflare/:keyId", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  try {
    const payload: { token?: string; friendlyName?: string } = {};
    if (typeof req.body?.token === "string" && req.body.token.trim()) {
      payload.token = req.body.token.trim();
    }
    if (typeof req.body?.friendlyName === "string" && req.body.friendlyName.trim()) {
      payload.friendlyName = req.body.friendlyName.trim();
    }
    if (!payload.token && !payload.friendlyName) {
      return res.status(400).json({ error: "token or friendlyName is required" });
    }
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    await EnhanceService.updateCloudflareApiKey(enhanceWebsiteOrgId, req.params.keyId, payload);
    res.json({ success: true });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to update Cloudflare token" });
  }
});

router.delete("/:id/cloudflare/:keyId", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    await EnhanceService.deleteCloudflareApiKey(enhanceWebsiteOrgId, req.params.keyId);
    res.json({ success: true });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to delete Cloudflare token" });
  }
});

router.get("/:id/domains/:domainId/cloudflare", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const key = await EnhanceService.getDomainCloudflareApiKey(enhanceWebsiteOrgId, req.params.domainId);
    res.json(key ? normalizeCloudflareToken(key) : null);
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to get domain Cloudflare token" });
  }
});

router.put("/:id/domains/:domainId/cloudflare", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  try {
    const keyId = String(req.body?.keyId ?? req.body?.id ?? (typeof req.body === "string" ? req.body : "")).trim();
    if (!keyId) {
      return res.status(400).json({ error: "keyId is required" });
    }
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    await EnhanceService.setDomainCloudflareApiKey(enhanceWebsiteOrgId, req.params.domainId, keyId);
    res.json({ success: true });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to attach Cloudflare token" });
  }
});

router.delete("/:id/domains/:domainId/cloudflare", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    await EnhanceService.deleteDomainCloudflareApiKey(enhanceWebsiteOrgId, req.params.domainId);
    res.json({ success: true });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to detach Cloudflare token" });
  }
});

router.get("/:id/domains/:domainId/cloudflare/nameservers", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const result = await EnhanceService.getDomainCloudflareNameServers(enhanceWebsiteOrgId, req.params.domainId);
    res.json({
      nameServers: Array.isArray(result?.nameServers) ? result.nameServers.map(String) : [],
      status: typeof result?.status === "string" ? result.status : null,
    });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to get Cloudflare nameservers" });
  }
});

export default router;
