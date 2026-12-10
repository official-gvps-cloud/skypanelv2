/**
 * Patch a public changelog_entries summary (operator content fix).
 *
 * AI summaries are write-once (fallback→AI only). Use this script when a stored
 * summary is wrong and must be corrected without regenerating via the LLM.
 *
 * Usage:
 *   node scripts/patch-changelog-summary.js --sha 0c00d285 --summary "Corrected prose..."
 *   node scripts/patch-changelog-summary.js --apply-known
 *
 * Requires DATABASE_URL in .env. Does not deploy or touch production unless
 * your local .env points at that database — confirm the host first.
 */

import pg from 'pg';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

dotenv.config({ path: join(__dirname, '..', '.env') });

const { Pool } = pg;

/** Built-in corrections for known bad AI copy (short_sha or full sha → summary). */
const KNOWN_FIXES = [
  {
    // Add Docker deployment support and fix fraud test mock
    sha: '0c00d285',
    summary:
      'Improves how we package and deploy the hosted SkyPanel service with Docker for our own infrastructure. No change to how you buy or manage VPS and hosting. Includes an internal fraud-test fix with no customer-visible effect.',
  },
];

function parseArgs(argv) {
  const out = { sha: null, summary: null, applyKnown: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply-known') out.applyKnown = true;
    else if (a === '--sha') out.sha = argv[++i];
    else if (a === '--summary') out.summary = argv[++i];
    else if (a === '--help' || a === '-h') out.help = true;
  }
  return out;
}

async function overwrite(pool, sha, summary) {
  const result = await pool.query(
    `UPDATE changelog_entries
     SET summary = $2, updated_at = NOW()
     WHERE sha = $1
        OR short_sha = $1
        OR sha LIKE $1 || '%'
     RETURNING sha, short_sha, raw_title, left(summary, 120) AS summary_preview`,
    [sha, summary],
  );
  return result.rows;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(`Usage:
  node scripts/patch-changelog-summary.js --sha <full|short> --summary "..."
  node scripts/patch-changelog-summary.js --apply-known`);
    process.exit(0);
  }

  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is not set');
    process.exit(1);
  }

  // Hint which host we're about to write (no password).
  try {
    const u = new URL(process.env.DATABASE_URL);
    console.log(`Target DB: ${u.hostname}:${u.port || 5432}${u.pathname}`);
  } catch {
    console.log('Target DB: (could not parse DATABASE_URL host)');
  }

  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl:
      process.env.NODE_ENV === 'production'
        ? { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false' }
        : false,
  });

  try {
    const jobs = [];
    if (args.applyKnown) {
      jobs.push(...KNOWN_FIXES);
    } else if (args.sha && args.summary) {
      jobs.push({ sha: args.sha, summary: args.summary });
    } else {
      console.error('Provide --sha and --summary, or --apply-known');
      process.exit(1);
    }

    let total = 0;
    for (const job of jobs) {
      const rows = await overwrite(pool, job.sha, job.summary);
      if (rows.length === 0) {
        console.warn(`No row matched sha=${job.sha}`);
        continue;
      }
      total += rows.length;
      for (const row of rows) {
        console.log(`Updated ${row.short_sha} (${row.sha}) — ${row.raw_title}`);
        console.log(`  → ${row.summary_preview}${row.summary_preview.length >= 120 ? '…' : ''}`);
      }
    }

    if (total === 0) {
      console.error('No rows updated');
      process.exit(1);
    }
    console.log(`Done. Updated ${total} row(s).`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
