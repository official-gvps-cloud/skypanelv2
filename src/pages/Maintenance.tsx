/**
 * Maintenance Page
 * Displayed when the site is under maintenance.
 * Auth-4 shell: message left, branded grid panel right.
 */
import { useEffect } from "react";
import DOMPurify from "dompurify";
import {
  AuthShell,
  AuthFormHeader,
} from "@/components/auth/AuthShell";
import { useSiteStatus } from "@/hooks/useSiteStatus";
import { useAuth } from "@/contexts/AuthContext";
import { BRAND_NAME } from "@/lib/brand";

export default function Maintenance() {
  const { data: siteStatus } = useSiteStatus();
  const { user, logout } = useAuth();

  // Log out non-admin users who land here
  useEffect(() => {
    if (user && user.role !== "admin") {
      logout();
    }
  }, [user, logout]);

  const defaultMessage = `<p>We're currently performing scheduled maintenance to improve your experience. Please check back soon.</p>`;
  const messageHtml = DOMPurify.sanitize(
    siteStatus?.maintenanceMessageHtml || defaultMessage,
  );

  return (
    <AuthShell
      panel={{
        badge: "Status broadcast",
        headline: "We'll be back shortly.",
        body: `${BRAND_NAME} is undergoing scheduled maintenance. Your data is safe — the control plane will return as soon as work is complete.`,
      }}
    >
      <AuthFormHeader
        title="Under maintenance"
        description={`${BRAND_NAME} is temporarily unavailable.`}
      />

      <div
        className="prose prose-sm dark:prose-invert max-w-none text-muted-foreground"
        dangerouslySetInnerHTML={{ __html: messageHtml }}
      />
    </AuthShell>
  );
}
