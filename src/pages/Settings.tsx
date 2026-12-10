/**
 * Settings Page
 * User and organization settings management
 */

import React, { useState, useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  User,
  Key,
  Bell,
  Shield,
  Save,
  Copy,
  Trash2,
  AlertTriangle,
  Mail,
  Monitor,
  Smartphone,
  Laptop,
  Plus,
  RefreshCw,
  Eye,
  EyeOff,
  Code,
  ArrowRight,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { useAuth, type SessionInfo } from "../contexts/AuthContext";
import { CurrencySelect } from "@/components/CurrencySelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TerminalPanel } from "@/components/terminal";
import { Label } from "@/components/ui/label";
import { TIMEZONE_OPTIONS } from "@/lib/timezones";
import { BRAND_NAME } from "@/lib/brand";
import { Badge } from "@/components/ui/badge";
import { Badge as ReuiBadge } from "@/components/reui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { formatRelativeTime } from "@/lib/utils";
import { TwoFactorSettings } from "@/components/settings/TwoFactorSettings";
import {
  Frame,
  FramePanel,
  FrameHeader,
  FrameTitle,
  FrameDescription,
} from "@/components/shared/frame";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/**
 * Display value for an API key row.
 * Hidden: bullets + last 4 of the prefix body (trailing dots stripped).
 * Revealed: full plaintext only (post create/rotate, session memory).
 * Never show bare key_preview as a "reveal" — that is a truncated id, not a secret.
 */
function formatApiKeyDisplay(opts: {
  keyPreview?: string | null;
  plaintext?: string;
  revealed: boolean;
}): string {
  const preview = opts.keyPreview || "";
  const tail = preview.replace(/\.+$/, "").slice(-4) || "••••";
  if (opts.revealed && opts.plaintext) return opts.plaintext;
  return `••••••••••••••••••••${tail}`;
}

const Settings: React.FC = () => {
  const {
    user,
    updateProfile,
    changePassword,
    updatePreferences,
    getApiKeys,
    createApiKey,
    rotateApiKey,
    revokeApiKey,
    getSessions,
    revokeSession,
    revokeAllOtherSessions,
  } = useAuth();

  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState(searchParams.get("tab") || "profile");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const tab = searchParams.get("tab");
    if (tab) setActiveTab(tab);
  }, [searchParams]);

  // API Keys State
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [newApiKeyName, setNewApiKeyName] = useState("");
  // Plaintext of freshly-created or freshly-rotated keys, held in memory only
  // for the session so the user can copy/reveal once. The backend never returns
  // plaintext again (keys are stored as SHA-256 hashes) — this map is the sole
  // place a full key lives after the one-time POST response.
  const [newlyCreatedKeys, setNewlyCreatedKeys] = useState<{
    [key: string]: string;
  }>({});
  // Per-key reveal toggle — only meaningful for ids present in newlyCreatedKeys.
  const [revealedKeyIds, setRevealedKeyIds] = useState<Set<string>>(new Set());
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [rotateModal, setRotateModal] = useState<{
    isOpen: boolean;
    keyId: string;
    keyName: string;
  }>({
    isOpen: false,
    keyId: "",
    keyName: "",
  });
  const [revokeModal, setRevokeModal] = useState<{
    isOpen: boolean;
    keyId: string;
    keyName: string;
  }>({
    isOpen: false,
    keyId: "",
    keyName: "",
  });

  // Sessions State
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null);
  const [revokingAllSessions, setRevokingAllSessions] = useState(false);
  const [revokeSessionModal, setRevokeSessionModal] = useState<{
    isOpen: boolean;
    session: SessionInfo | null;
  }>({ isOpen: false, session: null });

  // Profile State
  const [profileData, setProfileData] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    timezone: "UTC",
  });

  // Security State
  const [securityData, setSecurityData] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
    totpCode: "",
  });

  // Notifications State
  const [notificationData, setNotificationData] = useState({
    emailNotifications: true,
    billingAlerts: true,
    securityAlerts: true,
    maintenanceAlerts: true,
  });

  const normalizeNotificationPreferences = (raw: any) => {
    const nested =
      raw?.notifications && typeof raw.notifications === "object"
        ? raw.notifications
        : null;
    const source = nested || raw || {};

    return {
      emailNotifications:
        typeof source.emailNotifications === "boolean"
          ? source.emailNotifications
          : true,
      billingAlerts:
        typeof source.billingAlerts === "boolean" ? source.billingAlerts : true,
      securityAlerts:
        typeof source.securityAlerts === "boolean"
          ? source.securityAlerts
          : true,
      maintenanceAlerts:
        typeof source.maintenanceAlerts === "boolean"
          ? source.maintenanceAlerts
          : true,
    };
  };

  // Load Data
  useEffect(() => {
    if (user) {
      setProfileData({
        firstName: user.firstName || "",
        lastName: user.lastName || "",
        email: user.email || "",
        phone: user.phone || "",
        timezone: user.timezone || "UTC",
      });

      // Load preferences
      if (user.preferences?.notifications) {
        setNotificationData(
          normalizeNotificationPreferences(user.preferences.notifications),
        );
      }
    }
  }, [user]);

  // Load API Keys
  useEffect(() => {
    if (activeTab === "api") {
      const loadApiKeys = async () => {
        try {
          const keys = await getApiKeys();
          setApiKeys(keys);
        } catch (error) {
          console.error("Failed to load API keys:", error);
        }
      };
      loadApiKeys();
    }
  }, [activeTab, getApiKeys]);

  // Load Sessions when the Security tab is shown
  useEffect(() => {
    if (activeTab !== "security") return;
    if (user?.twoFactorEnrollmentRequired) return;
    let cancelled = false;
    const loadSessions = async () => {
      setSessionsLoading(true);
      try {
        const result = await getSessions();
        if (!cancelled) setSessions(result);
      } catch (error) {
        console.error("Failed to load sessions:", error);
      } finally {
        if (!cancelled) setSessionsLoading(false);
      }
    };
    loadSessions();
    return () => {
      cancelled = true;
    };
  }, [activeTab, getSessions, user?.twoFactorEnrollmentRequired]);

  // Handlers
  const handleSaveProfile = async () => {
    setLoading(true);
    try {
      const work = updateProfile({
        firstName: profileData.firstName,
        lastName: profileData.lastName,
        phone: profileData.phone,
        timezone: profileData.timezone,
      });
      toast.promise(work, {
        loading: "Saving profile…",
        success: "Profile updated",
        error: (e: any) => e?.message || "Failed to update profile",
      });
      await work;
    } catch {
      // toast.promise already surfaced
    } finally {
      setLoading(false);
    }
  };

  const handleChangePassword = async () => {
    if (securityData.newPassword !== securityData.confirmPassword) {
      toast.error("New passwords do not match");
      return;
    }
    if (!securityData.currentPassword || !securityData.newPassword) {
      toast.critical("Please fill in all password fields");
      return;
    }
    if (user?.twoFactorEnabled && !securityData.totpCode.trim()) {
      toast.critical("Enter an authenticator or backup code to change your password");
      return;
    }
    setLoading(true);
    try {
      const work = changePassword(
        securityData.currentPassword,
        securityData.newPassword,
        securityData.totpCode.trim() || undefined,
      );
      toast.promise(work, {
        loading: "Changing password…",
        success: "Password changed",
        description: "Use your new password to sign in next time.",
        error: (e: any) => e?.message || "Failed to change password",
      });
      await work;
      setSecurityData({
        currentPassword: "",
        newPassword: "",
        confirmPassword: "",
        totpCode: "",
      });
    } catch (error: any) {
      // toast.promise already surfaced; security context
      console.error("Failed to change password:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveNotifications = async (newData?: any) => {
    const dataToSave = newData || notificationData;
    setLoading(true); // Maybe instant optimism?
    // Update local state if provided
    if (newData) setNotificationData(newData);

    try {
      // Send to backend
      await updatePreferences({
        notifications: dataToSave,
      });
      if (!newData) toast.short("Notification preferences updated");
    } catch (error: any) {
      toast.errorDescribed("Failed to update notification preferences", error?.message || "Unknown error");
      // Revert state if needed? For now simple error toast.
    } finally {
      setLoading(false);
    }
  };

  // Real-time update wrapper
  const toggleLabels: Record<string, string> = {
    emailNotifications: "Email notifications",
    billingAlerts: "Billing alerts",
    securityAlerts: "Security alerts",
    maintenanceAlerts: "Maintenance updates",
  };

  const updateNotificationSetting = async (key: string, value: boolean) => {
    const previous = { ...notificationData };
    const updated = { ...notificationData, [key]: value };
    setNotificationData(updated);

    try {
      await handleSaveNotifications(updated);
      const label = toggleLabels[key] || "Notification preference";
      toast.short(`${label} ${value ? "enabled" : "disabled"}`);
    } catch {
      setNotificationData(previous);
      toast.error("Failed to update notification preferences");
    }
  };

  // Keep newlyCreatedKeys + revealedKeyIds paired so a cleared secret never
  // leaves a stale reveal id (and vice versa).
  const rememberSessionSecret = (keyId: string, secret: string) => {
    setNewlyCreatedKeys((prev) => ({ ...prev, [keyId]: secret }));
    setRevealedKeyIds((prev) => new Set(prev).add(keyId));
  };

  const forgetSessionSecret = (keyId: string) => {
    setNewlyCreatedKeys((prev) => {
      if (!(keyId in prev)) return prev;
      const next = { ...prev };
      delete next[keyId];
      return next;
    });
    setRevealedKeyIds((prev) => {
      if (!prev.has(keyId)) return prev;
      const next = new Set(prev);
      next.delete(keyId);
      return next;
    });
  };

  // API Key Handlers
  const handleCreateApiKey = async () => {
    if (!newApiKeyName.trim()) {
      toast.error("Please enter a name for the API key");
      return;
    }
    setLoading(true);
    try {
      const work = createApiKey(newApiKeyName);
      toast.promise(work, {
        loading: "Creating API key…",
        success: "API key created",
        error: (e: any) => e?.message || "Failed to create API key",
      });
      const newKey = await work;
      setApiKeys((prev) => [newKey, ...prev]);
      if (newKey.key) {
        // Auto-reveal so the user can copy the full secret immediately.
        rememberSessionSecret(newKey.id, newKey.key);
      }
      setNewApiKeyName("");
      setCreateModalOpen(false);
    } catch {
      // toast.promise already surfaced
    } finally {
      setLoading(false);
    }
  };

  const handleRotateApiKey = async (keyId: string) => {
    setLoading(true);
    try {
      const work = rotateApiKey(keyId);
      toast.promise(work, {
        loading: "Rotating API key…",
        success: "API key rotated",
        error: (e: any) => e?.message || "Failed to rotate API key",
      });
      const rotated = await work;
      // Replace the existing row in-place so name/metadata are preserved but
      // key_preview reflects the newly-issued secret.
      setApiKeys((prev) =>
        prev.map((k) => (k.id === keyId ? { ...k, ...rotated } : k)),
      );
      if (rotated.key) {
        // Auto-reveal the new plaintext so the user sees it immediately.
        rememberSessionSecret(keyId, rotated.key);
      } else {
        // No full secret in the response — drop any prior session secret for this id.
        forgetSessionSecret(keyId);
      }
      setRotateModal({ isOpen: false, keyId: "", keyName: "" });
    } catch {
      // toast.promise already surfaced
    } finally {
      setLoading(false);
    }
  };

  const handleRevokeApiKey = async (keyId: string) => {
    setLoading(true);
    try {
      const work = revokeApiKey(keyId);
      toast.promise(work, {
        loading: "Revoking API key…",
        success: "API key revoked",
        error: (e: any) => e?.message || "Failed to revoke API key",
      });
      await work;
      setApiKeys((prev) => prev.filter((key) => key.id !== keyId));
      forgetSessionSecret(keyId);
      setRevokeModal({ isOpen: false, keyId: "", keyName: "" });
    } catch {
      // toast.promise already surfaced
    } finally {
      setLoading(false);
    }
  };

  const copyToClipboard = (text: string, label = "Copied to clipboard") => {
    if (!text) return;
    navigator.clipboard.writeText(text).then(
      () => toast.short(label),
      () => toast.error("Failed to copy"),
    );
  };

  const toggleReveal = (keyId: string) => {
    setRevealedKeyIds((prev) => {
      const next = new Set(prev);
      if (next.has(keyId)) next.delete(keyId);
      else next.add(keyId);
      return next;
    });
  };

  // Sessions handlers
  const refreshSessions = async () => {
    try {
      const result = await getSessions();
      setSessions(result);
    } catch (error) {
      console.error("Failed to refresh sessions:", error);
    }
  };

  const handleConfirmRevokeSession = async () => {
    const session = revokeSessionModal.session;
    if (!session) return;
    setRevokingSessionId(session.id);
    try {
      const work = revokeSession(session.id);
      toast.promise(work, {
        loading: "Revoking session…",
        success: "Session revoked",
        error: (e: any) => e?.message || "Failed to revoke session",
      });
      await work;
      setSessions((prev) => prev.filter((s) => s.id !== session.id));
      setRevokeSessionModal({ isOpen: false, session: null });
    } catch {
      // toast.promise already surfaced
    } finally {
      setRevokingSessionId(null);
    }
  };

  const handleRevokeAllOtherSessions = async () => {
    setRevokingAllSessions(true);
    try {
      const work = revokeAllOtherSessions();
      toast.promise(work, {
        loading: "Logging out other sessions…",
        success: (result) =>
          result.revokedCount > 0
            ? `Logged out of ${result.revokedCount} other session${result.revokedCount === 1 ? "" : "s"}`
            : "No other sessions to log out",
        error: (e: any) => e?.message || "Failed to log out other sessions",
      });
      await work;
      await refreshSessions();
    } catch {
      // toast.promise already surfaced
    } finally {
      setRevokingAllSessions(false);
    }
  };

  // Pick a device icon based on the parsed OS
  const sessionDeviceIcon = (os: string | null) => {
    const lower = (os || "").toLowerCase();
    if (
      lower.includes("android") ||
      lower.includes("ios") ||
      lower.includes("iphone") ||
      lower.includes("ipad") ||
      lower.includes("mobile")
    ) {
      return <Smartphone className="h-5 w-5" />;
    }
    if (lower.includes("mac")) {
      return <Laptop className="h-5 w-5" />;
    }
    return <Monitor className="h-5 w-5" />;
  };

  const otherSessionsCount = sessions.filter((s) => !s.isCurrent).length;

  return (
    <div className="container mx-auto px-4 py-8 max-w-7xl">
      <div className="mb-8 font-mono">
        <p className="text-sm text-muted-foreground">
          Manage your account settings and preferences.
        </p>
      </div>

      <div className="flex flex-col gap-8 lg:flex-row">
        {/* Navigation Sidebar */}
        <nav className="flex-shrink-0 space-y-0.5 lg:w-64">
          {[
            { id: "profile", name: "Profile", icon: User },
            { id: "security", name: "Security", icon: Shield },
            { id: "notifications", name: "Notifications", icon: Bell },
            { id: "api", name: "API Keys", icon: Key },
          ].map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center rounded-md border border-transparent px-3 py-2.5 font-mono text-xs font-medium transition-colors duration-200 ${
                  isActive
                    ? "border-primary/40 bg-primary/10 text-primary"
                    : "text-muted-foreground hover:border-border hover:bg-muted/40 hover:text-foreground"
                }`}
              >
                <Icon
                  className={`mr-3 h-5 w-5 ${isActive ? "text-primary" : "text-muted-foreground"}`}
                />
                {item.name}
              </button>
            );
          })}
        </nav>

        {/* Content Area */}
        <div className="flex-1 space-y-6 font-mono">
          {/* PROFILE TAB */}
          {activeTab === "profile" && (
            <TerminalPanel title="PERSONAL INFORMATION" bodyClassName="p-0">
              <div className="space-y-2 border-b border-border p-4 md:p-6">
                <p className="text-xs text-muted-foreground">
                  Update your personal details and contact information.
                </p>
              </div>
              <div className="space-y-6 p-4 md:p-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <Label htmlFor="firstName">First Name</Label>
                    <Input
                      id="firstName"
                      value={profileData.firstName}
                      onChange={(e) =>
                        setProfileData({
                          ...profileData,
                          firstName: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="lastName">Last Name</Label>
                    <Input
                      id="lastName"
                      value={profileData.lastName}
                      onChange={(e) =>
                        setProfileData({
                          ...profileData,
                          lastName: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="email">Email</Label>
                    <Input
                      id="email"
                      value={profileData.email}
                      disabled
                      className="bg-muted text-muted-foreground cursor-not-allowed"
                    />
                    <p className="text-xs text-muted-foreground">
                      Contact support to change email.
                    </p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="phone">Phone Number</Label>
                    <Input
                      id="phone"
                      value={profileData.phone}
                      onChange={(e) =>
                        setProfileData({
                          ...profileData,
                          phone: e.target.value,
                        })
                      }
                      placeholder="+1 (555) 000-0000"
                    />
                  </div>
                  <div className="space-y-2 md:col-span-2">
                    <Label htmlFor="timezone">Timezone</Label>
                    <Select
                      value={profileData.timezone}
                      onValueChange={(val) =>
                        setProfileData({ ...profileData, timezone: val })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select timezone" />
                      </SelectTrigger>
                      <SelectContent>
                        {TIMEZONE_OPTIONS.map((tz) => (
                          <SelectItem key={tz.value} value={tz.value}>
                            {tz.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2 md:col-span-2">
                    <Label htmlFor="display-currency">Display currency</Label>
                    <CurrencySelect id="display-currency" variant="form" />
                    <p className="text-xs text-muted-foreground">
                      Catalog prices convert for display. Wallets, invoices, and
                      crypto checkout stay in USD. The crypto checkout page may
                      show its own conversion at the processor&apos;s rate.
                    </p>
                  </div>
                </div>
              </div>
              <div className="flex justify-end border-t border-border p-4 md:px-6">
                <Button
                  onClick={handleSaveProfile}
                  disabled={loading}
                  className="min-w-[120px] rounded-md shadow-none"
                >
                  {loading ? (
                    <span className="animate-spin mr-2">⏳</span>
                  ) : (
                    <Save className="w-4 h-4 mr-2" />
                  )}
                  Save Changes
                </Button>
              </div>
            </TerminalPanel>
          )}

          {/* SECURITY TAB */}
          {activeTab === "security" && (
            <div className="space-y-6">
              {user?.twoFactorEnrollmentRequired && (
                <div className="rounded-md border border-border border-l-2 border-l-[var(--warning)] bg-card p-4">
                  <p className="text-sm font-medium">Two-factor authentication is required</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Your administrator requires authenticator-app 2FA. Enroll below to continue using the panel.
                  </p>
                </div>
              )}
              <TerminalPanel title="PASSWORD" bodyClassName="p-0">
                <div className="border-b border-border p-4 md:p-6">
                  <p className="text-xs text-muted-foreground">
                    Ensure your account is using a long, random password to stay secure.
                  </p>
                </div>
                <div className="space-y-4 p-4 md:p-6">
                  <div className="space-y-2">
                    <Label>Current Password</Label>
                    <Input
                      type="password"
                      value={securityData.currentPassword}
                      onChange={(e) =>
                        setSecurityData({
                          ...securityData,
                          currentPassword: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>New Password</Label>
                      <Input
                        type="password"
                        value={securityData.newPassword}
                        onChange={(e) =>
                          setSecurityData({
                            ...securityData,
                            newPassword: e.target.value,
                          })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Confirm New Password</Label>
                      <Input
                        type="password"
                        value={securityData.confirmPassword}
                        onChange={(e) =>
                          setSecurityData({
                            ...securityData,
                            confirmPassword: e.target.value,
                          })
                        }
                      />
                    </div>
                  </div>
                  {user?.twoFactorEnabled && (
                    <div className="space-y-2">
                      <Label>Authenticator or backup code</Label>
                      <Input
                        type="text"
                        autoComplete="one-time-code"
                        placeholder="6-digit or xxxx-xxxx"
                        value={securityData.totpCode}
                        onChange={(e) =>
                          setSecurityData({
                            ...securityData,
                            totpCode: e.target.value,
                          })
                        }
                      />
                      <p className="text-xs text-muted-foreground">
                        Required because two-factor authentication is enabled on
                        your account. Use your authenticator app or an unused
                        backup code.
                      </p>
                    </div>
                  )}
                </div>
                <div className="flex justify-end border-t border-border p-4 md:px-6">
                  <Button
                    className="rounded-md shadow-none"
                    onClick={handleChangePassword}
                    disabled={loading}
                  >
                    Change Password
                  </Button>
                </div>
              </TerminalPanel>

              <TwoFactorSettings />

              <TerminalPanel title="SESSIONS" bodyClassName="p-0">
                <div className="border-b border-border p-4 md:p-6">
                  <p className="text-xs text-muted-foreground">
                    Devices currently signed into your account. You can remotely
                    log out of any session except this one.
                  </p>
                </div>
                <div className="p-4 md:p-6">
                  <div className="flex items-center justify-between pb-4">
                    <div className="text-sm font-medium">Active sessions</div>
                    <Button
                      size="sm"
                      variant="outline"
                      className="rounded-md shadow-none"
                      onClick={handleRevokeAllOtherSessions}
                      disabled={revokingAllSessions || otherSessionsCount === 0}
                    >
                      {revokingAllSessions ? "Logging out…" : "Log out all others"}
                    </Button>
                  </div>

                  {sessionsLoading ? (
                    <div className="space-y-3">
                      {[0, 1, 2].map((i) => (
                        <Skeleton key={i} className="h-20 w-full" />
                      ))}
                    </div>
                  ) : sessions.length === 0 ? (
                    <div className="text-center py-8 text-muted-foreground">
                      <Monitor className="h-12 w-12 mx-auto mb-3 opacity-20" />
                      <p>No active sessions found.</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {sessions.map((s) => (
                        <div
                          key={s.id}
                          className="flex items-center justify-between rounded-md border border-border bg-card/50 p-4"
                        >
                          <div className="flex items-start gap-3">
                            <div className="mt-0.5 text-muted-foreground">
                              {sessionDeviceIcon(s.os)}
                            </div>
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="font-medium">
                                  {[s.browser, s.os]
                                    .filter(Boolean)
                                    .join(" · ") || "Unknown device"}
                                </span>
                                {s.isCurrent && <Badge variant="ok">Current</Badge>}
                              </div>
                              {s.ipAddress && (
                                <div className="text-sm text-muted-foreground font-mono">
                                  {s.ipAddress}
                                </div>
                              )}
                              <div className="text-xs text-muted-foreground">
                                {s.lastActiveAt
                                  ? `Active ${formatRelativeTime(s.lastActiveAt)}`
                                  : ""}
                                {s.lastActiveAt && s.createdAt ? " · " : ""}
                                {s.createdAt
                                  ? `Signed in ${new Date(s.createdAt).toLocaleDateString()}`
                                  : ""}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            {s.isCurrent ? (
                              <span className="text-xs text-muted-foreground">
                                This device
                              </span>
                            ) : (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-destructive hover:text-destructive/90 hover:bg-destructive/10"
                                disabled={revokingSessionId === s.id}
                                onClick={() =>
                                  setRevokeSessionModal({
                                    isOpen: true,
                                    session: s,
                                  })
                                }
                              >
                                {revokingSessionId === s.id
                                  ? "Revoking…"
                                  : "Revoke"}
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </TerminalPanel>

              {/* REVOKE SESSION MODAL */}
              <Dialog
                open={revokeSessionModal.isOpen}
                onOpenChange={(open) =>
                  !open &&
                  setRevokeSessionModal({ isOpen: false, session: null })
                }
              >
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle className="text-destructive flex items-center gap-2">
                      <AlertTriangle className="h-5 w-5" />
                      Revoke Session
                    </DialogTitle>
                    <DialogDescription>
                      Are you sure you want to log out of this device? The
                      session will end immediately and cannot be restored.
                    </DialogDescription>
                  </DialogHeader>
                  <DialogFooter>
                    <Button
                      variant="outline"
                      onClick={() =>
                        setRevokeSessionModal({ isOpen: false, session: null })
                      }
                      disabled={!!revokingSessionId}
                    >
                      Cancel
                    </Button>
                    <Button
                      variant="destructive"
                      onClick={handleConfirmRevokeSession}
                      disabled={!!revokingSessionId}
                    >
                      {revokingSessionId ? "Revoking…" : "Revoke Session"}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </div>
          )}

          {/* NOTIFICATIONS TAB */}
          {activeTab === "notifications" && (
            <TerminalPanel title="NOTIFICATIONS" bodyClassName="p-0">
              <div className="border-b border-border p-4 md:p-6">
                <p className="text-xs text-muted-foreground">
                  Choose how you receive updates and alerts.
                </p>
              </div>
              <div className="space-y-6 p-4 md:p-6">
                <div className="flex items-start space-x-4">
                  <Mail className="h-5 w-5 mt-0.5 text-muted-foreground" />
                  <div className="flex-1 space-y-1">
                    <div className="flex items-center justify-between">
                      <Label className="text-base">Email Notifications</Label>
                      <Switch
                        checked={notificationData.emailNotifications}
                        onCheckedChange={(checked) =>
                          updateNotificationSetting(
                            "emailNotifications",
                            checked,
                          )
                        }
                      />
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Receive important updates and alerts via email.
                    </p>
                  </div>
                </div>

                <div className="border-t pt-6">
                  <h3 className="font-medium mb-4">Alert Preferences</h3>
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="space-y-0.5">
                        <Label>Billing Alerts</Label>
                        <p className="text-sm text-muted-foreground">
                          Invoices, payment failures, and usage limits.
                        </p>
                      </div>
                      <Switch
                        checked={notificationData.billingAlerts}
                        onCheckedChange={(checked) =>
                          updateNotificationSetting("billingAlerts", checked)
                        }
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="space-y-0.5">
                        <Label>Security Alerts</Label>
                        <p className="text-sm text-muted-foreground">
                          New logins, password changes, and API key activity.
                        </p>
                      </div>
                      <Switch
                        checked={notificationData.securityAlerts}
                        onCheckedChange={(checked) =>
                          updateNotificationSetting("securityAlerts", checked)
                        }
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="space-y-0.5">
                        <Label>Maintenance Updates</Label>
                        <p className="text-sm text-muted-foreground">
                          Scheduled maintenance and system outages.
                        </p>
                      </div>
                      <Switch
                        checked={notificationData.maintenanceAlerts}
                        onCheckedChange={(checked) =>
                          updateNotificationSetting(
                            "maintenanceAlerts",
                            checked,
                          )
                        }
                      />
                    </div>
                  </div>
                </div>
              </div>
            </TerminalPanel>
          )}

          {/* API KEYS TAB */}
          {activeTab === "api" && (
            <div className="space-y-6">
              {/* Header row: title + description + count + Create Key */}
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-col gap-1">
                  <h2 className="text-2xl font-semibold tracking-tight text-foreground">
                    API Keys
                  </h2>
                  <p className="max-w-2xl text-sm text-muted-foreground">
                    Manage credentials and copy stack-ready environment values
                    for accessing the {BRAND_NAME} API programmatically.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                  <span className="text-sm text-muted-foreground tabular-nums">
                    {apiKeys.length} {apiKeys.length === 1 ? "key" : "keys"}
                  </span>
                  <Button onClick={() => setCreateModalOpen(true)}>
                    <Plus className="size-4" />
                    Create Key
                  </Button>
                </div>
              </div>

              {/* Interactive API explorer is authenticated at /api-docs. */}
              <Link
                to="/api-docs"
                className="group flex items-center justify-between gap-3 rounded-md border border-border bg-card/50 px-4 py-3 text-sm transition-colors hover:border-primary/40 hover:bg-primary/5"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Code className="size-4 shrink-0 text-muted-foreground" />
                  <span className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-2">
                    <span className="font-medium text-foreground">
                      API Documentation
                    </span>
                    <span className="text-xs text-muted-foreground sm:text-sm">
                      Endpoints, auth headers, and code examples
                    </span>
                  </span>
                </span>
                <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
              </Link>

              {/* Keys panel — list with copy/reveal/rotate/revoke per row.
                  Left-accent border preserves the settings sidebar signature. */}
              <Frame spacing="sm" className="border-l-2 border-l-primary/40">
                <FramePanel className="p-0">
                  <FrameHeader className="flex-row items-center justify-between">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <FrameTitle>Keys</FrameTitle>
                      <FrameDescription>
                        Rotate or revoke workspace keys. Full secrets appear
                        only once after create or rotate — copy immediately, or
                        rotate an existing key to issue a new one.
                      </FrameDescription>
                    </div>
                  </FrameHeader>
                  <div className="border-t border-border">
                    {apiKeys.length === 0 ? (
                      <div className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center text-muted-foreground">
                        <Key className="h-10 w-10 opacity-20" />
                        <div>
                          <p className="text-sm font-medium text-foreground">
                            No API keys yet
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Create your first key to start using the API.
                          </p>
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setCreateModalOpen(true)}
                        >
                          <Plus className="size-4" />
                          Create Key
                        </Button>
                      </div>
                    ) : (
                      <TooltipProvider delay={200}>
                        <ul className="divide-y divide-border">
                          {apiKeys.map((key) => {
                            const plaintext = newlyCreatedKeys[key.id];
                            const isRevealed = revealedKeyIds.has(key.id);
                            // Eye + full secret only while plaintext is held
                            // after create/rotate. Existing rows stay masked.
                            const canRevealFull = Boolean(plaintext);
                            const showFull =
                              canRevealFull && isRevealed;
                            const displayKey = formatApiKeyDisplay({
                              keyPreview: key.key_preview,
                              plaintext,
                              revealed: showFull,
                            });
                            const lastUsed = key.last_used_at
                              ? formatRelativeTime(key.last_used_at)
                              : null;
                            return (
                              <li
                                key={key.id}
                                className="flex flex-col gap-3 px-4 py-4 md:flex-row md:items-center md:justify-between md:px-5"
                              >
                                <div className="min-w-0 flex-1 space-y-1.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-medium text-foreground">
                                      {key.name}
                                    </span>
                                    <ReuiBadge
                                      variant="success-light"
                                      size="sm"
                                    >
                                      Active
                                    </ReuiBadge>
                                    {plaintext && (
                                      <span className="text-xs text-muted-foreground">
                                        New — copy now
                                      </span>
                                    )}
                                  </div>
                                  <div className="font-mono text-sm text-muted-foreground">
                                    <code className="break-all text-foreground/80">
                                      {displayKey}
                                    </code>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                                    <span>
                                      Created{" "}
                                      {new Date(
                                        key.created_at,
                                      ).toLocaleDateString()}
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span>
                                      {lastUsed
                                        ? `Last used ${lastUsed}`
                                        : "Never used"}
                                    </span>
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-1">
                                  {/* Copy + reveal only while the full secret
                                      is still in session memory (create/rotate).
                                      Never put key_preview on the clipboard —
                                      that is a truncated id, not a usable key. */}
                                  {canRevealFull && (
                                    <>
                                      <Tooltip>
                                        <TooltipTrigger asChild>
                                          <Button
                                            variant="ghost"
                                            size="icon-sm"
                                            aria-label="Copy full key"
                                            onClick={() => {
                                              if (!plaintext) return;
                                              copyToClipboard(
                                                plaintext,
                                                "Full key copied",
                                              );
                                            }}
                                          >
                                            <Copy className="size-4" />
                                          </Button>
                                        </TooltipTrigger>
                                        <TooltipContent>
                                          Copy full key
                                        </TooltipContent>
                                      </Tooltip>

                                      <Tooltip>
                                        <TooltipTrigger asChild>
                                          <Button
                                            variant="ghost"
                                            size="icon-sm"
                                            aria-label={
                                              showFull
                                                ? "Hide key"
                                                : "Reveal key"
                                            }
                                            onClick={() =>
                                              toggleReveal(key.id)
                                            }
                                          >
                                            {showFull ? (
                                              <EyeOff className="size-4" />
                                            ) : (
                                              <Eye className="size-4" />
                                            )}
                                          </Button>
                                        </TooltipTrigger>
                                        <TooltipContent>
                                          {showFull
                                            ? "Hide key"
                                            : "Reveal key"}
                                        </TooltipContent>
                                      </Tooltip>
                                    </>
                                  )}

                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        aria-label="Rotate key"
                                        onClick={() =>
                                          setRotateModal({
                                            isOpen: true,
                                            keyId: key.id,
                                            keyName: key.name,
                                          })
                                        }
                                      >
                                        <RefreshCw className="size-4" />
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>
                                      Rotate to issue a new secret you can copy
                                    </TooltipContent>
                                  </Tooltip>

                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        aria-label="Revoke key"
                                        className="text-destructive hover:bg-destructive/10 hover:text-destructive/90"
                                        onClick={() =>
                                          setRevokeModal({
                                            isOpen: true,
                                            keyId: key.id,
                                            keyName: key.name,
                                          })
                                        }
                                      >
                                        <Trash2 className="size-4" />
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>Revoke key</TooltipContent>
                                  </Tooltip>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </TooltipProvider>
                    )}
                  </div>
                </FramePanel>
              </Frame>
            </div>
          )}
        </div>
      </div>

      {/* CREATE API KEY MODAL */}
      <Dialog
        open={createModalOpen}
        onOpenChange={(open) => {
          setCreateModalOpen(open);
          if (!open) setNewApiKeyName("");
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plus className="h-5 w-5" />
              Create API Key
            </DialogTitle>
            <DialogDescription>
              Give your key a descriptive name so you can recognize it later.
              The full key will be shown only once after creation.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="api-key-name">Key name</Label>
            <Input
              id="api-key-name"
              placeholder="e.g. My App, CI Deploy, Local Dev"
              value={newApiKeyName}
              onChange={(e) => setNewApiKeyName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && newApiKeyName.trim() && !loading) {
                  handleCreateApiKey();
                }
              }}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setCreateModalOpen(false);
                setNewApiKeyName("");
              }}
            >
              Cancel
            </Button>
            <Button
              onClick={handleCreateApiKey}
              disabled={loading || !newApiKeyName.trim()}
            >
              <Plus className="size-4" />
              Create Key
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ROTATE API KEY MODAL */}
      <Dialog
        open={rotateModal.isOpen}
        onOpenChange={(open) =>
          !open && setRotateModal({ ...rotateModal, isOpen: false })
        }
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <RefreshCw className="h-5 w-5" />
              Rotate API Key
            </DialogTitle>
            <DialogDescription>
              Rotating <strong>{rotateModal.keyName}</strong> issues a new
              secret and invalidates the old one immediately. Any applications
              using the current key will stop working until you update them with
              the new value. The new key will be shown only once.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setRotateModal({ ...rotateModal, isOpen: false })}
            >
              Cancel
            </Button>
            <Button
              onClick={() => handleRotateApiKey(rotateModal.keyId)}
              disabled={loading}
            >
              <RefreshCw className="size-4" />
              Rotate Key
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* REVOKE KEY MODAL */}
      <Dialog
        open={revokeModal.isOpen}
        onOpenChange={(open) =>
          !open && setRevokeModal({ ...revokeModal, isOpen: false })
        }
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-destructive flex items-center gap-2">
              <AlertTriangle className="h-5 w-5" />
              Revoke API Key
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to revoke{" "}
              <strong>{revokeModal.keyName}</strong>? This action cannot be
              undone and any applications using this key will immediately stop
              working.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setRevokeModal({ ...revokeModal, isOpen: false })}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => handleRevokeApiKey(revokeModal.keyId)}
              disabled={loading}
            >
              Revoke Key
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
</div>
  );
};

export default Settings;
