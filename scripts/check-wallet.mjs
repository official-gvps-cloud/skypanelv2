import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: join(__dirname, '..', '.env') });
import { createScriptPool } from './lib/database.js';

const pool = createScriptPool();
const orgId = '89563ce8-ab20-4cf3-9a9e-8dbdb58221e5';

const w = await pool.query('SELECT balance FROM wallets WHERE organization_id = $1', [orgId]);
console.log('Current wallet balance:', w.rows[0].balance);

const txns = await pool.query(
  'SELECT amount, payment_method, status, description, created_at FROM payment_transactions WHERE organization_id = $1 ORDER BY created_at',
  [orgId]
);
console.log('\nTransaction history:');
for (const t of txns.rows) {
  const amt = parseFloat(t.amount);
  const sign = amt >= 0 ? '+' : '';
  console.log(`  ${sign}${amt.toFixed(2)}  [${t.payment_method}]  ${t.status}  ${t.description}  (${new Date(t.created_at).toISOString()})`);
}

const refunds = await pool.query(
  'SELECT amount, status, reason FROM refunds WHERE organization_id = $1 ORDER BY created_at',
  [orgId]
);
console.log('\nRefunds:');
for (const r of refunds.rows) {
  console.log('  ', JSON.stringify(r));
}

await pool.end();
