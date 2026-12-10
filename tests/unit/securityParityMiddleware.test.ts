import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

let mockSettings = {
  require_2fa_clients: false,
  require_2fa_admins: false,
  admin_ip_allowlist: [] as string[],
  panel_backup_enabled: false,
  panel_backup_destination: "",
  panel_backup_command: "",
  panel_backup_last_run_at: null,
  panel_backup_last_status: null,
  panel_backup_last_error: null,
  panel_backup_last_path: null,
};
let detectedIp = "203.0.113.9";

vi.mock("../../api/lib/ipDetection.js", async () => {
  const actual = await vi.importActual<typeof import("../../api/lib/ipDetection.js")>(
    "../../api/lib/ipDetection.js",
  );
  return {
    ...actual,
    getClientIP: () => ({ ip: detectedIp }),
  };
});

vi.mock("../../api/services/securityParityService.js", async () => {
  const actual = await vi.importActual<
    typeof import("../../api/services/securityParityService.js")
  >("../../api/services/securityParityService.js");
  return {
    ...actual,
    getSecurityParitySettings: async () => mockSettings,
    getRequestClientIp: () => detectedIp,
  };
});

import { securityParityMiddleware } from "../../api/middleware/securityParity.js";

function buildApp(user: Record<string, unknown>) {
  const app = express();
  app.use((req, _res, next) => {
    (req as express.Request & { user?: unknown }).user = user;
    next();
  });
  app.use(securityParityMiddleware);
  app.get("/api/dashboard", (_req, res) => res.json({ ok: true }));
  app.get("/api/auth/me", (_req, res) => res.json({ me: true }));
  app.post("/api/auth/2fa/setup", (_req, res) => res.json({ setup: true }));
  app.post("/api/auth/2fa/verify", (_req, res) => res.json({ verify: true }));
  app.get("/api/admin/security-parity", (_req, res) => res.json({ settings: true }));
  app.put("/api/admin/security-parity", (_req, res) => res.json({ saved: true }));
  app.post("/api/admin/security-parity/backup/run", (_req, res) => res.json({ ran: true }));
  return app;
}

describe("securityParityMiddleware", () => {
  beforeEach(() => {
    detectedIp = "203.0.113.9";
    mockSettings = {
      require_2fa_clients: false,
      require_2fa_admins: false,
      admin_ip_allowlist: [],
      panel_backup_enabled: false,
      panel_backup_destination: "",
      panel_backup_command: "",
      panel_backup_last_run_at: null,
      panel_backup_last_status: null,
      panel_backup_last_error: null,
      panel_backup_last_path: null,
    };
  });

  it("does not restrict anyone when toggles are off and the allowlist is empty", async () => {
    const app = buildApp({ id: "u1", role: "admin", twoFactorEnabled: false });
    const res = await request(app).get("/api/dashboard");
    expect(res.status).toBe(200);
  });

  it("skips IP lockdown for an empty allowlist", async () => {
    mockSettings.admin_ip_allowlist = [];
    const app = buildApp({ id: "u1", role: "admin", twoFactorEnabled: true });
    const res = await request(app).get("/api/dashboard");
    expect(res.status).toBe(200);
  });

  it("blocks admin requests outside a non-empty allowlist", async () => {
    mockSettings.admin_ip_allowlist = ["10.0.0.1"];
    const app = buildApp({ id: "u1", role: "admin", twoFactorEnabled: true });
    const res = await request(app).get("/api/dashboard");
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("ADMIN_IP_DENIED");
  });

  it("allows /api/auth/me during an admin IP lockdown so the session can hydrate", async () => {
    mockSettings.admin_ip_allowlist = ["10.0.0.1"];
    const app = buildApp({ id: "u1", role: "admin", twoFactorEnabled: true });
    const res = await request(app).get("/api/auth/me");
    expect(res.status).toBe(200);
  });

  it("does not apply the admin allowlist to customers", async () => {
    mockSettings.admin_ip_allowlist = ["10.0.0.1"];
    const app = buildApp({ id: "u1", role: "user", twoFactorEnabled: false });
    const res = await request(app).get("/api/dashboard");
    expect(res.status).toBe(200);
  });

  it("forces 2FA enrollment for customers only after the client toggle is on", async () => {
    mockSettings.require_2fa_clients = true;
    const app = buildApp({ id: "u1", role: "user", twoFactorEnabled: false });
    const denied = await request(app).get("/api/dashboard");
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe("TWO_FACTOR_ENROLLMENT_REQUIRED");

    const setup = await request(app).post("/api/auth/2fa/setup");
    expect(setup.status).toBe(200);
    const verify = await request(app).post("/api/auth/2fa/verify");
    expect(verify.status).toBe(200);
  });

  it("blocks security-parity GET/PUT until an admin finishes 2FA enrollment", async () => {
    mockSettings.require_2fa_admins = true;
    const app = buildApp({ id: "u1", role: "admin", twoFactorEnabled: false });
    const denied = await request(app).get("/api/dashboard");
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe("TWO_FACTOR_ENROLLMENT_REQUIRED");

    const settings = await request(app).get("/api/admin/security-parity");
    expect(settings.status).toBe(403);
    expect(settings.body.code).toBe("TWO_FACTOR_ENROLLMENT_REQUIRED");
    const save = await request(app).put("/api/admin/security-parity");
    expect(save.status).toBe(403);
    expect(save.body.code).toBe("TWO_FACTOR_ENROLLMENT_REQUIRED");

    const backup = await request(app).post("/api/admin/security-parity/backup/run");
    expect(backup.status).toBe(403);
    expect(backup.body.code).toBe("TWO_FACTOR_ENROLLMENT_REQUIRED");

    const setup = await request(app).post("/api/auth/2fa/setup");
    expect(setup.status).toBe(200);
    const verify = await request(app).post("/api/auth/2fa/verify");
    expect(verify.status).toBe(200);
  });

  it("allows enrolled admins to PUT security-parity", async () => {
    mockSettings.require_2fa_admins = true;
    const app = buildApp({ id: "u1", role: "admin", twoFactorEnabled: true });
    const save = await request(app).put("/api/admin/security-parity");
    expect(save.status).toBe(200);
  });

  it("skips enforcement while impersonating", async () => {
    mockSettings.require_2fa_clients = true;
    mockSettings.admin_ip_allowlist = ["10.0.0.1"];
    const app = buildApp({
      id: "u1",
      role: "user",
      twoFactorEnabled: false,
      isImpersonating: true,
    });
    const res = await request(app).get("/api/dashboard");
    expect(res.status).toBe(200);
  });
});
