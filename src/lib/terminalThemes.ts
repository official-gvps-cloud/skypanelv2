import type { Terminal } from '@xterm/xterm';

export type TerminalThemeId = 'light' | 'matrix';

// Matrix is the terminal dark mode — it is the default for every built-in
// terminal surface (SSH console + App Platform exec console).
export const DEFAULT_TERMINAL_THEME: TerminalThemeId = 'matrix';

export const TERMINAL_THEMES: Record<TerminalThemeId, Terminal['options']['theme']> = {
  light: {
    background: '#ffffff',
    foreground: '#1f2937',
    cursor: '#3b82f6',
    black: '#000000',
    red: '#dc2626',
    green: '#059669',
    yellow: '#d97706',
    blue: '#2563eb',
    magenta: '#7c3aed',
    cyan: '#0891b2',
    white: '#f9fafb',
    brightBlack: '#6b7280',
    brightRed: '#ef4444',
    brightGreen: '#10b981',
    brightYellow: '#f59e0b',
    brightBlue: '#3b82f6',
    brightMagenta: '#8b5cf6',
    brightCyan: '#06b6d4',
    brightWhite: '#ffffff',
  },
  matrix: {
    background: '#000000',
    foreground: '#00ff00',
    cursor: '#00ff00',
    black: '#000000',
    red: '#00ff00',
    green: '#00ff00',
    yellow: '#00ff00',
    blue: '#00ff00',
    magenta: '#00ff00',
    cyan: '#00ff00',
    white: '#00ff00',
    brightBlack: '#006600',
    brightRed: '#00ff00',
    brightGreen: '#00ff00',
    brightYellow: '#00ff00',
    brightBlue: '#00ff00',
    brightMagenta: '#00ff00',
    brightCyan: '#00ff00',
    brightWhite: '#00ff00',
  },
};
