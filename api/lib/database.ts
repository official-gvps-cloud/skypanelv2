import { Pool, PoolClient, type ClientConfig } from 'pg';
import dotenv from 'dotenv';

// Load environment variables ONLY if not in Docker (Docker passes env vars directly)
// In Docker, environment variables come from docker-compose.yml, not .env files
if (!process.env.IN_DOCKER) {
  dotenv.config();
}

// Get PostgreSQL configuration from environment variables
const databaseUrl = process.env.DATABASE_URL;

function shouldUseSsl(connectionString: string): boolean {
  try {
    const parsed = new URL(connectionString);
    const hostname = parsed.hostname.toLowerCase();
    const isLocalHost = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(
      hostname,
    );
    // Docker Compose / Uncloud service DNS names have no dots (e.g. db, redis).
    // Treat them like local unless sslmode is set explicitly.
    const isDockerServiceHost = hostname.length > 0 && !hostname.includes(".");
    const sslMode = parsed.searchParams.get("sslmode")?.toLowerCase();

    if (sslMode === "disable") {
      return false;
    }

    if (sslMode) {
      return true;
    }

    return !(isLocalHost || isDockerServiceHost);
  } catch {
    return process.env.NODE_ENV === "production";
  }
}

function getDatabaseSslConfig(connectionString: string): false | { rejectUnauthorized: boolean } {
  if (!shouldUseSsl(connectionString)) {
    return false;
  }

  return {
    rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== "false",
  };
}

/**
 * Connection options for long-lived `pg.Client` usage (e.g. LISTEN/NOTIFY).
 * Matches the shared pool’s SSL behavior and enables TCP keepalive to reduce
 * idle disconnects through NATs and firewalls.
 *
 * **Operations:** Correlated PostgreSQL LISTEN + Redis reconnect storms usually
 * mean Postgres or Redis restarted (Docker Compose, OOM), a network blip, VPN,
 * or host sleep/wake — not necessarily application logic.
 */
export function getLongLivedPgClientConfig(connectionString: string): ClientConfig {
  return {
    connectionString,
    ssl: getDatabaseSslConfig(connectionString),
    keepAlive: true,
    keepAliveInitialDelayMillis: 15_000,
  };
}

if (!databaseUrl) {
  console.error('Missing PostgreSQL configuration:');
  console.error('DATABASE_URL:', databaseUrl ? 'Set' : 'Missing');
  throw new Error('Missing required DATABASE_URL environment variable');
}

// Create PostgreSQL connection pool
export const pool = new Pool({
  connectionString: databaseUrl,
  ssl: getDatabaseSslConfig(databaseUrl),
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: Number(process.env.DB_CONNECTION_TIMEOUT_MS) || 10000,
});

// Idle clients can emit 'error' when the underlying socket dies (network blip,
// Postgres restart, host sleep/wake). Without this handler the error becomes
// an uncaught exception and can crash the process. Log and let the pool
// reclaim the client.
pool.on('error', (err: Error) => {
  console.error('Unexpected error on idle pg pool client:', err.message);
});

// Heuristic for errors that indicate the underlying connection is dead and the
// client must be discarded (release(true)) rather than returned to the pool.
// Returning a dead client makes every subsequent caller re-fail on the same
// broken socket — the failure loop observed on /api/notifications/*.
//
// Matches both well-known PG SQLSTATE codes (admin_shutdown 57P01,
// cannot_connect_now 57P03, connection_failure 08001, connection_failure
// 08006) and Node socket error codes (ECONNRESET, EPIPE, ETIMEDOUT,
// ENOTFOUND) via the `code` field when the driver exposes it. Falls back to
// message matching for errors that don't set a stable `code`.
const PG_CONNECTION_SQLSTATE = new Set([
  '57P01', // admin_shutdown
  '57P03', // cannot_connect_now
  '08001', // connection_exception (sqlclient_unable_to_establish_sqlconnection)
  '08006', // connection_failure
]);

const SOCKET_ERROR_CODES = new Set([
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
  'ENOTFOUND',
]);

function isConnectionError(error: unknown): boolean {
  if (error && typeof error === 'object') {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') {
      if (PG_CONNECTION_SQLSTATE.has(code)) return true;
      if (SOCKET_ERROR_CODES.has(code)) return true;
    }
  }
  const message =
    (error instanceof Error && error.message) ||
    (typeof error === 'object' && error !== null && 'message' in error && String((error as { message?: unknown }).message)) ||
    String(error);
  const lower = message.toLowerCase();
  return (
    lower.includes('connection terminated') ||
    lower.includes('terminating connection') ||
    lower.includes('connection timeout') ||
    lower.includes('connection refused') ||
    lower.includes('connection ended') ||
    lower.includes('broken pipe') ||
    lower.includes('epipe') ||
    lower.includes('econnreset') ||
    lower.includes('econnrefused') ||
    lower.includes('etimedout')
  );
}

// Database connection helper
export const getDbClient = async (): Promise<PoolClient> => {
  return await pool.connect();
};

// Query helper function
export const query = async (text: string, params?: any[]): Promise<any> => {
  const client = await pool.connect();
  let released = false;
  try {
    const result = await client.query(text, params);
    return result;
  } catch (error) {
    // Discard the client if the failure looks connection-related, otherwise
    // return it to the pool as normal. A dead client returned to the pool
    // re-fails the next caller — the death-spiral observed on idle pages.
    if (isConnectionError(error)) {
      released = true;
      client.release(true);
    }
    throw error;
  } finally {
    if (!released) {
      client.release();
    }
  }
};

// Transaction helper
export const transaction = async (callback: (client: PoolClient) => Promise<any>): Promise<any> => {
  const client = await pool.connect();
  let released = false;
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      // ROLLBACK itself can fail if the connection is dead; log and fall
      // through to discard the client below.
      console.error('ROLLBACK failed:', rollbackError);
    }
    if (isConnectionError(error)) {
      released = true;
      client.release(true);
    }
    throw error;
  } finally {
    if (!released) {
      client.release();
    }
  }
};

// Database types for PostgreSQL
export interface User {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  role: 'admin' | 'user';
  phone?: string;
  timezone?: string;
  preferences?: any;
  created_at: string;
  updated_at: string;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  owner_id: string;
  settings: any;
  website?: string;
  address?: string;
  tax_id?: string;
  created_at: string;
  updated_at: string;
}

export interface Container {
  id: string;
  name: string;
  image: string;
  organization_id: string;
  config: any;
  status: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface VpsInstance {
  id: string;
  organization_id: string;
  plan_id: string;
  provider_instance_id: string;
  label: string;
  status: string;
  ip_address: string | null;
  configuration: any;
  created_at: string;
  updated_at: string;
}

export interface SupportTicket {
  id: string;
  organization_id: string;
  created_by: string;
  subject: string;
  message: string;
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  priority: 'low' | 'medium' | 'high' | 'urgent';
  category: string;
  created_at: string;
  updated_at: string;
}

export interface Wallet {
  id: string;
  organization_id: string;
  balance: number;
  currency: string;
  created_at: string;
  updated_at: string;
}

export interface UserApiKey {
  id: string;
  user_id: string;
  key_name: string;
  key_hash: string;
  key_prefix: string;
  permissions?: any;
  last_used_at?: string;
  expires_at?: string;
  active: boolean;
  created_at: string;
  updated_at: string;
}

