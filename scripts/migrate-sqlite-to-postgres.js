require('dotenv').config();

const fs = require('fs');
const path = require('path');
const { DatabaseSync, backup: sqliteOnlineBackup } = require('node:sqlite');

function getPgDb() {
  return require('../config/database');
}

const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_SQLITE_PATH = path.join(ROOT_DIR, 'database', 'hits_quiz.db');
const BACKUP_DIR = path.join(ROOT_DIR, 'backups');
const ROSTER_UPLOAD_DIR = path.join(ROOT_DIR, 'uploads', 'rosters');

const DATA_TABLES = [
  'admins',
  'students',
  'student_import_files',
  'student_import_records',
  'question_sets',
  'quizzes',
  'questions',
  'quiz_questions',
  'quiz_question_sets',
  'exam_attempts',
  'student_answers',
  'exam_attempt_questions',
  'exam_results',
  'question_evaluations',
  'exam_violations',
];

function normalizeText(value) {
  return String(value ?? '').trim();
}

function normalizeLower(value) {
  return normalizeText(value).toLowerCase();
}

function parseIsoOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const dt = new Date(value);
  return Number.isNaN(dt.getTime()) ? String(value) : dt.toISOString();
}

function guessMimeType(filename) {
  const ext = path.extname(String(filename || '')).toLowerCase();
  if (ext === '.csv') return 'text/csv';
  if (ext === '.xlsx') return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (ext === '.xls') return 'application/vnd.ms-excel';
  return 'application/octet-stream';
}

function resolveOptionalRosterFileBuffer(storedFilename) {
  if (!storedFilename) return null;
  const safeName = path.basename(String(storedFilename));
  const fullPath = path.join(ROSTER_UPLOAD_DIR, safeName);
  if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
    return fs.readFileSync(fullPath);
  }
  return null;
}

function getSqliteCountsAndIntegrity(sqliteDb) {
  const integrityRow = sqliteDb.prepare('PRAGMA integrity_check').get();
  const integrity = integrityRow ? integrityRow.integrity_check : 'unknown';
  if (integrity !== 'ok') {
    throw new Error(`Source SQLite PRAGMA integrity_check failed: ${integrity}`);
  }

  const counts = {};
  for (const table of DATA_TABLES) {
    const exists = sqliteDb
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(table);
    if (!exists) {
      counts[table] = 0;
      continue;
    }
    const row = sqliteDb.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get();
    counts[table] = Number(row.cnt || 0);
  }

  return { integrity, counts };
}

async function createFreshVerifiedBackup(sqliteDb) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(BACKUP_DIR, `hits_quiz_backup_pre_neon_${stamp}.db`);

  await sqliteOnlineBackup(sqliteDb, backupPath);

  const verifyDb = new DatabaseSync(backupPath, { readOnly: true });
  try {
    const check = verifyDb.prepare('PRAGMA integrity_check').get();
    if (!check || check.integrity_check !== 'ok') {
      throw new Error(
        `Fresh backup integrity check failed: ${check ? check.integrity_check : 'unknown'}`
      );
    }
  } finally {
    verifyDb.close();
  }

  const stat = fs.statSync(backupPath);
  return {
    backupPath,
    sizeBytes: stat.size,
  };
}

function readAllSqliteRows(sqliteDb, table) {
  const exists = sqliteDb
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(table);
  if (!exists) return [];
  return sqliteDb.prepare(`SELECT * FROM ${table} ORDER BY id ASC`).all();
}

function recordConflict(conflicts, table, rowId, reason) {
  conflicts.push({ table, id: rowId, reason });
}

async function detectAllConflicts(sqliteDb, queryFn) {
  const conflicts = [];

  // 1. admins
  for (const row of readAllSqliteRows(sqliteDb, 'admins')) {
    const byId = (await queryFn('SELECT id, username FROM admins WHERE id = $1', [row.id])).rows[0];
    const byName = (
      await queryFn('SELECT id, username FROM admins WHERE LOWER(username) = LOWER($1)', [row.username])
    ).rows[0];
    if (byId && normalizeLower(byId.username) !== normalizeLower(row.username)) {
      recordConflict(conflicts, 'admins', row.id, `Existing id=${row.id} has different username "${byId.username}" vs SQLite "${row.username}".`);
    } else if (byName && Number(byName.id) !== Number(row.id)) {
      recordConflict(conflicts, 'admins', row.id, `Username "${row.username}" already exists under PostgreSQL id=${byName.id}.`);
    }
  }

  // 2. students
  for (const row of readAllSqliteRows(sqliteDb, 'students')) {
    const byId = (await queryFn('SELECT id, roll_number, email FROM students WHERE id = $1', [row.id])).rows[0];
    const byRoll = (
      await queryFn('SELECT id, roll_number FROM students WHERE LOWER(roll_number) = LOWER($1)', [row.roll_number])
    ).rows[0];
    const byEmail = (
      await queryFn('SELECT id, email FROM students WHERE LOWER(email) = LOWER($1)', [row.email])
    ).rows[0];

    if (
      byId &&
      (normalizeLower(byId.roll_number) !== normalizeLower(row.roll_number) ||
        normalizeLower(byId.email) !== normalizeLower(row.email))
    ) {
      recordConflict(
        conflicts,
        'students',
        row.id,
        `Existing id=${row.id} (${byId.roll_number} / ${byId.email}) differs from SQLite (${row.roll_number} / ${row.email}).`
      );
    } else if (byRoll && Number(byRoll.id) !== Number(row.id)) {
      recordConflict(conflicts, 'students', row.id, `Roll number "${row.roll_number}" already exists under PostgreSQL id=${byRoll.id}.`);
    } else if (byEmail && Number(byEmail.id) !== Number(row.id)) {
      recordConflict(conflicts, 'students', row.id, `Email "${row.email}" already exists under PostgreSQL id=${byEmail.id}.`);
    }
  }

  // 3. Generic id-checked tables + natural key verification
  const idCheckConfigs = [
    {
      table: 'student_import_files',
      cols: 'id, original_filename, stored_filename',
      matches: (pg, sq) =>
        pg.original_filename === sq.original_filename && pg.stored_filename === sq.stored_filename,
    },
    {
      table: 'student_import_records',
      cols: 'id, import_file_id, student_id',
      matches: (pg, sq) =>
        Number(pg.import_file_id) === Number(sq.import_file_id) &&
        Number(pg.student_id) === Number(sq.student_id),
    },
    {
      table: 'question_sets',
      cols: 'id, title',
      matches: (pg, sq) => normalizeText(pg.title) === normalizeText(sq.title),
    },
    {
      table: 'quizzes',
      cols: 'id, title',
      matches: (pg, sq) => normalizeText(pg.title) === normalizeText(sq.title),
    },
    {
      table: 'questions',
      cols: 'id, question_text',
      matches: (pg, sq) => normalizeText(pg.question_text) === normalizeText(sq.question_text),
    },
    {
      table: 'quiz_questions',
      cols: 'id, quiz_id, question_id',
      matches: (pg, sq) =>
        Number(pg.quiz_id) === Number(sq.quiz_id) && Number(pg.question_id) === Number(sq.question_id),
    },
    {
      table: 'quiz_question_sets',
      cols: 'id, quiz_id, question_set_id',
      matches: (pg, sq) =>
        Number(pg.quiz_id) === Number(sq.quiz_id) &&
        Number(pg.question_set_id) === Number(sq.question_set_id),
    },
    {
      table: 'exam_attempts',
      cols: 'id, student_id, quiz_id',
      matches: (pg, sq) =>
        Number(pg.student_id) === Number(sq.student_id) && Number(pg.quiz_id) === Number(sq.quiz_id),
    },
    {
      table: 'student_answers',
      cols: 'id, attempt_id, question_id',
      matches: (pg, sq) =>
        Number(pg.attempt_id) === Number(sq.attempt_id) && Number(pg.question_id) === Number(sq.question_id),
    },
    {
      table: 'exam_attempt_questions',
      cols: 'id, attempt_id, question_id, question_order',
      matches: (pg, sq) =>
        Number(pg.attempt_id) === Number(sq.attempt_id) &&
        Number(pg.question_id) === Number(sq.question_id) &&
        Number(pg.question_order) === Number(sq.question_order),
    },
    {
      table: 'exam_results',
      cols: 'id, attempt_id, student_id, quiz_id',
      matches: (pg, sq) =>
        Number(pg.attempt_id) === Number(sq.attempt_id) &&
        Number(pg.student_id) === Number(sq.student_id) &&
        Number(pg.quiz_id) === Number(sq.quiz_id),
    },
    {
      table: 'question_evaluations',
      cols: 'id, result_id, attempt_id, question_id',
      matches: (pg, sq) =>
        Number(pg.result_id) === Number(sq.result_id) &&
        Number(pg.attempt_id) === Number(sq.attempt_id) &&
        Number(pg.question_id) === Number(sq.question_id),
    },
    {
      table: 'exam_violations',
      cols: 'id, attempt_id, student_id, violation_type',
      matches: (pg, sq) =>
        Number(pg.attempt_id) === Number(sq.attempt_id) &&
        Number(pg.student_id) === Number(sq.student_id) &&
        pg.violation_type === sq.violation_type,
    },
  ];

  for (const cfg of idCheckConfigs) {
    for (const row of readAllSqliteRows(sqliteDb, cfg.table)) {
      const existing = (
        await queryFn(`SELECT ${cfg.cols} FROM ${cfg.table} WHERE id = $1`, [row.id])
      ).rows[0];
      if (existing && !cfg.matches(existing, row)) {
        recordConflict(
          conflicts,
          cfg.table,
          row.id,
          `Existing PostgreSQL record id=${row.id} does not match SQLite source row.`
        );
      }
    }
  }

  return conflicts;
}

async function migrateTableRows(client, table, rows, insertFn, stats) {
  stats[table] = { source: rows.length, inserted: 0, skippedExisting: 0 };
  for (const row of rows) {
    const existing = (await client.query(`SELECT id FROM ${table} WHERE id = $1`, [row.id])).rows[0];
    if (existing) {
      stats[table].skippedExisting += 1;
      continue;
    }
    await insertFn(row);
    stats[table].inserted += 1;
  }
}

async function verifyForeignKeysAndRelationships(queryFn) {
  const fkChecks = [
    {
      name: 'student_import_records -> student_import_files / students',
      sql: `SELECT COUNT(*)::int AS orphans FROM student_import_records sir
            LEFT JOIN student_import_files sif ON sif.id = sir.import_file_id
            LEFT JOIN students s ON s.id = sir.student_id
            WHERE sif.id IS NULL OR s.id IS NULL`,
    },
    {
      name: 'questions -> quizzes / question_sets (when non-null)',
      sql: `SELECT COUNT(*)::int AS orphans FROM questions q
            LEFT JOIN quizzes qz ON qz.id = q.quiz_id
            LEFT JOIN question_sets qs ON qs.id = q.question_set_id
            WHERE (q.quiz_id IS NOT NULL AND qz.id IS NULL)
               OR (q.question_set_id IS NOT NULL AND qs.id IS NULL)`,
    },
    {
      name: 'quiz_questions -> quizzes / questions',
      sql: `SELECT COUNT(*)::int AS orphans FROM quiz_questions qq
            LEFT JOIN quizzes qz ON qz.id = qq.quiz_id
            LEFT JOIN questions q ON q.id = qq.question_id
            WHERE qz.id IS NULL OR q.id IS NULL`,
    },
    {
      name: 'quiz_question_sets -> quizzes / question_sets',
      sql: `SELECT COUNT(*)::int AS orphans FROM quiz_question_sets qqs
            LEFT JOIN quizzes qz ON qz.id = qqs.quiz_id
            LEFT JOIN question_sets qs ON qs.id = qqs.question_set_id
            WHERE qz.id IS NULL OR qs.id IS NULL`,
    },
    {
      name: 'exam_attempts -> students / quizzes',
      sql: `SELECT COUNT(*)::int AS orphans FROM exam_attempts ea
            LEFT JOIN students s ON s.id = ea.student_id
            LEFT JOIN quizzes qz ON qz.id = ea.quiz_id
            WHERE s.id IS NULL OR qz.id IS NULL`,
    },
    {
      name: 'student_answers -> exam_attempts / questions',
      sql: `SELECT COUNT(*)::int AS orphans FROM student_answers sa
            LEFT JOIN exam_attempts ea ON ea.id = sa.attempt_id
            LEFT JOIN questions q ON q.id = sa.question_id
            WHERE ea.id IS NULL OR q.id IS NULL`,
    },
    {
      name: 'exam_attempt_questions -> exam_attempts / questions',
      sql: `SELECT COUNT(*)::int AS orphans FROM exam_attempt_questions eaq
            LEFT JOIN exam_attempts ea ON ea.id = eaq.attempt_id
            LEFT JOIN questions q ON q.id = eaq.question_id
            WHERE ea.id IS NULL OR q.id IS NULL`,
    },
    {
      name: 'exam_results -> exam_attempts / students / quizzes',
      sql: `SELECT COUNT(*)::int AS orphans FROM exam_results er
            LEFT JOIN exam_attempts ea ON ea.id = er.attempt_id
            LEFT JOIN students s ON s.id = er.student_id
            LEFT JOIN quizzes qz ON qz.id = er.quiz_id
            WHERE ea.id IS NULL OR s.id IS NULL OR qz.id IS NULL`,
    },
    {
      name: 'question_evaluations -> exam_results / exam_attempts / questions',
      sql: `SELECT COUNT(*)::int AS orphans FROM question_evaluations qe
            LEFT JOIN exam_results er ON er.id = qe.result_id
            LEFT JOIN exam_attempts ea ON ea.id = qe.attempt_id
            LEFT JOIN questions q ON q.id = qe.question_id
            WHERE er.id IS NULL OR ea.id IS NULL OR q.id IS NULL`,
    },
    {
      name: 'exam_violations -> students / exam_attempts',
      sql: `SELECT COUNT(*)::int AS orphans FROM exam_violations ev
            LEFT JOIN students s ON s.id = ev.student_id
            LEFT JOIN exam_attempts ea ON ea.id = ev.attempt_id
            WHERE s.id IS NULL OR ea.id IS NULL`,
    },
  ];

  const results = [];
  for (const check of fkChecks) {
    const row = (await queryFn(check.sql)).rows[0];
    results.push({ name: check.name, orphans: Number(row.orphans || 0) });
  }
  return results;
}

async function main() {
  const args = process.argv.slice(2);
  const executeMode = args.includes('--execute');
  const dryRunMode = !executeMode;

  if (!fs.existsSync(DEFAULT_SQLITE_PATH)) {
    throw new Error(`Source SQLite database not found at ${DEFAULT_SQLITE_PATH}`);
  }

  // Always open source SQLite database strictly READ-ONLY.
  const sqliteDb = new DatabaseSync(DEFAULT_SQLITE_PATH, { readOnly: true });

  let pgDb = null;
  try {
    const { integrity, counts: sourceCounts } = getSqliteCountsAndIntegrity(sqliteDb);
    console.log('=== Source SQLite Inspection (READ-ONLY) ===');
    console.log(`Source Path : ${DEFAULT_SQLITE_PATH}`);
    console.log(`Integrity   : ${integrity}`);
    console.log('Source Rows :', JSON.stringify(sourceCounts));

    const hasPostgresConfigured =
      process.env.USE_PGLITE === 'true' ||
      (process.env.DATABASE_URL &&
        process.env.DATABASE_URL.trim() &&
        !/USER:PASSWORD@HOST/i.test(process.env.DATABASE_URL));

    if (dryRunMode) {
      if (!hasPostgresConfigured) {
        console.log(
          '\n[DRY-RUN] DATABASE_URL is not configured yet. SQLite source verified cleanly; PostgreSQL conflict check skipped.'
        );
        console.log('Re-run with `--execute` once DATABASE_URL is set in .env to run the migration.');
        return;
      }

      pgDb = getPgDb();
      await pgDb.initializeDatabase();
      const conflicts = await detectAllConflicts(sqliteDb, (sql, params) => pgDb.pool.query(sql, params));
      const destCounts = {};
      for (const table of DATA_TABLES) {
        const r = await pgDb.queryOne(`SELECT COUNT(*)::int AS cnt FROM ${table}`);
        destCounts[table] = Number(r.cnt || 0);
      }

      console.log('\n=== [DRY-RUN] PostgreSQL Preflight Results (NO WRITES PERFORMED) ===');
      console.log('Destination Rows :', JSON.stringify(destCounts));
      console.log(`Conflicts Found  : ${conflicts.length}`);
      if (conflicts.length > 0) {
        console.log('Conflict Details :', JSON.stringify(conflicts, null, 2));
        process.exitCode = 1;
      } else {
        console.log('DRY_RUN_OK: Ready to migrate safely. Run with `--execute` when ready.');
      }
      return;
    }

    if (!hasPostgresConfigured) {
      throw new Error(
        'Cannot run `--execute`: configure DATABASE_URL in .env before running PostgreSQL migration.'
      );
    }

    // Step 1: Fresh verified SQLite backup BEFORE touching PostgreSQL
    const freshBackup = await createFreshVerifiedBackup(sqliteDb);
    console.log(`\nFresh SQLite backup created & verified: ${freshBackup.backupPath} (${freshBackup.sizeBytes} bytes)`);

    // Step 2: Ensure PostgreSQL schema exists
    pgDb = getPgDb();
    await pgDb.initializeDatabase();

    // Step 3: Run conflict detection + dependency-ordered migration in a single transaction
    const stats = {};
    const destCounts = {};
    let fkChecks = [];
    let verificationSummary = {};

    await pgDb.withTransaction(async (client) => {
      const conflicts = await detectAllConflicts(sqliteDb, (sql, params) => client.query(sql, params));
      if (conflicts.length > 0) {
        throw new Error(
          `Aborting migration to avoid overwriting existing PostgreSQL records. Conflicts detected: ${JSON.stringify(conflicts)}`
        );
      }

      // 1. admins
      await migrateTableRows(
        client,
        'admins',
        readAllSqliteRows(sqliteDb, 'admins'),
        (r) =>
          client.query(
            `INSERT INTO admins (id, username, password_hash, created_at)
             VALUES ($1, $2, $3, COALESCE($4::timestamptz, NOW()))`,
            [r.id, r.username, r.password_hash, parseIsoOrNull(r.created_at)]
          ),
        stats
      );

      // 2. students (preserve active, inactive/soft-deleted, and password_hash)
      await migrateTableRows(
        client,
        'students',
        readAllSqliteRows(sqliteDb, 'students'),
        (r) =>
          client.query(
            `INSERT INTO students
               (id, roll_number, name, email, password_hash, must_change_password, is_active, deleted_at, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, COALESCE($9::timestamptz, NOW()))`,
            [
              r.id,
              r.roll_number,
              r.name,
              r.email,
              r.password_hash ?? null,
              Number(r.must_change_password ?? 1),
              Number(r.is_active ?? 1),
              parseIsoOrNull(r.deleted_at),
              parseIsoOrNull(r.created_at),
            ]
          ),
        stats
      );

      // 3. student_import_files (also attach file_content BYTEA if local file exists)
      await migrateTableRows(
        client,
        'student_import_files',
        readAllSqliteRows(sqliteDb, 'student_import_files'),
        (r) => {
          const buf = resolveOptionalRosterFileBuffer(r.stored_filename);
          return client.query(
            `INSERT INTO student_import_files
               (id, original_filename, stored_filename, mime_type, file_content, file_size_bytes,
                total_rows, imported_count, duplicate_count, status, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, COALESCE($11::timestamptz, NOW()))`,
            [
              r.id,
              r.original_filename,
              r.stored_filename,
              r.mime_type || guessMimeType(r.original_filename),
              buf,
              Number(r.file_size_bytes || (buf ? buf.length : 0)),
              Number(r.total_rows || 0),
              Number(r.imported_count || 0),
              Number(r.duplicate_count || 0),
              r.status || 'imported',
              parseIsoOrNull(r.created_at),
            ]
          );
        },
        stats
      );

      // 4. student_import_records
      await migrateTableRows(
        client,
        'student_import_records',
        readAllSqliteRows(sqliteDb, 'student_import_records'),
        (r) =>
          client.query(
            `INSERT INTO student_import_records (id, import_file_id, student_id, action)
             VALUES ($1, $2, $3, $4)`,
            [r.id, r.import_file_id, r.student_id, r.action]
          ),
        stats
      );

      // 5. question_sets
      await migrateTableRows(
        client,
        'question_sets',
        readAllSqliteRows(sqliteDb, 'question_sets'),
        (r) =>
          client.query(
            `INSERT INTO question_sets (id, title, description, is_archived, created_at, updated_at)
             VALUES ($1, $2, $3, $4, COALESCE($5::timestamptz, NOW()), COALESCE($6::timestamptz, NOW()))`,
            [
              r.id,
              r.title,
              r.description ?? '',
              Number(r.is_archived ?? 0),
              parseIsoOrNull(r.created_at),
              parseIsoOrNull(r.updated_at),
            ]
          ),
        stats
      );

      // 6. quizzes
      await migrateTableRows(
        client,
        'quizzes',
        readAllSqliteRows(sqliteDb, 'quizzes'),
        (r) =>
          client.query(
            `INSERT INTO quizzes
               (id, title, description, duration_minutes, total_questions, marks_per_question, total_marks,
                status, allow_multiple_attempts, max_attempts, results_released, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, COALESCE($12::timestamptz, NOW()))`,
            [
              r.id,
              r.title,
              r.description ?? '',
              Number(r.duration_minutes),
              Number(r.total_questions || 0),
              r.marks_per_question ?? null,
              Number(r.total_marks || 0),
              r.status || 'draft',
              Number(r.allow_multiple_attempts ?? 0),
              Number(r.max_attempts ?? 1),
              Number(r.results_released ?? 0),
              parseIsoOrNull(r.created_at),
            ]
          ),
        stats
      );

      // 7. questions
      await migrateTableRows(
        client,
        'questions',
        readAllSqliteRows(sqliteDb, 'questions'),
        (r) =>
          client.query(
            `INSERT INTO questions
               (id, quiz_id, question_set_id, question_text, option_a, option_b, option_c, option_d,
                correct_answer, marks, status, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, COALESCE($12::timestamptz, NOW()))`,
            [
              r.id,
              r.quiz_id ?? null,
              r.question_set_id ?? null,
              r.question_text,
              r.option_a,
              r.option_b,
              r.option_c,
              r.option_d,
              r.correct_answer,
              Number(r.marks || 1),
              r.status || 'approved',
              parseIsoOrNull(r.created_at),
            ]
          ),
        stats
      );

      // 8. quiz_questions
      await migrateTableRows(
        client,
        'quiz_questions',
        readAllSqliteRows(sqliteDb, 'quiz_questions'),
        (r) =>
          client.query(
            `INSERT INTO quiz_questions (id, quiz_id, question_id)
             VALUES ($1, $2, $3)`,
            [r.id, r.quiz_id, r.question_id]
          ),
        stats
      );

      // 9. quiz_question_sets
      await migrateTableRows(
        client,
        'quiz_question_sets',
        readAllSqliteRows(sqliteDb, 'quiz_question_sets'),
        (r) =>
          client.query(
            `INSERT INTO quiz_question_sets (id, quiz_id, question_set_id)
             VALUES ($1, $2, $3)`,
            [r.id, r.quiz_id, r.question_set_id]
          ),
        stats
      );

      // 10. exam_attempts
      await migrateTableRows(
        client,
        'exam_attempts',
        readAllSqliteRows(sqliteDb, 'exam_attempts'),
        (r) =>
          client.query(
            `INSERT INTO exam_attempts
               (id, student_id, quiz_id, started_at, expires_at, submitted_at, score, status, violation_count)
             VALUES ($1, $2, $3, COALESCE($4::timestamptz, NOW()), $5::timestamptz, $6::timestamptz, $7, $8, $9)`,
            [
              r.id,
              r.student_id,
              r.quiz_id,
              parseIsoOrNull(r.started_at),
              parseIsoOrNull(r.expires_at),
              parseIsoOrNull(r.submitted_at),
              Number(r.score || 0),
              r.status,
              Number(r.violation_count || 0),
            ]
          ),
        stats
      );

      // 11. student_answers
      await migrateTableRows(
        client,
        'student_answers',
        readAllSqliteRows(sqliteDb, 'student_answers'),
        (r) =>
          client.query(
            `INSERT INTO student_answers (id, attempt_id, question_id, selected_answer, answered_at)
             VALUES ($1, $2, $3, $4, $5::timestamptz)`,
            [r.id, r.attempt_id, r.question_id, r.selected_answer ?? null, parseIsoOrNull(r.answered_at)]
          ),
        stats
      );

      // 12. exam_attempt_questions
      await migrateTableRows(
        client,
        'exam_attempt_questions',
        readAllSqliteRows(sqliteDb, 'exam_attempt_questions'),
        (r) =>
          client.query(
            `INSERT INTO exam_attempt_questions (id, attempt_id, question_id, question_order, option_order)
             VALUES ($1, $2, $3, $4, $5)`,
            [r.id, r.attempt_id, r.question_id, Number(r.question_order), r.option_order]
          ),
        stats
      );

      // 13. exam_results
      await migrateTableRows(
        client,
        'exam_results',
        readAllSqliteRows(sqliteDb, 'exam_results'),
        (r) =>
          client.query(
            `INSERT INTO exam_results
               (id, attempt_id, student_id, quiz_id, total_questions, correct_count, wrong_count,
                unanswered_count, total_marks, marks_obtained, percentage, attempt_status,
                submitted_at, evaluated_at, results_released)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::timestamptz, $14::timestamptz, $15)`,
            [
              r.id,
              r.attempt_id,
              r.student_id,
              r.quiz_id,
              Number(r.total_questions || 0),
              Number(r.correct_count || 0),
              Number(r.wrong_count || 0),
              Number(r.unanswered_count || 0),
              Number(r.total_marks || 0),
              Number(r.marks_obtained || 0),
              Number(r.percentage || 0),
              r.attempt_status,
              parseIsoOrNull(r.submitted_at),
              parseIsoOrNull(r.evaluated_at),
              Number(r.results_released ?? 0),
            ]
          ),
        stats
      );

      // 14. question_evaluations
      await migrateTableRows(
        client,
        'question_evaluations',
        readAllSqliteRows(sqliteDb, 'question_evaluations'),
        (r) =>
          client.query(
            `INSERT INTO question_evaluations
               (id, result_id, student_id, quiz_id, attempt_id, question_id, question_order,
                selected_option_id, correct_option_id, answer_status, marks_awarded, max_marks, evaluated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::timestamptz)`,
            [
              r.id,
              r.result_id,
              r.student_id,
              r.quiz_id,
              r.attempt_id,
              r.question_id,
              Number(r.question_order),
              r.selected_option_id ?? null,
              r.correct_option_id,
              r.answer_status,
              Number(r.marks_awarded || 0),
              Number(r.max_marks || 0),
              parseIsoOrNull(r.evaluated_at),
            ]
          ),
        stats
      );

      // 15. exam_violations
      await migrateTableRows(
        client,
        'exam_violations',
        readAllSqliteRows(sqliteDb, 'exam_violations'),
        (r) =>
          client.query(
            `INSERT INTO exam_violations
               (id, student_id, attempt_id, violation_type, violation_count, severity, details, occurred_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz)`,
            [
              r.id,
              r.student_id,
              r.attempt_id,
              r.violation_type,
              Number(r.violation_count || 0),
              r.severity || 'confirmed',
              r.details ?? '',
              parseIsoOrNull(r.occurred_at),
            ]
          ),
        stats
      );

      // Reset SERIAL sequences so future inserts never collide with migrated PKs
      for (const table of DATA_TABLES) {
        await client.query(
          `SELECT setval(
             pg_get_serial_sequence($1, 'id'),
             COALESCE((SELECT MAX(id) FROM ${table}), 1),
             (SELECT MAX(id) IS NOT NULL FROM ${table})
           )`,
          [table]
        );
      }

      // Post-migration row counts & semantic verification inside transaction before commit
      for (const table of DATA_TABLES) {
        const cntRow = (await client.query(`SELECT COUNT(*)::int AS cnt FROM ${table}`)).rows[0];
        destCounts[table] = Number(cntRow.cnt || 0);
        if (destCounts[table] < sourceCounts[table]) {
          throw new Error(
            `Row count mismatch for "${table}": destination=${destCounts[table]} < source=${sourceCounts[table]}. Rolling back.`
          );
        }
      }

      fkChecks = await verifyForeignKeysAndRelationships((sql, params) => client.query(sql, params));
      const orphanTotal = fkChecks.reduce((sum, item) => sum + item.orphans, 0);
      if (orphanTotal > 0) {
        throw new Error(`Foreign-key orphan check failed: ${JSON.stringify(fkChecks)}`);
      }

      const studentAuthStats = (
        await client.query(`
          SELECT
            COUNT(*)::int AS total_students,
            COUNT(*) FILTER (WHERE is_active = 1)::int AS active_students,
            COUNT(*) FILTER (WHERE is_active = 0)::int AS soft_deleted_students,
            COUNT(*) FILTER (WHERE password_hash IS NOT NULL AND password_hash <> '')::int AS students_with_hash
          FROM students
        `)
      ).rows[0];

      const assignmentStats = (
        await client.query(`
          SELECT
            (SELECT COUNT(*)::int FROM quiz_questions) AS quiz_question_links,
            (SELECT COUNT(*)::int FROM quiz_question_sets) AS quiz_set_links,
            (SELECT COUNT(*)::int FROM exam_attempt_questions) AS attempt_question_links,
            (SELECT COUNT(*)::int FROM exam_results) AS historical_results,
            (SELECT COUNT(*)::int FROM question_evaluations) AS question_evaluations
        `)
      ).rows[0];

      verificationSummary = {
        studentAuthStats,
        assignmentStats,
      };
    });

    console.log('\n=== SQLite -> PostgreSQL Migration Report ===');
    console.log(`Fresh Backup       : ${freshBackup.backupPath}`);
    console.log('Per-Table Migration:', JSON.stringify(stats, null, 2));
    console.log('Destination Counts :', JSON.stringify(destCounts));
    console.log('Foreign Key Checks :', JSON.stringify(fkChecks));
    console.log('Data Verification  :', JSON.stringify(verificationSummary, null, 2));
    console.log('MIGRATION_SUCCESS');
  } finally {
    sqliteDb.close();
    if (pgDb) {
      await pgDb.closeDatabase().catch(() => {});
    }
  }
}

main().catch((err) => {
  console.error('MIGRATION_FAILED:', err.message);
  process.exit(1);
});
