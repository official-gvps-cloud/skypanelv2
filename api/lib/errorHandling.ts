/**
 * Backend error handling utilities
 * Provides structured error responses, retry logic, and error logging
 */

import { config } from "../config/index.js";

export interface StructuredError {
  code: string;
  message: string;
  details?: any;
  statusCode: number;
}

interface SafeErrorResponseOptions {
  fallbackMessage?: string;
  includeDetailsInDev?: boolean;
}

/**
 * Error codes for consistent error handling
 */
export const ErrorCodes = {
  // Authentication errors
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  INVALID_TOKEN: 'INVALID_TOKEN',
  
  // Validation errors
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  INVALID_INPUT: 'INVALID_INPUT',
  DUPLICATE_RESOURCE: 'DUPLICATE_RESOURCE',
  PASSWORD_TOO_WEAK: 'PASSWORD_TOO_WEAK',
  
  // Provider errors
  PROVIDER_API_ERROR: 'PROVIDER_API_ERROR',
  PROVIDER_TIMEOUT: 'PROVIDER_TIMEOUT',
  PROVIDER_RATE_LIMIT: 'PROVIDER_RATE_LIMIT',
  PROVIDER_UNAVAILABLE: 'PROVIDER_UNAVAILABLE',
  
  // Resource errors
  RESOURCE_NOT_FOUND: 'RESOURCE_NOT_FOUND',
  RESOURCE_CONFLICT: 'RESOURCE_CONFLICT',
  
  // SSH key errors
  SSH_KEY_INVALID: 'SSH_KEY_INVALID',
  SSH_KEY_DUPLICATE: 'SSH_KEY_DUPLICATE',
  SSH_KEY_SYNC_FAILED: 'SSH_KEY_SYNC_FAILED',
  
  // VPS errors
  VPS_CREATION_FAILED: 'VPS_CREATION_FAILED',
  VPS_ACTION_FAILED: 'VPS_ACTION_FAILED',
  MARKETPLACE_APP_INVALID: 'MARKETPLACE_APP_INVALID',
  REGION_INCOMPATIBLE: 'REGION_INCOMPATIBLE',
  
  // Generic errors
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  DATABASE_ERROR: 'DATABASE_ERROR',
  NETWORK_ERROR: 'NETWORK_ERROR',
} as const;

/**
 * Create a structured error response
 */
export function createError(
  code: string,
  message: string,
  statusCode: number = 500,
  details?: any
): StructuredError {
  return {
    code,
    message,
    statusCode,
    details
  };
}

/**
 * Check if an error is retryable (transient error)
 */
export function isRetryableError(error: any): boolean {
  // Network errors
  if (error.code === 'ECONNRESET' || 
      error.code === 'ETIMEDOUT' || 
      error.code === 'ENOTFOUND' ||
      error.code === 'ECONNREFUSED') {
    return true;
  }
  
  // HTTP status codes that are retryable
  if (error.response?.status) {
    const status = error.response.status;
    // 408 Request Timeout, 429 Too Many Requests, 500+ Server Errors
    if (status === 408 || status === 429 || status >= 500) {
      return true;
    }
  }
  
  // Provider-specific timeout errors
  if (error.message?.toLowerCase().includes('timeout') ||
      error.message?.toLowerCase().includes('timed out')) {
    return true;
  }
  
  return false;
}

/**
 * Retry configuration
 */
export interface RetryConfig {
  maxRetries: number;
  initialDelay: number; // milliseconds
  maxDelay: number; // milliseconds
  backoffMultiplier: number;
  retryableErrors?: (error: any) => boolean;
}

const DEFAULT_RETRY_CONFIG: RetryConfig = {
  maxRetries: 3,
  initialDelay: 1000,
  maxDelay: 10000,
  backoffMultiplier: 2,
  retryableErrors: isRetryableError
};

/**
 * Sleep utility for retry delays
 */
function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Execute a function with retry logic for transient errors
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  config: Partial<RetryConfig> = {}
): Promise<T> {
  const {
    maxRetries,
    initialDelay,
    maxDelay,
    backoffMultiplier,
    retryableErrors
  } = { ...DEFAULT_RETRY_CONFIG, ...config };
  
  let lastError: any;
  let delay = initialDelay;
  
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error: any) {
      lastError = error;
      
      // Check if error is retryable
      const shouldRetry = retryableErrors ? retryableErrors(error) : isRetryableError(error);
      
      // Don't retry if this was the last attempt or error is not retryable
      if (attempt === maxRetries || !shouldRetry) {
        break;
      }
      
      // Log retry attempt
      console.warn('Retry attempt after error', {
        attempt: attempt + 1,
        maxRetries,
        message: error.message,
        code: error.code,
        status: error.response?.status
      });
      
      // Wait before retrying with exponential backoff
      await sleep(Math.min(delay, maxDelay));
      delay *= backoffMultiplier;
    }
  }
  
  // All retries exhausted, throw the last error
  throw lastError;
}

/**
 * Log error with context for debugging
 */
export function logError(
  context: string,
  error: any,
  additionalInfo?: Record<string, any>
): void {
  const errorInfo = {
    context,
    message: error.message,
    code: error.code,
    stack: error.stack,
    statusCode: error.response?.status,
    responseData: error.response?.data,
    ...additionalInfo
  };
  
  console.error('[ERROR]', errorInfo);
}

/**
 * Strip upstream provider brand names from a provider-derived error
 * string before it is sent to the frontend. Only replaces words from
 * a fixed whitelist — never removes or rewrites anything we don't
 * recognize. Server logs still receive the un-scrubbed message via
 * `logError`; only the response body is sanitized.
 */
const PROVIDER_BRAND_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\blinode\b/gi, "server"],
  [/\bnodebalancer\b/gi, "load balancer"],
  [/\blke\b/gi, "Kubernetes cluster"],
  [/\bakamai\b/gi, "service provider"],
];

export function scrubProviderErrorMessage(
  message: string | undefined | null,
): string {
  if (!message) return "";
  let s = message;
  for (const [pattern, replacement] of PROVIDER_BRAND_REPLACEMENTS) {
    s = s.replace(pattern, replacement);
  }
  return s;
}

/**
 * Extract user-friendly error message from provider API error
 */
export function extractProviderErrorMessage(error: any, provider: string): string {
  // Check for response data with error message
  if (error.response?.data) {
    const data = error.response.data;

    // Check for Linode errors array format
    if (data.errors && Array.isArray(data.errors) && data.errors.length > 0) {
      const firstError = data.errors[0];
      const reason = firstError.reason || '';
      const field = firstError.field;

      // Handle password strength errors with user-friendly message
      if (
        field === 'root_pass' ||
        (reason.toLowerCase().includes('password') &&
         (reason.toLowerCase().includes('strength') ||
          reason.toLowerCase().includes('complexity') ||
          reason.includes('did not meet')))
      ) {
        return 'Password does not meet strength requirements. Please use a stronger password with at least 8 characters, including uppercase, lowercase, numbers, and special characters.';
      }

      return scrubProviderErrorMessage(reason || firstError.message || "Unrecognized provider error format");
    }

    // Common error message fields
    if (data.message) return scrubProviderErrorMessage(data.message);
    if (data.error) {
      if (typeof data.error === 'string') return scrubProviderErrorMessage(data.error);
      if (data.error.message) return scrubProviderErrorMessage(data.error.message);
    }
  }

  // Check for error message directly
  if (error.message) {
    // Check for password strength error in message
    const message = error.message;
    if (
      message.toLowerCase().includes('password') &&
      (message.toLowerCase().includes('strength') ||
       message.toLowerCase().includes('complexity') ||
       message.includes('did not meet'))
    ) {
      return 'Password does not meet strength requirements. Please use a stronger password with at least 8 characters, including uppercase, lowercase, numbers, and special characters.';
    }

    // Remove technical details from message
    if (message.includes('Request failed with status code')) {
      return scrubProviderErrorMessage(`${provider} API error: ${error.response?.status || 'Unknown error'}`);
    }

    // If the message is a raw upstream JSON body, try to surface the
    // meaningful `errors[0].reason` (or `errors[0].message`) field
    // rather than dumping the whole JSON blob into the toast.
    try {
      const parsed = JSON.parse(message);
      if (parsed && typeof parsed === "object") {
        if (Array.isArray(parsed.errors) && parsed.errors.length > 0) {
          const first = parsed.errors[0];
          const reason = first?.reason || first?.message;
          if (typeof reason === "string" && reason.length > 0) {
            return scrubProviderErrorMessage(reason);
          }
        }
        if (typeof parsed.message === "string") {
          return scrubProviderErrorMessage(parsed.message);
        }
        if (parsed.error) {
          if (typeof parsed.error === "string") {
            return scrubProviderErrorMessage(parsed.error);
          }
          if (typeof parsed.error.message === "string") {
            return scrubProviderErrorMessage(parsed.error.message);
          }
        }
      }
    } catch {
      // Not JSON — fall through to the plain-message branch.
    }

    return scrubProviderErrorMessage(message);
  }

  // Fallback
  return scrubProviderErrorMessage(`${provider} API request failed`);
}

/**
 * Handle provider API errors with structured response.
 *
 * `provider` is the canonical provider type string (e.g. `"linode"`,
 * `"digitalocean"`). It is interpolated into the log context and the
 * response body so the caller can render a correct whitelabel message;
 * it does not have to match an upstream brand.
 */
export function handleProviderError(
  error: any,
  provider: string,
  operation: string
): StructuredError {
  logError(`${provider} ${operation}`, error);
  
  const message = extractProviderErrorMessage(error, provider);
  
  // Determine error code based on status.
  // Prefer axios-style error.response.status; fall back to top-level
  // error.status (native fetch throws in linodeService attach this).
  // Do NOT change isRetryableError in this pass — that would alter
  // withRetry behavior for callers that still throw plain Errors.
  let code: string = ErrorCodes.PROVIDER_API_ERROR;
  let statusCode = 500;

  const status = error.response?.status ?? error.status;
  if (status) {
    statusCode = status;

    if (statusCode === 401 || statusCode === 403) {
      code = ErrorCodes.UNAUTHORIZED;
    } else if (statusCode === 404) {
      code = ErrorCodes.RESOURCE_NOT_FOUND;
    } else if (statusCode === 429) {
      code = ErrorCodes.PROVIDER_RATE_LIMIT;
    } else if (statusCode === 408 || statusCode >= 500) {
      code = ErrorCodes.PROVIDER_UNAVAILABLE;
    }
  } else if (isRetryableError(error)) {
    code = ErrorCodes.PROVIDER_TIMEOUT;
    statusCode = 504;
  }

  // originalError intentionally omitted — raw upstream text must never
  // leave the server. Full error remains in server logs via logError().
  return createError(code, message, statusCode, {
    provider,
    operation,
  });
}

/**
 * Validate SSH public key format
 */
export function validateSSHKeyFormat(publicKey: string): { valid: boolean; error?: string } {
  if (!publicKey || !publicKey.trim()) {
    return { valid: false, error: 'SSH public key is required' };
  }
  
  const trimmed = publicKey.trim();
  
  // Check format
  const sshKeyRegex = /^(ssh-rsa|ssh-ed25519|ecdsa-sha2-nistp256|ecdsa-sha2-nistp384|ecdsa-sha2-nistp521|ssh-dss)\s+[A-Za-z0-9+/]+[=]{0,3}(\s+.*)?$/;
  
  if (!sshKeyRegex.test(trimmed)) {
    return {
      valid: false,
      error: 'Invalid SSH public key format. Must start with ssh-rsa, ssh-ed25519, or ecdsa-sha2-*'
    };
  }
  
  // Check for common mistakes
  if (trimmed.includes('PRIVATE KEY')) {
    return {
      valid: false,
      error: 'This appears to be a private key. Please provide your public key instead.'
    };
  }
  
  if (trimmed.length < 100) {
    return {
      valid: false,
      error: 'SSH public key appears to be too short. Please provide a complete key.'
    };
  }
  
  return { valid: true };
}

/**
 * Wrap async route handler with error handling
 */
export function asyncHandler(
  fn: (req: any, res: any, next: any) => Promise<any>
) {
  return (req: any, res: any, next: any) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function toSafeErrorMessage(
  error: unknown,
  fallbackMessage: string = "Request failed",
): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    // Scrub provider brands even on the "safe" path so dev responses
    // and any caller of this helper do not leak upstream vendor names.
    return scrubProviderErrorMessage(error.message);
  }

  return fallbackMessage;
}

export function sendSafeErrorResponse(
  res: any,
  error: unknown,
  statusCode: number = 500,
  options: SafeErrorResponseOptions = {},
): void {
  // Intentional dev/prod split:
  // - Dev: surface the scrubbed err.message so developers can diagnose
  //   failures without reading server logs.
  // - Prod: always return the static fallbackMessage. This is deliberate
  //   fail-closed behavior — the catch-all blocks that call this helper
  //   are for *unexpected* 500s (DB failures, unanticipated throws), not
  //   for validation/business-logic errors (those are returned explicitly
  //   via res.status(4xx).json(...) before the catch block). Reintroducing
  //   err.message here would risk leaking internal details in production.
  const isDev = config.NODE_ENV !== "production";
  const fallbackMessage = options.fallbackMessage ?? "Server internal error";
  const includeDetailsInDev = options.includeDetailsInDev ?? false;
  const safeMessage = toSafeErrorMessage(error, fallbackMessage);

  const responseBody: Record<string, unknown> = {
    success: false,
    error: isDev ? safeMessage : fallbackMessage,
  };

  if (isDev && includeDetailsInDev && error instanceof Error) {
    responseBody.details = error.stack;
  }

  res.status(statusCode).json(responseBody);
}
