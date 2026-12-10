/**
 * Conservative panel PostgreSQL backup (B10).
 *
 * First version: optional pg_dump to a configured destination path, or an
 * operator-supplied command. Never dumps a remote database unless
 * PANEL_BACKUP_ALLOW_REMOTE is explicitly true. Never runs DROP/TRUNCATE/DELETE.
 *
 * Registered as `system.panel_backup` in the automation catalog (api/server.ts).
 * startPanelBackupScheduler() is kept for compat and is unused when the catalog
 * owns the timer.
 */
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../config/index.js";
import {
  getSecurityParitySettings,
  saveSecurityParitySettings,
  type SecurityParitySettings,
} from "./securityParityService.js";

const DESTRUCTIVE_SQL = /\b(drop|truncate|delete)\s+(table|database|schema|from)\b/i;
const DEFAULT_INTERVAL_MS = 24 * 60 * 60 * 1000;
const DUMP_TIMEOUT_MS = 10 * 60 * 1000;

export interface PanelBackupRunResult {
  skipped?: boolean;
  reason?: string;
  ok: boolean;
  path?: string;
  status: "skipped" | "success" | "error";
  error?: string;
}

function overlayBackupConfig(settings: SecurityParitySettings) {
  return {
    enabled: settings.panel_backup_enabled || config.PANEL_BACKUP_ENABLED,
    destination:
      settings.panel_backup_destination || config.PANEL_BACKUP_DESTINATION || "",
    command: settings.panel_backup_command || config.PANEL_BACKUP_COMMAND || "",
    allowRemote: config.PANEL_BACKUP_ALLOW_REMOTE,
    intervalMs: config.PANEL_BACKUP_INTERVAL_MS,
  };
}

export function isLocalDatabaseUrl(raw: string | undefined | null): boolean {
  if (!raw) return false;
  const value = raw.trim();
  if (!value) return false;
  if (value.includes("/var/run/postgresql") || value.includes("postgres:///")) {
    return true;
  }
  try {
    const parsed = new URL(value);
    const host = (parsed.hostname || "").toLowerCase();
    return (
      host === "" ||
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "0.0.0.0"
    );
  } catch {
    return /localhost|127\.0\.0\.1|::1/.test(value);
  }
}

function stampFilename(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `skypanel-${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}-${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}.dump`;
}

function resolveDumpPath(destination: string): string {
  const resolved = path.resolve(destination);
  if (resolved.endsWith(".dump") || resolved.endsWith(".sql") || path.extname(resolved)) {
    return resolved;
  }
  return path.join(resolved, stampFilename());
}

function spawnCommand(
  command: string,
  args: string[],
  options: { env?: NodeJS.ProcessEnv; shell?: boolean; cwd?: string } = {},
): Promise<{ code: number | null; stderr: string; stdout: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env: { ...process.env, ...options.env },
      shell: options.shell === true,
      cwd: options.cwd,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`Backup command timed out after ${DUMP_TIMEOUT_MS}ms`));
    }, DUMP_TIMEOUT_MS);
    child.stdout?.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

async function persistRun(
  settings: SecurityParitySettings,
  patch: Partial<SecurityParitySettings>,
): Promise<void> {
  try {
    await saveSecurityParitySettings({ ...settings, ...patch });
  } catch (error) {
    console.warn("panelBackup: failed to persist last-run status", error);
  }
}

export async function runPanelBackup(options: { trigger?: "scheduled" | "manual" } = {}): Promise<PanelBackupRunResult> {
  const trigger = options.trigger ?? "scheduled";
  const settings = await getSecurityParitySettings();
  const overlay = overlayBackupConfig(settings);

  const skip = async (reason: string): Promise<PanelBackupRunResult> => {
    console.info(`panelBackup skipped (${trigger}): ${reason}`);
    await persistRun(settings, {
      panel_backup_last_run_at: new Date().toISOString(),
      panel_backup_last_status: "skipped",
      panel_backup_last_error: reason,
    });
    return { ok: false, skipped: true, reason, status: "skipped", error: reason };
  };

  if (!overlay.enabled) {
    return {
      ok: false,
      skipped: true,
      reason: "Panel backup is disabled",
      status: "skipped",
      error: "Panel backup is disabled",
    };
  }

  const databaseUrl = config.DATABASE_URL;
  if (!databaseUrl) {
    return skip("DATABASE_URL is not configured");
  }

  if (!overlay.allowRemote && !isLocalDatabaseUrl(databaseUrl)) {
    return skip(
      "Refusing to dump a remote database (set PANEL_BACKUP_ALLOW_REMOTE=true to override)",
    );
  }

  if (overlay.command && DESTRUCTIVE_SQL.test(overlay.command)) {
    return skip("Custom backup command looks destructive and was refused");
  }

  if (!overlay.command && !overlay.destination) {
    return skip("No destination path or backup command configured");
  }

  try {
    let dumpPath: string | undefined;
    if (overlay.command) {
      const result = await spawnCommand("/bin/sh", ["-c", overlay.command], {
        env: {
          DATABASE_URL: databaseUrl,
          PANEL_BACKUP_DESTINATION: overlay.destination,
        },
      });
      if (result.code !== 0) {
        throw new Error(result.stderr.trim() || `backup command exited ${result.code}`);
      }
      dumpPath = overlay.destination || undefined;
    } else {
      dumpPath = resolveDumpPath(overlay.destination);
      await fs.mkdir(path.dirname(dumpPath), { recursive: true });
      const result = await spawnCommand("pg_dump", [
        "--format=custom",
        "--no-owner",
        "--no-acl",
        `--file=${dumpPath}`,
        databaseUrl,
      ]);
      if (result.code !== 0) {
        throw new Error(result.stderr.trim() || `pg_dump exited ${result.code}`);
      }
      // The dump contains encrypted provider credentials and customer data —
      // restrict it to the service user regardless of umask.
      await fs.chmod(dumpPath, 0o600).catch((err) => {
        console.warn("panelBackup: failed to restrict dump file permissions", err);
      });
    }

    await persistRun(settings, {
      panel_backup_last_run_at: new Date().toISOString(),
      panel_backup_last_status: "success",
      panel_backup_last_error: null,
      panel_backup_last_path: dumpPath ?? null,
    });
    console.info(`panelBackup completed (${trigger})`, { path: dumpPath });
    return { ok: true, status: "success", path: dumpPath };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Panel backup failed";
    console.error(`panelBackup failed (${trigger}):`, message);
    await persistRun(settings, {
      panel_backup_last_run_at: new Date().toISOString(),
      panel_backup_last_status: "error",
      panel_backup_last_error: message,
    });
    return { ok: false, status: "error", error: message };
  }
}

let backupTimer: ReturnType<typeof setInterval> | null = null;
let backupInitialTimer: ReturnType<typeof setTimeout> | null = null;

export function startPanelBackupScheduler(): void {
  if (backupTimer) return;
  const intervalMs = Math.max(60_000, config.PANEL_BACKUP_INTERVAL_MS || DEFAULT_INTERVAL_MS);
  console.log(
    `🗄️  Panel backup scheduler registered (interval ${intervalMs}ms). Runs only when enabled in Admin → Security.`,
  );
  // Stagger the first attempt so boot is not blocked on pg_dump.
  backupInitialTimer = setTimeout(() => {
    void runPanelBackup({ trigger: "scheduled" });
  }, 60_000);
  backupTimer = setInterval(() => {
    void runPanelBackup({ trigger: "scheduled" });
  }, intervalMs);
}

export function stopPanelBackupScheduler(): void {
  if (backupTimer) {
    clearInterval(backupTimer);
    backupTimer = null;
  }
  if (backupInitialTimer) {
    clearTimeout(backupInitialTimer);
    backupInitialTimer = null;
  }
}
