/**
 * Validation + sanitization for Enhance persistent apps ("worker processes").
 * Mirrors the Enhance 12.26.x OpenAPI schemas (PersistentApp /
 * UpdatePersistentApp / PersistentAppProxyDetails / PersistentAppKind) — see
 * repo-docs/enhance-oas3-api.yaml. The runtime picker maps to `appKind`:
 * the customer dialog offers nodejs / generic ("Custom") / laravel / php;
 * the full upstream enum is accepted so Enhance can extend it without a
 * SkyPanel change.
 */

export const PERSISTENT_APP_KINDS = [
  'generic',
  'openclaw',
  'nodejs',
  'django',
  'tomcat',
  'laravel',
  'php',
] as const;

export type PersistentAppKind = (typeof PERSISTENT_APP_KINDS)[number];

const PERSISTENT_APP_START_MODES = ['automatic', 'manual'] as const;

export class PersistentAppValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PersistentAppValidationError';
  }
}

function readNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function validateProxyDetails(value: any): { path: string; port: number; allowWebSocketUpgrade?: boolean } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new PersistentAppValidationError('proxyDetails must be an object with path and port');
  }
  const path = readNonEmptyString(value.path);
  if (!path) {
    throw new PersistentAppValidationError('proxyDetails.path is required and cannot be empty');
  }
  const port = typeof value.port === 'string' ? Number(value.port) : value.port;
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new PersistentAppValidationError('proxyDetails.port must be an integer between 1 and 65535');
  }
  const proxy: { path: string; port: number; allowWebSocketUpgrade?: boolean } = { path, port };
  if (value.allowWebSocketUpgrade !== undefined) {
    if (typeof value.allowWebSocketUpgrade !== 'boolean') {
      throw new PersistentAppValidationError('proxyDetails.allowWebSocketUpgrade must be a boolean');
    }
    proxy.allowWebSocketUpgrade = value.allowWebSocketUpgrade;
  }
  return proxy;
}

export interface PersistentAppBodyOptions {
  /** true for PATCH (UpdatePersistentApp: all fields optional, appKind immutable). */
  partial?: boolean;
}

/**
 * Validate and sanitize a persistent-app create/patch body. Unknown fields are
 * dropped; a PersistentAppValidationError is thrown with a customer-facing
 * message that routes map to HTTP 400.
 */
export function validatePersistentAppBody(body: any, options: PersistentAppBodyOptions = {}): Record<string, any> {
  const { partial = false } = options;
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new PersistentAppValidationError('Request body must be a JSON object');
  }

  const sanitized: Record<string, any> = {};

  if (body.command !== undefined) {
    const command = readNonEmptyString(body.command);
    if (!command) throw new PersistentAppValidationError('command cannot be empty');
    sanitized.command = command;
  } else if (!partial) {
    throw new PersistentAppValidationError('command is required');
  }

  if (body.startMode !== undefined) {
    if (!(PERSISTENT_APP_START_MODES as readonly string[]).includes(body.startMode)) {
      throw new PersistentAppValidationError('startMode must be "automatic" or "manual"');
    }
    sanitized.startMode = body.startMode;
  } else if (!partial) {
    throw new PersistentAppValidationError('startMode is required');
  }

  if (body.appKind !== undefined) {
    if (partial) {
      throw new PersistentAppValidationError('appKind (runtime) cannot be changed after creation');
    }
    if (!(PERSISTENT_APP_KINDS as readonly string[]).includes(body.appKind)) {
      throw new PersistentAppValidationError(`appKind must be one of: ${PERSISTENT_APP_KINDS.join(', ')}`);
    }
    sanitized.appKind = body.appKind;
  }

  if (body.nodeVersion !== undefined) {
    const nodeVersion = readNonEmptyString(body.nodeVersion);
    if (!nodeVersion) throw new PersistentAppValidationError('nodeVersion cannot be empty');
    sanitized.nodeVersion = nodeVersion;
  }

  if (body.workingDirectory !== undefined) {
    const workingDirectory = readNonEmptyString(body.workingDirectory);
    if (!workingDirectory) throw new PersistentAppValidationError('workingDirectory cannot be empty');
    sanitized.workingDirectory = workingDirectory;
  }

  if (body.proxyDetails !== undefined) {
    sanitized.proxyDetails = validateProxyDetails(body.proxyDetails);
  }

  if (partial && Object.keys(sanitized).length === 0) {
    throw new PersistentAppValidationError('Provide at least one field to update');
  }

  return sanitized;
}
