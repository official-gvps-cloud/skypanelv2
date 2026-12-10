import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "@/lib/toast";
import { AlertTriangle, ArrowLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
  InputOTPSeparator,
} from "@/components/ui/input-otp";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import {
  AuthShell,
  AuthFormHeader,
  AuthFormFooter,
} from "@/components/auth/AuthShell";
import { PasswordField } from "@/components/auth/PasswordField";
import { useAuth } from "@/contexts/AuthContext";
import { useSiteStatus } from "@/hooks/useSiteStatus";
import { BRAND_NAME } from "@/lib/brand";

const TWO_FACTOR_CODE_LENGTH = 6;

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [show2FA, setShow2FA] = useState(false);
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();
  const { data: siteStatus } = useSiteStatus();

  // Reconstruct code from search + hash because # in the code is parsed as URL fragment
  const url = new URL(window.location.href);
  const codeFromSearch = url.searchParams.get("code") || "";
  const codeFromHash = url.hash ? url.hash.slice(1) : "";
  const maintenanceCode = codeFromSearch
    ? codeFromSearch + (codeFromHash ? "#" + codeFromHash : "")
    : undefined;
  const isMaintenance = siteStatus?.maintenanceMode === true;
  const isRegDisabled = siteStatus?.registrationDisabled === true;

  const canSubmit2FA = useBackupCode
    ? twoFactorCode.trim().length >= 8
    : twoFactorCode.length === TWO_FACTOR_CODE_LENGTH;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      const result = await login(
        email,
        password,
        show2FA ? twoFactorCode.trim() : undefined,
        maintenanceCode,
      );

      if (result && result.require2fa) {
        setShow2FA(true);
        setLoading(false);
        toast.infoDescribed("Two-factor authentication", "Please enter your 2FA code");
        return;
      }

      if (result && result.twoFactorEnrollmentRequired) {
        toast.infoDescribed(
          "Two-factor authentication required",
          "Enroll an authenticator app to continue.",
        );
        navigate("/settings?tab=security");
        return;
      }

      toast.short("Logged in");
      const redirectUrl = sessionStorage.getItem("postLoginRedirect");
      if (redirectUrl && redirectUrl.startsWith("/") && !redirectUrl.startsWith("//")) {
        sessionStorage.removeItem("postLoginRedirect");
        navigate(redirectUrl);
      } else {
        navigate("/dashboard");
      }
    } catch (error: unknown) {
      const err = error as { code?: string; email?: string; message?: string };
      if (err?.code === "email_not_verified") {
        const emailParam = encodeURIComponent(err.email || email);
        toast.infoDescribed("Email not verified", "Please verify your email before logging in.");
        navigate(`/verify-email?email=${emailParam}`);
        return;
      }

      const message = error instanceof Error ? error.message : "Login failed";
      toast.critical(message || "Login failed");
    } finally {
      setLoading(false);
    }
  };

  const handleBackToLogin = () => {
    setShow2FA(false);
    setTwoFactorCode("");
    setUseBackupCode(false);
  };

  const switchToBackup = () => {
    setUseBackupCode(true);
    setTwoFactorCode("");
  };

  const switchToAuthenticator = () => {
    setUseBackupCode(false);
    setTwoFactorCode("");
  };

  return (
    <AuthShell>
      <AuthFormHeader
        title={
          show2FA
            ? "Two-factor authentication"
            : `Sign in to ${BRAND_NAME}`
        }
        description={
          show2FA
            ? useBackupCode
              ? "Enter one of your one-time backup codes"
              : "Enter the 6-digit code from your authenticator app"
            : "Welcome back. Enter your details to continue."
        }
      >
        {isMaintenance && (
          <Alert variant="destructive" className="mt-3 flex items-start gap-2 p-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <AlertDescription>
              Site is under maintenance. Admin access only.
            </AlertDescription>
          </Alert>
        )}
        {isRegDisabled && !isMaintenance && (
          <Alert className="mt-3 flex items-start gap-2 border-amber-500/30 bg-amber-500/10 p-3 text-amber-600">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <AlertDescription className="text-amber-600">
              New registrations are currently disabled.
            </AlertDescription>
          </Alert>
        )}
      </AuthFormHeader>

      <form onSubmit={handleSubmit} className="flex flex-col gap-6">
        <FieldGroup>
          {show2FA ? (
            <>
              <Field>
                <FieldLabel htmlFor="2fa-code">
                  {useBackupCode ? "Backup code" : "Verification code"}
                </FieldLabel>
                {useBackupCode ? (
                  <Input
                    id="2fa-code"
                    type="text"
                    autoFocus
                    autoComplete="one-time-code"
                    placeholder="xxxx-xxxx"
                    value={twoFactorCode}
                    onChange={(e) => setTwoFactorCode(e.target.value)}
                    className="font-mono tracking-wide"
                  />
                ) : (
                  <div className="auth-otp-wrap">
                    <InputOTP
                      id="2fa-code"
                      maxLength={TWO_FACTOR_CODE_LENGTH}
                      value={twoFactorCode}
                      autoFocus
                      autoComplete="one-time-code"
                      onChange={(value) => {
                        const sanitized = value.replace(/\D/g, "");
                        setTwoFactorCode(sanitized.slice(0, TWO_FACTOR_CODE_LENGTH));
                      }}
                    >
                      <InputOTPGroup>
                        <InputOTPSlot index={0} />
                        <InputOTPSlot index={1} />
                        <InputOTPSlot index={2} />
                      </InputOTPGroup>
                      <InputOTPSeparator />
                      <InputOTPGroup>
                        <InputOTPSlot index={3} />
                        <InputOTPSlot index={4} />
                        <InputOTPSlot index={5} />
                      </InputOTPGroup>
                    </InputOTP>
                  </div>
                )}
                <FieldDescription>
                  {useBackupCode
                    ? "Use a one-time backup code from when you enabled two-factor authentication."
                    : "Enter the code from your authenticator app, or switch to a backup code below."}
                </FieldDescription>
              </Field>

              <Field>
                <Button
                  type="submit"
                  className="w-full"
                  disabled={loading || !canSubmit2FA}
                >
                  {loading ? (
                    <span className="flex items-center gap-2">
                      <Spinner />
                      Verifying…
                    </span>
                  ) : (
                    "Verify code"
                  )}
                </Button>
                {useBackupCode ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className="w-full"
                    onClick={switchToAuthenticator}
                    disabled={loading}
                  >
                    Use authenticator app instead
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    className="w-full"
                    onClick={switchToBackup}
                    disabled={loading}
                  >
                    Use a backup code
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full"
                  onClick={handleBackToLogin}
                  disabled={loading}
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back to sign in
                </Button>
              </Field>
            </>
          ) : (
            <>
              <Field>
                <FieldLabel htmlFor="email">Email</FieldLabel>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  placeholder="you@example.com"
                  onChange={(e) => setEmail(e.target.value)}
                />
              </Field>

              <Field>
                <div className="flex items-center justify-between">
                  <FieldLabel htmlFor="password">Password</FieldLabel>
                  <Link
                    to="/forgot-password"
                    className="text-xs text-muted-foreground transition-colors hover:text-primary"
                  >
                    Forgot password?
                  </Link>
                </div>
                <PasswordField
                  id="password"
                  name="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  placeholder="••••••••"
                  onChange={(e) => setPassword(e.target.value)}
                />
              </Field>

              <Field>
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? (
                    <span className="flex items-center gap-2">
                      <Spinner />
                      Signing in…
                    </span>
                  ) : (
                    "Sign in"
                  )}
                </Button>
              </Field>
            </>
          )}
        </FieldGroup>
      </form>

      {!show2FA && !isMaintenance && !isRegDisabled && (
        <AuthFormFooter>
          Don&apos;t have an account? <Link to="/register">Sign up</Link>
        </AuthFormFooter>
      )}
    </AuthShell>
  );
}
