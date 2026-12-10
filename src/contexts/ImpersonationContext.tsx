/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { toast } from "@/lib/toast";
import {
  clearImpersonationSessionStorage,
  getStoredImpersonationSession,
  persistImpersonationSession,
} from '@/lib/impersonationSession';
import { apiClient } from '@/lib/api';

interface ImpersonatedUser {
  id: string;
  name: string;
  email: string;
  role: string;
  organizationId?: string;
}

interface OriginalAdmin {
  id: string;
  email: string;
  name: string;
}

interface ImpersonationState {
  isImpersonating: boolean;
  impersonatedUser: ImpersonatedUser | null;
  originalAdmin: OriginalAdmin | null;
  expiresAt: string | null;
}

export interface StartImpersonationOptions {
  password: string;
  totpCode?: string;
  confirmAdminImpersonation?: boolean;
}

interface ImpersonationContextType extends ImpersonationState {
  startImpersonation: (
    targetUserId: string,
    options: StartImpersonationOptions
  ) => Promise<void>;
  exitImpersonation: () => Promise<void>;
  clearImpersonation: () => void;
  isExiting: boolean;
  isStarting: boolean;
  startingProgress: number;
  startingMessage: string;
  startingTargetUser: ImpersonatedUser | null;
}

const ImpersonationContext = createContext<ImpersonationContextType | undefined>(undefined);

export const useImpersonation = () => {
  const context = useContext(ImpersonationContext);
  if (context === undefined) {
    throw new Error('useImpersonation must be used within an ImpersonationProvider');
  }
  return context;
};

export const ImpersonationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<ImpersonationState>({
    isImpersonating: false,
    impersonatedUser: null,
    originalAdmin: null,
    expiresAt: null,
  });
  
  const [isExiting, setIsExiting] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [startingProgress, setStartingProgress] = useState(0);
  const [startingMessage, setStartingMessage] = useState('');
  const [startingTargetUser, setStartingTargetUser] = useState<ImpersonatedUser | null>(null);

  // Initialize impersonation metadata from sessionStorage on mount
  useEffect(() => {
    const storedSession = getStoredImpersonationSession();

    if (storedSession) {
      setState({
        isImpersonating: true,
        impersonatedUser: {
          id: storedSession.user.id,
          name: storedSession.user.name || (storedSession.user.firstName ? `${storedSession.user.firstName} ${storedSession.user.lastName || ''}`.trim() : storedSession.user.email),
          email: storedSession.user.email,
          role: storedSession.user.role,
          organizationId: storedSession.user.organizationId
        },
        originalAdmin: {
          id: storedSession.originalAdmin.id,
          email: storedSession.originalAdmin.email,
          name: storedSession.originalAdmin.name || storedSession.originalAdmin.email,
        },
        expiresAt: storedSession.expiresAt,
      });
    }
  }, []);

  const clearImpersonation = useCallback(() => {
    clearImpersonationSessionStorage();
    setState({
      isImpersonating: false,
      impersonatedUser: null,
      originalAdmin: null,
      expiresAt: null,
    });
    setIsExiting(false);
    setIsStarting(false);
    setStartingProgress(0);
    setStartingMessage('');
    setStartingTargetUser(null);
  }, []);

  const startImpersonation = useCallback(async (
    targetUserId: string,
    options: StartImpersonationOptions
  ) => {
    const {
      password,
      totpCode,
      confirmAdminImpersonation = false,
    } = options;

    if (!password?.trim()) {
      const err = new Error('Password is required to start impersonation');
      toast.errorDescribed('Failed to start impersonation', err.message);
      throw err;
    }

    setIsStarting(true);
    setStartingProgress(0);
    setStartingMessage('Validating permissions...');

    try {
      setStartingProgress(10);
      setStartingMessage('Fetching user details...');

      try {
        const userData = await apiClient.get<{ user: { id: string; name: string; email: string; role: string } }>(`/admin/users/${targetUserId}`);
        setStartingTargetUser({
          id: userData.user.id,
          name: userData.user.name,
          email: userData.user.email,
          role: userData.user.role
        });
      } catch (userFetchError) {
        console.warn('Could not fetch user details for loading overlay:', userFetchError);
      }

      setStartingProgress(25);
      setStartingMessage('Verifying identity...');

      let data;
      try {
        data = await apiClient.post<{
          requiresConfirmation?: boolean;
          targetUser?: any;
          error?: string;
          user?: any;
          originalAdmin?: any;
          expiresAt?: string;
        }>(`/admin/users/${targetUserId}/impersonate`, {
          password: password.trim(),
          ...(totpCode?.trim() ? { totpCode: totpCode.trim() } : {}),
          confirmAdminImpersonation,
        });
      } catch (err: any) {
        if (err?.requiresConfirmation) {
          throw err;
        }
        throw new Error(err?.message || 'Failed to start impersonation');
      }

      setStartingProgress(50);
      setStartingMessage('Processing response...');

      setStartingProgress(75);
      setStartingMessage('Updating session...');

      // Metadata only — JWT lives in the HttpOnly cookie set by the API.
      persistImpersonationSession({
        user: data.user,
        originalAdmin: data.originalAdmin,
        expiresAt: data.expiresAt,
      });

      setState({
        isImpersonating: true,
        impersonatedUser: data.user,
        originalAdmin: data.originalAdmin,
        expiresAt: data.expiresAt,
      });

      setStartingProgress(100);
      setStartingMessage('Redirecting...');

      toast.successDescribed("Impersonation active", `Now acting as ${data.user.name}`);

      setTimeout(() => {
        window.location.href = '/dashboard';
      }, 500);
    } catch (error: any) {
      console.error('Impersonation start error:', error);

      if (error.requiresConfirmation) {
        if (error.targetUser) {
          setStartingTargetUser({
            id: error.targetUser.id,
            name: error.targetUser.name,
            email: error.targetUser.email,
            role: error.targetUser.role
          });
        }
        throw error;
      }

      toast.errorDescribed('Failed to start impersonation', error.message || "Unknown error");
      throw error;
    } finally {
      setIsStarting(false);
      setStartingProgress(0);
      setStartingMessage('');
      setStartingTargetUser(null);
    }
  }, []);

  const exitImpersonation = useCallback(async () => {
    if (!state.isImpersonating) {
      return;
    }

    setIsExiting(true);

    try {
      // Cookie + CSRF via apiClient — no Bearer JWT in JS.
      await apiClient.post('/admin/impersonation/exit');

      clearImpersonationSessionStorage();

      setState({
        isImpersonating: false,
        impersonatedUser: null,
        originalAdmin: null,
        expiresAt: null,
      });

      toast.short('Returned to admin session');

      window.location.href = '/admin/customers/users';
    } catch (error: any) {
      console.error('Impersonation exit error:', error);
      toast.critical(error.message || "Failed to exit impersonation");

      clearImpersonation();
      window.location.href = '/login';
    } finally {
      setIsExiting(false);
    }
  }, [state.isImpersonating, clearImpersonation]);

  const value = {
    ...state,
    startImpersonation,
    exitImpersonation,
    clearImpersonation,
    isExiting,
    isStarting,
    startingProgress,
    startingMessage,
    startingTargetUser,
  };

  return (
    <ImpersonationContext.Provider value={value}>
      {children}
    </ImpersonationContext.Provider>
  );
};
