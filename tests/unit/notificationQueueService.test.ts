import { beforeEach, describe, expect, it, vi } from "vitest";

const { query, deliverQueuedEmail, encryptSecret, decryptSecret } = vi.hoisted(() => ({
  query: vi.fn(),
  deliverQueuedEmail: vi.fn(),
  encryptSecret: vi.fn((value: string) => `encrypted:${value}`),
  decryptSecret: vi.fn((value: string) => value.replace(/^encrypted:/, "")),
}));

vi.mock("../../api/lib/database.js", () => ({
  query: (...args: unknown[]) => query(...args),
}));

vi.mock("../../api/services/emailService.js", () => ({
  deliverQueuedEmail: (...args: unknown[]) => deliverQueuedEmail(...args),
}));

vi.mock("../../api/lib/crypto.js", () => ({
  encryptSecret,
  decryptSecret,
}));

vi.mock("../../api/config/index.js", () => ({
  config: {
    NOTIFICATION_QUEUE_WORKER_INTERVAL_MS: 30_000,
    NOTIFICATION_QUEUE_BATCH_SIZE: 25,
    NOTIFICATION_QUEUE_STALE_MINUTES: 15,
  },
}));

import {
  enqueue,
  list,
  processPending,
  processQueuedNotification,
  retry,
  retryAllFailed,
} from "../../api/services/notificationQueueService.js";

const plainPayload = { html: "<p>Hello</p>", text: "Hello" };

const queuedItem = {
  id: "8e30a44a-bb98-4a80-b37d-117b7aa20341",
  organization_id: null,
  to_email: "user@example.com",
  subject: "Welcome",
  template: "welcome",
  payload: { encrypted: `encrypted:${JSON.stringify(plainPayload)}` },
  status: "sending" as const,
  attempts: 1,
  max_attempts: 3,
  last_error: null,
  sent_at: null,
  expires_at: null,
  lease_id: "4ff096db-cf5f-419b-8619-fe2a45a1bc54",
  created_at: "2026-09-18T00:00:00.000Z",
  updated_at: "2026-09-18T00:00:00.000Z",
};

beforeEach(() => {
  query.mockReset();
  deliverQueuedEmail.mockReset();
});

describe("enqueue", () => {
  it("persists a pending rendered email with retry limits", async () => {
    query.mockResolvedValueOnce({
      rows: [{ ...queuedItem, status: "pending", attempts: 0 }],
    });

    const result = await enqueue({
      toEmail: " user@example.com ",
      subject: " Welcome ",
      template: "welcome",
      payload: plainPayload,
      maxAttempts: 4,
    });

    expect(result.status).toBe("pending");
    expect(query).toHaveBeenCalledOnce();
    expect(query.mock.calls[0][1]).toEqual([
      null,
      "user@example.com",
      "Welcome",
      "welcome",
      { encrypted: `encrypted:${JSON.stringify(plainPayload)}` },
      4,
      null,
    ]);
  });
});

describe("processPending", () => {
  it("moves a claimed notification from sending to sent", async () => {
    query
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [queuedItem], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });
    deliverQueuedEmail.mockResolvedValueOnce(undefined);

    const result = await processPending(10);

    expect(result).toEqual({
      claimed: 1,
      sent: 1,
      retried: 0,
      failed: 0,
    });
    expect(deliverQueuedEmail).toHaveBeenCalledWith({
      toEmail: queuedItem.to_email,
      subject: queuedItem.subject,
      payload: plainPayload,
    });
    expect(query.mock.calls[2][0]).toContain("status = 'sent'");
    expect(query.mock.calls[2][0]).toContain("payload = '{}'::jsonb");
  });

  it("returns transient failures to pending and enforces exponential backoff", async () => {
    query
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [queuedItem], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });
    deliverQueuedEmail.mockRejectedValueOnce(new Error("SMTP unavailable"));

    const result = await processPending();

    expect(result.retried).toBe(1);
    expect(result.failed).toBe(0);
    expect(query.mock.calls[1][0]).toContain(
      "POWER(2, LEAST(attempts - 1, 10))",
    );
    expect(query.mock.calls[2][1]).toEqual([
      queuedItem.id,
      "pending",
      "SMTP unavailable",
      queuedItem.lease_id,
    ]);
  });

  it("marks a notification failed after its final attempt", async () => {
    const finalAttempt = {
      ...queuedItem,
      attempts: 3,
      max_attempts: 3,
    };
    query
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [finalAttempt], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });
    deliverQueuedEmail.mockRejectedValueOnce(new Error("Provider rejected"));

    const result = await processPending();

    expect(result.failed).toBe(1);
    expect(query.mock.calls[2][1]).toEqual([
      queuedItem.id,
      "failed",
      "Provider rejected",
      queuedItem.lease_id,
    ]);
  });

  it("skips a tick when the queue table has not been migrated", async () => {
    const missing = Object.assign(new Error('relation "notification_queue" does not exist'), {
      code: "42P01",
    });
    query.mockRejectedValueOnce(missing);

    await expect(processPending()).resolves.toEqual({
      claimed: 0,
      sent: 0,
      retried: 0,
      failed: 0,
    });
  });
});

describe("processQueuedNotification", () => {
  it("claims a specific id for an immediate first attempt", async () => {
    query
      .mockResolvedValueOnce({ rows: [queuedItem], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });
    deliverQueuedEmail.mockResolvedValueOnce(undefined);

    const result = await processQueuedNotification(queuedItem.id);

    expect(result.sent).toBe(1);
    expect(query.mock.calls[0][0]).toContain("AND id = $");
    expect(query.mock.calls[0][1][0]).toBe(queuedItem.id);
  });
});

describe("manual retries", () => {
  it("resets a failed notification to a fresh pending retry budget", async () => {
    query.mockResolvedValueOnce({
      rows: [{ ...queuedItem, status: "pending", attempts: 0 }],
      rowCount: 1,
    });

    const result = await retry(queuedItem.id);

    expect(result?.status).toBe("pending");
    expect(query.mock.calls[0][0]).toContain("attempts = 0");
    expect(query.mock.calls[0][1]).toEqual([queuedItem.id]);
  });

  it("requeues every failed notification", async () => {
    query.mockResolvedValueOnce({
      rows: [{ id: "one" }, { id: "two" }],
      rowCount: 2,
    });

    await expect(retryAllFailed()).resolves.toBe(2);
    expect(query.mock.calls[0][0]).toContain("WHERE status = 'failed'");
    expect(query.mock.calls[0][0]).toContain("attempts = 0");
  });
});

describe("list", () => {
  it("returns delivery metadata without payload or lease id", async () => {
    query.mockResolvedValueOnce({
      rows: [
        {
          id: queuedItem.id,
          organization_id: null,
          to_email: queuedItem.to_email,
          subject: queuedItem.subject,
          template: queuedItem.template,
          status: "failed",
          attempts: 3,
          max_attempts: 3,
          last_error: "SMTP unavailable",
          sent_at: null,
          expires_at: null,
          created_at: queuedItem.created_at,
          updated_at: queuedItem.updated_at,
          total_count: 1,
        },
      ],
    });

    const result = await list({ status: "failed", limit: 25, offset: 0 });

    expect(result.total).toBe(1);
    expect(result.notifications[0]).not.toHaveProperty("payload");
    expect(result.notifications[0]).not.toHaveProperty("lease_id");
    expect(query.mock.calls[0][0]).not.toContain("payload");
    expect(query.mock.calls[0][0]).not.toContain("lease_id");
  });
});
