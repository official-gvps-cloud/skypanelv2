/**
 * Platform Settings Service
 * Shared helper for reading platform_settings rows.
 */
import { query } from "../lib/database.js";

export async function getPlatformSetting(key: string): Promise<Record<string, unknown> | null> {
  try {
    const result = await query(
      `SELECT value FROM platform_settings WHERE key = $1`,
      [key]
    );
    if (result.rows.length > 0 && result.rows[0].value) {
      return result.rows[0].value as Record<string, unknown>;
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Upsert a platform_settings row (insert-on-conflict, matching the pattern
 * already used inline throughout api/routes/admin/platform.ts).
 */
export async function setPlatformSetting(key: string, value: Record<string, unknown>): Promise<void> {
  await query(
    `INSERT INTO platform_settings (key, value)
     VALUES ($1, $2)
     ON CONFLICT (key)
     DO UPDATE SET value = $2, updated_at = NOW()`,
    [key, JSON.stringify(value)],
  );
}
