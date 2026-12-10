import { describe, expect, it } from "vitest";
import {
  ErrorCodes,
  extractProviderErrorMessage,
  handleProviderError,
  toSafeErrorMessage,
} from "../../api/lib/errorHandling.js";

/**
 * Mirror of linodeService.buildProviderApiError shape used by the
 * security remediation — status mapping must work without axios.
 */
function makeProviderShapedError(status: number, data: unknown, message?: string): any {
  const err: any = new Error(
    message ??
      (typeof data === "object" && data && "errors" in (data as any)
        ? (data as any).errors?.[0]?.reason || JSON.stringify(data)
        : typeof data === "string"
          ? data
          : `API error: ${status}`),
  );
  err.status = status;
  err.response = { status, data };
  return err;
}

describe("handleProviderError status mapping", () => {
  it("maps 429 to PROVIDER_RATE_LIMIT via response.status", () => {
    const err = makeProviderShapedError(429, {
      errors: [{ reason: "Rate limit exceeded" }],
    });
    const structured = handleProviderError(err, "linode", "create VPS instance");

    expect(structured.statusCode).toBe(429);
    expect(structured.code).toBe(ErrorCodes.PROVIDER_RATE_LIMIT);
    expect(structured.message).toBe("Rate limit exceeded");
  });

  it("maps 404 to RESOURCE_NOT_FOUND via top-level status fallback", () => {
    // Only top-level status (no response) — belt for half-migrated throws
    const err: any = new Error('{"errors":[{"reason":"Not found"}]}');
    err.status = 404;

    const structured = handleProviderError(err, "linode", "fetch marketplace apps");

    expect(structured.statusCode).toBe(404);
    expect(structured.code).toBe(ErrorCodes.RESOURCE_NOT_FOUND);
  });

  it("maps 404 via response.status when both are set", () => {
    const err = makeProviderShapedError(404, {
      errors: [{ reason: "Linode not found" }],
    });
    const structured = handleProviderError(err, "linode", "get instance");

    expect(structured.statusCode).toBe(404);
    expect(structured.code).toBe(ErrorCodes.RESOURCE_NOT_FOUND);
    // Brand scrubbed out of the surfaced reason
    expect(structured.message).toBe("server not found");
    expect(structured.message.toLowerCase()).not.toContain("linode");
  });

  it("does not attach originalError to details (SEC-001)", () => {
    const raw =
      'Linode API error: 400 Bad Request - {"errors":[{"reason":"A backup is currently in progress for this Linode."}]}';
    const err: any = new Error(raw);
    err.status = 400;
    err.response = {
      status: 400,
      data: {
        errors: [
          { reason: "A backup is currently in progress for this Linode." },
        ],
      },
    };

    const structured = handleProviderError(err, "linode", "trigger snapshot");

    expect(structured.details).toEqual({
      provider: "linode",
      operation: "trigger snapshot",
    });
    expect(structured.details).not.toHaveProperty("originalError");
    expect(structured.message.toLowerCase()).not.toContain("linode");
    expect(structured.message).toContain("server");
  });

  it("extracts errors[0].reason from response.data and scrubs brands", () => {
    const err = makeProviderShapedError(400, {
      errors: [{ reason: "Akamai rejected the Linode request" }],
    });

    const message = extractProviderErrorMessage(err, "linode");
    expect(message).toBe("service provider rejected the server request");
    expect(message.toLowerCase()).not.toContain("linode");
    expect(message.toLowerCase()).not.toContain("akamai");
  });

  it("falls back to PROVIDER_API_ERROR for unmapped client statuses (e.g. 400)", () => {
    const err = makeProviderShapedError(400, {
      errors: [{ reason: "Invalid input" }],
    });
    const structured = handleProviderError(err, "linode", "create VPS instance");

    expect(structured.statusCode).toBe(400);
    expect(structured.code).toBe(ErrorCodes.PROVIDER_API_ERROR);
    expect(structured.message).toBe("Invalid input");
  });

  it("scrubs brands via toSafeErrorMessage (dev sendSafeErrorResponse path)", () => {
    expect(toSafeErrorMessage(new Error("Linode API busy"))).toBe("server API busy");
    expect(toSafeErrorMessage(new Error("Akamai blocked"))).toBe("service provider blocked");
  });

  // Finding 4: errors-array entry with neither reason nor message must
  // return a generic string, not JSON.stringify(firstError) which leaks
  // raw error object structure.
  it("returns generic fallback for errors[0] without reason or message", () => {
    const err = makeProviderShapedError(400, {
      errors: [{ someUnknownField: "internal_detail_12345" }],
    });

    const message = extractProviderErrorMessage(err, "linode");
    expect(message).toBe("Unrecognized provider error format");
    expect(message).not.toContain("someUnknownField");
    expect(message).not.toContain("{");
    expect(message).not.toContain("JSON");
  });

  // Finding 5: when parsed JSON body has no recognized error fields,
  // buildProviderApiError should fall back to statusText, not the raw
  // response body text.
  it("uses statusText as message when JSON body has no recognized fields", () => {
    // Simulates what buildProviderApiError produces: response.data is set
    // to the parsed object, but message falls back to statusText.
    const err = makeProviderShapedError(
      503,
      { unrelated: "field", foo: "bar" },
      "Service Unavailable", // simulates response.statusText fallback
    );

    const structured = handleProviderError(err, "linode", "fetch instance");

    expect(structured.message).toBe("Service Unavailable");
    // Must not contain raw JSON fields from the body
    expect(structured.message).not.toContain("unrelated");
    expect(structured.message).not.toContain("foo");
  });
});
