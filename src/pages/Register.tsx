import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "@/lib/toast";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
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

export default function Register() {
  const [formData, setFormData] = useState({
    firstName: "",
    lastName: "",
    email: "",
    password: "",
    confirmPassword: "",
  });
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const { register } = useAuth();
  const navigate = useNavigate();
  const { data: siteStatus } = useSiteStatus();
  const isRegDisabled = siteStatus?.registrationDisabled === true;

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    if (formData.password !== formData.confirmPassword) {
      toast.error("Passwords do not match");
      setLoading(false);
      return;
    }

    if (formData.password.length < 8) {
      toast.critical("Password must be at least 8 characters long");
      setLoading(false);
      return;
    }

    try {
      const work = register({
        email: formData.email,
        password: formData.password,
        firstName: formData.firstName,
        lastName: formData.lastName,
      });
      toast.promise(work, {
        loading: "Creating account…",
        success: (result: any) =>
          result?.requiresVerification
            ? "Verification code sent — check your email to finish signing up."
            : `Welcome to ${BRAND_NAME}!`,
        error: (e: any) => e?.message || "Registration failed",
      });
      const result = await work;

      // With strict email verification, signup does not issue a session.
      // Fraud block (403 fraud_blocked) is intercepted globally by apiClient.
      if (result?.requiresVerification) {
        const emailParam = encodeURIComponent(result.email || formData.email);
        navigate(`/verify-email?email=${emailParam}`);
        return;
      }

      const redirectUrl = sessionStorage.getItem("postLoginRedirect");
      if (redirectUrl && redirectUrl.startsWith("/") && !redirectUrl.startsWith("//")) {
        sessionStorage.removeItem("postLoginRedirect");
        navigate(redirectUrl);
      } else {
        navigate("/dashboard");
      }
    } catch (error: unknown) {
      // toast.promise already surfaced the error
      console.error("Registration failed:", error);
    } finally {
      setLoading(false);
    }
  };

  if (isRegDisabled) {
    return (
      <AuthShell>
        <AuthFormHeader
          title="Registration closed"
          description="New account registration is currently disabled by the site administrator."
        />
        <AuthFormFooter>
          Already have an account? <Link to="/login">Sign in</Link>
        </AuthFormFooter>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <AuthFormHeader
        title="Create an account"
        description="Enter your details below to create your account."
      />

      <form onSubmit={handleSubmit} className="flex flex-col gap-6">
        <FieldGroup>
          <div className="grid grid-cols-2 gap-3">
            <Field>
              <FieldLabel htmlFor="firstName">First name</FieldLabel>
              <Input
                id="firstName"
                name="firstName"
                type="text"
                required
                value={formData.firstName}
                onChange={handleChange}
                placeholder="John"
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="lastName">Last name</FieldLabel>
              <Input
                id="lastName"
                name="lastName"
                type="text"
                required
                value={formData.lastName}
                onChange={handleChange}
                placeholder="Doe"
              />
            </Field>
          </div>

          <Field>
            <FieldLabel htmlFor="email">Email</FieldLabel>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={formData.email}
              onChange={handleChange}
              placeholder="you@example.com"
            />
          </Field>

          <Field>
            <FieldLabel htmlFor="password">Password</FieldLabel>
            <PasswordField
              id="password"
              name="password"
              autoComplete="new-password"
              required
              value={formData.password}
              onChange={handleChange}
              placeholder="At least 8 characters"
              showStrength
            />
          </Field>

          <Field>
            <FieldLabel htmlFor="confirmPassword">Confirm password</FieldLabel>
            <PasswordField
              id="confirmPassword"
              name="confirmPassword"
              autoComplete="new-password"
              required
              value={formData.confirmPassword}
              onChange={handleChange}
              placeholder="Re-enter your password"
            />
          </Field>

          <Field orientation="horizontal" className="items-start gap-2.5">
            <Checkbox
              id="terms"
              checked={agreeTerms}
              onCheckedChange={(checked) => setAgreeTerms(Boolean(checked))}
              required
              className="mt-0.5"
            />
            <FieldLabel
              htmlFor="terms"
              className="text-xs font-normal leading-relaxed text-muted-foreground"
            >
              <span>
                I agree to the{" "}
                <Link
                  to="/terms"
                  className="font-medium text-primary hover:underline"
                >
                  Terms of Service
                </Link>{" "}
                and{" "}
                <Link
                  to="/privacy"
                  className="font-medium text-primary hover:underline"
                >
                  Privacy Policy
                </Link>
              </span>
            </FieldLabel>
          </Field>

          <Field>
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? (
                <span className="flex items-center gap-2">
                  <Spinner />
                  Creating account…
                </span>
              ) : (
                "Create account"
              )}
            </Button>
            <FieldDescription className="text-center text-xs">
              You&apos;ll verify your email before the account activates.
            </FieldDescription>
          </Field>
        </FieldGroup>
      </form>

      <AuthFormFooter>
        Already have an account? <Link to="/login">Sign in</Link>
      </AuthFormFooter>
    </AuthShell>
  );
}
