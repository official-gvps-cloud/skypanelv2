import React, { useState } from "react";
import { Link } from "react-router-dom";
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

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      const work = apiClient.post("/auth/forgot-password", { email });
      toast.promise(work, {
        loading: "Sending reset code…",
        success: "Reset code sent — check your email",
        error: (e: any) => e?.message || "Failed to send reset code",
      });
      await work;
      setSubmitted(true);
    } catch {
      // toast.promise already surfaced
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell>
      <AuthFormHeader
        title="Reset your password"
        description={
          submitted
            ? "Check your email for the reset code and instructions."
            : "Enter your email address and we'll send you a reset code."
        }
      />

      {!submitted ? (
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
            </Field>

            <Field>
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? (
                  <span className="flex items-center gap-2">
                    <Spinner />
                    Sending reset link…
                  </span>
                ) : (
                  "Send reset link"
                )}
              </Button>
            </Field>
          </FieldGroup>
        </form>
      ) : (
        <div className="flex flex-col gap-4">
          <FieldDescription>
            We&apos;ve sent an 8-digit reset code to <strong>{email}</strong>.
            Please check your inbox (and spam folder). The code expires in one
            hour.
          </FieldDescription>
          <Button className="w-full" asChild>
            <Link to="/reset-password">Go to reset password page</Link>
          </Button>
          <Button
            variant="outline"
            className="w-full"
            onClick={() => {
              setSubmitted(false);
              setEmail("");
            }}
          >
            Try another email
          </Button>
        </div>
      )}

      <AuthFormFooter>
        Remember your password? <Link to="/login">Sign in</Link>
      </AuthFormFooter>
    </AuthShell>
  );
}
