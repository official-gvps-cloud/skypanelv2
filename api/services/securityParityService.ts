/**
 * Security parity (B10): 2FA enforcement, admin IP allowlist, panel backup
 * settings. Defaults are fail-open — empty allowlist skips IP lockdown, and
 * 2FA is required only after an admin enables the matching toggle.
 */
import { isIP } from "node:net";
import { BlockList } from "node:net";
import type { Request } from "express";
import { getPlatformSetting, setPlatformSetting } from "./platformSettingsService.js";
import { getUpgradeClientIp, sanitizeIP, isValidIP } from "../lib/ipDetection.js";

export const SECURITY_PARITY_SETTINGS_KEY = "security_parity";

const SETTINGS_CACHE_TTL_MS = 15_000;

export interface SecurityParitySettings {
  require_2fa_clients: boolean;
  require_2fa_admins: boolean;
  admin_ip_allowlist: string[];
  panel_backup_enabled: boolean;
  panel_backup_destination: string;
  panel_backup_command: string;
  panel_backup_last_run_at: string | null;
  panel_backup_last_status: string | null;
  panel_backup_last_error: string | null;
  panel_backup_last_path: string | null;
}

export const DEFAULT_SECURITY_PARITY_SETTINGS: SecurityParitySettings = {
  require_2fa_clients: false,
  require_2fa_admins: false,
  admin_ip_allowlist: [],
  panel_backup_enabled: false,
  panel_backup_destination: "",
  panel_backup_command: "",
  panel_backup_last_run_at: null,
  panel_backup_last_status: null,
  panel_backup_last_error: null,
  panel_backup_last_path: null,
};

let settingsCache: { value: SecurityParitySettings; expiresAt: number } | null = null;

export function invalidateSecurityParityCache(): void {
  settingsCache = null;
}

export function __resetSecurityParityCacheForTests(): void {
  settingsCache = null;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (value === "true" || value === 1 || value === "1") return true;
  if (value === "false" || value === 0 || value === "0") return false;
  return fallback;
}

function asNullableString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizeAllowlistEntry(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const slash = trimmed.indexOf("/");
  if (slash === -1) {
    const ip = sanitizeIP(trimmed);
    return isValidIP(ip) ? ip : null;
  }
  const addr = sanitizeIP(trimmed.slice(0, slash));
  const prefix = Number.parseInt(trimmed.slice(slash + 1), 10);
  const kind = isIP(addr);
  if (kind === 0 || !Number.isInteger(prefix)) return null;
  const maxPrefix = kind === 4 ? 32 : 128;
  if (prefix < 0 || prefix > maxPrefix) return null;
  return `${addr}/${prefix}`;
}

export function parseAllowlist(value: unknown): string[] {
  const rawItems: unknown[] = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[\n,]+/)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of rawItems) {
    if (typeof item !== "string") continue;
    const normalized = normalizeAllowlistEntry(item);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }
  return out;
}

export function parseSecurityParitySettings(
  raw: Record<string, unknown> | null | undefined,
): SecurityParitySettings {
  const source = raw ?? {};
  return {
    require_2fa_clients: asBoolean(source.require_2fa_clients, false),
    require_2fa_admins: asBoolean(source.require_2fa_admins, false),
    admin_ip_allowlist: parseAllowlist(source.admin_ip_allowlist),
    panel_backup_enabled: asBoolean(source.panel_backup_enabled, false),
    panel_backup_destination:
      typeof source.panel_backup_destination === "string"
        ? source.panel_backup_destination.trim()
        : "",
    panel_backup_command:
      typeof source.panel_backup_command === "string"
        ? source.panel_backup_command.trim()
        : "",
    panel_backup_last_run_at: asNullableString(source.panel_backup_last_run_at),
    panel_backup_last_status: asNullableString(source.panel_backup_last_status),
    panel_backup_last_error: asNullableString(source.panel_backup_last_error),
    panel_backup_last_path: asNullableString(source.panel_backup_last_path),
  };
}

export async function getSecurityParitySettings(): Promise<SecurityParitySettings> {
  if (settingsCache && settingsCache.expiresAt > Date.now()) {
    return settingsCache.value;
  }
  const raw = await getPlatformSetting(SECURITY_PARITY_SETTINGS_KEY);
  const parsed = parseSecurityParitySettings(raw);
  settingsCache = { value: parsed, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS };
  return parsed;
}

export async function saveSecurityParitySettings(
  next: SecurityParitySettings,
): Promise<SecurityParitySettings> {
  await setPlatformSetting(SECURITY_PARITY_SETTINGS_KEY, { ...next });
  invalidateSecurityParityCache();
  return next;
}

export function isTwoFactorRequiredForRole(
  role: string | undefined,
  settings: SecurityParitySettings,
): boolean {
  if (role === "admin") return settings.require_2fa_admins;
  return settings.require_2fa_clients;
}

export function normalizeClientIp(ip: string | undefined | null): {
  ip: string;
  family: 4 | 6;
} | null {
  if (!ip) return null;
  let sanitized = sanitizeIP(ip);
  if (!sanitized) return null;
  if (sanitized.toLowerCase().startsWith("::ffff:")) {
    const mapped = sanitized.slice(7);
    if (isIP(mapped) === 4) sanitized = mapped;
  }
  const kind = isIP(sanitized);
  if (kind === 4) return { ip: sanitized, family: 4 };
  if (kind === 6) return { ip: sanitized, family: 6 };
  return null;
}

function allowlistEntryIncludesIp(
  entry: string,
  client: { ip: string; family: 4 | 6 },
): boolean {
  const slash = entry.indexOf("/");
  const bl = new BlockList();
  try {
    if (slash === -1) {
      const kind = isIP(entry);
      if (kind === 0) return false;
      if (kind === client.family && entry === client.ip) return true;
      bl.addAddress(entry, kind === 4 ? "ipv4" : "ipv6");
    } else {
      const addr = entry.slice(0, slash);
      const prefix = Number.parseInt(entry.slice(slash + 1), 10);
      const kind = isIP(addr);
      if (kind === 0 || !Number.isInteger(prefix)) return false;
      bl.addSubnet(addr, prefix, kind === 4 ? "ipv4" : "ipv6");
    }
    return bl.check(client.ip, client.family === 4 ? "ipv4" : "ipv6");
  } catch {
    return false;
  }
}

/** Empty allowlist means no restriction. */
export function ipMatchesAllowlist(ip: string | undefined | null, allowlist: string[]): boolean {
  if (!allowlist.length) return true;
  const client = normalizeClientIp(ip);
  if (!client) return false;
  return allowlist.some((entry) => allowlistEntryIncludesIp(entry, client));
}

export function getRequestClientIp(req: Request): string {
  return getUpgradeClientIp(req) ?? "";
}

export interface SecurityParityUserFlags {
  twoFactorEnrollmentRequired: boolean;
  twoFactorPolicyRequired: boolean;
  adminIpDenied: boolean;
}

export async function getSecurityParityFlags(input: {
  role?: string;
  twoFactorEnabled?: boolean;
  clientIp?: string;
}): Promise<SecurityParityUserFlags> {
  const settings = await getSecurityParitySettings();
  const twoFactorPolicyRequired = isTwoFactorRequiredForRole(input.role, settings);
  const twoFactorEnrollmentRequired =
    twoFactorPolicyRequired && !input.twoFactorEnabled;
  const adminIpDenied =
    input.role === "admin" &&
    settings.admin_ip_allowlist.length > 0 &&
    !ipMatchesAllowlist(input.clientIp, settings.admin_ip_allowlist);
  return {
    twoFactorEnrollmentRequired,
    twoFactorPolicyRequired,
    adminIpDenied,
  };
}

export function applySecurityParityFlags<T extends Record<string, unknown>>(
  user: T,
  flags: SecurityParityUserFlags,
): T & SecurityParityUserFlags {
  return {
    ...user,
    twoFactorEnrollmentRequired: flags.twoFactorEnrollmentRequired,
    twoFactorPolicyRequired: flags.twoFactorPolicyRequired,
    adminIpDenied: flags.adminIpDenied,
  };
}

export async function decorateUserWithSecurityParity<T extends {
  role?: string;
  twoFactorEnabled?: boolean;
}>(user: T, req: Request): Promise<T & SecurityParityUserFlags> {
  const flags = await getSecurityParityFlags({
    role: user.role,
    twoFactorEnabled: user.twoFactorEnabled,
    clientIp: getRequestClientIp(req),
  });
  return applySecurityParityFlags(user as T & Record<string, unknown>, flags);
}

export async function getSecurityParityWsDenial(input: {
  role?: string;
  twoFactorEnabled?: boolean;
  isImpersonating?: boolean;
  clientIp?: string;
}): Promise<"ADMIN_IP_DENIED" | "TWO_FACTOR_ENROLLMENT_REQUIRED" | null> {
  if (input.isImpersonating) return null;
  const settings = await getSecurityParitySettings();
  if (input.role === "admin" && settings.admin_ip_allowlist.length > 0) {
    if (!ipMatchesAllowlist(input.clientIp, settings.admin_ip_allowlist)) {
      return "ADMIN_IP_DENIED";
    }
  }
  if (isTwoFactorRequiredForRole(input.role, settings) && !input.twoFactorEnabled) {
    return "TWO_FACTOR_ENROLLMENT_REQUIRED";
  }
  return null;
}
