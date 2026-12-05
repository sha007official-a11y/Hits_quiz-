const bcrypt = require('bcrypt');
const { queryOne } = require('../config/database');

const BCRYPT_SALT_ROUNDS = 12;

/**
 * Seeds the initial admin account from environment variables if it does not exist yet.
 * Never overwrites existing accounts and never uses hardcoded fallback credentials.
 */
async function initializeAdminAccount() {
  const rawUsername = process.env.ADMIN_USERNAME;
  const rawPassword = process.env.ADMIN_PASSWORD;

  const username = typeof rawUsername === 'string' ? rawUsername.trim() : '';
  const password = typeof rawPassword === 'string' ? rawPassword : '';

  if (!username || !password) {
    console.warn(
      'Initial admin account not created: set ADMIN_USERNAME and ADMIN_PASSWORD environment variables.'
    );
    return { created: false, reason: 'missing_env' };
  }

  const existing = await queryOne(
    'SELECT id, username, created_at FROM admins WHERE LOWER(username) = LOWER($1)',
    [username]
  );
  if (existing) {
    return { created: false, reason: 'already_exists' };
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
  await queryOne(
    `INSERT INTO admins (username, password_hash)
     VALUES ($1, $2)
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [username, passwordHash]
  );
  console.log(`Initial admin account ensured for username "${username}".`);
  return { created: true };
}

/**
 * Verifies admin credentials against PostgreSQL using bcrypt.
 * Returns safe admin metadata without password_hash, or null on invalid credentials.
 */
async function authenticateAdmin(username, password) {
  if (typeof username !== 'string' || typeof password !== 'string') {
    return null;
  }

  const trimmedUsername = username.trim();
  if (!trimmedUsername || !password) {
    return null;
  }

  const admin = await queryOne(
    'SELECT id, username, password_hash, created_at FROM admins WHERE LOWER(username) = LOWER($1)',
    [trimmedUsername]
  );
  if (!admin) {
    return null;
  }

  const isMatch = await bcrypt.compare(password, admin.password_hash);
  if (!isMatch) {
    return null;
  }

  return {
    id: admin.id,
    username: admin.username,
    created_at: admin.created_at,
  };
}

/**
 * Returns non-sensitive admin details by ID.
 */
async function getAdminById(id) {
  return queryOne('SELECT id, username, created_at FROM admins WHERE id = $1', [id]);
}

module.exports = {
  BCRYPT_SALT_ROUNDS,
  initializeAdminAccount,
  authenticateAdmin,
  getAdminById,
};
