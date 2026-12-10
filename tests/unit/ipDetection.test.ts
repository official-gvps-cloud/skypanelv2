import { describe, expect, it } from "vitest";
import {
  getClientIP,
  getUpgradeClientIp,
  isTrustedProxy,
} from "../../api/lib/ipDetection.js";

function fakeReq(opts: {
  remoteAddress: string;
  forwardedFor?: string | string[];
  realIp?: string;
  trueClientIp?: string;
  expressIp?: string;
}) {
  return {
    headers: {
      ...(opts.forwardedFor !== undefined
        ? { "x-forwarded-for": opts.forwardedFor }
        : {}),
      ...(opts.realIp !== undefined ? { "x-real-ip": opts.realIp } : {}),
      ...(opts.trueClientIp !== undefined
        ? { "true-client-ip": opts.trueClientIp }
        : {}),
    },
    socket: { remoteAddress: opts.remoteAddress },
    ...(opts.expressIp !== undefined ? { ip: opts.expressIp } : {}),
  };
}

describe("getClientIP / getUpgradeClientIp trusted-proxy rules", () => {
  it("ignores leftmost X-Forwarded-For from an untrusted public peer", () => {
    const req = fakeReq({
      remoteAddress: "203.0.113.50",
      forwardedFor: "10.0.0.1",
    });
    expect(getUpgradeClientIp(req)).toBe("203.0.113.50");
    expect(getClientIP(req).ip).toBe("203.0.113.50");
    expect(getClientIP(req).source).toBe("socket");
  });

  it("ignores a prepended allowlisted hop when the TCP peer is untrusted", () => {
    const req = fakeReq({
      remoteAddress: "198.51.100.20",
      forwardedFor: "10.0.0.1, 198.51.100.20",
    });
    expect(getUpgradeClientIp(req)).toBe("198.51.100.20");
  });

  it("ignores X-Real-IP and True-Client-IP from an untrusted peer", () => {
    const req = fakeReq({
      remoteAddress: "203.0.113.50",
      forwardedFor: "10.0.0.1",
      realIp: "10.0.0.1",
      trueClientIp: "10.0.0.1",
    });
    expect(getUpgradeClientIp(req)).toBe("203.0.113.50");
  });

  it("sanitizes IPv4-mapped untrusted sockets and still ignores XFF", () => {
    const req = fakeReq({
      remoteAddress: "::ffff:203.0.113.50",
      forwardedFor: "10.0.0.1",
    });
    expect(getUpgradeClientIp(req)).toBe("203.0.113.50");
  });

  it("honors X-Forwarded-For only when the TCP peer is a trusted proxy", () => {
    const loopback = fakeReq({
      remoteAddress: "127.0.0.1",
      forwardedFor: "203.0.113.9",
    });
    expect(getUpgradeClientIp(loopback)).toBe("203.0.113.9");

    const mappedLoopback = fakeReq({
      remoteAddress: "::ffff:127.0.0.1",
      forwardedFor: "203.0.113.9",
    });
    expect(getUpgradeClientIp(mappedLoopback)).toBe("203.0.113.9");

    const privatePeer = fakeReq({
      remoteAddress: "10.0.0.2",
      forwardedFor: "203.0.113.9",
    });
    expect(getUpgradeClientIp(privatePeer)).toBe("203.0.113.9");
  });

  it("uses the socket address when no forwarded headers are present", () => {
    expect(
      getUpgradeClientIp(fakeReq({ remoteAddress: "203.0.113.50" })),
    ).toBe("203.0.113.50");
  });

  it("returns undefined when the upgrade request is missing", () => {
    expect(getUpgradeClientIp(undefined)).toBeUndefined();
    expect(getUpgradeClientIp(null)).toBeUndefined();
  });

  it("keeps isTrustedProxy in lockstep with loopback / RFC1918 / link-local", () => {
    expect(isTrustedProxy("127.0.0.1")).toBe(true);
    expect(isTrustedProxy("::1")).toBe(true);
    expect(isTrustedProxy("::ffff:127.0.0.1")).toBe(true);
    expect(isTrustedProxy("10.1.2.3")).toBe(true);
    expect(isTrustedProxy("192.168.1.1")).toBe(true);
    expect(isTrustedProxy("172.16.0.1")).toBe(true);
    expect(isTrustedProxy("169.254.1.1")).toBe(true);
    expect(isTrustedProxy("203.0.113.50")).toBe(false);
    expect(isTrustedProxy("172.32.0.1")).toBe(false);
  });
});
