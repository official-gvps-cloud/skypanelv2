/**
 * Root-password policy shared by every surface that lets a customer set a
 * Linode root password at create/rebuild time. Kept identical to the
 * client-side rules in src/lib/passwordStrength.ts so server and wizard
 * never disagree.
 */
export const ROOT_PASSWORD_MIN_LENGTH = 12;

export function validateRootPassword(password: string): string | null {
  if (!password || typeof password !== 'string') {
    return 'Root password is required';
  }
  if (password.length < ROOT_PASSWORD_MIN_LENGTH) {
    return `Root password must be at least ${ROOT_PASSWORD_MIN_LENGTH} characters`;
  }
  if (!/[A-Z]/.test(password)) {
    return 'Root password must contain at least one uppercase letter';
  }
  if (!/[a-z]/.test(password)) {
    return 'Root password must contain at least one lowercase letter';
  }
  if (!/[0-9]/.test(password)) {
    return 'Root password must contain at least one number';
  }
  return null;
}
