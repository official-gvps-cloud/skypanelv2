/**
 * validatePersistentAppBody — mirrors the Enhance 12.26.x OpenAPI schemas
 * (PersistentApp / UpdatePersistentApp / PersistentAppProxyDetails /
 * PersistentAppKind); see repo-docs/enhance-oas3-api.yaml.
 */
import { describe, expect, it } from 'vitest';

import {
  PERSISTENT_APP_KINDS,
  PersistentAppValidationError,
  validatePersistentAppBody,
} from '../../api/lib/persistentApps';

const validCreate = {
  appKind: 'nodejs',
  command: 'node server.js',
  startMode: 'automatic',
  nodeVersion: 'stable',
  workingDirectory: '/app',
  proxyDetails: { path: '/api', port: 3000, allowWebSocketUpgrade: true },
};

describe('validatePersistentAppBody (create)', () => {
  it('passes through a fully populated nodejs body', () => {
    expect(validatePersistentAppBody(validCreate)).toEqual(validCreate);
  });

  it.each(PERSISTENT_APP_KINDS.filter((kind) => kind !== 'openclaw'))(
    'accepts every launchable appKind (%s) with a minimal body',
    (kind) => {
      const body = validatePersistentAppBody({
        appKind: kind,
        command: 'run',
        startMode: 'manual',
      });
      expect(body).toEqual({ appKind: kind, command: 'run', startMode: 'manual' });
    },
  );

  it('requires command and startMode', () => {
    expect(() => validatePersistentAppBody({ startMode: 'automatic' })).toThrow(PersistentAppValidationError);
    expect(() => validatePersistentAppBody({ command: 'node server.js' })).toThrow(/startMode/);
  });

  it('rejects an unknown appKind', () => {
    expect(() =>
      validatePersistentAppBody({ ...validCreate, appKind: 'ruby' }),
    ).toThrow(/appKind must be one of/);
  });

  it('rejects a bad startMode', () => {
    expect(() => validatePersistentAppBody({ ...validCreate, startMode: 'always' })).toThrow(/startMode/);
  });

  it('validates proxyDetails (path, port range, websocket flag)', () => {
    expect(() => validatePersistentAppBody({ ...validCreate, proxyDetails: { port: 3000 } })).toThrow(/path/);
    expect(() => validatePersistentAppBody({ ...validCreate, proxyDetails: { path: '/' } })).toThrow(/port/);
    expect(() =>
      validatePersistentAppBody({ ...validCreate, proxyDetails: { path: '/', port: 0 } }),
    ).toThrow(/port/);
    expect(() =>
      validatePersistentAppBody({ ...validCreate, proxyDetails: { path: '/', port: 70000 } }),
    ).toThrow(/port/);
    expect(() =>
      validatePersistentAppBody({
        ...validCreate,
        proxyDetails: { path: '/', port: 3000, allowWebSocketUpgrade: 'yes' },
      }),
    ).toThrow(/allowWebSocketUpgrade/);
  });

  it('coerces a numeric-string port and drops unknown fields', () => {
    const body = validatePersistentAppBody({
      ...validCreate,
      proxyDetails: { path: '/', port: '8080' },
      sneaky: 'drop me',
    });
    expect(body.proxyDetails).toEqual({ path: '/', port: 8080 });
    expect(body).not.toHaveProperty('sneaky');
  });

  it('rejects non-object bodies and blank strings', () => {
    expect(() => validatePersistentAppBody(null)).toThrow(PersistentAppValidationError);
    expect(() => validatePersistentAppBody('node server.js')).toThrow(/JSON object/);
    expect(() => validatePersistentAppBody({ ...validCreate, command: '   ' })).toThrow(/command/);
  });
});

describe('validatePersistentAppBody (patch)', () => {
  it('accepts a partial update and omits untouched fields', () => {
    expect(validatePersistentAppBody({ startMode: 'manual' }, { partial: true })).toEqual({
      startMode: 'manual',
    });
  });

  it('rejects an empty patch', () => {
    expect(() => validatePersistentAppBody({}, { partial: true })).toThrow(/at least one field/);
  });

  it('rejects appKind changes (runtime is immutable after creation)', () => {
    expect(() =>
      validatePersistentAppBody({ appKind: 'php' }, { partial: true }),
    ).toThrow(/cannot be changed/);
  });

  it('still validates supplied fields', () => {
    expect(() => validatePersistentAppBody({ proxyDetails: { path: '/', port: 'abc' } }, { partial: true })).toThrow(
      /port/,
    );
    expect(() => validatePersistentAppBody({ command: '' }, { partial: true })).toThrow(/command/);
  });
});
