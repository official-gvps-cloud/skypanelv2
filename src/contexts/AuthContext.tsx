/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useEffect, useState } from "react";
import {
  clearImpersonationSessionStorage,
  decodeJwtPayload,
  getStoredImpersonationSession,
  hasImpersonationClaims,
  persistImpersonationSession,
  type StoredOriginalAdmin,
  type StoredSessionUser,
} from "@/lib/impersonationSession";
import { apiClient } from "@/lib/api";

export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string;
  timezone?: string;
  role: string;
  emailVerified: boolean;
  preferences?: any;
  twoFactorEnabled?: boolean;
  /** Unused one-time backup codes remaining (count only; never plaintext). */
  twoFactorBackupCodesRemaining?: number;
  organizationId?: string;
  twoFactorEnrollmentRequired?: boolean;
  twoFactorPolicyRequired?: boolean;
  adminIpDenied?: boolean;
}

export interface SessionInfo {
  id: string;
  browser: string | null;
  os: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  lastActiveAt: string;
  createdAt: string;
  isCurrent: boolean;
}

export interface AuthSessionFlags {
  impersonating?: boolean;
  impersonationExpiresAt?: string;
  /** Present only for bearer / CLI clients that opt into X-Auth-Transport. */
  token?: string | null;
}

export interface AuthContextType {
  user: User | null;
  /** Optional opaque JWT for bearer/CLI compatibility; not required for portal cookie auth. */
  token: string | null;
  isAuthenticated: boolean;
  loading: boolean;
  isImpersonating: boolean;
  login: (email: string, password: string, code?: string, maintenanceCode?: string) => Promise<any>;
  register: (data: RegisterData) => Promise<{ requiresVerification?: boolean; email?: string }>;
  verifyEmail: (email: string, code: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshToken: () => Promise<void>;
  updateProfile: (data: {
    firstName?: string;
    lastName?: string;
    phone?: string;
    timezone?: string;
  }) => Promise<void>;
  changePassword: (
    currentPassword: string,
    newPassword: string,
    totpCode?: string,
  ) => Promise<void>;
  updatePreferences: (
    notificationsOrPayload?: any,
    security?: any,
  ) => Promise<void>;
  verifyPassword: (password: string, totpCode?: string) => Promise<boolean>;
  getApiKeys: () => Promise<any[]>;
  createApiKey: (name: string) => Promise<any>;
  rotateApiKey: (id: string) => Promise<any>;
  revokeApiKey: (id: string) => Promise<void>;
  getSessions: () => Promise<SessionInfo[]>;
  revokeSession: (id: string) => Promise<void>;
  revokeAllOtherSessions: () => Promise<{ revokedCount: number }>;
  setup2FA: () => Promise<{ secret: string; qrCode: string }>;
  verify2FA: (token: string) => Promise<{
    backupCodes: string[];
    backupCodesRemaining: number;
  }>;
  disable2FA: (password: string, totpCode: string) => Promise<void>;
  regenerateBackupCodes: (
    password: string,
    totpCode: string,
  ) => Promise<{ backupCodes: string[]; backupCodesRemaining: number }>;
  switchOrganization: (orgId: string) => Promise<void>;
}

export interface RegisterData {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [isImpersonating, setIsImpersonating] = useState(false);

  const syncImpersonationSession = (
    nextUser: User | null,
    flags: AuthSessionFlags = {},
  ) => {
    let impersonating = Boolean(flags.impersonating);
    let expiresAt = flags.impersonationExpiresAt;
    const nextToken = flags.token;

    // Bearer mode: derive from JWT when present and server flags were not sent.
    if (typeof nextToken === "string" && nextToken.length > 0) {
      if (flags.impersonating === undefined) {
        impersonating = hasImpersonationClaims(nextToken);
      }
      if (impersonating && !expiresAt) {
        const payload = decodeJwtPayload(nextToken);
        if (payload?.exp) {
          expiresAt = new Date(payload.exp * 1000).toISOString();
        }
      }
    }

    setIsImpersonating(impersonating);

    if (!nextUser || !impersonating) {
      clearImpersonationSessionStorage();
      return;
    }

    const existingSession = getStoredImpersonationSession();
    const payload =
      typeof nextToken === "string" && nextToken.length > 0
        ? decodeJwtPayload(nextToken)
        : null;
    const fallbackOriginalAdmin: StoredOriginalAdmin | null =
      payload?.originalAdminId || existingSession?.originalAdmin
        ? {
            id: String(
              payload?.originalAdminId ?? existingSession?.originalAdmin.id ?? "",
            ),
            email: existingSession?.originalAdmin.email || "Admin User",
            name: existingSession?.originalAdmin.name || "Admin User",
            firstName: existingSession?.originalAdmin.firstName,
            lastName: existingSession?.originalAdmin.lastName,
            role: existingSession?.originalAdmin.role || "admin",
            organizationId: existingSession?.originalAdmin.organizationId,
          }
        : null;

    const resolvedExpiresAt =
      expiresAt ??
      existingSession?.expiresAt ??
      (payload?.exp ? new Date(payload.exp * 1000).toISOString() : null);

    if (!resolvedExpiresAt || !fallbackOriginalAdmin?.id) {
      clearImpersonationSessionStorage();
      setIsImpersonating(false);
      return;
    }

    persistImpersonationSession({
      user: nextUser as StoredSessionUser,
      originalAdmin: existingSession?.originalAdmin ?? fallbackOriginalAdmin,
      expiresAt: resolvedExpiresAt,
    });
  };

  const logout = async () => {
    setUser(null);
    setToken(null);
    setIsImpersonating(false);
    clearImpersonationSessionStorage();
    try { sessionStorage.removeItem("skypanel_org_id"); } catch { /* ignore */ }

    void apiClient.post("/auth/logout").catch(() => {
      // Continue with local cleanup even if server request fails
    });
  };

  const refreshToken = async () => {
    try {
      const data = await apiClient.post<{
        token?: string;
        user?: User;
        impersonating?: boolean;
        impersonationExpiresAt?: string;
      }>("/auth/refresh");

      if (typeof data.token === "string" && data.token.length > 0) {
        setToken(data.token);
      }

      if (data.user) {
        setUser(data.user);
      }

      syncImpersonationSession(data.user ?? user, {
        impersonating: data.impersonating,
        impersonationExpiresAt: data.impersonationExpiresAt,
        token: data.token,
      });
    } catch (error) {
      console.error("Token refresh error:", error);
      logout();
      throw error;
    }
  };

  const verifyPassword = async (password: string, totpCode?: string) => {
    try {
      await apiClient.post("/auth/verify-password", {
        password,
        ...(totpCode ? { totpCode } : {}),
      });
      return true;
    } catch (error) {
      console.error("Verify password error:", error);
      throw error;
    }
  };

  useEffect(() => {
    // Restore session from HttpOnly cookie via /api/auth/me.
    // The endpoint returns 200 { user: null } for anonymous visitors, so no
    // 401 noise appears in the browser console on cold page loads.
    fetch("/api/auth/me", { credentials: "include" })
      .then(async (response) => {
        if (!response.ok) {
          return null;
        }
        return response.json();
      })
      .then((data) => {
        if (data?.user) {
          setUser(data.user);
          if (typeof data.token === "string" && data.token.length > 0) {
            setToken(data.token);
          }
          if (data.user.organizationId) {
            try { sessionStorage.setItem("skypanel_org_id", data.user.organizationId); } catch { /* ignore */ }
          }
          syncImpersonationSession(data.user, {
            impersonating: data.impersonating,
            impersonationExpiresAt: data.impersonationExpiresAt,
            token: data.token,
          });
        }
      })
      .catch(() => {
        // Ignore unauthenticated restore failures
      })
      .finally(() => {
        setLoading(false);
      });
  // We intentionally run this only once on mount to hydrate auth state.
  }, []);

  const login = async (email: string, password: string, code?: string, maintenanceCode?: string) => {
    try {
      const data = await apiClient.post<{
        require2fa?: boolean;
        user?: User;
        token?: string;
        impersonating?: boolean;
        impersonationExpiresAt?: string;
      }>("/auth/login", { email, password, code, maintenanceCode });

      if (data.require2fa) {
        return { require2fa: true };
      }

      setUser(data.user ?? null);
      setToken(data.token ?? null);
      syncImpersonationSession(data.user ?? null, {
        impersonating: data.impersonating ?? false,
        impersonationExpiresAt: data.impersonationExpiresAt,
        token: data.token,
      });
      if (data.user?.organizationId) {
        try { sessionStorage.setItem("skypanel_org_id", data.user.organizationId); } catch { /* ignore */ }
      }

      return {
        success: true,
        twoFactorEnrollmentRequired: Boolean(data.user?.twoFactorEnrollmentRequired),
        adminIpDenied: Boolean(data.user?.adminIpDenied),
      };
    } catch (error) {
      console.error("Login error:", error);
      throw error;
    }
  };

  const register = async (data: RegisterData) => {
    try {
      // With strict email verification, register no longer issues a session.
      // It returns { requiresVerification, email } and the caller (Register
      // page) redirects to /verify-email. No user/token state is set here.
      const result = await apiClient.post<{
        requiresVerification?: boolean;
        email?: string;
        user?: User;
        token?: string;
        impersonating?: boolean;
        impersonationExpiresAt?: string;
      }>("/auth/register", data);

      if (result.requiresVerification) {
        return { requiresVerification: true, email: result.email };
      }

      // Backwards-compatible path: if the API ever returns a session directly,
      // establish it (mirrors the old behavior).
      if (result.user) {
        setUser(result.user);
        setToken(result.token ?? null);
        syncImpersonationSession(result.user, {
          impersonating: result.impersonating ?? false,
          impersonationExpiresAt: result.impersonationExpiresAt,
          token: result.token,
        });
        if (result.user.organizationId) {
          try { sessionStorage.setItem("skypanel_org_id", result.user.organizationId); } catch { /* ignore */ }
        }
      }

      return { requiresVerification: false };
    } catch (error) {
      console.error("Registration error:", error);
      throw error;
    }
  };

  const verifyEmail = async (email: string, code: string) => {
    try {
      const result = await apiClient.post<{
        user: User;
        token?: string;
        impersonating?: boolean;
        impersonationExpiresAt?: string;
      }>(
        "/auth/verify-email",
        { email, token: code },
      );

      setUser(result.user);
      setToken(result.token ?? null);
      syncImpersonationSession(result.user, {
        impersonating: result.impersonating ?? false,
        impersonationExpiresAt: result.impersonationExpiresAt,
        token: result.token,
      });
      if (result.user.organizationId) {
        try { sessionStorage.setItem("skypanel_org_id", result.user.organizationId); } catch { /* ignore */ }
      }
    } catch (error) {
      console.error("Email verification error:", error);
      throw error;
    }
  };

  const updateProfile = async (data: {
    firstName?: string;
    lastName?: string;
    phone?: string;
    timezone?: string;
  }) => {
    try {
      const result = await apiClient.put<{ user: User }>("/auth/profile", data);
      setUser(result.user);
      syncImpersonationSession(result.user, {
        impersonating: isImpersonating,
        impersonationExpiresAt: getStoredImpersonationSession()?.expiresAt,
        token,
      });
    } catch (error) {
      console.error("Update profile error:", error);
      throw error;
    }
  };

  const changePassword = async (
    currentPassword: string,
    newPassword: string,
    totpCode?: string,
  ): Promise<void> => {
    try {
      const result = await apiClient.put<{
        message?: string;
        token?: string;
        impersonating?: boolean;
        impersonationExpiresAt?: string;
      }>("/auth/password", {
        currentPassword,
        newPassword,
        ...(totpCode ? { totpCode } : {}),
      });
      if (typeof result.token === "string" && result.token.length > 0) {
        setToken(result.token);
      }
      syncImpersonationSession(user, {
        impersonating: result.impersonating ?? false,
        impersonationExpiresAt: result.impersonationExpiresAt,
        token: result.token,
      });
    } catch (error) {
      console.error("Change password error:", error);
      throw error;
    }
  };

  const updatePreferences = async (
    notificationsOrPayload?: any,
    security?: any,
  ) => {
    try {
      const hasPayloadShape =
        notificationsOrPayload &&
        typeof notificationsOrPayload === "object" &&
        !Array.isArray(notificationsOrPayload) &&
        (Object.prototype.hasOwnProperty.call(
          notificationsOrPayload,
          "notifications",
        ) ||
          Object.prototype.hasOwnProperty.call(
            notificationsOrPayload,
            "security",
          ) ||
          Object.prototype.hasOwnProperty.call(
            notificationsOrPayload,
            "displayCurrency",
          ));

      const payload = hasPayloadShape
        ? notificationsOrPayload
        : { notifications: notificationsOrPayload, security };

      const result = await apiClient.put<{ preferences: any }>(
        "/auth/preferences",
        payload,
      );

      if (user) {
        const updatedUser = { ...user, preferences: result.preferences };
        setUser(updatedUser);
      }

      return result.preferences;
    } catch (error) {
      console.error("Update preferences error:", error);
      throw error;
    }
  };

  const getApiKeys = async () => {
    try {
      const result = await apiClient.get<{ apiKeys: any[] }>("/auth/api-keys");
      return result.apiKeys;
    } catch (error) {
      console.error("Get API keys error:", error);
      throw error;
    }
  };

  const createApiKey = async (name: string) => {
    try {
      const result = await apiClient.post<{ apiKey: any }>("/auth/api-keys", {
        name,
      });
      return result.apiKey;
    } catch (error) {
      console.error("Create API key error:", error);
      throw error;
    }
  };

  const revokeApiKey = async (id: string) => {
    try {
      const result = await apiClient.delete(`/auth/api-keys/${id}`);
      return result;
    } catch (error) {
      console.error("Revoke API key error:", error);
      throw error;
    }
  };

  const rotateApiKey = async (id: string) => {
    try {
      const result = await apiClient.post<{ apiKey: any }>(
        `/auth/api-keys/${id}/rotate`,
      );
      return result.apiKey;
    } catch (error) {
      console.error("Rotate API key error:", error);
      throw error;
    }
  };

  const getSessions = async () => {
    try {
      const result = await apiClient.get<{ sessions: SessionInfo[] }>("/auth/sessions");
      return result.sessions;
    } catch (error) {
      console.error("Get sessions error:", error);
      throw error;
    }
  };

  const revokeSession = async (id: string) => {
    try {
      await apiClient.delete(`/auth/sessions/${id}`);
    } catch (error) {
      console.error("Revoke session error:", error);
      throw error;
    }
  };

  const revokeAllOtherSessions = async () => {
    try {
      const result = await apiClient.delete<{ revokedCount?: number }>("/auth/sessions");
      return { revokedCount: result?.revokedCount ?? 0 };
    } catch (error) {
      console.error("Revoke all sessions error:", error);
      throw error;
    }
  };

  const setup2FA = async () => {
    try {
      const result = await apiClient.post<{ secret: string; qrCode: string }>(
        "/auth/2fa/setup",
      );
      return result;
    } catch (error) {
      console.error("Setup 2FA error:", error);
      throw error;
    }
  };

  const verify2FA = async (otpToken: string) => {
    try {
      const result = await apiClient.post<{
        message?: string;
        backupCodes?: string[];
        backupCodesRemaining?: number;
      }>("/auth/2fa/verify", { token: otpToken });

      const backupCodes = Array.isArray(result?.backupCodes) ? result.backupCodes : [];
      const backupCodesRemaining =
        typeof result?.backupCodesRemaining === "number"
          ? result.backupCodesRemaining
          : backupCodes.length;

      if (user) {
        const updatedUser = {
          ...user,
          twoFactorEnabled: true,
          twoFactorEnrollmentRequired: false,
          twoFactorBackupCodesRemaining: backupCodesRemaining,
        };
        setUser(updatedUser);
        syncImpersonationSession(updatedUser, {
          impersonating: isImpersonating,
          impersonationExpiresAt: getStoredImpersonationSession()?.expiresAt,
          token,
        });
      }

      return { backupCodes, backupCodesRemaining };
    } catch (error) {
      console.error("Verify 2FA error:", error);
      throw error;
    }
  };

  const disable2FA = async (password: string, totpCode: string) => {
    try {
      await apiClient.post("/auth/2fa/disable", { password, totpCode });

      if (user) {
        const updatedUser = {
          ...user,
          twoFactorEnabled: false,
          twoFactorBackupCodesRemaining: 0,
        };
        setUser(updatedUser);
        syncImpersonationSession(updatedUser, {
          impersonating: isImpersonating,
          impersonationExpiresAt: getStoredImpersonationSession()?.expiresAt,
          token,
        });
      }
    } catch (error) {
      console.error("Disable 2FA error:", error);
      throw error;
    }
  };

  const regenerateBackupCodes = async (password: string, totpCode: string) => {
    try {
      const result = await apiClient.post<{
        backupCodes?: string[];
        backupCodesRemaining?: number;
      }>("/auth/2fa/backup-codes/regenerate", { password, totpCode });

      const backupCodes = Array.isArray(result?.backupCodes) ? result.backupCodes : [];
      const backupCodesRemaining =
        typeof result?.backupCodesRemaining === "number"
          ? result.backupCodesRemaining
          : backupCodes.length;

      if (user) {
        const updatedUser = {
          ...user,
          twoFactorBackupCodesRemaining: backupCodesRemaining,
        };
        setUser(updatedUser);
        syncImpersonationSession(updatedUser, {
          impersonating: isImpersonating,
          impersonationExpiresAt: getStoredImpersonationSession()?.expiresAt,
          token,
        });
      }

      return { backupCodes, backupCodesRemaining };
    } catch (error) {
      console.error("Regenerate backup codes error:", error);
      throw error;
    }
  };

  const switchOrganization = async (orgId: string) => {
    try {
      const data = await apiClient.post<{ user: User }>(
        "/auth/switch-organization",
        { organizationId: orgId },
      );

      const updatedUser = data.user;
      setUser(updatedUser);
      syncImpersonationSession(updatedUser, {
        impersonating: isImpersonating,
        impersonationExpiresAt: getStoredImpersonationSession()?.expiresAt,
        token,
      });
      if (updatedUser.organizationId) {
        try { sessionStorage.setItem("skypanel_org_id", updatedUser.organizationId); } catch { /* ignore */ }
      }
    } catch (error) {
      console.error("Switch organization error:", error);
      throw error;
    }
  }

  const value = {
    user,
    token,
    isAuthenticated: !!user,
    loading,
    isImpersonating,
    login,
    register,
    verifyEmail,
    logout,
    refreshToken,
    updateProfile,
    changePassword,
    updatePreferences,
    verifyPassword,
    getApiKeys,
    createApiKey,
    rotateApiKey,
    revokeApiKey,
    getSessions,
    revokeSession,
    revokeAllOtherSessions,
    setup2FA,
    verify2FA,
    disable2FA,
    regenerateBackupCodes,
    switchOrganization,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export { AuthContext };
