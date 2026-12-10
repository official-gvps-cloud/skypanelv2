const ADMIN_CREDENTIALS_ERROR =
  'DEFAULT_ADMIN_EMAIL and DEFAULT_ADMIN_PASSWORD must be set explicitly; refusing fallback admin credentials.';

export function requireAdminCredentials(env = process.env) {
  const email =
    typeof env.DEFAULT_ADMIN_EMAIL === 'string'
      ? env.DEFAULT_ADMIN_EMAIL.trim()
      : '';
  const password = env.DEFAULT_ADMIN_PASSWORD;

  if (!email || typeof password !== 'string' || !password.trim()) {
    throw new Error(ADMIN_CREDENTIALS_ERROR);
  }

  return { email, password };
}
