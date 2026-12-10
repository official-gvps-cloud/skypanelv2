import { config } from "../config/index.js";
import { query } from "../lib/database.js";
import { decryptSecret, encryptSecret } from "../lib/crypto.js";

export type NotificationQueueStatus =
  | "pending"
  | "sending"
  | "sent"
  | "failed";

export interface QueuedEmailPayload {
  from?: string;
  html?: string;
  text?: string;
  cc?: string | string[];
  bcc?: string | string[];
  replyTo?: string | string[];
  headers?: Record<string, string>;
  attachments?: Array<{
    filename?: string | false;
    contentBase64?: string;
    contentText?: string;
    contentType?: string;
    cid?: string;
    path?: string;
  }>;
}

export interface NotificationQueueItem {
  id: string;
  organization_id: string | null;
  to_email: string;
  subject: string;
  template: string;
  payload: { encrypted?: string };
  status: NotificationQueueStatus;
  attempts: number;
  max_attempts: number;
  last_error: string | null;
  sent_at: string | null;
  expires_at: string | null;
  lease_id: string | null;
  created_at: string;
  updated_at: string;
}

export type NotificationQueueListItem = Omit<
  NotificationQueueItem,
  "payload" | "lease_id"
>;

export interface EnqueueEmailInput {
  organizationId?: string | null;
  toEmail: string;
  subject: string;
  template?: string;
  payload?: QueuedEmailPayload;
  maxAttempts?: number;
  expiresAt?: Date | string | null;
}

export interface ListNotificationQueueInput {
  status?: NotificationQueueStatus;
  limit?: number;
  offset?: number;
}

export interface NotificationQueueList {
  notifications: NotificationQueueListItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface ProcessPendingResult {
  claimed: number;
  sent: number;
  retried: number;
  failed: number;
}

const MAX_BATCH_SIZE = 100;
const MAX_ERROR_LENGTH = 4_000;

let workerInterval: NodeJS.Timeout | null = null;
let workerRunning = false;
let missingTableWarned = false;

const clampBatchSize = (limit: number): number =>
  Math.max(1, Math.min(MAX_BATCH_SIZE, Math.floor(limit)));

const defaultBatchSize = (): number =>
  clampBatchSize(config.NOTIFICATION_QUEUE_BATCH_SIZE);

const staleSendingMinutes = (): number =>
  Math.max(1, Math.floor(config.NOTIFICATION_QUEUE_STALE_MINUTES));

const errorMessage = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, MAX_ERROR_LENGTH);
};

const isUndefinedTableError = (error: unknown): boolean => {
  const err = error as { code?: string; message?: string };
  return (
    err?.code === "42P01" ||
    /relation ["']?notification_queue["']? does not exist/i.test(
      String(err?.message || error),
    )
  );
};

const encryptPayload = (payload: QueuedEmailPayload): { encrypted: string } => ({
  encrypted: encryptSecret(JSON.stringify(payload), "ssh"),
});

const decryptPayload = (
  payload: NotificationQueueItem["payload"],
): QueuedEmailPayload => {
  if (!payload?.encrypted) {
    throw new Error("Queued email payload is missing or has been redacted");
  }
  return JSON.parse(decryptSecret(payload.encrypted, "ssh")) as QueuedEmailPayload;
};

export async function enqueue(
  email: EnqueueEmailInput,
): Promise<NotificationQueueItem> {
  const toEmail = email.toEmail.trim();
  const subject = email.subject.trim();
  if (!toEmail) {
    throw new Error("Notification queue recipient is required");
  }
  if (!subject) {
    throw new Error("Notification queue subject is required");
  }

  const maxAttempts = Math.max(1, Math.floor(email.maxAttempts ?? 5));
  const result = await query(
    `INSERT INTO notification_queue (
       organization_id, to_email, subject, template, payload, status,
       attempts, max_attempts, expires_at, created_at, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, 'pending', 0, $6, $7, NOW(), NOW())
     RETURNING *`,
    [
      email.organizationId ?? null,
      toEmail,
      subject,
      email.template?.trim() || "custom",
      encryptPayload(email.payload ?? {}),
      maxAttempts,
      email.expiresAt ?? null,
    ],
  );

  return result.rows[0] as NotificationQueueItem;
}

async function claimPending(
  limit: number,
  id?: string,
): Promise<NotificationQueueItem[]> {
  const params: unknown[] = [];
  const idFilter = id ? `AND id = $${params.push(id)}` : "";
  const limitParameter = `$${params.push(clampBatchSize(limit))}`;

  const result = await query(
    `WITH candidates AS (
       SELECT id
       FROM notification_queue
       WHERE status = 'pending'
         AND attempts < max_attempts
         AND (expires_at IS NULL OR expires_at > NOW())
         ${idFilter}
         AND (
           attempts = 0
           OR updated_at <= NOW() - (
             POWER(2, LEAST(attempts - 1, 10)) * INTERVAL '1 minute'
           )
         )
       ORDER BY created_at ASC
       FOR UPDATE SKIP LOCKED
       LIMIT ${limitParameter}
     )
     UPDATE notification_queue AS queue
     SET status = 'sending',
         attempts = queue.attempts + 1,
         lease_id = gen_random_uuid(),
         updated_at = NOW()
     FROM candidates
     WHERE queue.id = candidates.id
     RETURNING queue.*`,
    params,
  );

  return result.rows as NotificationQueueItem[];
}

async function settleItem(
  item: NotificationQueueItem,
): Promise<"sent" | "retried" | "failed"> {
  try {
    const { deliverQueuedEmail } = await import("./emailService.js");
    await deliverQueuedEmail({
      toEmail: item.to_email,
      subject: item.subject,
      payload: decryptPayload(item.payload),
    });

    await query(
      `UPDATE notification_queue
       SET status = 'sent',
           last_error = NULL,
           sent_at = NOW(),
           payload = '{}'::jsonb,
           lease_id = NULL,
           updated_at = NOW()
       WHERE id = $1 AND status = 'sending' AND lease_id = $2`,
      [item.id, item.lease_id],
    );
    return "sent";
  } catch (error) {
    const terminal = Number(item.attempts) >= Number(item.max_attempts);
    await query(
      `UPDATE notification_queue
       SET status = $2,
           last_error = $3,
           lease_id = NULL,
           updated_at = NOW()
       WHERE id = $1 AND status = 'sending' AND lease_id = $4`,
      [
        item.id,
        terminal ? "failed" : "pending",
        errorMessage(error),
        item.lease_id,
      ],
    );
    return terminal ? "failed" : "retried";
  }
}

async function processClaimed(
  items: NotificationQueueItem[],
): Promise<ProcessPendingResult> {
  const result: ProcessPendingResult = {
    claimed: items.length,
    sent: 0,
    retried: 0,
    failed: 0,
  };

  for (const item of items) {
    const outcome = await settleItem(item);
    result[outcome] += 1;
  }

  return result;
}

export async function processPending(
  limit = defaultBatchSize(),
): Promise<ProcessPendingResult> {
  try {
    await query(
      `UPDATE notification_queue
       SET status = CASE
             WHEN expires_at IS NOT NULL AND expires_at <= NOW() THEN 'failed'
             WHEN attempts >= max_attempts THEN 'failed'
             ELSE 'pending'
           END,
           last_error = CASE
             WHEN expires_at IS NOT NULL AND expires_at <= NOW()
               THEN 'Notification expired before delivery'
             ELSE COALESCE(
               last_error,
               'Delivery worker stopped before the attempt completed'
             )
           END,
           lease_id = NULL,
           updated_at = NOW()
       WHERE (
         status = 'sending'
         AND updated_at < NOW() - ($1 * INTERVAL '1 minute')
       ) OR (
         status = 'pending'
         AND expires_at IS NOT NULL
         AND expires_at <= NOW()
       )`,
      [staleSendingMinutes()],
    );

    return processClaimed(await claimPending(limit));
  } catch (error) {
    if (isUndefinedTableError(error)) {
      if (!missingTableWarned) {
        missingTableWarned = true;
        console.warn(
          "[NotificationQueue] notification_queue table is missing; skipping delivery until migration 182 is applied",
        );
      }
      return { claimed: 0, sent: 0, retried: 0, failed: 0 };
    }
    throw error;
  }
}

export async function processQueuedNotification(
  id: string,
): Promise<ProcessPendingResult> {
  return processClaimed(await claimPending(1, id));
}

export async function retry(
  id: string,
): Promise<NotificationQueueItem | null> {
  const result = await query(
    `UPDATE notification_queue
     SET status = 'pending',
         attempts = 0,
         sent_at = NULL,
         lease_id = NULL,
         updated_at = NOW()
     WHERE id = $1
       AND status = 'failed'
       AND (expires_at IS NULL OR expires_at > NOW())
     RETURNING *`,
    [id],
  );
  return (result.rows[0] as NotificationQueueItem | undefined) ?? null;
}

export async function retryAllFailed(): Promise<number> {
  const result = await query(
    `UPDATE notification_queue
     SET status = 'pending',
         attempts = 0,
         sent_at = NULL,
         lease_id = NULL,
         updated_at = NOW()
     WHERE status = 'failed'
       AND (expires_at IS NULL OR expires_at > NOW())
     RETURNING id`,
  );
  return result.rowCount ?? result.rows.length;
}

export async function list(
  filters: ListNotificationQueueInput = {},
): Promise<NotificationQueueList> {
  const limit = clampBatchSize(filters.limit ?? 50);
  const offset = Math.max(0, Math.floor(filters.offset ?? 0));
  const params: unknown[] = [];
  const where = filters.status
    ? `WHERE status = $${params.push(filters.status)}`
    : "";
  const limitParameter = `$${params.push(limit)}`;
  const offsetParameter = `$${params.push(offset)}`;

  const result = await query(
    `SELECT
       id, organization_id, to_email, subject, template, status, attempts,
       max_attempts, last_error, sent_at, expires_at, created_at, updated_at,
       COUNT(*) OVER()::int AS total_count
     FROM notification_queue AS queue
     ${where}
     ORDER BY created_at DESC
     LIMIT ${limitParameter}
     OFFSET ${offsetParameter}`,
    params,
  );

  const notifications = result.rows.map(
    ({ total_count: _totalCount, ...row }: NotificationQueueListItem & {
      total_count: number;
    }) => row,
  );
  const total = Number(result.rows[0]?.total_count ?? 0);

  return { notifications, total, limit, offset };
}

export function startNotificationQueueWorker(): void {
  if (workerInterval) return;

  const run = async () => {
    if (workerRunning) return;
    workerRunning = true;
    try {
      const result = await processPending();
      if (result.claimed > 0) {
        console.log("[NotificationQueue] Delivery batch completed", result);
      }
    } catch (error) {
      console.error("[NotificationQueue] Worker tick failed:", error);
    } finally {
      workerRunning = false;
    }
  };

  void run();
  workerInterval = setInterval(
    () => void run(),
    config.NOTIFICATION_QUEUE_WORKER_INTERVAL_MS,
  );
  workerInterval.unref?.();
}

export function stopNotificationQueueWorker(): void {
  if (workerInterval) {
    clearInterval(workerInterval);
    workerInterval = null;
  }
}
