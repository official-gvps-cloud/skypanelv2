/**
 * Theme management hook.
 *
 * Provides light/dark theme toggle with localStorage persistence.
 * Dark is the default on every route. An explicit toggle always wins and is
 * the only write to storage.
 *
 * @module src/hooks/useTheme
 */

import { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';

type Theme = 'light' | 'dark';

const USER_THEME_KEY = 'user-theme-preference';

export function getDefaultThemeForPath(_pathname: string): Theme {
  return 'dark';
}

function readStoredTheme(): Theme | null {
  try {
    const saved = localStorage.getItem(USER_THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    /* private mode / blocked storage */
  }
  return null;
}

function applyThemeClass(theme: Theme) {
  document.documentElement.classList.remove('light', 'dark');
  document.documentElement.classList.add(theme);
}

/**
 * Hook to manage the application theme.
 *
 * @returns Object with theme state and controls:
 *   - theme: Current theme value ('light' | 'dark')
 *   - setTheme: Directly set the theme (persists)
 *   - toggleTheme: Switch between light and dark (persists)
 *   - isDark: Boolean indicating if dark mode is active
 */
export function useTheme() {
  // Must run inside <BrowserRouter>. Path is read from window on first paint
  // so the initializer matches theme-init.js; we do not flip on SPA navigations.
  useLocation();
  const [theme, setThemeState] = useState<Theme>(() => {
    return readStoredTheme() ?? getDefaultThemeForPath(
      typeof window !== 'undefined' ? window.location.pathname : '/',
    );
  });

  useEffect(() => {
    applyThemeClass(theme);
  }, [theme]);

  const setTheme = (next: Theme) => {
    setThemeState(next);
    try {
      localStorage.setItem(USER_THEME_KEY, next);
    } catch {
      /* ignore quota / private mode */
    }
  };

  const toggleTheme = () => {
    setTheme(theme === 'light' ? 'dark' : 'light');
  };

  return {
    theme,
    setTheme,
    toggleTheme,
    isDark: theme === 'dark',
  };
}
