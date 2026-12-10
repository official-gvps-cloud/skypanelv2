import React, { useState, useEffect } from "react";
import { useParams, useNavigate, Link, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { CheckCircle, XCircle, Building2, Mail, Clock, AlertCircle, LogIn, UserPlus, ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription, AlertTitle } from "@/components/reui/alert";
import { Badge } from "@/components/reui/badge";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { IconStack } from "@/components/shared/icon-stack";
import {
  Frame,
  FrameDescription,
  FrameHeader,
  FramePanel,
  FrameTitle,
} from "@/components/shared/frame";
import { apiClient } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { BRAND_NAME } from "@/lib/brand";
interface InvitationDetails {
  id: string;
  organization_id: string;
  organization_name: string;
  invited_email: string;
  role_id: string;
  role_name: string;
  inviter_id: string;
  inviter_name: string;
  inviter_email: string;
  token: string;
  status: string;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

type InvitationState = "loading" | "valid" | "success" | "error";
type ErrorType = "invalid" | "expired" | "already_accepted" | "already_declined" | "generic";

export default function AcceptInvitation() {
  const { token } = useParams<{ token: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, login, switchOrganization } = useAuth();

  const [invitationState, setInvitationState] = useState<InvitationState>("loading");
  const [errorType, setErrorType] = useState<ErrorType>("generic");
  const [invitationData, setInvitationData] = useState<InvitationDetails | null>(null);
  const [showLoginForm, setShowLoginForm] = useState(false);
  const [showSignupForm, setShowSignupForm] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [autoDecline, setAutoDecline] = useState(false);
  const [hasAttemptedAccept, setHasAttemptedAccept] = useState(false);

  // Check if the URL contains /accept or /decline path segments
  const currentPath = window.location.pathname;
  const isLegacyAcceptUrl = currentPath.endsWith('/accept');
  const isLegacyDeclineUrl = currentPath.endsWith('/decline');

  // Get the current URL for redirect after login
  const getCurrentUrl = () => {
    return window.location.pathname + window.location.search;
  };

  const { isLoading: isValidating, error: validationError } = useQuery({
    queryKey: ["invitation", token],
    queryFn: async () => {
      const response = await apiClient.get<{ error?: string } & InvitationDetails>(
        `/organizations/invitations/${token}`
      );
      return response;
    },
    enabled: !!token && !showLoginForm && !showSignupForm,
    retry: false,
  });

  const acceptMutation = useMutation({
    mutationFn: async () => {
      const response = await apiClient.post<{ message: string; organization_id?: string }>(
        `/organizations/invitations/${token}/accept`
      );
      return response;
    },
    onSuccess: async (data) => {
      if (data.organization_id) {
        try {
          await switchOrganization(data.organization_id);
        } catch (error: any) {
          console.error("Failed to switch organization context:", error);
          toast.error("Joined organization but failed to switch context. Please switch manually.");
        }
      }
      setInvitationState("success");
      toast.successDescribed("Joined organization", "You have successfully joined the organization.");

      setTimeout(() => {
        navigate("/dashboard");
      }, 3000);
    },
    onError: (error: any) => {
      // Don't set state to error immediately, let the user try manually
      // This prevents the infinite loop while still allowing manual retry
      toast.errorDescribed("Failed to accept invitation. Please try again.", error.message || "Unknown error");
      setHasAttemptedAccept(false); // Reset to allow manual retry
    }
  });

  const declineMutation = useMutation({
    mutationFn: async () => {
      const response = await apiClient.post<{ message: string }>(
        `/organizations/invitations/${token}/decline`
      );
      return response;
    },
    onSuccess: () => {
      setInvitationState("success");
      toast.short("Invitation declined");

      setTimeout(() => {
        navigate("/dashboard");
      }, 3000);
    },
    onError: (error: any) => {
      toast.errorDescribed("Failed to decline invitation. Please try again.", error.message || "Unknown error");
      setAutoDecline(false); // Reset to allow manual retry
    }
  });

  const mapInvitationError = (message: string): ErrorType => {
    const errorMsg = message.toLowerCase();
    if (errorMsg.includes("expired")) {
      return "expired";
    }
    if (errorMsg.includes("accepted")) {
      return "already_accepted";
    }
    if (errorMsg.includes("declined")) {
      return "already_declined";
    }
    // "not found", "invalid", "no longer valid", cancelled, etc.
    if (
      errorMsg.includes("invalid") ||
      errorMsg.includes("not found") ||
      errorMsg.includes("cancelled") ||
      errorMsg.includes("no longer valid")
    ) {
      return "invalid";
    }
    return "generic";
  };

  useEffect(() => {
    if (!validationError && isValidating === false) {
      const data = queryClient.getQueryData(["invitation", token]) as { error?: string } & InvitationDetails;
      if (data && !data.error) {
        setInvitationData(data);
        setInvitationState("valid");
        setEmail(data.invited_email);
      } else if (data?.error) {
        setInvitationState("error");
        setErrorType(mapInvitationError(data.error));
      }
    } else if (validationError) {
      setInvitationState("error");
      const message =
        validationError instanceof Error
          ? validationError.message
          : String(validationError ?? "");
      setErrorType(mapInvitationError(message));
    }
  }, [isValidating, validationError, token, queryClient]);

  // Check for decline action in URL params or legacy URL pattern
  useEffect(() => {
    const action = searchParams.get('action');
    const shouldDecline = action === 'decline' || isLegacyDeclineUrl;

    if (shouldDecline && invitationState === 'valid' && invitationData && !declineMutation.isPending) {
      setAutoDecline(true);
      declineMutation.mutate();
    }
  }, [searchParams, invitationState, invitationData, declineMutation, isLegacyDeclineUrl]);

  // Store redirect URL in sessionStorage for login flow
  useEffect(() => {
    if (token && !user) {
      sessionStorage.setItem('postLoginRedirect', getCurrentUrl());
    } else if (user && token) {
      // Clean up the redirect storage once user is logged in
      sessionStorage.removeItem('postLoginRedirect');
    }
  }, [token, user]);

  // Handle legacy accept URL - only auto-accept if explicitly in the URL path
  useEffect(() => {
    const shouldAutoAccept =
      user &&
      invitationState === 'valid' &&
      invitationData &&
      !autoDecline &&
      !hasAttemptedAccept &&
      !acceptMutation.isPending &&
      !declineMutation.isPending &&
      isLegacyAcceptUrl; // Only auto-accept for legacy /accept URLs

    if (shouldAutoAccept) {
      const emailMatches = user?.email?.toLowerCase() === invitationData.invited_email.toLowerCase();
      if (emailMatches) {
        // Auto-accept only for legacy /accept URLs
        setHasAttemptedAccept(true);
        acceptMutation.mutate();
      }
    }
  }, [user, invitationState, invitationData, autoDecline, hasAttemptedAccept, acceptMutation, declineMutation, isLegacyAcceptUrl]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      await login(email, password);
      setShowLoginForm(false);
      toast.short("Logged in");
      // The redirect will be handled by the useEffect that checks user state
    } catch (error: any) {
      toast.critical(error.message || "Login failed");
    } finally {
      setIsSubmitting(false);
    }
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric"
    });
  };

  const getErrorContent = () => {
    switch (errorType) {
      case "invalid":
        return {
          title: "Invalid Invitation",
          description: "This invitation link is not valid. It may have been cancelled or the link is incorrect.",
          icon: <XCircle className="size-5 text-primary" />,
        };
      case "expired":
        return {
          title: "Invitation Expired",
          description: "This invitation has expired. Please ask the organization owner to send you a new invitation.",
          icon: <Clock className="size-5 text-primary" />,
        };
      case "already_accepted":
        return {
          title: "Already Accepted",
          description: "You have already accepted this invitation and are now a member of this organization.",
          icon: <CheckCircle className="size-5 text-primary" />,
        };
      case "already_declined":
        return {
          title: "Invitation Declined",
          description: "You have already declined this invitation. If you want to join, please ask for a new invitation.",
          icon: <XCircle className="size-5 text-primary" />,
        };
      default:
        return {
          title: "Unable to Process Invitation",
          description: "We encountered an error while processing your invitation. Please try again or contact support.",
          icon: <AlertCircle className="size-5 text-primary" />,
        };
    }
  };

  if (showLoginForm) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-background via-background to-muted/40 px-4 py-12">
        <div className="w-full max-w-md space-y-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowLoginForm(false)}
            className="text-muted-foreground hover:text-foreground"
          >
            ← Back to invitation
          </Button>
          <Frame stacked dense className="w-full border-l-2 border-l-primary/40">
            <FrameHeader className="bg-card text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-md bg-primary text-primary-foreground">
                <LogIn className="h-6 w-6" />
              </div>
              <FrameTitle className="text-2xl">Sign in to accept</FrameTitle>
              <FrameDescription>
                Sign in to {BRAND_NAME} to accept your invitation to join{" "}
                {invitationData?.organization_name || "the organization"}
              </FrameDescription>
            </FrameHeader>
            <FramePanel className="shadow-none">
              <form className="space-y-6" onSubmit={handleLogin}>
                <div className="space-y-4">
                  <div className="space-y-1">
                    <Label htmlFor="email">Email address</Label>
                    <Input
                      id="email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      placeholder="Enter your email"
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="password">Password</Label>
                    <Input
                      id="password"
                      name="password"
                      type="password"
                      autoComplete="current-password"
                      required
                      value={password}
                      placeholder="Enter your password"
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>
                </div>

                <Button type="submit" className="w-full" disabled={isSubmitting}>
                  {isSubmitting ? (
                    <span className="flex items-center gap-2">
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary-foreground border-t-transparent" />
                      Signing in…
                    </span>
                  ) : (
                    "Sign in"
                  )}
                </Button>
              </form>

              <div className="mt-6 text-center text-sm text-muted-foreground">
                Don&apos;t have an account?{" "}
                <Button
                  variant="link"
                  className="p-0 font-medium text-primary hover:text-primary/80"
                  onClick={() => {
                    setShowLoginForm(false);
                    setShowSignupForm(true);
                  }}
                >
                  Sign up
                </Button>
              </div>
            </FramePanel>
          </Frame>
        </div>
      </div>
    );
  }

  if (showSignupForm) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-background via-background to-muted/40 px-4 py-12">
        <div className="w-full max-w-md space-y-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowSignupForm(false)}
            className="text-muted-foreground hover:text-foreground"
          >
            ← Back to invitation
          </Button>
          <Frame stacked dense className="w-full border-l-2 border-l-primary/40">
            <FrameHeader className="bg-card text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-md bg-primary text-primary-foreground">
                <UserPlus className="h-6 w-6" />
              </div>
              <FrameTitle className="text-2xl">Create an account</FrameTitle>
              <FrameDescription>
                Sign up for {BRAND_NAME} to accept your invitation to join{" "}
                {invitationData?.organization_name || "the organization"}
              </FrameDescription>
            </FrameHeader>
            <FramePanel className="shadow-none">
              <div className="space-y-6">
                <div className="space-y-1">
                  <Label htmlFor="signup-email">Email address</Label>
                  <Input
                    id="signup-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    placeholder="Enter your email"
                    onChange={(e) => setEmail(e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">
                    Your email must match the invitation email:{" "}
                    {invitationData?.invited_email}
                  </p>
                </div>

                <Button
                  className="w-full"
                  onClick={() => {
                    sessionStorage.setItem("postLoginRedirect", getCurrentUrl());
                    navigate("/register", {
                      state: { email, invitationToken: token },
                    });
                  }}
                >
                  Continue to sign up
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </div>

              <div className="mt-6 text-center text-sm text-muted-foreground">
                Already have an account?{" "}
                <Button
                  variant="link"
                  className="p-0 font-medium text-primary hover:text-primary/80"
                  onClick={() => {
                    setShowSignupForm(false);
                    setShowLoginForm(true);
                  }}
                >
                  Sign in
                </Button>
              </div>
            </FramePanel>
          </Frame>
        </div>
      </div>
    );
  }

  if (invitationState === "loading" || isValidating) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-background via-background to-muted/40">
        <div className="text-center">
          <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-muted-foreground">Validating invitation...</p>
        </div>
      </div>
    );
  }

  if (invitationState === "error") {
    const errorContent = getErrorContent();
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-background via-background to-muted/40 px-4 py-12">
        <div className="w-full max-w-md space-y-3">
          <Link
            to="/"
            className="text-sm text-muted-foreground hover:text-foreground"
          >
            ← Back to home
          </Link>
          <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-14 ring-1 ring-foreground/10">
            <EmptyHeader>
              <EmptyMedia>
                <IconStack aria-hidden className="h-24 w-22 text-primary">
                  {errorContent.icon}
                </IconStack>
              </EmptyMedia>
              <EmptyTitle>{errorContent.title}</EmptyTitle>
              <EmptyDescription>{errorContent.description}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <div className="flex w-full flex-col gap-2">
                <Button asChild className="w-full">
                  <Link to="/dashboard">Go to Dashboard</Link>
                </Button>
                <Button asChild variant="outline" className="w-full">
                  <Link to="/">Return Home</Link>
                </Button>
              </div>
            </EmptyContent>
          </Empty>
        </div>
      </div>
    );
  }

  if (invitationState === "success") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-background via-background to-muted/40 px-4 py-12">
        <div className="w-full max-w-md">
          <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-14 ring-1 ring-foreground/10">
            <EmptyHeader>
              <EmptyMedia>
                <IconStack aria-hidden className="h-24 w-22 text-primary">
                  <CheckCircle className="size-5 text-primary" />
                </IconStack>
              </EmptyMedia>
              <EmptyTitle>Welcome to the team!</EmptyTitle>
              <EmptyDescription>
                You have successfully joined{" "}
                {invitationData?.organization_name || "the organization"}.
                Redirecting you to the dashboard...
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </div>
      </div>
    );
  }

  if (invitationState === "valid" && invitationData) {
    const isLoggedIn = !!user;
    const emailMatches =
      user?.email?.toLowerCase() === invitationData.invited_email.toLowerCase();

    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-background via-background to-muted/40 px-4 py-12">
        <div className="w-full max-w-lg space-y-3">
          <Link
            to="/"
            className="text-sm text-muted-foreground hover:text-foreground"
          >
            ← Back to home
          </Link>
          <Frame stacked dense className="w-full border-l-2 border-l-primary/40">
            <FrameHeader className="bg-card text-center">
              <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <Building2 className="h-7 w-7" />
              </div>
              <p className="mb-1 font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                Team invite
              </p>
              <FrameTitle className="text-2xl">You&apos;re invited!</FrameTitle>
              <FrameDescription>
                Join {invitationData.organization_name} as{" "}
                <Badge variant="outline" className="align-middle">
                  {invitationData.role_name}
                </Badge>
              </FrameDescription>
            </FrameHeader>
            <FramePanel className="space-y-6 shadow-none">
              <Alert variant="info">
                <Mail />
                <AlertTitle>Invitation Details</AlertTitle>
                <AlertDescription>
                  <div className="mt-2 space-y-2 text-sm">
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">Organization</span>
                      <span className="font-medium">
                        {invitationData.organization_name}
                      </span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">Role</span>
                      <span className="font-medium">
                        {invitationData.role_name}
                      </span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">Invited by</span>
                      <span className="font-medium">
                        {invitationData.inviter_name ||
                          invitationData.inviter_email}
                      </span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">Expires on</span>
                      <span className="font-medium">
                        {formatDate(invitationData.expires_at)}
                      </span>
                    </div>
                  </div>
                </AlertDescription>
              </Alert>

              {!isLoggedIn ? (
                <div className="space-y-3">
                  <p className="text-center text-sm text-muted-foreground">
                    Sign in or create an account to accept this invitation
                  </p>
                  <Button className="w-full" onClick={() => setShowLoginForm(true)}>
                    <LogIn className="mr-2 h-4 w-4" />
                    Sign in to Accept
                  </Button>
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => setShowSignupForm(true)}
                  >
                    <UserPlus className="mr-2 h-4 w-4" />
                    Create an Account
                  </Button>
                </div>
              ) : !emailMatches ? (
                <Alert variant="destructive">
                  <AlertCircle />
                  <AlertTitle>Email Mismatch</AlertTitle>
                  <AlertDescription>
                    This invitation is for {invitationData.invited_email}, but
                    you are signed in as {user.email}. Please sign in with the
                    correct email address to accept this invitation.
                  </AlertDescription>
                </Alert>
              ) : (
                <div className="space-y-3">
                  <div className="text-center text-sm text-muted-foreground">
                    Signed in as <span className="font-medium">{user.email}</span>
                  </div>
                  <Button
                    className="w-full"
                    onClick={() => acceptMutation.mutate()}
                    disabled={acceptMutation.isPending}
                  >
                    {acceptMutation.isPending ? (
                      <span className="flex items-center gap-2">
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary-foreground border-t-transparent" />
                        Accepting...
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        <CheckCircle className="h-4 w-4" />
                        Accept Invitation
                      </span>
                    )}
                  </Button>
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => declineMutation.mutate()}
                    disabled={declineMutation.isPending}
                  >
                    {declineMutation.isPending ? (
                      <span className="flex items-center gap-2">
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                        Declining...
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        <XCircle className="h-4 w-4" />
                        Decline Invitation
                      </span>
                    )}
                  </Button>
                </div>
              )}

              <p className="text-center text-xs text-muted-foreground">
                By accepting this invitation, you will become a member of{" "}
                {invitationData.organization_name} and agree to their team
                policies.
              </p>
            </FramePanel>
          </Frame>
        </div>
      </div>
    );
  }

  return null;
}
