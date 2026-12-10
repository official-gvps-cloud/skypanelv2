import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { createScriptPool } from './lib/database.js';
import { requireAdminCredentials } from './lib/admin-credentials.js';

dotenv.config();

async function run() {
  let pool = null;

  try {
    const { email: adminEmail, password } = requireAdminCredentials();
    console.log(`🔐 Updating admin password hash to bcryptjs(12) for admin user (${adminEmail})...`);
    pool = createScriptPool();
    const client = await pool.connect();
    const saltRounds = 12;
    const hash = await bcrypt.hash(password, saltRounds);
    console.log('🧾 New hash prefix:', hash.slice(0, 10));

    const { rowCount } = await client.query(
      'UPDATE users SET password_hash = $1 WHERE email = $2',
      [hash, adminEmail]
    );

    if (rowCount === 0) {
      console.log('❌ Admin user not found, cannot update password');
    } else {
      console.log('✅ Admin password updated');
      const { rows } = await client.query(
        'SELECT password_hash FROM users WHERE email = $1',
        [adminEmail]
      );
      const ok = await bcrypt.compare(password, rows[0].password_hash);
      console.log('🧪 Post-update password compare =>', ok);
    }

    client.release();
  } catch (err) {
    console.error('❌ Update failed:', err);
    process.exitCode = 1;
  } finally {
    if (pool) await pool.end();
  }
}

run();
