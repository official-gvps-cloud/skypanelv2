/**
 * Unified IP Detection Service
 *
 * Provides centralized IP detection logic that handles X-Forwarded-For headers
 * and proxy scenarios consistently across the application.
 */

import type { IncomingMessage } from "http";
import { isIP as nodeIsIP } from "node:net";

/**
 * Minimal request shape for client-IP detection.
 * Express `Request` and raw HTTP `IncomingMessage` (WebSocket upgrades) both fit.
 */
export type ClientIpRequest = Pick<IncomingMessage, "headers"> & {
  ip?: string;
  method?: string;
  url?: string;
  path?: string;
  socket?: { remoteAddress?: string | null };
  connection?: { remoteAddress?: string | null };
};

/**
 * Returns true if `ip` is a proxy we trust to set X-Forwarded-For:
 *  - loopback (IPv4/IPv6, incl. IPv4-mapped IPv6)
 *  - RFC1918 private ranges (10/8, 172.16/12, 192.168/16)
 *  - link-local (169.254/16)
 *
 * Anything else is untrusted — getClientIP falls back to the socket address.
 * MUST stay in lockstep with the trust-proxy function in api/app.ts.
 */
export function isTrustedProxy(ip: string | undefined | null): boolean {
  if (!ip) return false;
  if (
    ip === "127.0.0.1" ||
    ip === "::1" ||
    ip === "::ffff:127.0.0.1"
  ) {
    return true;
  }
  if (
    ip.startsWith("10.") ||
    ip.startsWith("192.168.") ||
    ip.startsWith("169.254.")
  ) {
    return true;
  }
  if (ip.startsWith("172.")) {
    const secondOctet = parseInt(ip.split(".")[1] || "0", 10);
    if (secondOctet >= 16 && secondOctet <= 31) {
      return true;
    }
  }
  return false;
}

export interface IPDetectionResult {
  ip: string;
  source: "x-forwarded-for" | "x-real-ip" | "socket" | "fallback";
  originalHeader?: string;
  isValid: boolean;
  warnings?: string[];
}

export interface IPDetectionOptions {
  trustProxy?: boolean;
  enableLogging?: boolean;
  fallbackIP?: string;
}

/**
 * Validates if a string is a valid IP address (IPv4 or IPv6)
 */
export function isValidIP(ip: string): boolean {
  const sanitized = sanitizeIP(ip);
  return nodeIsIP(sanitized) !== 0;
}

/**
 * Sanitizes an IP address by removing invalid characters and normalizing format
 */
export function sanitizeIP(ip: string): string {
  if (!ip || typeof ip !== "string") {
    return "";
  }

  let sanitized = ip.trim().replace(/^["']|["']$/g, "");

  // Handle bracketed IPv6 with optional port: [::1]:3000
  if (sanitized.startsWith("[")) {
    const endBracket = sanitized.indexOf("]");
    if (endBracket > 1) {
      sanitized = sanitized.slice(1, endBracket);
    }
  }

  // Remove IPv6 zone index if present: fe80::1%lo0
  const zoneSeparator = sanitized.indexOf("%");
  if (zoneSeparator > -1) {
    sanitized = sanitized.slice(0, zoneSeparator);
  }

  // Handle IPv4 with port: 1.2.3.4:5678
  const ipv4WithPortMatch = sanitized.match(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/);
  if (ipv4WithPortMatch) {
    sanitized = ipv4WithPortMatch[1];
  }

  // Handle IPv4-mapped IPv6 addresses from Node sockets: ::ffff:1.2.3.4
  const mappedIpv4Match = sanitized.match(
    /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i,
  );
  if (mappedIpv4Match) {
    sanitized = mappedIpv4Match[1];
  }

  return sanitized;
}

/**
 * Extracts the first valid IP from X-Forwarded-For header
 */
function extractFromForwardedFor(header: string): {
  ip: string;
  isValid: boolean;
  warnings?: string[];
} {
  if (!header) {
    return { ip: "", isValid: false };
  }

  const warnings: string[] = [];
  const ips = header.split(",").map((ip) => ip.trim());

  if (ips.length > 1) {
    warnings.push(
      `Multiple IPs in X-Forwarded-For header: ${ips.length} entries`,
    );
  }

  // Take the first IP (leftmost is the original client)
  const firstIP = ips[0];
  const sanitized = sanitizeIP(firstIP);
  const valid = isValidIP(sanitized);

  if (!valid && sanitized) {
    warnings.push(`Invalid IP format in X-Forwarded-For: ${firstIP}`);
  }

  return {
    ip: sanitized,
    isValid: valid,
    warnings: warnings.length > 0 ? warnings : undefined,
  };
}

/**
 * Gets the client IP address from a request with comprehensive proxy support
 */
export function getClientIP(
  req: ClientIpRequest,
  options: IPDetectionOptions = {},
): IPDetectionResult {
  const {
    trustProxy = true,
    enableLogging = false,
    fallbackIP = "127.0.0.1",
  } = options;

  const warnings: string[] = [];
  let result: IPDetectionResult;

  // 1. Use Express's built-in req.ip if trust proxy is configured properly
  // req.ip is populated based on the app.set('trust proxy', ...) configuration
  if (trustProxy && req.ip) {
    const sanitized = sanitizeIP(req.ip);
    if (isValidIP(sanitized)) {
      result = {
        ip: sanitized,
        source: "x-forwarded-for", // Express derives req.ip from X-Forwarded-For
        originalHeader: req.headers["x-forwarded-for"] as string | undefined,
        isValid: true,
      };
    }
  }

  // 1b. Defense in depth: the manual header parsing below (True-Client-IP,
  // X-Forwarded-For, X-Real-IP) bypasses Express's trust-proxy function, so
  // gate it on the *immediate peer* being a trusted proxy. If the request
  // came directly from an untrusted client, ignore all forwarded headers and
  // use the socket address. (req.ip above already honored trust-proxy.)
  const peerSocketAddr =
    (req.socket as any)?.remoteAddress || req.connection?.remoteAddress || "";
  const peerIsTrusted = isTrustedProxy(peerSocketAddr);
  if (!peerIsTrusted && !result) {
    const socketSanitized = sanitizeIP(peerSocketAddr);
    if (isValidIP(socketSanitized)) {
      result = {
        ip: socketSanitized,
        source: "socket",
        isValid: true,
        warnings: [
          "Untrusted peer: forwarded headers ignored, using socket address",
        ],
      };
    } else {
      result = {
        ip: fallbackIP,
        source: "fallback",
        isValid: isValidIP(fallbackIP),
        warnings: ["Untrusted peer and no valid socket address; using fallback"],
      };
    }
  }

  // 2. Try True-Client-IP header (often set by upstream proxies/CDNs)
  if (!result && trustProxy && req.headers["true-client-ip"]) {
    const trueClientIp = req.headers["true-client-ip"];
    const headerValue = Array.isArray(trueClientIp)
      ? trueClientIp[0]
      : trueClientIp;
    const sanitized = sanitizeIP(headerValue);

    if (isValidIP(sanitized)) {
      result = {
        ip: sanitized,
        source: "x-real-ip", // Grouping with x-real-ip source for legacy compatibility
        originalHeader: headerValue,
        isValid: true,
      };
    } else {
      warnings.push(`Invalid True-Client-IP header: ${headerValue}`);
    }
  }

  // 3. Fallback: Manual X-Forwarded-For parsing
  if (!result && trustProxy && req.headers["x-forwarded-for"]) {
    const forwardedFor = req.headers["x-forwarded-for"];
    const headerValue = Array.isArray(forwardedFor)
      ? forwardedFor[0]
      : forwardedFor;

    const extraction = extractFromForwardedFor(headerValue);

    if (extraction.isValid) {
      result = {
        ip: extraction.ip,
        source: "x-forwarded-for",
        originalHeader: headerValue,
        isValid: true,
        warnings: extraction.warnings,
      };
    } else {
      warnings.push(`Invalid X-Forwarded-For header: ${headerValue}`);
      if (extraction.warnings) {
        warnings.push(...extraction.warnings);
      }
    }
  }

  // 4. Try X-Real-IP header as fallback
  if (!result && trustProxy && req.headers["x-real-ip"]) {
    const realIP = req.headers["x-real-ip"];
    const headerValue = Array.isArray(realIP) ? realIP[0] : realIP;
    const sanitized = sanitizeIP(headerValue);

    if (isValidIP(sanitized)) {
      result = {
        ip: sanitized,
        source: "x-real-ip",
        originalHeader: headerValue,
        isValid: true,
      };
    } else {
      warnings.push(`Invalid X-Real-IP header: ${headerValue}`);
    }
  }

  // 5. Try socket remote address
  if (!result) {
    const socketIP =
      (req.socket as any)?.remoteAddress || req.connection?.remoteAddress;

    if (socketIP) {
      const sanitized = sanitizeIP(socketIP);

      if (isValidIP(sanitized)) {
        result = {
          ip: sanitized,
          source: "socket",
          isValid: true,
        };
      } else {
        warnings.push(`Invalid socket remote address: ${socketIP}`);
      }
    }
  }

  // 6. Use fallback IP if nothing else worked
  if (!result) {
    warnings.push("No valid IP found in any source, using fallback");
    result = {
      ip: fallbackIP,
      source: "fallback",
      isValid: isValidIP(fallbackIP),
    };
  }

  // Add warnings to result
  if (warnings.length > 0) {
    result.warnings = warnings;
  }

  // Log IP detection for debugging
  if (enableLogging) {
    logIPDetection(req, result);
  }

  return result;
}

/**
 * Logs IP detection results for debugging and monitoring
 */
export function logIPDetection(req: ClientIpRequest, result: IPDetectionResult): void {
  const logData = {
    timestamp: new Date().toISOString(),
    method: req.method,
    path: req.path || req.url,
    detectedIP: result.ip,
    source: result.source,
    isValid: result.isValid,
    headers: {
      "x-forwarded-for": req.headers["x-forwarded-for"],
      "x-real-ip": req.headers["x-real-ip"],
      "user-agent": req.headers["user-agent"],
    },
    socketAddress: (req.socket as any)?.remoteAddress,
    warnings: result.warnings,
  };

  // Log with appropriate level based on validity and warnings
  if (!result.isValid || result.warnings) {
    console.warn("IP Detection Warning:", JSON.stringify(logData, null, 2));
  } else {
    // Always log in development, or when explicitly enabled
    console.log("IP Detection:", JSON.stringify(logData, null, 2));
  }
}

/**
 * Simple wrapper function for backward compatibility
 * Returns just the IP string like the original getIp function
 */
export function getIP(req: ClientIpRequest, options: IPDetectionOptions = {}): string {
  const result = getClientIP(req, options);
  return result.ip;
}

/**
 * Client IP for HTTP and WebSocket upgrades.
 *
 * Same rules as `getClientIP` / Express trust-proxy: forwarded headers
 * (`X-Forwarded-For`, `X-Real-IP`, `True-Client-IP`) are honored only when
 * the TCP peer is a trusted proxy (loopback, RFC1918, link-local). An
 * untrusted peer cannot spoof the admin IP allowlist by sending
 * `X-Forwarded-For: <allowlisted-ip>`.
 */
export function getUpgradeClientIp(
  req?: ClientIpRequest | null,
  options: IPDetectionOptions = {},
): string | undefined {
  if (!req) return undefined;
  const ip = getClientIP(req, {
    trustProxy: true,
    enableLogging: false,
    ...options,
  }).ip;
  return ip || undefined;
}

/**
 * Enhanced IP detection with validation for security-sensitive operations
 */
export function getValidatedClientIP(
  req: ClientIpRequest,
  options: IPDetectionOptions = {},
): IPDetectionResult {
  const result = getClientIP(req, options);

  // Additional validation for security-sensitive operations
  if (result.ip === "127.0.0.1" || result.ip === "::1") {
    if (!result.warnings) {
      result.warnings = [];
    }
    result.warnings.push(
      "Localhost IP detected - may indicate proxy misconfiguration",
    );
  }

  // Check for private IP ranges that might indicate proxy issues
  if (
    result.ip.startsWith("192.168.") ||
    result.ip.startsWith("10.") ||
    result.ip.startsWith("172.")
  ) {
    if (!result.warnings) {
      result.warnings = [];
    }
    result.warnings.push(
      "Private IP range detected - verify proxy configuration",
    );
  }

  return result;
}

/**
 * Configuration validation for IP detection settings
 */
export function validateIPDetectionConfig(): {
  isValid: boolean;
  warnings: string[];
} {
  const warnings: string[] = [];

  // Check if trust proxy is properly configured.
  // Default is false (see parseTrustProxy in api/config/index.ts) — operators
  // must opt in via TRUST_PROXY=true (or a hop count) when running behind
  // a reverse proxy.
  const trustProxy = process.env.TRUST_PROXY;
  if (trustProxy === undefined) {
    warnings.push(
      "TRUST_PROXY environment variable not set - using default (false)",
    );
  }

  // Validate fallback IP if provided
  const fallbackIP = process.env.IP_DETECTION_FALLBACK;
  if (fallbackIP && !isValidIP(fallbackIP)) {
    warnings.push(`Invalid IP_DETECTION_FALLBACK: ${fallbackIP}`);
  }

  return {
    isValid: warnings.length === 0,
    warnings,
  };
}
