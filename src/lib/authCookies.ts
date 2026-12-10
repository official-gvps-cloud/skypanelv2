/**
 * Browser cookie names for SkyPanel session auth (must match api/lib/authCookies.ts).
 *
 * Prefixed so other local apps on localhost:<port> cannot overwrite our cookies
 * (browsers do not isolate cookies by port).
 */
export const AUTH_COOKIE_NAME = "skypanel_auth_token";
export const CSRF_COOKIE_NAME = "skypanel_csrf_token";

/** Read the double-submit CSRF token from document.cookie (non-HttpOnly). */
export function getCsrfTokenFromDocument(): string | null {
  if (typeof document === "undefined") return null;
  const prefix = `${CSRF_COOKIE_NAME}=`;
  const cookie = document.cookie
    .split(";")
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(prefix));
  if (!cookie) return null;
  const value = cookie.slice(prefix.length);
  return value ? decodeURIComponent(value) : null;
}
