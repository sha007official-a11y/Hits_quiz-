const bcrypt = require('bcrypt');
const { db } = require('../config/database');

const BCRYPT_SALT_ROUNDS = 12;

const findAdminByUsernameStmt = db.prepare(
  'SELECT id, username, password_hash, created_at FROM admins WHERE username = ?'
);
const findAdminSafeByIdStmt = db.prepare(
  'SELECT id, username, created_at FROM admins WHERE id = ?'
);
const insertAdminStmt = db.prepare(
  'INSERT INTO admins (username, password_hash) VALUES (?, ?)'
);

/**
 * Seeds the initial admin account from environment variables if it does not exist yet.
 * Never overwrites existing accounts and never uses hardcoded fallback credentials.
 */
function initializeAdminAccount() {
  const rawUsername = process.env.ADMIN_USERNAME;
  const rawPassword = process.env.ADMIN_PASSWORD;

  const username = typeof rawUsername === 'string' ? rawUsername.trim() : '';
  const password = typeof rawPassword === 'string' ? rawPassword : '';

  if (!username || !password) {
    console.warn(
      'Initial admin account not created: set ADMIN_USERNAME and ADMIN_PASSWORD in .env.'
    );
    return { created: false, reason: 'missing_env' };
  }

  const existing = findAdminByUsernameStmt.get(username);
  if (existing) {
    return { created: false, reason: 'already_exists' };
  }

  const passwordHash = bcrypt.hashSync(password, BCRYPT_SALT_ROUNDS);
  insertAdminStmt.run(username, passwordHash);
  console.log(`Initial admin account ensured for username "${username}".`);
  return { created: true };
}

/**
 * Verifies admin credentials against SQLite using bcrypt.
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

  const admin = findAdminByUsernameStmt.get(trimmedUsername);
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
function getAdminById(id) {
  return findAdminSafeByIdStmt.get(id) || null;
}

module.exports = {
  BCRYPT_SALT_ROUNDS,
  initializeAdminAccount,
  authenticateAdmin,
  getAdminById,
};
