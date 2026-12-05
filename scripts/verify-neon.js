require('dotenv').config();

const {
  pool,
  queryAll,
  queryOne,
  initializeDatabase,
  closeDatabase,
} = require('../config/database');

const REQUIRED_TABLES = [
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
  'session',
  'login_rate_limits',
];

const REQUIRED_INDEXES = [
  'idx_students_roll_lower',
  'idx_students_email_lower',
  'idx_students_is_active',
  'idx_admins_username_lower',
  'idx_student_import_records_import',
  'idx_student_import_records_student',
  'idx_question_sets_archived',
  'IDX_session_expire',
  'idx_quizzes_status',
  'idx_questions_quiz_id',
  'idx_questions_set_id',
  'idx_questions_status',
  'idx_quiz_questions_quiz_id',
  'idx_quiz_questions_question_id',
  'idx_quiz_question_sets_quiz_id',
  'idx_quiz_question_sets_set_id',
  'idx_exam_attempts_student_id',
  'idx_exam_attempts_quiz_id',
  'idx_exam_attempts_student_quiz',
  'idx_unique_active_attempt',
  'idx_student_answers_attempt_id',
  'idx_student_answers_question_id',
  'idx_exam_attempt_questions_attempt_id',
  'idx_exam_attempt_questions_question_id',
  'idx_exam_results_student_id',
  'idx_exam_results_quiz_id',
  'idx_question_evaluations_result_id',
  'idx_question_evaluations_attempt_id',
  'idx_exam_violations_attempt_id',
  'idx_exam_violations_student_id',
];

function assertRealPostgresConfigured() {
  if (process.env.USE_PGLITE === 'true') {
    throw new Error('USE_PGLITE=true is set. Disable USE_PGLITE to verify the real Neon PostgreSQL database.');
  }
  const url = String(process.env.DATABASE_URL || '').trim();
  if (!url || /USER:PASSWORD@HOST/i.test(url)) {
    throw new Error(
      'DATABASE_URL is not configured with a valid Neon PostgreSQL connection string in .env.'
    );
  }
}

async function main() {
  try {
    assertRealPostgresConfigured();

    // Never log DATABASE_URL or credentials; inspect safe connection metadata only.
    const meta = await queryOne(`
      SELECT
        version() AS pg_version,
        current_database() AS db_name,
        current_schema() AS schema_name,
        has_database_privilege(current_user, current_database(), 'CREATE') AS can_create_in_db,
        has_schema_privilege(current_user, current_schema(), 'USAGE') AS can_use_schema,
        has_schema_privilege(current_user, current_schema(), 'CREATE') AS can_create_in_schema
    `);

    let sslInfo = { ssl: Boolean(pool.options && pool.options.ssl), version: null, cipher: null };
    try {
      const sslRow = await queryOne(`
        SELECT ssl, version, cipher
        FROM pg_stat_ssl
        WHERE pid = pg_backend_pid()
      `);
      if (sslRow) sslInfo = sslRow;
    } catch {
      // pg_stat_ssl may be restricted on some roles
    }

    const extensions = await queryAll(`
      SELECT extname, extversion
      FROM pg_extension
      ORDER BY extname
    `);

    if (!meta.can_use_schema || !meta.can_create_in_schema) {
      throw new Error(
        `Insufficient PostgreSQL schema privileges on schema "${meta.schema_name}" (USAGE=${meta.can_use_schema}, CREATE=${meta.can_create_in_schema}).`
      );
    }

    // Idempotent schema verification/creation without modifying or overwriting existing rows
    await initializeDatabase();

    const existingTablesRows = await queryAll(`
      SELECT tablename
      FROM pg_tables
      WHERE schemaname = current_schema()
    `);
    const existingTables = new Set(existingTablesRows.map((r) => r.tablename));
    const missingTables = REQUIRED_TABLES.filter((t) => !existingTables.has(t));

    const existingIndexRows = await queryAll(`
      SELECT indexname
      FROM pg_indexes
      WHERE schemaname = current_schema()
    `);
    const existingIndexes = new Set(existingIndexRows.map((r) => r.indexname));
    const missingIndexes = REQUIRED_INDEXES.filter((idx) => !existingIndexes.has(idx));

    const constraints = await queryAll(`
      SELECT table_name, constraint_type, COUNT(*)::int AS cnt
      FROM information_schema.table_constraints
      WHERE table_schema = current_schema()
      GROUP BY table_name, constraint_type
      ORDER BY table_name, constraint_type
    `);

    const fkCountRow = await queryOne(`
      SELECT COUNT(*)::int AS fk_count
      FROM information_schema.table_constraints
      WHERE table_schema = current_schema()
        AND constraint_type = 'FOREIGN KEY'
    `);

    const rowCounts = {};
    for (const table of REQUIRED_TABLES) {
      if (existingTables.has(table)) {
        const quoted = table === 'session' ? '"session"' : table;
        const cntRow = await queryOne(`SELECT COUNT(*)::int AS cnt FROM ${quoted}`);
        rowCounts[table] = cntRow ? cntRow.cnt : 0;
      }
    }

    console.log('=== Neon PostgreSQL Connection & Schema Verification ===');
    console.log(`Database        : ${meta.db_name} (schema: ${meta.schema_name})`);
    console.log(`PostgreSQL      : ${meta.pg_version.split(',')[0]}`);
    console.log(`SSL Active      : ${sslInfo.ssl ? `yes (${sslInfo.version || 'TLS'})` : 'no'}`);
    console.log(
      `Permissions     : db_create=${meta.can_create_in_db}, schema_usage=${meta.can_use_schema}, schema_create=${meta.can_create_in_schema}`
    );
    console.log(
      `Extensions      : ${extensions.map((e) => `${e.extname}@${e.extversion}`).join(', ') || 'none'}`
    );
    console.log(
      `Tables Checked  : ${REQUIRED_TABLES.length - missingTables.length}/${REQUIRED_TABLES.length} present`
    );
    console.log(
      `Indexes Checked : ${REQUIRED_INDEXES.length - missingIndexes.length}/${REQUIRED_INDEXES.length} present`
    );
    console.log(`Foreign Keys    : ${fkCountRow ? fkCountRow.fk_count : 0} active FK constraints`);
    console.log(`Constraint Breakdown: ${constraints.length} table/type groups verified`);
    console.log('Current Row Counts:', JSON.stringify(rowCounts));

    if (missingTables.length > 0 || missingIndexes.length > 0) {
      throw new Error(
        `Schema verification incomplete. Missing tables=[${missingTables.join(', ')}], missing indexes=[${missingIndexes.join(', ')}].`
      );
    }

    console.log('NEON_VERIFICATION_OK');
  } finally {
    await closeDatabase().catch(() => {});
  }
}

main().catch((err) => {
  console.error('NEON_VERIFICATION_FAILED:', err.message);
  process.exit(1);
});
