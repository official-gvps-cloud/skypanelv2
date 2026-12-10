import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetPlatformSetting = vi.fn();
const mockSetPlatformSetting = vi.fn();

vi.mock("../../api/services/platformSettingsService.js", () => ({
  getPlatformSetting: (...args: unknown[]) => mockGetPlatformSetting(...args),
  setPlatformSetting: (...args: unknown[]) => mockSetPlatformSetting(...args),
}));

import {
  __resetSecurityParityCacheForTests,
  getSecurityParityFlags,
  ipMatchesAllowlist,
  isTwoFactorRequiredForRole,
  normalizeAllowlistEntry,
  parseAllowlist,
  parseSecurityParitySettings,
} from "../../api/services/securityParityService.js";

describe("securityParityService", () => {
  beforeEach(() => {
    __resetSecurityParityCacheForTests();
    mockGetPlatformSetting.mockReset();
    mockSetPlatformSetting.mockReset();
  });

  it("defaults 2FA and allowlist to fail-open", () => {
    const settings = parseSecurityParitySettings(null);
    expect(settings.require_2fa_clients).toBe(false);
    expect(settings.require_2fa_admins).toBe(false);
    expect(settings.admin_ip_allowlist).toEqual([]);
    expect(settings.panel_backup_enabled).toBe(false);
  });

  it("parses allowlist lines and CIDR, dropping blanks and duplicates", () => {
    expect(parseAllowlist("203.0.113.10\n\n203.0.113.10\n10.0.0.0/8")).toEqual([
      "203.0.113.10",
      "10.0.0.0/8",
    ]);
    expect(normalizeAllowlistEntry("not-an-ip")).toBeNull();
  });

  it("treats an empty allowlist as unrestricted", () => {
    expect(ipMatchesAllowlist("203.0.113.9", [])).toBe(true);
  });

  it("matches exact IPs and CIDR ranges", () => {
    expect(ipMatchesAllowlist("203.0.113.9", ["203.0.113.9"])).toBe(true);
    expect(ipMatchesAllowlist("203.0.113.10", ["203.0.113.9"])).toBe(false);
    expect(ipMatchesAllowlist("10.1.2.3", ["10.0.0.0/8"])).toBe(true);
    expect(ipMatchesAllowlist("11.1.2.3", ["10.0.0.0/8"])).toBe(false);
  });

  it("normalizes IPv4-mapped IPv6 against an IPv4 allowlist", () => {
    expect(ipMatchesAllowlist("::ffff:203.0.113.9", ["203.0.113.9"])).toBe(true);
  });

  it("requires 2FA only for the matching role after the toggle is on", () => {
    const off = parseSecurityParitySettings({});
    expect(isTwoFactorRequiredForRole("admin", off)).toBe(false);
    expect(isTwoFactorRequiredForRole("user", off)).toBe(false);

    const on = parseSecurityParitySettings({
      require_2fa_admins: true,
      require_2fa_clients: true,
    });
    expect(isTwoFactorRequiredForRole("admin", on)).toBe(true);
    expect(isTwoFactorRequiredForRole("user", on)).toBe(true);
  });

  it("sets enrollment and IP flags from stored settings", async () => {
    mockGetPlatformSetting.mockResolvedValue({
      require_2fa_admins: true,
      admin_ip_allowlist: ["10.0.0.1"],
    });

    const enrolledAdmin = await getSecurityParityFlags({
      role: "admin",
      twoFactorEnabled: true,
      clientIp: "10.0.0.1",
    });
    expect(enrolledAdmin.twoFactorPolicyRequired).toBe(true);
    expect(enrolledAdmin.twoFactorEnrollmentRequired).toBe(false);
    expect(enrolledAdmin.adminIpDenied).toBe(false);

    const lockedAdmin = await getSecurityParityFlags({
      role: "admin",
      twoFactorEnabled: false,
      clientIp: "203.0.113.9",
    });
    expect(lockedAdmin.twoFactorEnrollmentRequired).toBe(true);
    expect(lockedAdmin.adminIpDenied).toBe(true);

    const customer = await getSecurityParityFlags({
      role: "user",
      twoFactorEnabled: false,
      clientIp: "203.0.113.9",
    });
    expect(customer.adminIpDenied).toBe(false);
    expect(customer.twoFactorEnrollmentRequired).toBe(false);
  });
});
