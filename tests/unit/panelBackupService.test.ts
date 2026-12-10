import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockSpawn = vi.fn();
const mockGetSettings = vi.fn();
const mockSaveSettings = vi.fn();

vi.mock("node:child_process", () => ({
  spawn: (...args: unknown[]) => mockSpawn(...args),
}));

vi.mock("../../api/services/securityParityService.js", async () => {
  const actual = await vi.importActual<
    typeof import("../../api/services/securityParityService.js")
  >("../../api/services/securityParityService.js");
  return {
    ...actual,
    getSecurityParitySettings: (...args: unknown[]) => mockGetSettings(...args),
    saveSecurityParitySettings: (...args: unknown[]) => mockSaveSettings(...args),
  };
});

import {
  isLocalDatabaseUrl,
  runPanelBackup,
} from "../../api/services/panelBackupService.js";

function fakeChild(code = 0, stderr = "") {
  const child = new EventEmitter() as EventEmitter & {
    stdout: EventEmitter;
    stderr: EventEmitter;
    kill: ReturnType<typeof vi.fn>;
  };
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = vi.fn();
  setTimeout(() => {
    if (stderr) child.stderr.emit("data", stderr);
    child.emit("close", code);
  }, 0);
  return child;
}

const baseSettings = {
  require_2fa_clients: false,
  require_2fa_admins: false,
  admin_ip_allowlist: [] as string[],
  panel_backup_enabled: false,
  panel_backup_destination: "/tmp/skypanel-backups",
  panel_backup_command: "",
  panel_backup_last_run_at: null,
  panel_backup_last_status: null,
  panel_backup_last_error: null,
  panel_backup_last_path: null,
};

describe("panelBackupService", () => {
  beforeEach(() => {
    mockSpawn.mockReset();
    mockGetSettings.mockReset();
    mockSaveSettings.mockReset().mockResolvedValue(undefined);
    process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:5432/test";
    process.env.PANEL_BACKUP_ALLOW_REMOTE = "false";
    mockGetSettings.mockResolvedValue({ ...baseSettings });
  });

  afterEach(() => {
    process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:5432/test";
    process.env.PANEL_BACKUP_ALLOW_REMOTE = "false";
  });

  it("treats loopback DATABASE_URL hosts as local", () => {
    expect(isLocalDatabaseUrl("postgresql://x:y@127.0.0.1:5432/db")).toBe(true);
    expect(isLocalDatabaseUrl("postgresql://x:y@localhost:5432/db")).toBe(true);
    expect(isLocalDatabaseUrl("postgresql://x:y@db.example.com:5432/db")).toBe(false);
  });

  it("skips when backup is disabled without writing last-run status", async () => {
    const result = await runPanelBackup({ trigger: "manual" });
    expect(result.skipped).toBe(true);
    expect(result.reason).toMatch(/disabled/i);
    expect(mockSpawn).not.toHaveBeenCalled();
    expect(mockSaveSettings).not.toHaveBeenCalled();
  });

  it("refuses to dump a remote database", async () => {
    process.env.DATABASE_URL = "postgresql://user:pass@db.internal.example:5432/skypanel";
    mockGetSettings.mockResolvedValue({ ...baseSettings, panel_backup_enabled: true });
    const result = await runPanelBackup({ trigger: "manual" });
    expect(result.skipped).toBe(true);
    expect(result.reason).toMatch(/remote database/i);
    expect(mockSpawn).not.toHaveBeenCalled();
  });

  it("refuses a custom command that looks like destructive SQL", async () => {
    mockGetSettings.mockResolvedValue({
      ...baseSettings,
      panel_backup_enabled: true,
      panel_backup_command: "psql -c 'DROP TABLE users'",
    });
    const result = await runPanelBackup({ trigger: "manual" });
    expect(result.skipped).toBe(true);
    expect(result.reason).toMatch(/destructive/i);
    expect(mockSpawn).not.toHaveBeenCalled();
  });

  it("runs pg_dump against a local database when configured", async () => {
    mockSpawn.mockImplementation(() => fakeChild(0));
    mockGetSettings.mockResolvedValue({
      ...baseSettings,
      panel_backup_enabled: true,
      panel_backup_destination: "/tmp/skypanel-backups",
    });
    const result = await runPanelBackup({ trigger: "manual" });
    expect(result.ok).toBe(true);
    expect(result.status).toBe("success");
    expect(mockSpawn).toHaveBeenCalledTimes(1);
    const [command, args] = mockSpawn.mock.calls[0];
    expect(command).toBe("pg_dump");
    expect(args).toContain("--format=custom");
    expect(args).toContain("--no-owner");
    expect(String(args.at(-1))).toContain("127.0.0.1");
    expect(mockSaveSettings).toHaveBeenCalled();
  });
});
