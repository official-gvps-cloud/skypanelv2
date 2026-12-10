import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "@/lib/toast";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { apiClient } from "@/lib/api";
import {
  AuthShell,
  AuthFormHeader,
  AuthFormFooter,
} from "@/components/auth/AuthShell";
import { useAuth } from "@/contexts/AuthContext";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
  InputOTPSeparator,
} from "@/components/ui/input-otp";

const CODE_LENGTH = 8;
const RESEND_COOLDOWN_SECONDS = 60;

export default function VerifyEmail() {
  const navigate = useNavigate();
  const { verifyEmail } = useAuth();
  const [searchParams] = useSearchParams();
  const initialEmail = searchParams.get("email") || "";

  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  const otpGroups = useMemo(() => {
    const slots = Array.from({ length: CODE_LENGTH }, (_, index) => (
      <InputOTPSlot key={index} index={index} />
    ));
    const midpoint = Math.floor(slots.length / 2);
    return [
      <InputOTPGroup key="group-1">{slots.slice(0, midpoint)}</InputOTPGroup>,
      <InputOTPGroup key="group-2">{slots.slice(midpoint)}</InputOTPGroup>,
    ];
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = window.setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(id);
  }, [resendCooldown]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    if (!email || !email.includes("@")) {
      toast.error("Please enter a valid email address.");
      return;
    }

    if (code.length !== CODE_LENGTH) {
      toast.error("Please enter the full 8-digit code.");
      return;
    }

    setLoading(true);

    try {
      const work = verifyEmail(email, code);
      toast.promise(work, {
        loading: "Verifying email…",
        success: "Email verified — welcome aboard.",
        error: (e: any) => e?.message || "Verification failed",
      });
      await work;

      setCompleted(true);

      const redirectUrl = sessionStorage.getItem("postLoginRedirect");
      if (redirectUrl && redirectUrl.startsWith("/") && !redirectUrl.startsWith("//")) {
        sessionStorage.removeItem("postLoginRedirect");
        navigate(redirectUrl);
      } else {
        navigate("/dashboard");
      }
    } catch (error) {
      // toast.promise already surfaced the error
      console.error("Email verification failed:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (!email || !email.includes("@")) {
      toast.error("Please enter a valid email address.");
      return;
    }
    if (resendCooldown > 0 || resending) return;

    setResending(true);
    try {
      const work = apiClient.post("/auth/resend-verification", { email });
      toast.promise(work, {
        loading: "Resending code…",
        success:
          "If the account exists and is unverified, a new code has been sent.",
        error: (e: any) => e?.message || "Failed to resend code",
      });
      await work;
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (error) {
      // toast.promise already surfaced the error
      console.error("Failed to resend verification code:", error);
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthShell>
      <AuthFormHeader
        title="Verify your email"
        description={
          completed
            ? "Your email has been verified successfully."
            : "Enter the 8-digit code we sent to your email to finish signing up."
        }
      />

      {completed ? (
        <FieldDescription>
          All set! Redirecting you to your dashboard…
        </FieldDescription>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-6">
          <FieldGroup>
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
                disabled={loading}
              />
              <FieldDescription className="text-xs">
                Enter the email you signed up with.
              </FieldDescription>
            </Field>

            <Field>
              <FieldLabel htmlFor="verify-code">Verification code</FieldLabel>
              <div className="auth-otp-wrap">
                <InputOTP
                  id="verify-code"
                  maxLength={CODE_LENGTH}
                  value={code}
                  autoComplete="one-time-code"
                  onChange={(value) => {
                    const sanitized = value.replace(/\D/g, "");
                    setCode(sanitized.slice(0, CODE_LENGTH));
                  }}
                >
                  {otpGroups[0]}
                  <InputOTPSeparator />
                  {otpGroups[1]}
                </InputOTP>
              </div>
              <FieldDescription className="text-xs">
                The code expires in one hour. Paste is supported.
              </FieldDescription>
            </Field>

            <Field>
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? (
                  <span className="flex items-center gap-2">
                    <Spinner />
                    Verifying…
                  </span>
                ) : (
                  "Verify email"
                )}
              </Button>
            </Field>

            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">
                Didn&apos;t get the code?
              </span>
              <button
                type="button"
                onClick={handleResend}
                disabled={resendCooldown > 0 || resending || loading}
                className="text-xs text-primary hover:underline disabled:opacity-50 disabled:no-underline"
              >
                {resending
                  ? "Sending…"
                  : resendCooldown > 0
                    ? `Resend in ${resendCooldown}s`
                    : "Resend code"}
              </button>
            </div>
          </FieldGroup>
        </form>
      )}

      {!completed && (
        <AuthFormFooter>
          Already verified? <Link to="/login">Sign in</Link>
        </AuthFormFooter>
      )}
    </AuthShell>
  );
}
