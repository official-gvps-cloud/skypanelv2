/**
 * Password rules shared by the VPS and App Platform create wizards. The
 * server enforces the same policy via api/lib/rootPasswordPolicy.ts — keep
 * them in sync.
 */

export function validatePassword(password: string): string {
  if (!password) {
    return 'Password is required';
  }
  if (password.length < 12) {
    return 'Password must be at least 12 characters';
  }
  if (!/[A-Z]/.test(password)) {
    return 'Password must contain at least one uppercase letter';
  }
  if (!/[a-z]/.test(password)) {
    return 'Password must contain at least one lowercase letter';
  }
  if (!/[0-9]/.test(password)) {
    return 'Password must contain at least one number';
  }
  return '';
}

export interface PasswordStrength {
  strength: number;
  label: 'None' | 'Weak' | 'Medium' | 'Strong';
  color: string;
}

export function getPasswordStrength(password: string): PasswordStrength {
  if (!password) return { strength: 0, label: 'None', color: 'bg-gray-300' };

  let score = 0;
  if (password.length >= 12) score++;
  if (password.length >= 16) score++;
  if (/[A-Z]/.test(password)) score++;
  if (/[a-z]/.test(password)) score++;
  if (/[0-9]/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password)) score++;

  if (score <= 2) return { strength: 33, label: 'Weak', color: 'bg-red-500' };
  if (score <= 4) return { strength: 66, label: 'Medium', color: 'bg-yellow-500' };
  return { strength: 100, label: 'Strong', color: 'bg-green-500' };
}
