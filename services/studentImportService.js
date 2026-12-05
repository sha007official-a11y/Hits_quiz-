const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcrypt');
const { parse: parseCsv } = require('csv-parse/sync');
const XLSX = require('xlsx');
const { SAFE_STUDENT_COLUMNS, queryAll, queryOne, withTransaction } = require('../config/database');
const {
  BCRYPT_SALT_ROUNDS,
  generateTemporaryPassword,
} = require('./studentAuthService');

const REQUIRED_COLUMNS = ['name', 'roll_number', 'email'];
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ALLOWED_ROSTER_EXTENSIONS = new Set(['.csv', '.xlsx', '.xls']);

function createValidationError(message, extra = {}) {
  const err = new Error(message);
  err.status = 400;
  Object.assign(err, extra);
  return err;
}

function getFileBuffer(fileOrPath) {
  if (Buffer.isBuffer(fileOrPath)) {
    return fileOrPath;
  }
  if (typeof fileOrPath === 'string') {
    return fs.readFileSync(fileOrPath);
  }
  throw createValidationError('Uploaded file data is missing.');
}

/**
 * Verifies the uploaded file's magic bytes / signature match its declared extension.
 */
function validateActualFileFormat(fileOrPath, ext) {
  const buf = getFileBuffer(fileOrPath);
  if (buf.length === 0) {
    throw createValidationError('The uploaded file is empty.');
  }

  const headerBuf = buf.subarray(0, Math.min(buf.length, 8192));

  const isZip =
    headerBuf.length >= 4 &&
    headerBuf[0] === 0x50 &&
    headerBuf[1] === 0x4b &&
    (headerBuf[2] === 0x03 || headerBuf[2] === 0x05 || headerBuf[2] === 0x07) &&
    (headerBuf[3] === 0x04 || headerBuf[3] === 0x06 || headerBuf[3] === 0x08);

  const isOle2 =
    headerBuf.length >= 8 &&
    headerBuf[0] === 0xd0 &&
    headerBuf[1] === 0xcf &&
    headerBuf[2] === 0x11 &&
    headerBuf[3] === 0xe0 &&
    headerBuf[4] === 0xa1 &&
    headerBuf[5] === 0xb1 &&
    headerBuf[6] === 0x1a &&
    headerBuf[7] === 0xe1;

  if (ext === '.xlsx') {
    if (!isZip) {
      throw createValidationError(
        'Invalid .xlsx file format. File contents do not match an Excel (.xlsx) workbook.'
      );
    }
    return buf;
  }

  if (ext === '.xls') {
    if (!isOle2) {
      throw createValidationError(
        'Invalid .xls file format. File contents do not match a legacy Excel (.xls) workbook.'
      );
    }
    return buf;
  }

  if (ext === '.csv') {
    if (isZip || isOle2 || headerBuf.includes(0x00)) {
      throw createValidationError(
        'Invalid .csv file format. Binary content is not allowed in a CSV file.'
      );
    }
    return buf;
  }

  throw createValidationError(
    'Unsupported file format. Only .csv, .xlsx, and .xls files are accepted.'
  );
}

/**
 * Extracts raw 2D string rows from CSV while preserving leading zeros.
 */
function readCsvRows(buffer) {
  const rawText = buffer.toString('utf8');
  if (!rawText.trim()) {
    throw createValidationError('The uploaded CSV file contains no data.');
  }

  try {
    return parseCsv(rawText, {
      columns: false,
      bom: true,
      skip_empty_lines: false,
      relax_column_count: true,
      trim: false,
    });
  } catch (err) {
    throw createValidationError(`Unable to parse CSV file: ${err.message}`);
  }
}

/**
 * Extracts raw 2D string rows from Excel (.xlsx / .xls), preferring formatted display text
 * so leading zeros in roll numbers are preserved.
 */
function readExcelRows(buffer) {
  let workbook;
  try {
    workbook = XLSX.read(buffer, {
      type: 'buffer',
      raw: false,
      cellText: true,
      cellDates: false,
    });
  } catch (err) {
    throw createValidationError(`Unable to read Excel workbook: ${err.message}`);
  }

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw createValidationError('The uploaded Excel workbook contains no worksheets.');
  }

  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!firstSheet || !firstSheet['!ref']) {
    throw createValidationError('The uploaded Excel worksheet is empty.');
  }

  const range = XLSX.utils.decode_range(firstSheet['!ref']);
  const rows = [];

  for (let r = range.s.r; r <= range.e.r; r += 1) {
    const row = [];
    for (let c = range.s.c; c <= range.e.c; c += 1) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = firstSheet[addr];
      if (!cell) {
        row.push('');
      } else if (typeof cell.w === 'string') {
        row.push(cell.w);
      } else if (cell.v !== undefined && cell.v !== null) {
        row.push(String(cell.v));
      } else {
        row.push('');
      }
    }
    rows.push(row);
  }

  return rows;
}

/**
 * Normalizes and validates the entire parsed roster before any database writes.
 */
function validateRosterRows(rawRows) {
  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    throw createValidationError('The uploaded file is empty.');
  }

  const headerRow = rawRows[0].map((col) =>
    String(col || '')
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '_')
  );

  const columnIndexMap = {};
  REQUIRED_COLUMNS.forEach((requiredCol) => {
    const idx = headerRow.indexOf(requiredCol);
    if (idx !== -1) {
      columnIndexMap[requiredCol] = idx;
    }
  });

  const missingColumns = REQUIRED_COLUMNS.filter((col) => !(col in columnIndexMap));
  if (missingColumns.length > 0) {
    throw createValidationError(
      `Missing required column(s): ${missingColumns.join(', ')}. Required columns are: name, roll_number, email.`
    );
  }

  const dataRows = rawRows.slice(1);
  const nonBlankRowsExist = dataRows.some((row) =>
    row.some((cell) => String(cell || '').trim() !== '')
  );
  if (!nonBlankRowsExist) {
    throw createValidationError(
      'The uploaded file has headers but no student rows to import.'
    );
  }

  const validRows = [];
  const invalidRows = [];
  const seenRolls = new Map();
  const seenEmails = new Map();

  dataRows.forEach((row, idx) => {
    const rowNumber = idx + 2;
    const isCompletelyBlank = row.every(
      (cell) => String(cell === undefined || cell === null ? '' : cell).trim() === ''
    );
    if (isCompletelyBlank) {
      return;
    }

    const name = String(row[columnIndexMap.name] ?? '').trim();
    const rollNumber = String(row[columnIndexMap.roll_number] ?? '').trim();
    const email = String(row[columnIndexMap.email] ?? '').trim();

    const rowErrors = [];
    if (!name) {
      rowErrors.push('Name is empty');
    }
    if (!rollNumber) {
      rowErrors.push('Roll number is empty');
    }
    if (!email) {
      rowErrors.push('Email is empty');
    } else if (!EMAIL_REGEX.test(email)) {
      rowErrors.push('Invalid email format');
    }

    if (rollNumber) {
      const rollKey = rollNumber.toLowerCase();
      if (seenRolls.has(rollKey)) {
        rowErrors.push(
          `Duplicate roll_number in uploaded file (first seen at row ${seenRolls.get(rollKey)})`
        );
      } else {
        seenRolls.set(rollKey, rowNumber);
      }
    }

    if (email) {
      const emailKey = email.toLowerCase();
      if (seenEmails.has(emailKey)) {
        rowErrors.push(
          `Duplicate email in uploaded file (first seen at row ${seenEmails.get(emailKey)})`
        );
      } else {
        seenEmails.set(emailKey, rowNumber);
      }
    }

    if (name && rollNumber) {
      const pwCheck = generateTemporaryPassword(name, rollNumber);
      if (!pwCheck.valid) {
        rowErrors.push(pwCheck.reason);
      }
    }

    if (rowErrors.length > 0) {
      invalidRows.push({
        rowNumber,
        name,
        roll_number: rollNumber,
        email,
        status: 'Invalid',
        reason: rowErrors.join('; '),
      });
    } else {
      validRows.push({
        rowNumber,
        name,
        roll_number: rollNumber,
        email,
      });
    }
  });

  return {
    totalRows: validRows.length + invalidRows.length,
    validRows,
    invalidRows,
  };
}

/**
 * Validates and imports student rows from a CSV/Excel buffer inside a PostgreSQL transaction.
 * Stores retained file bytes in PostgreSQL (`student_import_files.file_content`) cleanly for serverless hosts.
 */
async function importStudentsFromFile(fileOrPath, originalName, mimeType = 'application/octet-stream') {
  const ext = path.extname(originalName || (typeof fileOrPath === 'string' ? fileOrPath : '') || '').toLowerCase();
  const buffer = validateActualFileFormat(fileOrPath, ext);

  const rawRows = ext === '.csv' ? readCsvRows(buffer) : readExcelRows(buffer);
  const { totalRows, validRows, invalidRows } = validateRosterRows(rawRows);

  if (invalidRows.length > 0) {
    throw createValidationError(
      `Import aborted: found ${invalidRows.length} invalid row(s) in the uploaded file. Fix the errors and try again.`,
      {
        summary: {
          totalRows,
          importedCount: 0,
          duplicateCount: 0,
          invalidCount: invalidRows.length,
        },
        invalid: invalidRows,
      }
    );
  }

  // Pre-hash temporary passwords asynchronously only for non-conflicting new rows
  const preparedRows = [];
  for (const row of validRows) {
    const existing = await queryOne(
      'SELECT id, roll_number, email, is_active FROM students WHERE LOWER(roll_number) = LOWER($1) OR LOWER(email) = LOWER($2)',
      [row.roll_number, row.email]
    );
    if (existing) {
      preparedRows.push({ row, existing, passwordHash: null });
      continue;
    }

    const tempPw = generateTemporaryPassword(row.name, row.roll_number);
    if (!tempPw.valid) {
      throw createValidationError(`Row ${row.rowNumber}: ${tempPw.reason}`);
    }
    const passwordHash = await bcrypt.hash(tempPw.password, BCRYPT_SALT_ROUNDS);
    preparedRows.push({ row, existing: null, passwordHash });
  }

  const safeExt = ALLOWED_ROSTER_EXTENSIONS.has(ext) ? ext : '.csv';
  const storedFilename = `${crypto.randomUUID()}${safeExt}`;
  const safeOriginalFilename = path.basename(originalName || `roster${safeExt}`);

  const imported = [];
  const conflicts = [];

  const importFileId = await withTransaction(async (client) => {
    const fileRes = await client.query(
      `INSERT INTO student_import_files
         (original_filename, stored_filename, mime_type, file_content, file_size_bytes, total_rows, imported_count, duplicate_count, status)
       VALUES ($1, $2, $3, $4, $5, $6, 0, 0, 'imported')
       RETURNING id`,
      [safeOriginalFilename, storedFilename, mimeType || 'application/octet-stream', buffer, buffer.length, totalRows]
    );
    const createdFileId = Number(fileRes.rows[0].id);

    for (const item of preparedRows) {
      const { row } = item;
      const conflictRes = await client.query(
        'SELECT id, roll_number, email, is_active FROM students WHERE LOWER(roll_number) = LOWER($1) OR LOWER(email) = LOWER($2)',
        [row.roll_number, row.email]
      );
      const existing = conflictRes.rows[0] || null;
      if (existing) {
        const reasons = [];
        if (existing.roll_number.toLowerCase() === row.roll_number.toLowerCase()) {
          reasons.push('Roll number already exists in database');
        }
        if (existing.email.toLowerCase() === row.email.toLowerCase()) {
          reasons.push('Email already exists in database');
        }
        if (existing.is_active === 0) {
          reasons.push('Account was previously removed/deactivated');
        }
        conflicts.push({
          rowNumber: row.rowNumber,
          name: row.name,
          roll_number: row.roll_number,
          email: row.email,
          status: 'Duplicate',
          reason: reasons.join('; '),
        });
        if (existing.is_active === 1) {
          await client.query(
            `INSERT INTO student_import_records (import_file_id, student_id, action)
             VALUES ($1, $2, 'duplicate_matched')
             ON CONFLICT (import_file_id, student_id) DO NOTHING`,
            [createdFileId, existing.id]
          );
        }
        continue;
      }

      const insRes = await client.query(
        `INSERT INTO students (roll_number, name, email, password_hash, must_change_password, is_active)
         VALUES ($1, $2, $3, $4, 1, 1)
         RETURNING id`,
        [row.roll_number, row.name, row.email, item.passwordHash]
      );
      const newStudentId = Number(insRes.rows[0].id);
      await client.query(
        `INSERT INTO student_import_records (import_file_id, student_id, action)
         VALUES ($1, $2, 'created')
         ON CONFLICT (import_file_id, student_id) DO NOTHING`,
        [createdFileId, newStudentId]
      );
      imported.push({
        rowNumber: row.rowNumber,
        id: newStudentId,
        name: row.name,
        roll_number: row.roll_number,
        email: row.email,
        status: 'Imported',
      });
    }

    const finalStatus = imported.length > 0 ? 'imported' : 'partial';
    await client.query(
      'UPDATE student_import_files SET imported_count = $1, duplicate_count = $2, status = $3 WHERE id = $4',
      [imported.length, conflicts.length, finalStatus, createdFileId]
    );

    return createdFileId;
  });

  return {
    importFile: {
      id: importFileId,
      original_filename: safeOriginalFilename,
      file_size_bytes: buffer.length,
      status: imported.length > 0 ? 'imported' : 'partial',
    },
    summary: {
      totalRows,
      importedCount: imported.length,
      duplicateCount: conflicts.length,
      invalidCount: 0,
    },
    imported,
    conflicts,
    invalid: [],
  };
}

function escapeLikePattern(term) {
  return term.replace(/[\\%_]/g, '\\$&');
}

/**
 * Returns paginated active registered students without exposing password_hash.
 */
async function listStudents({ search = '', page = 1, limit = 10 } = {}) {
  const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 10));
  const offset = (safePage - 1) * safeLimit;
  const trimmedSearch = typeof search === 'string' ? search.trim() : '';

  if (trimmedSearch) {
    const pattern = `%${escapeLikePattern(trimmedSearch)}%`;
    const [countRow, students] = await Promise.all([
      queryOne(
        `SELECT COUNT(*)::int AS total
         FROM students
         WHERE is_active = 1
           AND (name ILIKE $1 ESCAPE '\\'
             OR roll_number ILIKE $1 ESCAPE '\\'
             OR email ILIKE $1 ESCAPE '\\')`,
        [pattern]
      ),
      queryAll(
        `SELECT ${SAFE_STUDENT_COLUMNS},
                (SELECT COUNT(*)::int FROM exam_attempts ea WHERE ea.student_id = students.id) AS attempt_count,
                (SELECT COUNT(*)::int FROM exam_attempts ea WHERE ea.student_id = students.id AND ea.status = 'in_progress') AS active_attempt_count
         FROM students
         WHERE is_active = 1
           AND (name ILIKE $1 ESCAPE '\\'
             OR roll_number ILIKE $1 ESCAPE '\\'
             OR email ILIKE $1 ESCAPE '\\')
         ORDER BY id DESC
         LIMIT $2 OFFSET $3`,
        [pattern, safeLimit, offset]
      ),
    ]);

    const total = Number(countRow ? countRow.total : 0);
    return {
      students,
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  }

  const [countRow, students] = await Promise.all([
    queryOne('SELECT COUNT(*)::int AS total FROM students WHERE is_active = 1'),
    queryAll(
      `SELECT ${SAFE_STUDENT_COLUMNS},
              (SELECT COUNT(*)::int FROM exam_attempts ea WHERE ea.student_id = students.id) AS attempt_count,
              (SELECT COUNT(*)::int FROM exam_attempts ea WHERE ea.student_id = students.id AND ea.status = 'in_progress') AS active_attempt_count
       FROM students
       WHERE is_active = 1
       ORDER BY id DESC
       LIMIT $1 OFFSET $2`,
      [safeLimit, offset]
    ),
  ]);

  const total = Number(countRow ? countRow.total : 0);
  return {
    students,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

async function getStudentCount() {
  const row = await queryOne('SELECT COUNT(*)::int AS total FROM students WHERE is_active = 1');
  return Number(row ? row.total : 0);
}

module.exports = {
  REQUIRED_COLUMNS,
  validateActualFileFormat,
  validateRosterRows,
  importStudentsFromFile,
  listStudents,
  getStudentCount,
};
