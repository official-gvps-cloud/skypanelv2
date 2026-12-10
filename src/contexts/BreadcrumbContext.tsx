import React, { createContext, useContext, useState, useCallback, ReactNode } from 'react';
import { DynamicBreadcrumbOverride } from '@/lib/breadcrumbs';

interface BreadcrumbContextType {
  dynamicOverrides: DynamicBreadcrumbOverride[];
  setDynamicOverride: (path: string, label: string) => void;
  removeDynamicOverride: (path: string) => void;
  clearDynamicOverrides: () => void;
  /** Optional banner rendered inside the AppLayout workspace header (e.g. cancel-at-period-end). Single slot — one detail page is mounted at a time. */
  workspaceBanner: ReactNode;
  setWorkspaceBanner: (node: ReactNode) => void;
}

const BreadcrumbContext = createContext<BreadcrumbContextType | undefined>(undefined);

// eslint-disable-next-line react-refresh/only-export-components
export const useBreadcrumb = () => {
  const context = useContext(BreadcrumbContext);
  if (!context) {
    throw new Error('useBreadcrumb must be used within a BreadcrumbProvider');
  }
  return context;
};

interface BreadcrumbProviderProps {
  children: ReactNode;
}

export const BreadcrumbProvider: React.FC<BreadcrumbProviderProps> = ({ children }) => {
  const [dynamicOverrides, setDynamicOverrides] = useState<DynamicBreadcrumbOverride[]>([]);
  const [workspaceBanner, setWorkspaceBanner] = useState<ReactNode>(null);

  const setDynamicOverride = useCallback((path: string, label: string) => {
    setDynamicOverrides(prev => {
      const filtered = prev.filter(override => override.path !== path);
      return [...filtered, { path, label }];
    });
  }, []);

  const removeDynamicOverride = useCallback((path: string) => {
    setDynamicOverrides(prev => prev.filter(override => override.path !== path));
  }, []);

  const clearDynamicOverrides = useCallback(() => {
    setDynamicOverrides([]);
  }, []);

  return (
    <BreadcrumbContext.Provider
      value={{
        dynamicOverrides,
        setDynamicOverride,
        removeDynamicOverride,
        clearDynamicOverrides,
        workspaceBanner,
        setWorkspaceBanner,
      }}
    >
      {children}
    </BreadcrumbContext.Provider>
  );
};