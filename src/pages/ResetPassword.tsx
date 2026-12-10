import React, { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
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
import { PasswordField } from "@/components/auth/PasswordField";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
  InputOTPSeparator,
} from "@/components/ui/input-otp";

const RESET_CODE_LENGTH = 8;

export default function ResetPassword() {
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [completed, setCompleted] = useState(false);

  const otpGroups = useMemo(() => {
    const slots = Array.from({ length: RESET_CODE_LENGTH }, (_, index) => (
      <InputOTPSlot key={index} index={index} />
    ));
    const midpoint = Math.floor(slots.length / 2);
    return [
      <InputOTPGroup key="group-1">{slots.slice(0, midpoint)}</InputOTPGroup>,
      <InputOTPGroup key="group-2">{slots.slice(midpoint)}</InputOTPGroup>,
    ];
  }, []);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    if (!email || !email.includes("@")) {
      toast.error("Please enter a valid email address.");
      return;
    }

    if (resetCode.length !== RESET_CODE_LENGTH) {
      toast.error("Please enter the full reset code.");
      return;
    }

    if (password.length < 8) {
      toast.critical("Password must be at least 8 characters long.");
      return;
    }

    if (password !== confirmPassword) {
      toast.error("Passwords do not match.");
      return;
    }

    setLoading(true);

    try {
      const work = apiClient.post("/auth/reset-password", {
        email,
        token: resetCode,
        password,
      });
      toast.promise(work, {
        loading: "Updating password…",
        success: "Password reset — you can now sign in with your new password.",
        error: (e: any) => e?.message || "Failed to reset password",
      });
      await work;

      setCompleted(true);
      setEmail("");
      setPassword("");
      setConfirmPassword("");
      setResetCode("");
    } catch (error) {
      // toast.promise already surfaced the error
      console.error("Failed to reset password:", error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell>
      <AuthFormHeader
        title="Set a new password"
        description={
          completed
            ? "Your password has been updated successfully."
            : "Enter your email and the 8-digit reset code from your inbox."
        }
      />

      {completed ? (
        <div className="flex flex-col gap-4">
          <FieldDescription>
            All done! You can now sign in with your new password.
          </FieldDescription>
          <Button className="w-full" onClick={() => navigate("/login")}>
            Go to sign in
          </Button>
        </div>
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
                Enter the email where you received the reset code.
              </FieldDescription>
            </Field>

            <Field>
              <FieldLabel htmlFor="reset-code">Reset code</FieldLabel>
              <div className="auth-otp-wrap">
                <InputOTP
                  id="reset-code"
                  maxLength={RESET_CODE_LENGTH}
                  value={resetCode}
                  onChange={(value) => {
                    const sanitized = value.replace(/\D/g, "");
                    setResetCode(sanitized.slice(0, RESET_CODE_LENGTH));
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
              <FieldLabel htmlFor="password">New password</FieldLabel>
              <PasswordField
                id="password"
                autoComplete="new-password"
                required
                value={password}
                placeholder="At least 8 characters"
                onChange={(event) => setPassword(event.target.value)}
                showStrength
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="confirm-password">Confirm password</FieldLabel>
              <PasswordField
                id="confirm-password"
                autoComplete="new-password"
                required
                value={confirmPassword}
                placeholder="Re-enter your password"
                onChange={(event) => setConfirmPassword(event.target.value)}
              />
            </Field>

            <Field>
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? (
                  <span className="flex items-center gap-2">
                    <Spinner />
                    Updating password…
                  </span>
                ) : (
                  "Update password"
                )}
              </Button>
            </Field>
          </FieldGroup>
        </form>
      )}

      {!completed && (
        <AuthFormFooter>
          Remembered your password? <Link to="/login">Sign in</Link>
        </AuthFormFooter>
      )}
    </AuthShell>
  );
}
