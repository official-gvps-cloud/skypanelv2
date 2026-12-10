export type PlatformEnvGenerator = 'password' | 'hex' | 'base64';

/** Filled at deploy from the app's primary hostname — never typed, never persisted. */
export type PlatformEnvDerivation = 'app_url' | 'app_host';

export interface PlatformEnvSchemaField {
  name?: string;
  label?: string;
  required?: boolean;
  secret?: boolean;
  default?: string;
  /**
   * Server-generated value (e.g. a DB password) the customer never types.
   * Filled in by `applyGeneratedEnvDefaults` before the field is presented in
   * the UI or persisted, so it behaves like `required` for validation.
   */
  generate?: PlatformEnvGenerator;
  /**
   * Deploy-time value from the app's primary hostname (`https://host` or `host`).
   * Skipped by install-form defaults and `applyGeneratedEnvDefaults` so it is
   * recomputed each deploy and follows a promoted custom domain.
   */
  derive?: PlatformEnvDerivation;
}

export function validateEnvSchema(schema: unknown, env: Record<string, string>): void {
  if (schema == null) return;
  if (!Array.isArray(schema)) {
    throw new Error('env_schema must be an array of fields');
  }
  for (const field of schema as PlatformEnvSchemaField[]) {
    const name = field?.name;
    if (!name) {
      throw new Error('env_schema fields require a name');
    }
    if (field.required && !field.generate && !field.derive && !field.default && (env[name] == null || String(env[name]).trim() === '')) {
      throw new Error(`Missing required env ${name}`);
    }
  }
}

/**
 * Fill empty schema fields: `default` first, then `generate`.
 * Mutates a copy — callers persist the result, never the generator kind.
 */
export function applyGeneratedEnvDefaults(
  schema: unknown,
  env: Record<string, string>,
  generateSecret: (kind: PlatformEnvGenerator) => string,
): Record<string, string> {
  const out = { ...env };
  if (!Array.isArray(schema)) return out;
  for (const field of schema as PlatformEnvSchemaField[]) {
    const name = field?.name;
    if (!name || field.derive) continue;
    if (out[name] != null && String(out[name]).trim() !== '') continue;
    if (field.default != null && String(field.default) !== '') {
      out[name] = String(field.default);
      continue;
    }
    if (field.generate) {
      out[name] = generateSecret(field.generate);
    }
  }
  return out;
}

/** Visible (non-generated) schema defaults for install forms. */
export function visibleEnvDefaults(schema: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!Array.isArray(schema)) return out;
  for (const field of schema as PlatformEnvSchemaField[]) {
    const name = field?.name;
    if (!name || field.generate || field.derive || field.default == null || String(field.default) === '') continue;
    out[name] = String(field.default);
  }
  return out;
}
