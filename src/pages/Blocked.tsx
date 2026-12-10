/**
 * Blocked Page
 * FraudLabsPro source block (VPN/proxy/Tor/etc.) on signup or wallet funding,
 * or a blocked row in fraud_ip_decisions. Auth shell; reads ?reason= query param.
 */
import { Link, useSearchParams } from "react-router-dom";

import {
  AuthShell,
  AuthFormHeader,
} from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/button";
import { BRAND_NAME } from "@/lib/brand";

const REASON_COPY: Record<string, { title: string; detail: string }> = {
  "VPN usage detected": {
    title: "VPN connections are not allowed",
    detail:
      "We detected that you are connecting through a Virtual Private Network (VPN). For the security of our platform and our customers, we do not allow account creation, sign-in, or payments over VPN connections.",
  },
  "Proxy usage detected": {
    title: "Proxy connections are not allowed",
    detail:
      "We detected that you are connecting through a proxy server. For the security of our platform and our customers, we do not allow account creation, sign-in, or payments over proxy connections.",
  },
  "TOR usage detected": {
    title: "Tor connections are not allowed",
    detail:
      "We detected that you are connecting through the Tor network. For the security of our platform and our customers, we do not allow account creation, sign-in, or payments over Tor.",
  },
  "Disposable or blacklisted email domain": {
    title: "Email domain not allowed",
    detail:
      "The email domain you used is flagged as disposable or blacklisted. Please sign up using a real, permanent email address.",
  },
  "Fraud screening unavailable": {
    title: "Security check unavailable",
    detail:
      "We could not complete the required security screening of your connection. This is usually temporary — please try again in a few minutes.",
  },
};

/** Copy for a dynamic high-score reject reason ("Fraud score NN exceeds threshold NN"). */
const HIGH_SCORE_COPY = {
  title: "Account action blocked by fraud screening",
  detail:
    "Our automated fraud screening flagged this connection with a high risk score. For the safety of our platform and our customers, this action has been blocked. If you believe this is an error, please contact support from a residential, non-VPN connection.",
};

const DEFAULT_COPY = {
  title: "Access blocked for security reasons",
  detail:
    "For the security of our platform and our customers, we block account creation, sign-in, and payments from connections that use a VPN, proxy, or the Tor network, as well as from disposable or blacklisted email addresses.",
};

export default function Blocked() {
  const [searchParams] = useSearchParams();
  const reason = searchParams.get("reason") || "";

  // Exact match first; then a dynamic high-score pattern.
  const copy =
    REASON_COPY[reason] ||
    (reason.startsWith("Fraud score") ? HIGH_SCORE_COPY : DEFAULT_COPY);

  // High-score / generic fraud blocks are recoverable via support review.
  const showTicketLink = reason.startsWith("Fraud score") || !REASON_COPY[reason];
  const supportTicketUrl = (() => {
    const description = [
      "My access was blocked by fraud screening and I believe this is a mistake.",
      "",
      reason ? `Reason shown: ${reason}` : "",
      "",
      "Please review and let me know how to regain access.",
    ]
      .filter(Boolean)
      .join("\n");
    const params = new URLSearchParams({
      create: "1",
      category: "billing",
      subject: "Access blocked by fraud screening",
      description,
    });
    return `/support?${params.toString()}`;
  })();

  return (
    <AuthShell
      panel={{
        badge: "Security policy",
        headline: "This connection cannot continue.",
        body: `${BRAND_NAME} blocks account actions from high-risk or anonymizing networks so customer environments stay safe.`,
      }}
    >
      <AuthFormHeader
        title={copy.title}
        description="Connection blocked by security policy"
      />

      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{copy.detail}</p>

        <div className="rounded-lg border border-border border-l-2 border-l-primary/40 bg-muted/20 p-4 text-sm">
          <p className="font-medium text-foreground">How to regain access</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
            <li>Disable any VPN, proxy, or Tor connection you are using.</li>
            <li>Reload this page or return to the home page.</li>
            <li>
              If you believe this is a mistake, contact our support team and
              include the reason shown above.
            </li>
          </ol>
        </div>

        {showTicketLink ? (
          <Button variant="outline" className="w-full" asChild>
            <Link to={supportTicketUrl}>Open a support ticket</Link>
          </Button>
        ) : null}

        <Button className="w-full" asChild>
          <Link to="/">Return to home</Link>
        </Button>
      </div>
    </AuthShell>
  );
}
