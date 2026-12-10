/**
 * Settings → Security: Two-factor authentication wizard.
 * Layout mirrors shadcn.io/view/account/2fa (Authenticator + Backup Codes; no SMS).
 */

import React, { useEffect, useState } from "react";
import {
  Check,
  Copy,
  Download,
  KeyRound,
  Loader2,
  Shield,
  Smartphone,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type WizardStep = "method" | "scan" | "verify" | "codes";
type MethodChoice = "authenticator" | "backup" | null;

const STEPS: { id: WizardStep; label: string; number: number }[] = [
  { id: "method", label: "Method", number: 1 },
  { id: "scan", label: "Scan", number: 2 },
  { id: "verify", label: "Verify", number: 3 },
];

function stepIndex(step: WizardStep): number {
  if (step === "codes") return 3;
  const idx = STEPS.findIndex((s) => s.id === step);
  return idx < 0 ? 0 : idx;
}

export function TwoFactorSettings() {
  const {
    user,
    setup2FA,
    verify2FA,
    disable2FA,
    regenerateBackupCodes,
  } = useAuth();

  const enabled = Boolean(user?.twoFactorEnabled);
  const policyRequired = Boolean(user?.twoFactorPolicyRequired);
  const remaining = user?.twoFactorBackupCodesRemaining ?? 0;

  const [step, setStep] = useState<WizardStep>("method");
  const [method, setMethod] = useState<MethodChoice>(null);
  const [secret, setSecret] = useState("");
  const [qrCode, setQrCode] = useState("");
  const [verifyCode, setVerifyCode] = useState("");
  const [revealedCodes, setRevealedCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);

  // Step-up dialog (disable or regenerate)
  const [stepUpOpen, setStepUpOpen] = useState(false);
  const [stepUpMode, setStepUpMode] = useState<"disable" | "regenerate">("disable");
  const [stepUpPassword, setStepUpPassword] = useState("");
  const [stepUpCode, setStepUpCode] = useState("");
  const [stepUpBusy, setStepUpBusy] = useState(false);

  // Reset enrollment wizard when 2FA turns off (e.g. after disable)
  useEffect(() => {
    if (!enabled && revealedCodes === null) {
      setStep("method");
      setMethod(null);
      setSecret("");
      setQrCode("");
      setVerifyCode("");
    }
  }, [enabled, revealedCodes]);

  const resetWizard = () => {
    setStep("method");
    setMethod(null);
    setSecret("");
    setQrCode("");
    setVerifyCode("");
    setRevealedCodes(null);
  };

  const startAuthenticatorSetup = async () => {
    setBusy(true);
    try {
      const result = await setup2FA();
      setSecret(result.secret);
      setQrCode(result.qrCode);
      setVerifyCode("");
      setStep("scan");
    } catch (error: any) {
      toast.error(error?.message || "Failed to start authenticator setup");
    } finally {
      setBusy(false);
    }
  };

  const handleContinueFromMethod = async () => {
    if (method === "authenticator") {
      await startAuthenticatorSetup();
      return;
    }
    if (method === "backup") {
      if (enabled) {
        openStepUp("regenerate");
        return;
      }
      toast.infoDescribed(
        "Authenticator required first",
        "Backup codes are issued after you verify an authenticator app. Starting that setup now.",
      );
      setMethod("authenticator");
      await startAuthenticatorSetup();
    }
  };

  const handleVerify = async () => {
    if (verifyCode.length !== 6) {
      toast.error("Enter the 6-digit code from your authenticator app");
      return;
    }
    setBusy(true);
    try {
      const result = await verify2FA(verifyCode);
      setRevealedCodes(result.backupCodes);
      setStep("codes");
      toast.short("Two-factor authentication enabled");
    } catch (error: any) {
      toast.error(error?.message || "Invalid verification code");
    } finally {
      setBusy(false);
    }
  };

  const openStepUp = (mode: "disable" | "regenerate") => {
    if (mode === "disable" && policyRequired) {
      toast.error(
        "Two-factor authentication is required for your account and cannot be disabled.",
      );
      return;
    }
    setStepUpMode(mode);
    setStepUpPassword("");
    setStepUpCode("");
    setStepUpOpen(true);
  };

  const handleStepUpConfirm = async () => {
    if (!stepUpPassword.trim()) {
      toast.error("Please enter your password");
      return;
    }
    if (!stepUpCode.trim()) {
      toast.error("Enter an authenticator or backup code");
      return;
    }
    setStepUpBusy(true);
    try {
      if (stepUpMode === "disable") {
        const work = disable2FA(stepUpPassword.trim(), stepUpCode.trim());
        toast.promise(work, {
          loading: "Disabling two-factor authentication…",
          success: "Two-factor authentication disabled",
          error: (e: any) => e?.message || "Failed to disable 2FA",
        });
        await work;
        resetWizard();
      } else {
        const work = regenerateBackupCodes(
          stepUpPassword.trim(),
          stepUpCode.trim(),
        );
        toast.promise(work, {
          loading: "Generating new backup codes…",
          success: "New backup codes ready — copy them now",
          error: (e: any) => e?.message || "Failed to regenerate backup codes",
        });
        const result = await work;
        setRevealedCodes(result.backupCodes);
        setStep("codes");
      }
      setStepUpOpen(false);
    } catch (error: any) {
      console.error("2FA step-up failed:", error);
    } finally {
      setStepUpBusy(false);
      setStepUpPassword("");
      setStepUpCode("");
    }
  };

  const copyAllCodes = async () => {
    if (!revealedCodes?.length) return;
    try {
      await navigator.clipboard.writeText(revealedCodes.join("\n"));
      toast.short("Backup codes copied");
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };

  const downloadCodes = () => {
    if (!revealedCodes?.length) return;
    const generated = new Date().toISOString().slice(0, 10);
    const lines = [
      "SkyPanel two-factor authentication backup codes",
      "Each code works once. Store this file somewhere only you can access.",
      `Generated: ${generated}`,
    ];
    if (user?.email) lines.push(`Account: ${user.email}`);
    lines.push("", ...revealedCodes);
    const blob = new Blob([`${lines.join("\n")}\n`], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `skypanel-2fa-backup-codes-${generated}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.short("Backup codes downloaded");
  };

  const copyOne = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      toast.short("Copied");
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };

  const activeStep = stepIndex(step);

  // When enabled and not revealing fresh codes, show the management panel
  if (enabled && step !== "codes") {
    return (
      <>
        <Card className="rounded-lg border-l-2 border-l-primary/40">
          <CardHeader className="border-b">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Shield className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <CardTitle className="flex items-center gap-2">
                  Two-Factor Authentication
                  <Badge variant="ok">Enabled</Badge>
                </CardTitle>
                <CardDescription>
                  Add an extra layer of security to your account
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-6 pt-(--card-spacing)">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-border p-4">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <Smartphone className="h-4 w-4 text-muted-foreground" />
                  Authenticator App
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  Time-based codes from Google Authenticator, Authy, or 1Password.
                </p>
                <Badge variant="ok" className="mt-3">
                  On
                </Badge>
              </div>
              <div className="rounded-lg border border-border p-4">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <KeyRound className="h-4 w-4 text-muted-foreground" />
                  Backup Codes
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  One-time codes when your authenticator app is unavailable.
                </p>
                <p className="mt-3 text-sm">
                  <span className="font-medium tabular-nums">{remaining}</span>
                  <span className="text-muted-foreground"> unused remaining</span>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                className="rounded-md"
                onClick={() => openStepUp("regenerate")}
              >
                Regenerate backup codes
              </Button>
              <Button
                variant="outline"
                className="rounded-md text-destructive hover:bg-destructive/10 hover:text-destructive"
                disabled={policyRequired}
                onClick={() => openStepUp("disable")}
              >
                Disable 2FA
              </Button>
            </div>
            {policyRequired && (
              <p className="text-xs text-muted-foreground">
                Your administrator requires two-factor authentication; it cannot be
                turned off.
              </p>
            )}
          </CardContent>
        </Card>

        <StepUpDialog
          open={stepUpOpen}
          onOpenChange={setStepUpOpen}
          mode={stepUpMode}
          password={stepUpPassword}
          code={stepUpCode}
          busy={stepUpBusy}
          onPasswordChange={setStepUpPassword}
          onCodeChange={setStepUpCode}
          onConfirm={handleStepUpConfirm}
        />
      </>
    );
  }

  return (
    <>
      <Card className="rounded-lg border-l-2 border-l-primary/40">
        <CardHeader className="border-b">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Shield className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <CardTitle>Two-Factor Authentication</CardTitle>
              <CardDescription>
                Add an extra layer of security to your account
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-6 pt-(--card-spacing)">
          {/* Stepper */}
          {step !== "codes" && (
            <nav aria-label="Setup steps" className="flex items-center gap-2 sm:gap-4">
              {STEPS.map((s, i) => {
                const done = i < activeStep;
                const current = i === activeStep;
                return (
                  <React.Fragment key={s.id}>
                    {i > 0 && (
                      <div
                        className={cn(
                          "h-px flex-1 max-w-12",
                          done || current ? "bg-primary" : "bg-border",
                        )}
                      />
                    )}
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "flex h-7 w-7 items-center justify-center rounded-md text-xs font-medium",
                          done || current
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        {done ? <Check className="h-3.5 w-3.5" /> : s.number}
                      </span>
                      <span
                        className={cn(
                          "hidden text-sm sm:inline",
                          current ? "font-medium text-foreground" : "text-muted-foreground",
                        )}
                      >
                        {s.label}
                      </span>
                    </div>
                  </React.Fragment>
                );
              })}
            </nav>
          )}

          {/* Method */}
          {step === "method" && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-medium">Choose verification method</h3>
                <p className="text-sm text-muted-foreground">
                  Select how you&apos;d like to receive verification codes
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setMethod("authenticator")}
                  className={cn(
                    "rounded-lg border p-4 text-left transition-colors",
                    method === "authenticator"
                      ? "border-primary bg-primary/5 ring-1 ring-primary"
                      : "border-border hover:border-primary/40",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <Smartphone className="h-5 w-5 text-muted-foreground" />
                    <Badge variant="primary-light">Recommended</Badge>
                  </div>
                  <div className="mt-3 text-sm font-medium">Authenticator App</div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Use Google Authenticator, Authy, or 1Password to generate
                    time-based codes
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setMethod("backup")}
                  className={cn(
                    "rounded-lg border p-4 text-left transition-colors",
                    method === "backup"
                      ? "border-primary bg-primary/5 ring-1 ring-primary"
                      : "border-border hover:border-primary/40",
                  )}
                >
                  <KeyRound className="h-5 w-5 text-muted-foreground" />
                  <div className="mt-3 text-sm font-medium">Backup Codes</div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    One-time codes that unlock your account when the authenticator
                    app is unavailable
                  </p>
                </button>
              </div>

              {method === "backup" && !enabled && (
                <p className="text-sm text-muted-foreground">
                  Backup codes are created after you verify an authenticator app.
                  Continue to start authenticator setup.
                </p>
              )}

              <div className="flex justify-end">
                <Button
                  className="rounded-md"
                  disabled={!method || busy}
                  onClick={handleContinueFromMethod}
                >
                  {busy ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Starting…
                    </>
                  ) : (
                    "Continue"
                  )}
                </Button>
              </div>
            </div>
          )}

          {/* Scan */}
          {step === "scan" && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-medium">Scan QR code</h3>
                <p className="text-sm text-muted-foreground">
                  Open your authenticator app and scan this code, or enter the
                  secret manually.
                </p>
              </div>
              <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
                {qrCode && (
                  <div className="rounded-lg bg-white p-4 shadow-sm ring-1 ring-border">
                    <img
                      src={qrCode}
                      alt="Two-factor authentication QR code"
                      className="h-48 w-48"
                    />
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-2">
                  <Label>Manual entry secret</Label>
                  <code className="block break-all rounded-md bg-muted p-3 font-mono text-sm">
                    {secret}
                  </code>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-md"
                    onClick={() => copyOne(secret)}
                  >
                    <Copy className="mr-2 h-3.5 w-3.5" />
                    Copy secret
                  </Button>
                </div>
              </div>
              <div className="flex justify-between gap-2">
                <Button
                  variant="ghost"
                  className="rounded-md"
                  onClick={() => {
                    setStep("method");
                    setMethod("authenticator");
                  }}
                  disabled={busy}
                >
                  Back
                </Button>
                <Button
                  className="rounded-md"
                  onClick={() => setStep("verify")}
                  disabled={!secret}
                >
                  Continue
                </Button>
              </div>
            </div>
          )}

          {/* Verify */}
          {step === "verify" && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-medium">Verify code</h3>
                <p className="text-sm text-muted-foreground">
                  Enter the 6-digit code from your authenticator app to finish
                  setup.
                </p>
              </div>
              <div className="max-w-xs space-y-2">
                <Label htmlFor="2fa-setup-code">Authenticator code</Label>
                <Input
                  id="2fa-setup-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="000000"
                  value={verifyCode}
                  onChange={(e) =>
                    setVerifyCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  className="text-center font-mono text-lg tracking-widest"
                />
              </div>
              <div className="flex justify-between gap-2">
                <Button
                  variant="ghost"
                  className="rounded-md"
                  onClick={() => setStep("scan")}
                  disabled={busy}
                >
                  Back
                </Button>
                <Button
                  className="rounded-md"
                  onClick={handleVerify}
                  disabled={busy || verifyCode.length !== 6}
                >
                  {busy ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Verifying…
                    </>
                  ) : (
                    "Verify & enable"
                  )}
                </Button>
              </div>
            </div>
          )}

          {/* One-time backup code reveal */}
          {step === "codes" && revealedCodes && (
            <BackupCodesReveal
              codes={revealedCodes}
              onDownload={downloadCodes}
              onCopyAll={copyAllCodes}
              onCopyOne={copyOne}
              onDone={() => {
                setRevealedCodes(null);
                setStep("method");
              }}
            />
          )}
        </CardContent>
      </Card>

      <StepUpDialog
        open={stepUpOpen}
        onOpenChange={setStepUpOpen}
        mode={stepUpMode}
        password={stepUpPassword}
        code={stepUpCode}
        busy={stepUpBusy}
        onPasswordChange={setStepUpPassword}
        onCodeChange={setStepUpCode}
        onConfirm={handleStepUpConfirm}
      />
    </>
  );
}

function BackupCodesReveal({
  codes,
  onDownload,
  onCopyAll,
  onCopyOne,
  onDone,
}: {
  codes: string[];
  onDownload: () => void;
  onCopyAll: () => void;
  onCopyOne: (code: string) => void;
  onDone: () => void;
}) {
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-medium">Save your backup codes</h3>
        <p className="text-sm text-muted-foreground">
          Each code works once. Store them somewhere safe — they will not be shown
          again.
        </p>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2">
        {codes.map((code) => (
          <li
            key={code}
            className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 font-mono text-sm"
          >
            <span>{code}</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 w-7 shrink-0 p-0"
              onClick={() => onCopyOne(code)}
              aria-label={`Copy ${code}`}
            >
              <Copy className="h-3.5 w-3.5" />
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          The download is a plain-text file. Store it somewhere only you can access.
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            className="rounded-md"
            onClick={onDownload}
          >
            <Download className="mr-2 h-4 w-4" />
            Download
          </Button>
          <Button variant="outline" className="rounded-md" onClick={onCopyAll}>
            <Copy className="mr-2 h-4 w-4" />
            Copy all
          </Button>
          <Button className="rounded-md" onClick={onDone}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}

function StepUpDialog({
  open,
  onOpenChange,
  mode,
  password,
  code,
  busy,
  onPasswordChange,
  onCodeChange,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "disable" | "regenerate";
  password: string;
  code: string;
  busy: boolean;
  onPasswordChange: (v: string) => void;
  onCodeChange: (v: string) => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {mode === "disable"
              ? "Confirm disable 2FA"
              : "Regenerate backup codes"}
          </DialogTitle>
          <DialogDescription>
            {mode === "disable"
              ? "Enter your password and an authenticator or backup code to turn off two-factor authentication."
              : "Enter your password and an authenticator or unused backup code. Previous unused backup codes will stop working."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="2fa-stepup-password">Password</Label>
            <Input
              id="2fa-stepup-password"
              type="password"
              value={password}
              onChange={(e) => onPasswordChange(e.target.value)}
              placeholder="Enter your password"
              autoComplete="current-password"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="2fa-stepup-code">Authenticator or backup code</Label>
            <Input
              id="2fa-stepup-code"
              type="text"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => onCodeChange(e.target.value)}
              placeholder="6-digit or xxxx-xxxx"
            />
          </div>
        </div>
        <DialogFooter className="flex justify-end gap-2">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button onClick={onConfirm} disabled={busy}>
            {busy
              ? mode === "disable"
                ? "Disabling…"
                : "Generating…"
              : mode === "disable"
                ? "Disable 2FA"
                : "Regenerate codes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
