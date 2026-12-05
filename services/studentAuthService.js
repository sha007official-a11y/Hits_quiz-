const bcrypt = require('bcrypt');
const { queryAll, queryOne, query, withTransaction } = require('../config/database');

const BCRYPT_SALT_ROUNDS = 10;
const MIN_PASSWORD_LENGTH = 8;

/**
 * Generates an initial temporary password from:
 * - First 4 alphabetic letters of name (preserving case, ignoring spaces/non-letters)
 * - Last 4 digits of roll_number
 */
function generateTemporaryPassword(name, rollNumber) {
  const letters = String(name || '').replace(/[^A-Za-z]/g, '');
  const digits = String(rollNumber || '').replace(/\D/g, '');

  const errors = [];
  if (letters.length < 4) {
    errors.push(
      'Name must contain at least 4 alphabetic characters for initial password generation'
    );
  }
  if (digits.length < 4) {
    errors.push(
      'Roll number must contain at least 4 digits for initial password generation'
    );
  }

  if (errors.length > 0) {
    return {
      valid: false,
      reason: errors.join('; '),
    };
  }

  const namePart = letters.slice(0, 4);
  const rollPart = digits.slice(-4);
  return {
    valid: true,
    password: `${namePart}${rollPart}`,
  };
}

/**
 * Generates and stores a bcrypt hash for any active imported students that do not yet
 * have a password_hash. Never logs plaintext passwords or hashes.
 */
async function initializeMissingStudentCredentials() {
  const pendingStudents = await queryAll(
    'SELECT id, name, roll_number FROM students WHERE password_hash IS NULL AND is_active = 1'
  );
  if (pendingStudents.length === 0) {
    return { initializedCount: 0, skippedCount: 0 };
  }

  const updates = [];
  let skippedCount = 0;

  for (const student of pendingStudents) {
    const result = generateTemporaryPassword(student.name, student.roll_number);
    if (!result.valid) {
      skippedCount += 1;
      console.warn(
        `Skipped credential initialization for student ID ${student.id}: ${result.reason}`
      );
      continue;
    }

    const passwordHash = await bcrypt.hash(result.password, BCRYPT_SALT_ROUNDS);
    updates.push({ id: student.id, passwordHash });
  }

  if (updates.length > 0) {
    await withTransaction(async (client) => {
      for (const u of updates) {
        await client.query(
          'UPDATE students SET password_hash = $1, must_change_password = 1 WHERE id = $2',
          [u.passwordHash, u.id]
        );
      }
    });
    console.log(`Initialized credentials for ${updates.length} student record(s).`);
  }

  return { initializedCount: updates.length, skippedCount };
}

function formatSafeStudent(row) {
  return {
    name: row.name,
    roll_number: row.roll_number,
    email: row.email,
    must_change_password: Boolean(row.must_change_password),
  };
}

/**
 * Authenticates an active student by college email and password using bcrypt.
 */
async function authenticateStudent(email, password) {
  const normalizedEmail = typeof email === 'string' ? email.trim() : '';
  const rawPassword = typeof password === 'string' ? password : '';

  if (!normalizedEmail || !rawPassword) {
    return { ok: false, reason: 'missing_fields' };
  }

  const student = await queryOne(
    `SELECT id, roll_number, name, email, password_hash, must_change_password, is_active, created_at
     FROM students
     WHERE LOWER(email) = LOWER($1)`,
    [normalizedEmail]
  );
  if (!student || student.is_active === 0) {
    return { ok: false, reason: 'not_registered' };
  }

  if (!student.password_hash) {
    return { ok: false, reason: 'invalid_password' };
  }

  const isMatch = await bcrypt.compare(rawPassword, student.password_hash);
  if (!isMatch) {
    return { ok: false, reason: 'invalid_password' };
  }

  return {
    ok: true,
    studentId: student.id,
    student: formatSafeStudent(student),
  };
}

async function getSafeStudentById(id) {
  const row = await queryOne(
    `SELECT id, roll_number, name, email, must_change_password, created_at
     FROM students
     WHERE id = $1 AND is_active = 1`,
    [id]
  );
  if (!row) return null;
  return {
    id: row.id,
    ...formatSafeStudent(row),
  };
}

async function changeStudentPassword(studentId, newPassword, confirmPassword) {
  if (typeof newPassword !== 'string' || typeof confirmPassword !== 'string') {
    const err = new Error('New password and confirmation are required.');
    err.status = 400;
    throw err;
  }

  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    const err = new Error(
      `New password must be at least ${MIN_PASSWORD_LENGTH} characters long.`
    );
    err.status = 400;
    throw err;
  }

  if (newPassword.length > 128) {
    const err = new Error('New password must not exceed 128 characters.');
    err.status = 400;
    throw err;
  }

  if (newPassword !== confirmPassword) {
    const err = new Error('New password and confirmation do not match.');
    err.status = 400;
    throw err;
  }

  const currentRecord = await queryOne(
    'SELECT id, password_hash FROM students WHERE id = $1 AND is_active = 1',
    [studentId]
  );
  if (!currentRecord) {
    const err = new Error('Student account not found.');
    err.status = 404;
    throw err;
  }

  if (currentRecord.password_hash) {
    const isSamePassword = await bcrypt.compare(
      newPassword,
      currentRecord.password_hash
    );
    if (isSamePassword) {
      const err = new Error(
        'New password must be different from your temporary password.'
      );
      err.status = 400;
      throw err;
    }
  }

  const newHash = await bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS);
  await query(
    'UPDATE students SET password_hash = $1, must_change_password = 0 WHERE id = $2',
    [newHash, studentId]
  );

  const updated = await getSafeStudentById(studentId);
  return formatSafeStudent(updated);
}

module.exports = {
  BCRYPT_SALT_ROUNDS,
  MIN_PASSWORD_LENGTH,
  generateTemporaryPassword,
  initializeMissingStudentCredentials,
  authenticateStudent,
  getSafeStudentById,
  changeStudentPassword,
};
