/**
 * Global Vitest setup.
 *
 * Runs before every test file. Sets the env flags that `api/app.ts` and the
 * service layer consult at import time so that importing application modules
 * does NOT start: the billing cron, PG LISTEN/NOTIFY listeners, or ticket
 * notification listeners.
 *
 * Tests must never reach a real database, PayRam, or FraudLabsPro — those are
 * mocked per-test. This file only makes the app safe to import.
 */
process.env.NODE_ENV = "test";
process.env.STARTUP_SIDE_EFFECTS_ENABLED = "false";

// Minimal stubs so config validation / service modules can import without a
// real .env. Individual tests override as needed.
process.env.JWT_SECRET ??= "test-jwt-secret-at-least-32-characters-long";
process.env.DATABASE_URL ??= "postgresql://test:test@127.0.0.1:5432/test";
process.env.SSH_CRED_SECRET ??= "test-ssh-cred-secret-at-least-32-chars";
process.env.ENCRYPTION_KEY ??= "test-encryption-key-32-characters";
process.env.CLIENT_URL ??= "http://localhost:5173";
