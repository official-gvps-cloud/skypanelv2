import { describe, expect, it } from "vitest";
import { scrubProviderErrorMessage } from "../../api/lib/errorHandling.js";

describe("scrubProviderErrorMessage", () => {
  it("rewrites 'Linode' to 'server' in free text", () => {
    expect(scrubProviderErrorMessage("A backup is currently in progress for this Linode."))
      .toBe("A backup is currently in progress for this server.");
  });

  it("rewrites 'NodeBalancer' to 'load balancer'", () => {
    expect(scrubProviderErrorMessage("NodeBalancer 12345 not found"))
      .toBe("load balancer 12345 not found");
  });

  it("rewrites 'LKE' to 'Kubernetes cluster'", () => {
    expect(scrubProviderErrorMessage("LKE cluster quota exceeded"))
      .toBe("Kubernetes cluster cluster quota exceeded");
  });

  it("rewrites 'Akamai' to 'service provider'", () => {
    expect(scrubProviderErrorMessage("Request rejected by Akamai edge."))
      .toBe("Request rejected by service provider edge.");
  });

  it("rewrites mixed-case Akamai brand tokens", () => {
    expect(scrubProviderErrorMessage("AKAMAI policy blocked this request"))
      .toBe("service provider policy blocked this request");
  });

  it("leaves text without upstream brand names unchanged", () => {
    expect(scrubProviderErrorMessage("Invalid input"))
      .toBe("Invalid input");
  });

  it("returns empty string for empty / null / undefined", () => {
    expect(scrubProviderErrorMessage("")).toBe("");
    expect(scrubProviderErrorMessage(null)).toBe("");
    expect(scrubProviderErrorMessage(undefined)).toBe("");
  });
});
