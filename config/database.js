const { Pool } = require('pg');
const { createRequire } = require('module');

const SAFE_STUDENT_COLUMNS =
  "id, roll_number, name, email, must_change_password, CASE WHEN password_hash IS NULL THEN 'Imported' ELSE 'Active' END AS account_status, created_at";
const SAFE_QUESTION_COLUMNS =
  'id, quiz_id, question_text, option_a, option_b, option_c, option_d, marks';

function shouldUseSsl(connectionString) {
  if (!connectionString) return false;
  const mode = String(process.env.PGSSLMODE || '').trim().toLowerCase();
  if (mode === 'disable') return false;
  if (mode === 'require' || mode === 'verify-full') return true;
  if (/sslmode=disable/i.test(connectionString)) return false;
  if (/localhost|127\.0\.0\.1|::1/i.test(connectionString)) return false;
  return true;
}

/**
 * Wraps @electric-sql/pglite in a pg.Pool-compatible interface strictly for local
 * in-memory/file test execution when USE_PGLITE=true (never used in production).
 */
function createPglitePoolAdapter() {
  const dynamicRequire = createRequire(__filename);
  const pglitePkg = ['@electric-sql', 'pglite'].join('/');
  const { PGlite } = dynamicRequire(pglitePkg);
  const dataDir = process.env.PGLITE_DATA_DIR || undefined;
  const pglite = new PGlite(dataDir);
  let lockChain = Promise.resolve();

  async function runSerialized(fn) {
    const prev = lockChain;
    let release;
    lockChain = new Promise((res) => {
      release = res;
    });
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  let txDepth = 0;

  async function execSingleOrMulti(text, params) {
    const sqlText = typeof text === 'string' ? text : text && text.text ? text.text : '';
    const sqlParams =
      Array.isArray(params) && params.length > 0
        ? params
        : text && Array.isArray(text.values)
          ? text.values
          : [];

    if (sqlParams.length === 0) {
      const trimmed = sqlText.trim();
      const firstSemi = trimmed.indexOf(';');
      if (firstSemi !== -1 && firstSemi < trimmed.length - 1) {
        const results = await pglite.exec(sqlText);
        const last = Array.isArray(results) && results.length > 0 ? results[results.length - 1] : null;
        return {
          rows: last && Array.isArray(last.rows) ? last.rows : [],
          rowCount: last && typeof last.affectedRows === 'number' ? last.affectedRows : 0,
        };
      }
    }

    return pglite.query(sqlText, sqlParams);
  }

  function dispatchQuery(text, paramsOrCb, maybeCb, allowSerialize) {
    let params = [];
    let cb = null;
    if (typeof paramsOrCb === 'function') {
      cb = paramsOrCb;
    } else {
      params = Array.isArray(paramsOrCb) ? paramsOrCb : [];
      if (typeof maybeCb === 'function') {
        cb = maybeCb;
      }
    }

    const promise =
      allowSerialize && txDepth === 0
        ? runSerialized(() => execSingleOrMulti(text, params))
        : execSingleOrMulti(text, params);

    if (cb) {
      promise.then(
        (res) => cb(null, res),
        (err) => cb(err)
      );
      return undefined;
    }
    return promise;
  }

  return {
    isPglite: true,
    query(text, paramsOrCb, maybeCb) {
      return dispatchQuery(text, paramsOrCb, maybeCb, true);
    },
    async connect() {
      let releaseOuter;
      const acquired = new Promise((res) => {
        releaseOuter = res;
      });
      const prev = lockChain;
      lockChain = acquired;
      await prev;
      txDepth += 1;

      let released = false;
      return {
        query(text, paramsOrCb, maybeCb) {
          return dispatchQuery(text, paramsOrCb, maybeCb, false);
        },
        release() {
          if (!released) {
            released = true;
            txDepth = Math.max(0, txDepth - 1);
            releaseOuter();
          }
        },
      };
    },
    async end() {
      await pglite.close();
    },
  };
}

function createDatabasePool() {
  if (process.env.USE_PGLITE === 'true' && process.env.NODE_ENV !== 'production') {
    return createPglitePoolAdapter();
  }

  const connectionString = process.env.DATABASE_URL ? process.env.DATABASE_URL.trim() : '';
  if (!connectionString) {
    throw new Error(
      'DATABASE_URL environment variable is required to connect to PostgreSQL (Neon or local PostgreSQL).'
    );
  }

  const useSsl = shouldUseSsl(connectionString);
  const poolConfig = {
    connectionString,
    max: Number.parseInt(process.env.PG_POOL_MAX, 10) || 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  };

  if (useSsl) {
    poolConfig.ssl = {
      rejectUnauthorized: process.env.PGSSL_REJECT_UNAUTHORIZED !== 'false',
    };
  }

  return new Pool(poolConfig);
}

const pool = createDatabasePool();

async function query(text, params = [], client = null) {
  const executor = client || pool;
  return executor.query(text, params);
}

async function queryOne(text, params = [], client = null) {
  const res = await query(text, params, client);
  return res.rows[0] || null;
}

async function queryAll(text, params = [], client = null) {
  const res = await query(text, params, client);
  return res.rows;
}

/**
 * Executes work inside a PostgreSQL transaction (BEGIN / COMMIT / ROLLBACK).
 * If an existing transaction client is provided, reuses it transparently.
 */
async function withTransaction(fn, existingClient = null) {
  if (existingClient) {
    return fn(existingClient);
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback errors after failed connection/transaction
    }
    throw err;
  } finally {
    client.release();
  }
}

let initializePromise = null;

const EXPECTED_SCHEMA_TABLES = [
  'students',
  'admins',
  'student_import_files',
  'student_import_records',
  'quizzes',
  'question_sets',
  'questions',
  'quiz_questions',
  'quiz_question_sets',
  'exam_attempts',
  'student_answers',
  'exam_attempt_questions',
  'exam_results',
  'question_evaluations',
  'exam_violations',
  'session',
  'login_rate_limits',
];

const EXPECTED_MIGRATION_COLUMNS = [
  ['quizzes', 'timer_mode'],
  ['quizzes', 'per_question_seconds'],
  ['quizzes', 'review_period_seconds'],
  ['exam_attempts', 'timer_mode'],
  ['exam_attempts', 'per_question_seconds'],
  ['exam_attempts', 'review_period_seconds'],
  ['exam_attempts', 'current_phase'],
  ['exam_attempts', 'current_question_order'],
  ['exam_attempts', 'phase_started_at'],
  ['exam_attempts', 'phase_expires_at'],
  ['exam_attempts', 'review_started_at'],
  ['exam_attempts', 'review_expires_at'],
  ['exam_attempt_questions', 'started_at'],
  ['exam_attempt_questions', 'expires_at'],
  ['exam_attempt_questions', 'completed_at'],
];

async function initializeDatabase() {
  if (initializePromise) {
    return initializePromise;
  }

  initializePromise = (async () => {
    const existingRes = await queryOne(
      `SELECT COUNT(*)::int AS cnt
       FROM pg_tables
       WHERE schemaname = current_schema()
         AND tablename = ANY($1::text[])`,
      [EXPECTED_SCHEMA_TABLES]
    );
    if (existingRes && existingRes.cnt === EXPECTED_SCHEMA_TABLES.length) {
      const migrationPairs = EXPECTED_MIGRATION_COLUMNS.map(([t, c]) => `${t}.${c}`);
      const colsRes = await queryOne(
        `SELECT COUNT(*)::int AS cnt
         FROM information_schema.columns
         WHERE table_schema = current_schema()
           AND (table_name || '.' || column_name) = ANY($1::text[])`,
        [migrationPairs]
      );
      if (colsRes && colsRes.cnt === migrationPairs.length) {
        return;
      }
    }

    await withTransaction(async (client) => {
      await client.query(`
        CREATE TABLE IF NOT EXISTS students (
          id SERIAL PRIMARY KEY,
          roll_number TEXT NOT NULL,
          name TEXT NOT NULL,
          email TEXT NOT NULL,
          password_hash TEXT,
          must_change_password SMALLINT NOT NULL DEFAULT 1 CHECK (must_change_password IN (0, 1)),
          is_active SMALLINT NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
          deleted_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_students_roll_lower ON students (LOWER(roll_number));
        CREATE UNIQUE INDEX IF NOT EXISTS idx_students_email_lower ON students (LOWER(email));
        CREATE INDEX IF NOT EXISTS idx_students_is_active ON students(is_active);

        CREATE TABLE IF NOT EXISTS admins (
          id SERIAL PRIMARY KEY,
          username TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_admins_username_lower ON admins (LOWER(username));

        CREATE TABLE IF NOT EXISTS student_import_files (
          id SERIAL PRIMARY KEY,
          original_filename TEXT NOT NULL,
          stored_filename TEXT NOT NULL,
          mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
          file_content BYTEA,
          file_size_bytes INTEGER NOT NULL DEFAULT 0,
          total_rows INTEGER NOT NULL DEFAULT 0,
          imported_count INTEGER NOT NULL DEFAULT 0,
          duplicate_count INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'imported' CHECK (status IN ('imported', 'partial', 'deleted')),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS student_import_records (
          id SERIAL PRIMARY KEY,
          import_file_id INTEGER NOT NULL REFERENCES student_import_files(id) ON DELETE CASCADE,
          student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
          action TEXT NOT NULL CHECK (action IN ('created', 'duplicate_matched')),
          UNIQUE (import_file_id, student_id)
        );

        CREATE INDEX IF NOT EXISTS idx_student_import_records_import ON student_import_records(import_file_id);
        CREATE INDEX IF NOT EXISTS idx_student_import_records_student ON student_import_records(student_id);

        CREATE TABLE IF NOT EXISTS quizzes (
          id SERIAL PRIMARY KEY,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
          timer_mode TEXT NOT NULL DEFAULT 'overall' CHECK (timer_mode IN ('overall', 'per_question')),
          per_question_seconds INTEGER NOT NULL DEFAULT 60 CHECK (per_question_seconds > 0),
          review_period_seconds INTEGER NOT NULL DEFAULT 180 CHECK (review_period_seconds > 0),
          total_questions INTEGER NOT NULL DEFAULT 0 CHECK (total_questions >= 0),
          marks_per_question INTEGER CHECK (marks_per_question IS NULL OR marks_per_question >= 1),
          total_marks INTEGER NOT NULL DEFAULT 0 CHECK (total_marks >= 0),
          status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'closed')),
          allow_multiple_attempts SMALLINT NOT NULL DEFAULT 0 CHECK (allow_multiple_attempts IN (0, 1)),
          max_attempts INTEGER NOT NULL DEFAULT 1 CHECK (max_attempts >= 1),
          results_released SMALLINT NOT NULL DEFAULT 0 CHECK (results_released IN (0, 1)),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS question_sets (
          id SERIAL PRIMARY KEY,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          is_archived SMALLINT NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_question_sets_archived ON question_sets(is_archived);

        CREATE TABLE IF NOT EXISTS questions (
          id SERIAL PRIMARY KEY,
          quiz_id INTEGER REFERENCES quizzes(id) ON DELETE SET NULL,
          question_set_id INTEGER REFERENCES question_sets(id) ON DELETE SET NULL,
          question_text TEXT NOT NULL,
          option_a TEXT NOT NULL,
          option_b TEXT NOT NULL,
          option_c TEXT NOT NULL,
          option_d TEXT NOT NULL,
          correct_answer TEXT NOT NULL CHECK (correct_answer IN ('A', 'B', 'C', 'D')),
          marks INTEGER NOT NULL DEFAULT 1 CHECK (marks > 0),
          status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'draft', 'archived')),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS quiz_questions (
          id SERIAL PRIMARY KEY,
          quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
          question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
          UNIQUE (quiz_id, question_id)
        );

        CREATE TABLE IF NOT EXISTS quiz_question_sets (
          id SERIAL PRIMARY KEY,
          quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
          question_set_id INTEGER NOT NULL REFERENCES question_sets(id) ON DELETE CASCADE,
          UNIQUE (quiz_id, question_set_id)
        );

        CREATE TABLE IF NOT EXISTS exam_attempts (
          id SERIAL PRIMARY KEY,
          student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
          quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
          started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          expires_at TIMESTAMPTZ,
          submitted_at TIMESTAMPTZ,
          score DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (score >= 0),
          status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted', 'auto_submitted', 'cancelled')),
          violation_count INTEGER NOT NULL DEFAULT 0 CHECK (violation_count >= 0),
          timer_mode TEXT NOT NULL DEFAULT 'overall' CHECK (timer_mode IN ('overall', 'per_question')),
          per_question_seconds INTEGER NOT NULL DEFAULT 60 CHECK (per_question_seconds > 0),
          review_period_seconds INTEGER NOT NULL DEFAULT 180 CHECK (review_period_seconds > 0),
          current_phase TEXT NOT NULL DEFAULT 'overall' CHECK (current_phase IN ('overall', 'question', 'review')),
          current_question_order INTEGER NOT NULL DEFAULT 1 CHECK (current_question_order >= 1),
          phase_started_at TIMESTAMPTZ,
          phase_expires_at TIMESTAMPTZ,
          review_started_at TIMESTAMPTZ,
          review_expires_at TIMESTAMPTZ
        );

        CREATE TABLE IF NOT EXISTS student_answers (
          id SERIAL PRIMARY KEY,
          attempt_id INTEGER NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
          question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
          selected_answer TEXT CHECK (selected_answer IN ('A', 'B', 'C', 'D') OR selected_answer IS NULL),
          answered_at TIMESTAMPTZ,
          UNIQUE (attempt_id, question_id)
        );

        CREATE TABLE IF NOT EXISTS exam_attempt_questions (
          id SERIAL PRIMARY KEY,
          attempt_id INTEGER NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
          question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
          question_order INTEGER NOT NULL CHECK (question_order >= 1),
          option_order TEXT NOT NULL,
          started_at TIMESTAMPTZ,
          expires_at TIMESTAMPTZ,
          completed_at TIMESTAMPTZ,
          UNIQUE (attempt_id, question_id),
          UNIQUE (attempt_id, question_order)
        );

        CREATE TABLE IF NOT EXISTS exam_results (
          id SERIAL PRIMARY KEY,
          attempt_id INTEGER NOT NULL UNIQUE REFERENCES exam_attempts(id) ON DELETE CASCADE,
          student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
          quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
          total_questions INTEGER NOT NULL CHECK (total_questions >= 0),
          correct_count INTEGER NOT NULL CHECK (correct_count >= 0),
          wrong_count INTEGER NOT NULL CHECK (wrong_count >= 0),
          unanswered_count INTEGER NOT NULL CHECK (unanswered_count >= 0),
          total_marks DOUBLE PRECISION NOT NULL CHECK (total_marks >= 0),
          marks_obtained DOUBLE PRECISION NOT NULL CHECK (marks_obtained >= 0),
          percentage DOUBLE PRECISION NOT NULL CHECK (percentage >= 0),
          attempt_status TEXT NOT NULL CHECK (attempt_status IN ('submitted', 'auto_submitted', 'cancelled')),
          submitted_at TIMESTAMPTZ NOT NULL,
          evaluated_at TIMESTAMPTZ NOT NULL,
          results_released SMALLINT NOT NULL DEFAULT 0 CHECK (results_released IN (0, 1))
        );

        CREATE TABLE IF NOT EXISTS question_evaluations (
          id SERIAL PRIMARY KEY,
          result_id INTEGER NOT NULL REFERENCES exam_results(id) ON DELETE CASCADE,
          student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
          quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
          attempt_id INTEGER NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
          question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
          question_order INTEGER NOT NULL CHECK (question_order >= 1),
          selected_option_id TEXT CHECK (selected_option_id IN ('A', 'B', 'C', 'D') OR selected_option_id IS NULL),
          correct_option_id TEXT NOT NULL CHECK (correct_option_id IN ('A', 'B', 'C', 'D')),
          answer_status TEXT NOT NULL CHECK (answer_status IN ('correct', 'wrong', 'unanswered')),
          marks_awarded DOUBLE PRECISION NOT NULL CHECK (marks_awarded >= 0),
          max_marks DOUBLE PRECISION NOT NULL CHECK (max_marks >= 0),
          evaluated_at TIMESTAMPTZ NOT NULL,
          UNIQUE (attempt_id, question_id)
        );

        CREATE TABLE IF NOT EXISTS exam_violations (
          id SERIAL PRIMARY KEY,
          student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
          attempt_id INTEGER NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
          violation_type TEXT NOT NULL,
          violation_count INTEGER NOT NULL CHECK (violation_count >= 0),
          severity TEXT NOT NULL DEFAULT 'confirmed' CHECK (severity IN ('confirmed', 'uncertain')),
          details TEXT NOT NULL DEFAULT '',
          occurred_at TIMESTAMPTZ NOT NULL
        );

        CREATE TABLE IF NOT EXISTS "session" (
          "sid" varchar NOT NULL PRIMARY KEY,
          "sess" json NOT NULL,
          "expire" timestamp(6) NOT NULL
        );

        CREATE TABLE IF NOT EXISTS login_rate_limits (
          composite_key TEXT PRIMARY KEY,
          attempts_json JSONB NOT NULL DEFAULT '[]'::jsonb,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS timer_mode TEXT NOT NULL DEFAULT 'overall' CHECK (timer_mode IN ('overall', 'per_question'));
        ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS per_question_seconds INTEGER NOT NULL DEFAULT 60 CHECK (per_question_seconds > 0);
        ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS review_period_seconds INTEGER NOT NULL DEFAULT 180 CHECK (review_period_seconds > 0);

        ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS timer_mode TEXT NOT NULL DEFAULT 'overall' CHECK (timer_mode IN ('overall', 'per_question'));
        ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS per_question_seconds INTEGER NOT NULL DEFAULT 60 CHECK (per_question_seconds > 0);
        ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS review_period_seconds INTEGER NOT NULL DEFAULT 180 CHECK (review_period_seconds > 0);
        ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS current_phase TEXT NOT NULL DEFAULT 'overall' CHECK (current_phase IN ('overall', 'question', 'review'));
        ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS current_question_order INTEGER NOT NULL DEFAULT 1 CHECK (current_question_order >= 1);
        ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS phase_started_at TIMESTAMPTZ;
        ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS phase_expires_at TIMESTAMPTZ;
        ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS review_started_at TIMESTAMPTZ;
        ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS review_expires_at TIMESTAMPTZ;

        ALTER TABLE exam_attempt_questions ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ;
        ALTER TABLE exam_attempt_questions ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
        ALTER TABLE exam_attempt_questions ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;

        CREATE INDEX IF NOT EXISTS idx_exam_attempts_in_progress_expires ON exam_attempts(expires_at) WHERE status = 'in_progress';
        CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session" ("expire");
        CREATE INDEX IF NOT EXISTS idx_quizzes_status ON quizzes(status);
        CREATE INDEX IF NOT EXISTS idx_questions_quiz_id ON questions(quiz_id);
        CREATE INDEX IF NOT EXISTS idx_questions_set_id ON questions(question_set_id);
        CREATE INDEX IF NOT EXISTS idx_questions_status ON questions(status);
        CREATE INDEX IF NOT EXISTS idx_quiz_questions_quiz_id ON quiz_questions(quiz_id);
        CREATE INDEX IF NOT EXISTS idx_quiz_questions_question_id ON quiz_questions(question_id);
        CREATE INDEX IF NOT EXISTS idx_quiz_question_sets_quiz_id ON quiz_question_sets(quiz_id);
        CREATE INDEX IF NOT EXISTS idx_quiz_question_sets_set_id ON quiz_question_sets(question_set_id);
        CREATE INDEX IF NOT EXISTS idx_exam_attempts_student_id ON exam_attempts(student_id);
        CREATE INDEX IF NOT EXISTS idx_exam_attempts_quiz_id ON exam_attempts(quiz_id);
        CREATE INDEX IF NOT EXISTS idx_exam_attempts_student_quiz ON exam_attempts(student_id, quiz_id);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_attempt
          ON exam_attempts(student_id, quiz_id)
          WHERE status = 'in_progress';
        CREATE INDEX IF NOT EXISTS idx_student_answers_attempt_id ON student_answers(attempt_id);
        CREATE INDEX IF NOT EXISTS idx_student_answers_question_id ON student_answers(question_id);
        CREATE INDEX IF NOT EXISTS idx_exam_attempt_questions_attempt_id ON exam_attempt_questions(attempt_id);
        CREATE INDEX IF NOT EXISTS idx_exam_attempt_questions_question_id ON exam_attempt_questions(question_id);
        CREATE INDEX IF NOT EXISTS idx_exam_results_student_id ON exam_results(student_id);
        CREATE INDEX IF NOT EXISTS idx_exam_results_quiz_id ON exam_results(quiz_id);
        CREATE INDEX IF NOT EXISTS idx_question_evaluations_result_id ON question_evaluations(result_id);
        CREATE INDEX IF NOT EXISTS idx_question_evaluations_attempt_id ON question_evaluations(attempt_id);
        CREATE INDEX IF NOT EXISTS idx_exam_violations_attempt_id ON exam_violations(attempt_id);
        CREATE INDEX IF NOT EXISTS idx_exam_violations_student_id ON exam_violations(student_id);
      `);
    });
    console.log('PostgreSQL database schema initialized.');
  })().catch((err) => {
    initializePromise = null;
    throw err;
  });

  return initializePromise;
}

async function checkDatabaseHealth() {
  const row = await queryOne('SELECT 1 AS ok');
  return Boolean(row && Number(row.ok) === 1);
}

async function closeDatabase() {
  if (pool && typeof pool.end === 'function') {
    await pool.end();
  }
}

module.exports = {
  pool,
  SAFE_STUDENT_COLUMNS,
  SAFE_QUESTION_COLUMNS,
  query,
  queryOne,
  queryAll,
  withTransaction,
  initializeDatabase,
  checkDatabaseHealth,
  closeDatabase,
};
