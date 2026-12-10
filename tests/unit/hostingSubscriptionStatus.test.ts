import { describe, expect, it } from "vitest";

import {
  classifyHostingSubscription,
  decideHostingSyncUpdate,
  describeEnhanceLookupError,
  humanizeHostingEnhanceError,
  hostingNeedsAttention,
  presentCustomerHostingService,
} from "../../api/lib/hostingSubscriptionStatus";
import {
  classifyHostingCard,
  dedupeHostingServices,
  hostingAttentionCopy,
  humanizeHostingEnhanceError as humanizeFrontendError,
} from "@/lib/hostingSubscriptionStatus";

describe("humanizeHostingEnhanceError", () => {
  it("maps 404 / not-found text to a short reason", () => {
    expect(humanizeHostingEnhanceError("Website not found", 404)).toBe("Not found on Enhance");
    expect(humanizeHostingEnhanceError("subscription does not exist")).toBe("Not found on Enhance");
  });

  it("maps canceled-like Enhance text", () => {
    expect(humanizeHostingEnhanceError("Subscription cancelled")).toBe("Canceled on Enhance");
    expect(humanizeHostingEnhanceError("Website was deleted")).toBe("Deleted on Enhance");
    expect(humanizeHostingEnhanceError("terminated by operator")).toBe("Terminated on Enhance");
  });

  it("never returns a blank 'error'", () => {
    expect(humanizeHostingEnhanceError("error")).toBeNull();
    expect(humanizeHostingEnhanceError("Error: ")).toBeNull();
    expect(humanizeHostingEnhanceError("")).toBeNull();
    expect(humanizeFrontendError("error")).toBeNull();
  });

  it("keeps a real failure sentence", () => {
    expect(humanizeHostingEnhanceError("Enhance timed out waiting for upstream")).toBe(
      "Enhance timed out",
    );
    expect(humanizeHostingEnhanceError("Failed to attach domain mapping")).toBe(
      "Failed to attach domain mapping",
    );
  });
});

describe("classifyHostingSubscription / classifyHostingCard", () => {
  it("treats cancelled, canceled, terminated, and deleted as ended Canceled", () => {
    for (const status of ["cancelled", "canceled", "terminated", "deleted"]) {
      const backend = classifyHostingSubscription({ status });
      const frontend = classifyHostingCard({ id: "1", status, planName: "Mini Hosting" });
      expect(backend.kind).toBe("cancelled");
      expect(backend.label).toBe("Canceled");
      expect(backend.isEnded).toBe(true);
      expect(backend.showRunway).toBe(false);
      expect(frontend.isEnded).toBe(true);
      expect(frontend.label).toBe("Canceled");
    }
  });

  it("does not treat a canceled row as a generic error", () => {
    const input = {
      id: "err-1",
      status: "error",
      domain: "glist.online",
      planName: "Mini Hosting",
      cancelledAt: "2026-09-01T00:00:00.000Z",
    };
    const result = classifyHostingCard(input);
    expect(result.kind).toBe("cancelled");
    expect(result.label).toBe("Canceled");
    expect(hostingAttentionCopy(input)).toBeNull();
  });

  it("treats Enhance not-found / canceled errors as ended, not live failures", () => {
    const notFound = classifyHostingSubscription({
      status: "error",
      settings: { provisioning_error: "Website not found", enhance_error_status: 404 },
    });
    expect(notFound.kind).toBe("cancelled");
    expect(notFound.errorReason).toBe("Not found on Enhance");
    expect(notFound.showRunway).toBe(false);

    const canceled = classifyHostingCard({
      id: "2",
      status: "error",
      errorReason: "Subscription cancelled on Enhance",
    });
    expect(canceled.isEnded).toBe(true);
    expect(canceled.label).toBe("Canceled");
  });

  it("keeps a real Enhance failure as error with a human reason", () => {
    const result = classifyHostingSubscription({
      status: "error",
      settings: { provisioning_error: "TLS handshake failed with Enhance" },
    });
    expect(result.kind).toBe("error");
    expect(result.isEnded).toBe(false);
    expect(result.showRunway).toBe(false);
    expect(result.errorReason).toMatch(/TLS handshake failed/i);
    expect(result.errorReason).not.toBe("error");
  });

  it("uses a fallback reason when the stored error is blank", () => {
    const result = classifyHostingCard({ id: "3", status: "error" });
    expect(result.kind).toBe("error");
    expect(result.errorReason).toBe("Enhance reported a failure");
    expect(hostingAttentionCopy({ id: "3", status: "error" })).toBe(
      "This hosting subscription failed: Enhance reported a failure.",
    );
  });

  it("leaves suspended as suspended with runway, not an error alert", () => {
    const result = classifyHostingCard({ id: "4", status: "suspended" });
    expect(result.kind).toBe("suspended");
    expect(result.label).toBe("Suspended");
    expect(result.showRunway).toBe(true);
    expect(hostingAttentionCopy({ id: "4", status: "suspended" })).toBe(
      "This hosting subscription is suspended.",
    );
  });
});

describe("dedupeHostingServices", () => {
  it("collapses the same id", () => {
    const row = { id: "a", domain: "glist.online", planName: "Mini Hosting", status: "error" };
    expect(dedupeHostingServices([row, row])).toHaveLength(1);
  });

  it("keeps the livelier of two same domain+plan rows", () => {
    const errorRow = {
      id: "dead",
      domain: "thunderm16.live",
      planName: "Mini Hosting",
      status: "error",
    };
    const activeRow = {
      id: "live",
      domain: "thunderm16.live",
      planName: "Mini Hosting",
      status: "active",
    };
    const result = dedupeHostingServices([errorRow, activeRow]);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("live");
  });
});

describe("decideHostingSyncUpdate", () => {
  it("marks local error as cancelled when Enhance 404s the website", () => {
    const decision = decideHostingSyncUpdate({
      localStatus: "error",
      hadWebsiteId: true,
      hadSubscriptionId: true,
      website: null,
      websiteMissing: true,
      subscription: null,
      subscriptionMissing: true,
      websiteError: null,
      subscriptionError: null,
    });
    expect(decision.nextStatus).toBe("cancelled");
    expect(decision.missingOnEnhance).toBe(true);
    expect(decision.errorReason).toBe("Not found on Enhance");
  });

  it("maps a disabled/suspended Enhance website onto local suspended from error", () => {
    const decision = decideHostingSyncUpdate({
      localStatus: "error",
      hadWebsiteId: true,
      hadSubscriptionId: false,
      website: { status: "disabled", isSuspended: true },
      websiteMissing: false,
      subscription: null,
      subscriptionMissing: false,
      websiteError: null,
      subscriptionError: null,
    });
    expect(decision.nextStatus).toBe("suspended");
    expect(decision.missingOnEnhance).toBe(false);
  });

  it("does not unsuspend or reactivate cancelled from a live Enhance website", () => {
    expect(
      decideHostingSyncUpdate({
        localStatus: "suspended",
        hadWebsiteId: true,
        hadSubscriptionId: false,
        website: { status: "active" },
        websiteMissing: false,
        subscription: null,
        subscriptionMissing: false,
        websiteError: null,
        subscriptionError: null,
      }).nextStatus,
    ).toBeNull();

    expect(
      decideHostingSyncUpdate({
        localStatus: "cancelled",
        hadWebsiteId: true,
        hadSubscriptionId: false,
        website: { status: "active" },
        websiteMissing: false,
        subscription: null,
        subscriptionMissing: false,
        websiteError: null,
        subscriptionError: null,
      }).nextStatus,
    ).toBeNull();
  });

  it("does not change status on a 500, only records the reason", () => {
    const decision = decideHostingSyncUpdate({
      localStatus: "active",
      hadWebsiteId: true,
      hadSubscriptionId: false,
      website: null,
      websiteMissing: false,
      subscription: null,
      subscriptionMissing: false,
      websiteError: "Enhance timed out",
      subscriptionError: null,
    });
    expect(decision.nextStatus).toBeNull();
    expect(decision.missingOnEnhance).toBe(false);
    expect(decision.errorReason).toBe("Enhance timed out");
  });

  it("does not rewrite an already-cancelled row on Enhance 404", () => {
    const decision = decideHostingSyncUpdate({
      localStatus: "cancelled",
      hadWebsiteId: true,
      hadSubscriptionId: true,
      website: null,
      websiteMissing: true,
      subscription: null,
      subscriptionMissing: true,
      websiteError: null,
      subscriptionError: null,
    });
    expect(decision.nextStatus).toBeNull();
    expect(decision.missingOnEnhance).toBe(true);
  });

  it("recovers provisioning/error to active when Enhance is active", () => {
    const decision = decideHostingSyncUpdate({
      localStatus: "error",
      hadWebsiteId: true,
      hadSubscriptionId: false,
      website: { status: "active" },
      websiteMissing: false,
      subscription: null,
      subscriptionMissing: false,
      websiteError: null,
      subscriptionError: null,
    });
    expect(decision.nextStatus).toBe("active");
  });
});

describe("hostingNeedsAttention / presentCustomerHostingService", () => {
  it("flags local error rows and missing-on-Enhance live rows", () => {
    expect(hostingNeedsAttention({ status: "error" })).toBe(true);
    expect(
      hostingNeedsAttention({ status: "active", settings: { enhance_sync_missing: true } }),
    ).toBe(true);
    expect(hostingNeedsAttention({ status: "cancelled", enhance_sync_missing: true })).toBe(false);
  });

  it("strips settings from the customer payload and adds display fields", () => {
    const presented = presentCustomerHostingService({
      id: "s1",
      status: "error",
      settings: { provisioning_error: "Website not found", enhance_error_status: 404 },
    });
    expect("settings" in presented).toBe(false);
    expect(presented.display_status).toBe("cancelled");
    expect(presented.status_label).toBe("Canceled");
    expect(presented.is_ended).toBe(true);
    expect(presented.error_reason).toBe("Not found on Enhance");
  });
});

describe("describeEnhanceLookupError", () => {
  it("treats 404 as missing", () => {
    const described = describeEnhanceLookupError({ statusCode: 404, message: "not found" });
    expect(described.missing).toBe(true);
    expect(described.message).toBe("Not found on Enhance");
  });
});
