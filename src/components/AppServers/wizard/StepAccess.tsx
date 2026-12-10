import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import {
  AlertTriangle,
  Check,
  Copy,
  Dices,
  Eye,
  EyeOff,
  Key,
  Loader2,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Frame, FramePanel, FrameTitle, FrameDescription } from "@/components/shared/frame";
import { apiClient } from "@/lib/api";
import { generatePassword } from "@/lib/generatePassword";
import { getPasswordStrength, validatePassword } from "@/lib/passwordStrength";
import { toast } from "@/lib/toast";
import { BRAND_NAME } from "@/lib/brand";

interface SSHKey {
  id: number | string;
  label: string;
  ssh_key: string;
  created: string;
}

interface StepAccessProps {
  rootPassword: string;
  onRootPasswordChange: (password: string) => void;
  sshKeys: string[];
  onSshKeysChange: (keys: string[]) => void;
}

export function StepAccess({
  rootPassword,
  onRootPasswordChange,
  sshKeys,
  onSshKeysChange,
}: StepAccessProps) {
  const [showPassword, setShowPassword] = useState(false);
  const [copiedPassword, setCopiedPassword] = useState(false);
  const [availableKeys, setAvailableKeys] = useState<SSHKey[]>([]);
  const [loadingKeys, setLoadingKeys] = useState(false);
  const [keysError, setKeysError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const fetchKeys = async () => {
      try {
        setLoadingKeys(true);
        setKeysError(null);
        // Same org-scoped, ssh_keys_view-gated endpoint the VPS wizard uses;
        // ids come back as linode_key_id || id and the backend resolver
        // matches both shapes.
        const data = await apiClient.get<{ ssh_keys?: SSHKey[] }>(
          "/vps/providers/active/ssh-keys",
        );
        if (!cancelled) setAvailableKeys(data.ssh_keys || []);
      } catch {
        if (!cancelled) setKeysError("Failed to load SSH keys");
      } finally {
        if (!cancelled) setLoadingKeys(false);
      }
    };
    void fetchKeys();
    return () => {
      cancelled = true;
    };
  }, []);

  const passwordError = rootPassword ? validatePassword(rootPassword) : "";
  const passwordStrength = getPasswordStrength(rootPassword);

  const handleKeyToggle = (keyId: number | string) => {
    const keyIdStr = String(keyId);
    if (sshKeys.includes(keyIdStr)) {
      onSshKeysChange(sshKeys.filter((k) => k !== keyIdStr));
    } else {
      onSshKeysChange([...sshKeys, keyIdStr]);
    }
  };

  const handleCopyPassword = async () => {
    if (!rootPassword) return;
    try {
      await navigator.clipboard.writeText(rootPassword);
      setCopiedPassword(true);
      toast.short("Password copied");
      setTimeout(() => setCopiedPassword(false), 1500);
    } catch {
      toast.error("Failed to copy to clipboard");
    }
  };

  return (
    <Frame stacked dense className="gap-3 bg-transparent p-0">
      <FramePanel className="border-l-2 border-l-primary/40 px-4 py-4">
        <Label htmlFor="platform-root-password" className="text-sm font-medium">
          Root password *
        </Label>
        <div className="mt-2 flex gap-2">
          <div className="relative flex-1">
            <Input
              id="platform-root-password"
              type={showPassword ? "text" : "password"}
              value={rootPassword}
              onChange={(e) => onRootPasswordChange(e.target.value)}
              placeholder="Enter a strong password"
              className={cn(
                "pr-10",
                passwordError && rootPassword ? "border-destructive" : "",
              )}
              autoComplete="new-password"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          <Button
            type="button"
            variant="outline"
            className="shrink-0"
            onClick={() => onRootPasswordChange(generatePassword())}
            title="Generate a strong random password"
          >
            <Dices className="mr-1.5 h-4 w-4" />
            Generate
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="shrink-0"
            title="Copy password"
            aria-label="Copy password to clipboard"
            disabled={!rootPassword}
            onClick={() => void handleCopyPassword()}
          >
            {copiedPassword ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          </Button>
        </div>

        {rootPassword ? (
          <div className="mt-2 space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Password strength:</span>
              <span
                className={cn(
                  "font-medium",
                  passwordStrength.label === "Weak" && "text-red-500",
                  passwordStrength.label === "Medium" && "text-yellow-500",
                  passwordStrength.label === "Strong" && "text-green-500",
                )}
              >
                {passwordStrength.label}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className={cn("h-full transition-all duration-300", passwordStrength.color)}
                style={{ width: `${passwordStrength.strength}%` }}
              />
            </div>
            {passwordError ? (
              <p className="text-xs text-destructive">{passwordError}</p>
            ) : null}
          </div>
        ) : null}
        <p className="mt-2 text-xs text-muted-foreground">
          Used for root SSH into this server. Must be at least 12 characters with
          uppercase, lowercase, and numbers. Store it safely — it is not shown
          again.
        </p>
      </FramePanel>

      <FramePanel className="border-l-2 border-l-primary/40 px-4 py-4">
        <div className="flex items-center gap-2">
          <Key className="h-4 w-4 text-muted-foreground" />
          <FrameTitle>SSH keys (optional)</FrameTitle>
        </div>

        <div className="mt-3">
          {loadingKeys ? (
            <div className="flex items-center justify-center space-x-2 py-4">
              <Loader2 className="h-5 w-5 animate-spin text-primary" />
              <span className="text-sm text-muted-foreground">Loading SSH keys…</span>
            </div>
          ) : keysError ? (
            <div className="border border-amber-500/50 bg-amber-500/10 p-3">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <div className="flex-1">
                  <p className="text-xs text-amber-600 dark:text-amber-400">{keysError}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    SSH keys are optional. You can continue with just the root
                    password.
                  </p>
                </div>
              </div>
            </div>
          ) : availableKeys.length === 0 ? (
            <div className="border border-dashed p-4 text-center">
              <p className="text-sm text-muted-foreground">
                No SSH keys found.{" "}
                <Link to="/ssh-keys" className="text-primary underline underline-offset-2">
                  Add one
                </Link>{" "}
                first if you want key-based access, or continue with the root
                password.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {availableKeys.map((key) => {
                const isSelected = sshKeys.includes(String(key.id));
                return (
                  <button
                    key={String(key.id)}
                    type="button"
                    onClick={() => handleKeyToggle(key.id)}
                    aria-pressed={isSelected}
                    className={cn(
                      "flex w-full items-start gap-3 border p-3 text-left transition-all",
                      isSelected
                        ? "border-primary bg-primary/10 dark:bg-primary/20"
                        : "border-border hover:border-primary/40 hover:bg-muted/40",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      readOnly
                      tabIndex={-1}
                      className="pointer-events-none mt-0.5 h-4 w-4 border text-primary focus:ring-primary"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-foreground">
                        {key.label}
                      </span>
                      <span className="block truncate font-mono text-xs text-muted-foreground">
                        {key.ssh_key.substring(0, 50)}…
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <FrameDescription className="mt-3 text-xs">
          A {BRAND_NAME}-managed key is injected automatically for the host agent
          regardless of your selection, so panel access and deploys never depend
          on these keys.
        </FrameDescription>
      </FramePanel>
    </Frame>
  );
}
