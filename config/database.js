const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const projectRoot = path.join(__dirname, '..');
const configuredPath = process.env.DB_PATH || path.join('database', 'hits_quiz.db');
const dbPath = path.isAbsolute(configuredPath)
  ? configuredPath
  : path.resolve(projectRoot, configuredPath);

const dbDir = path.dirname(dbPath);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

const db = new Database(dbPath);

// Enforce foreign key constraints and improve concurrent read reliability
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');

// Column projections to keep sensitive fields out of student-facing queries
const SAFE_STUDENT_COLUMNS =
  "id, roll_number, name, email, must_change_password, CASE WHEN password_hash IS NULL THEN 'Imported' ELSE 'Active' END AS account_status, created_at";
const SAFE_QUESTION_COLUMNS =
  'id, quiz_id, question_text, option_a, option_b, option_c, option_d, marks';

function migrateStudentsNullablePassword() {
  const columns = db.pragma('table_info(students)');
  const passwordCol = columns.find((col) => col.name === 'password_hash');
  if (!passwordCol || passwordCol.notnull === 0) {
    return;
  }

  const migrate = db.transaction(() => {
    db.exec(`
      CREATE TABLE students_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        roll_number TEXT NOT NULL UNIQUE COLLATE NOCASE,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT,
        must_change_password INTEGER NOT NULL DEFAULT 1 CHECK (must_change_password IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      INSERT INTO students_new (id, roll_number, name, email, password_hash, must_change_password, created_at)
      SELECT id, roll_number, name, email, password_hash, must_change_password, created_at FROM students;

      DROP TABLE students;
      ALTER TABLE students_new RENAME TO students;
    `);
  });

  db.pragma('foreign_keys = OFF');
  try {
    migrate();
  } finally {
    db.pragma('foreign_keys = ON');
  }
  console.log('Migrated students table to allow deferred password setup.');
}

function migrateQuestionsForReusableBank() {
  const columns = db.pragma('table_info(questions)');
  const quizIdCol = columns.find((col) => col.name === 'quiz_id');
  const hasStatus = columns.some((col) => col.name === 'status');
  const hasCreatedAt = columns.some((col) => col.name === 'created_at');

  if (quizIdCol && quizIdCol.notnull === 0 && hasStatus && hasCreatedAt) {
    return;
  }

  const migrate = db.transaction(() => {
    db.exec(`
      CREATE TABLE questions_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        quiz_id INTEGER,
        question_text TEXT NOT NULL,
        option_a TEXT NOT NULL,
        option_b TEXT NOT NULL,
        option_c TEXT NOT NULL,
        option_d TEXT NOT NULL,
        correct_answer TEXT NOT NULL CHECK (correct_answer IN ('A', 'B', 'C', 'D')),
        marks INTEGER NOT NULL DEFAULT 1 CHECK (marks > 0),
        status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'draft')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE SET NULL
      );

      INSERT INTO questions_new (id, quiz_id, question_text, option_a, option_b, option_c, option_d, correct_answer, marks, status)
      SELECT id, quiz_id, question_text, option_a, option_b, option_c, option_d, correct_answer, marks, 'approved' FROM questions;

      INSERT OR IGNORE INTO quiz_questions (quiz_id, question_id)
      SELECT quiz_id, id FROM questions WHERE quiz_id IS NOT NULL;

      DROP TABLE questions;
      ALTER TABLE questions_new RENAME TO questions;
    `);
  });

  db.pragma('foreign_keys = OFF');
  try {
    migrate();
  } finally {
    db.pragma('foreign_keys = ON');
  }
  console.log('Migrated questions table to support reusable Question Bank.');
}

function migrateQuizzesAndAttemptsColumns() {
  const quizCols = db.pragma('table_info(quizzes)');
  if (!quizCols.some((c) => c.name === 'allow_multiple_attempts')) {
    db.exec(
      'ALTER TABLE quizzes ADD COLUMN allow_multiple_attempts INTEGER NOT NULL DEFAULT 0 CHECK (allow_multiple_attempts IN (0, 1))'
    );
  }
  if (!quizCols.some((c) => c.name === 'marks_per_question')) {
    db.exec('ALTER TABLE quizzes ADD COLUMN marks_per_question INTEGER');
  }
  if (!quizCols.some((c) => c.name === 'max_attempts')) {
    db.exec(
      'ALTER TABLE quizzes ADD COLUMN max_attempts INTEGER NOT NULL DEFAULT 1'
    );
  }

  const attemptCols = db.pragma('table_info(exam_attempts)');
  if (!attemptCols.some((c) => c.name === 'expires_at')) {
    db.exec('ALTER TABLE exam_attempts ADD COLUMN expires_at TEXT');
  }
}

function migrateStudentAnswersTimestamp() {
  const answerCols = db.pragma('table_info(student_answers)');
  if (!answerCols.some((c) => c.name === 'answered_at')) {
    db.exec('ALTER TABLE student_answers ADD COLUMN answered_at TEXT');
  }
}

function migrateQuizzesResultsReleased() {
  const quizCols = db.pragma('table_info(quizzes)');
  if (!quizCols.some((c) => c.name === 'results_released')) {
    db.exec(
      'ALTER TABLE quizzes ADD COLUMN results_released INTEGER NOT NULL DEFAULT 0'
    );
  }
}

function migrateCancelledStatusConstraints() {
  const attemptsSchema = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'exam_attempts'")
    .get();
  const resultsSchema = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'exam_results'")
    .get();

  const needsAttemptsMigration =
    attemptsSchema && attemptsSchema.sql && !attemptsSchema.sql.includes("'cancelled'");
  const needsResultsMigration =
    resultsSchema && resultsSchema.sql && !resultsSchema.sql.includes("'cancelled'");

  if (!needsAttemptsMigration && !needsResultsMigration) {
    return;
  }

  const migrate = db.transaction(() => {
    if (needsAttemptsMigration) {
      db.exec(`
        DROP INDEX IF EXISTS idx_unique_active_attempt;
        ALTER TABLE exam_attempts RENAME TO exam_attempts_old;

        CREATE TABLE exam_attempts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          student_id INTEGER NOT NULL,
          quiz_id INTEGER NOT NULL,
          started_at TEXT NOT NULL DEFAULT (datetime('now')),
          expires_at TEXT,
          submitted_at TEXT,
          score REAL NOT NULL DEFAULT 0 CHECK (score >= 0),
          status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted', 'auto_submitted', 'cancelled')),
          violation_count INTEGER NOT NULL DEFAULT 0 CHECK (violation_count >= 0),
          FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
          FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE
        );

        INSERT INTO exam_attempts (id, student_id, quiz_id, started_at, expires_at, submitted_at, score, status, violation_count)
        SELECT id, student_id, quiz_id, started_at, expires_at, submitted_at, score, status, violation_count
        FROM exam_attempts_old;

        DROP TABLE exam_attempts_old;
        CREATE INDEX IF NOT EXISTS idx_exam_attempts_student_id ON exam_attempts(student_id);
        CREATE INDEX IF NOT EXISTS idx_exam_attempts_quiz_id ON exam_attempts(quiz_id);
        CREATE INDEX IF NOT EXISTS idx_exam_attempts_student_quiz ON exam_attempts(student_id, quiz_id);
      `);
    }

    if (needsResultsMigration) {
      db.exec(`
        ALTER TABLE exam_results RENAME TO exam_results_old;

        CREATE TABLE exam_results (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          attempt_id INTEGER NOT NULL UNIQUE,
          student_id INTEGER NOT NULL,
          quiz_id INTEGER NOT NULL,
          total_questions INTEGER NOT NULL CHECK (total_questions >= 0),
          correct_count INTEGER NOT NULL CHECK (correct_count >= 0),
          wrong_count INTEGER NOT NULL CHECK (wrong_count >= 0),
          unanswered_count INTEGER NOT NULL CHECK (unanswered_count >= 0),
          total_marks REAL NOT NULL CHECK (total_marks >= 0),
          marks_obtained REAL NOT NULL CHECK (marks_obtained >= 0),
          percentage REAL NOT NULL CHECK (percentage >= 0),
          attempt_status TEXT NOT NULL CHECK (attempt_status IN ('submitted', 'auto_submitted', 'cancelled')),
          submitted_at TEXT NOT NULL,
          evaluated_at TEXT NOT NULL,
          results_released INTEGER NOT NULL DEFAULT 0 CHECK (results_released IN (0, 1)),
          FOREIGN KEY (attempt_id) REFERENCES exam_attempts(id) ON DELETE CASCADE,
          FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
          FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE
        );

        INSERT INTO exam_results (
          id, attempt_id, student_id, quiz_id, total_questions, correct_count, wrong_count,
          unanswered_count, total_marks, marks_obtained, percentage, attempt_status,
          submitted_at, evaluated_at, results_released
        )
        SELECT
          id, attempt_id, student_id, quiz_id, total_questions, correct_count, wrong_count,
          unanswered_count, total_marks, marks_obtained, percentage, attempt_status,
          submitted_at, evaluated_at, results_released
        FROM exam_results_old;

        DROP TABLE exam_results_old;
        CREATE INDEX IF NOT EXISTS idx_exam_results_student_id ON exam_results(student_id);
        CREATE INDEX IF NOT EXISTS idx_exam_results_quiz_id ON exam_results(quiz_id);
      `);
    }
  });

  db.pragma('legacy_alter_table = ON');
  db.pragma('foreign_keys = OFF');
  try {
    migrate();
  } finally {
    db.pragma('legacy_alter_table = OFF');
    db.pragma('foreign_keys = ON');
  }
  console.log('Migrated exam_attempts and exam_results constraints to support cancelled status.');
}

function migrateQuestionSetsAndArchiveStatus() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS question_sets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS quiz_question_sets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quiz_id INTEGER NOT NULL,
      question_set_id INTEGER NOT NULL,
      FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE,
      FOREIGN KEY (question_set_id) REFERENCES question_sets(id) ON DELETE CASCADE,
      UNIQUE (quiz_id, question_set_id)
    );

    CREATE INDEX IF NOT EXISTS idx_question_sets_archived ON question_sets(is_archived);
    CREATE INDEX IF NOT EXISTS idx_quiz_question_sets_quiz_id ON quiz_question_sets(quiz_id);
    CREATE INDEX IF NOT EXISTS idx_quiz_question_sets_set_id ON quiz_question_sets(question_set_id);
  `);

  const columns = db.pragma('table_info(questions)');
  const hasSetId = columns.some((c) => c.name === 'question_set_id');
  const questionsSchema = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'questions'")
    .get();
  const hasArchivedCheck = Boolean(
    questionsSchema && questionsSchema.sql && questionsSchema.sql.includes("'archived'")
  );

  if (!hasSetId || !hasArchivedCheck) {
    const selectSetIdExpr = hasSetId ? 'question_set_id' : 'NULL';
    const migrate = db.transaction(() => {
      db.exec(`
        DROP INDEX IF EXISTS idx_questions_quiz_id;
        DROP INDEX IF EXISTS idx_questions_status;
        DROP INDEX IF EXISTS idx_questions_set_id;
        ALTER TABLE questions RENAME TO questions_old;

        CREATE TABLE questions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          quiz_id INTEGER,
          question_set_id INTEGER,
          question_text TEXT NOT NULL,
          option_a TEXT NOT NULL,
          option_b TEXT NOT NULL,
          option_c TEXT NOT NULL,
          option_d TEXT NOT NULL,
          correct_answer TEXT NOT NULL CHECK (correct_answer IN ('A', 'B', 'C', 'D')),
          marks INTEGER NOT NULL DEFAULT 1 CHECK (marks > 0),
          status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'draft', 'archived')),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE SET NULL,
          FOREIGN KEY (question_set_id) REFERENCES question_sets(id) ON DELETE SET NULL
        );

        INSERT INTO questions (
          id, quiz_id, question_set_id, question_text, option_a, option_b, option_c, option_d,
          correct_answer, marks, status, created_at
        )
        SELECT
          id, quiz_id, ${selectSetIdExpr}, question_text, option_a, option_b, option_c, option_d,
          correct_answer, marks, status, COALESCE(created_at, datetime('now'))
        FROM questions_old;

        DROP TABLE questions_old;
        CREATE INDEX IF NOT EXISTS idx_questions_quiz_id ON questions(quiz_id);
        CREATE INDEX IF NOT EXISTS idx_questions_set_id ON questions(question_set_id);
        CREATE INDEX IF NOT EXISTS idx_questions_status ON questions(status);
      `);
    });

    db.pragma('legacy_alter_table = ON');
    db.pragma('foreign_keys = OFF');
    try {
      migrate();
    } finally {
      db.pragma('legacy_alter_table = OFF');
      db.pragma('foreign_keys = ON');
    }
    console.log('Migrated questions table to support question_sets and archival status.');
  }

  db.exec('CREATE INDEX IF NOT EXISTS idx_questions_set_id ON questions(question_set_id);');

  // Attach any pre-existing ungrouped bank questions to a default named set so all questions remain manageable
  const ungrouped = db
    .prepare(
      "SELECT COUNT(*) AS cnt FROM questions WHERE status IN ('approved', 'draft') AND question_set_id IS NULL"
    )
    .get();
  if (ungrouped && ungrouped.cnt > 0) {
    let defaultSet = db
      .prepare(
        "SELECT id FROM question_sets WHERE LOWER(TRIM(title)) = 'general question bank' AND is_archived = 0 ORDER BY id ASC LIMIT 1"
      )
      .get();
    if (!defaultSet) {
      const inserted = db
        .prepare(
          "INSERT INTO question_sets (title, description) VALUES ('General Question Bank', 'Default question set for existing Question Bank items')"
        )
        .run();
      defaultSet = { id: Number(inserted.lastInsertRowid) };
    }
    db.prepare(
      "UPDATE questions SET question_set_id = ? WHERE status IN ('approved', 'draft') AND question_set_id IS NULL"
    ).run(defaultSet.id);
  }
}

function migrateStudentManagementAndImports() {
  const studentCols = db.pragma('table_info(students)');
  if (!studentCols.some((c) => c.name === 'is_active')) {
    db.exec(
      'ALTER TABLE students ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))'
    );
  }
  if (!studentCols.some((c) => c.name === 'deleted_at')) {
    db.exec('ALTER TABLE students ADD COLUMN deleted_at TEXT');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS student_import_files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      original_filename TEXT NOT NULL,
      stored_filename TEXT NOT NULL,
      file_size_bytes INTEGER NOT NULL DEFAULT 0,
      total_rows INTEGER NOT NULL DEFAULT 0,
      imported_count INTEGER NOT NULL DEFAULT 0,
      duplicate_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'imported' CHECK (status IN ('imported', 'partial', 'deleted')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS student_import_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      import_file_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL,
      action TEXT NOT NULL CHECK (action IN ('created', 'duplicate_matched')),
      FOREIGN KEY (import_file_id) REFERENCES student_import_files(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
      UNIQUE (import_file_id, student_id)
    );

    CREATE INDEX IF NOT EXISTS idx_students_is_active ON students(is_active);
    CREATE INDEX IF NOT EXISTS idx_student_import_records_import ON student_import_records(import_file_id);
    CREATE INDEX IF NOT EXISTS idx_student_import_records_student ON student_import_records(student_id);
  `);
}

function repairStaleOldTableReferences() {
  const brokenTables = db
    .prepare(
      `SELECT name, sql
       FROM sqlite_master
       WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND sql LIKE '%_old%'`
    )
    .all();

  if (brokenTables.length === 0) {
    return;
  }

  const indexRows = db
    .prepare(
      `SELECT tbl_name, sql
       FROM sqlite_master
       WHERE type = 'index' AND sql IS NOT NULL`
    )
    .all();

  const repairTx = db.transaction(() => {
    for (const tbl of brokenTables) {
      const cleanSql = tbl.sql
        .replace(/"exam_attempts_old"/g, 'exam_attempts')
        .replace(/\bexam_attempts_old\b/g, 'exam_attempts')
        .replace(/"exam_results_old"/g, 'exam_results')
        .replace(/\bexam_results_old\b/g, 'exam_results')
        .replace(/"questions_old"/g, 'questions')
        .replace(/\bquestions_old\b/g, 'questions');

      const tmpName = `${tbl.name}__repair_tmp`;
      const tblIndexes = indexRows
        .filter((idx) => idx.tbl_name === tbl.name)
        .map((idx) => idx.sql);

      db.exec(`
        DROP TABLE IF EXISTS "${tmpName}";
        CREATE TABLE "${tmpName}" AS SELECT * FROM "${tbl.name}";
        DROP TABLE "${tbl.name}";
        ${cleanSql};
        INSERT INTO "${tbl.name}" SELECT * FROM "${tmpName}";
        DROP TABLE "${tmpName}";
      `);

      for (const idxSql of tblIndexes) {
        db.exec(`${idxSql};`);
      }
    }
  });

  db.pragma('legacy_alter_table = ON');
  db.pragma('foreign_keys = OFF');
  try {
    repairTx();
  } finally {
    db.pragma('legacy_alter_table = OFF');
    db.pragma('foreign_keys = ON');
  }
  console.log('Repaired stale foreign key table references safely.');
}

function initializeDatabase() {
  const createSchema = db.transaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS students (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        roll_number TEXT NOT NULL UNIQUE COLLATE NOCASE,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT,
        must_change_password INTEGER NOT NULL DEFAULT 1 CHECK (must_change_password IN (0, 1)),
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        deleted_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS student_import_files (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        original_filename TEXT NOT NULL,
        stored_filename TEXT NOT NULL,
        file_size_bytes INTEGER NOT NULL DEFAULT 0,
        total_rows INTEGER NOT NULL DEFAULT 0,
        imported_count INTEGER NOT NULL DEFAULT 0,
        duplicate_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'imported' CHECK (status IN ('imported', 'partial', 'deleted')),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS student_import_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        import_file_id INTEGER NOT NULL,
        student_id INTEGER NOT NULL,
        action TEXT NOT NULL CHECK (action IN ('created', 'duplicate_matched')),
        FOREIGN KEY (import_file_id) REFERENCES student_import_files(id) ON DELETE CASCADE,
        FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
        UNIQUE (import_file_id, student_id)
      );

      CREATE TABLE IF NOT EXISTS admins (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS quizzes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
        total_questions INTEGER NOT NULL DEFAULT 0 CHECK (total_questions >= 0),
        marks_per_question INTEGER CHECK (marks_per_question IS NULL OR marks_per_question >= 1),
        total_marks INTEGER NOT NULL DEFAULT 0 CHECK (total_marks >= 0),
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'closed')),
        allow_multiple_attempts INTEGER NOT NULL DEFAULT 0 CHECK (allow_multiple_attempts IN (0, 1)),
        max_attempts INTEGER NOT NULL DEFAULT 1 CHECK (max_attempts >= 1),
        results_released INTEGER NOT NULL DEFAULT 0 CHECK (results_released IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS question_sets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS questions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        quiz_id INTEGER,
        question_set_id INTEGER,
        question_text TEXT NOT NULL,
        option_a TEXT NOT NULL,
        option_b TEXT NOT NULL,
        option_c TEXT NOT NULL,
        option_d TEXT NOT NULL,
        correct_answer TEXT NOT NULL CHECK (correct_answer IN ('A', 'B', 'C', 'D')),
        marks INTEGER NOT NULL DEFAULT 1 CHECK (marks > 0),
        status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'draft', 'archived')),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE SET NULL,
        FOREIGN KEY (question_set_id) REFERENCES question_sets(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS quiz_question_sets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        quiz_id INTEGER NOT NULL,
        question_set_id INTEGER NOT NULL,
        FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE,
        FOREIGN KEY (question_set_id) REFERENCES question_sets(id) ON DELETE CASCADE,
        UNIQUE (quiz_id, question_set_id)
      );

      CREATE TABLE IF NOT EXISTS quiz_questions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        quiz_id INTEGER NOT NULL,
        question_id INTEGER NOT NULL,
        FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE,
        FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
        UNIQUE (quiz_id, question_id)
      );

      CREATE TABLE IF NOT EXISTS exam_attempts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_id INTEGER NOT NULL,
        quiz_id INTEGER NOT NULL,
        started_at TEXT NOT NULL DEFAULT (datetime('now')),
        expires_at TEXT,
        submitted_at TEXT,
        score REAL NOT NULL DEFAULT 0 CHECK (score >= 0),
        status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted', 'auto_submitted', 'cancelled')),
        violation_count INTEGER NOT NULL DEFAULT 0 CHECK (violation_count >= 0),
        FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
        FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS student_answers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        attempt_id INTEGER NOT NULL,
        question_id INTEGER NOT NULL,
        selected_answer TEXT CHECK (selected_answer IN ('A', 'B', 'C', 'D') OR selected_answer IS NULL),
        answered_at TEXT,
        FOREIGN KEY (attempt_id) REFERENCES exam_attempts(id) ON DELETE CASCADE,
        FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
        UNIQUE (attempt_id, question_id)
      );

      CREATE TABLE IF NOT EXISTS exam_attempt_questions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        attempt_id INTEGER NOT NULL,
        question_id INTEGER NOT NULL,
        question_order INTEGER NOT NULL CHECK (question_order >= 1),
        option_order TEXT NOT NULL CHECK (json_valid(option_order)),
        FOREIGN KEY (attempt_id) REFERENCES exam_attempts(id) ON DELETE CASCADE,
        FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
        UNIQUE (attempt_id, question_id),
        UNIQUE (attempt_id, question_order)
      );

      CREATE TABLE IF NOT EXISTS exam_results (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        attempt_id INTEGER NOT NULL UNIQUE,
        student_id INTEGER NOT NULL,
        quiz_id INTEGER NOT NULL,
        total_questions INTEGER NOT NULL CHECK (total_questions >= 0),
        correct_count INTEGER NOT NULL CHECK (correct_count >= 0),
        wrong_count INTEGER NOT NULL CHECK (wrong_count >= 0),
        unanswered_count INTEGER NOT NULL CHECK (unanswered_count >= 0),
        total_marks REAL NOT NULL CHECK (total_marks >= 0),
        marks_obtained REAL NOT NULL CHECK (marks_obtained >= 0),
        percentage REAL NOT NULL CHECK (percentage >= 0),
        attempt_status TEXT NOT NULL CHECK (attempt_status IN ('submitted', 'auto_submitted', 'cancelled')),
        submitted_at TEXT NOT NULL,
        evaluated_at TEXT NOT NULL,
        results_released INTEGER NOT NULL DEFAULT 0 CHECK (results_released IN (0, 1)),
        FOREIGN KEY (attempt_id) REFERENCES exam_attempts(id) ON DELETE CASCADE,
        FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
        FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS question_evaluations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        result_id INTEGER NOT NULL,
        student_id INTEGER NOT NULL,
        quiz_id INTEGER NOT NULL,
        attempt_id INTEGER NOT NULL,
        question_id INTEGER NOT NULL,
        question_order INTEGER NOT NULL CHECK (question_order >= 1),
        selected_option_id TEXT CHECK (selected_option_id IN ('A', 'B', 'C', 'D') OR selected_option_id IS NULL),
        correct_option_id TEXT NOT NULL CHECK (correct_option_id IN ('A', 'B', 'C', 'D')),
        answer_status TEXT NOT NULL CHECK (answer_status IN ('correct', 'wrong', 'unanswered')),
        marks_awarded REAL NOT NULL CHECK (marks_awarded >= 0),
        max_marks REAL NOT NULL CHECK (max_marks >= 0),
        evaluated_at TEXT NOT NULL,
        FOREIGN KEY (result_id) REFERENCES exam_results(id) ON DELETE CASCADE,
        FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
        FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE,
        FOREIGN KEY (attempt_id) REFERENCES exam_attempts(id) ON DELETE CASCADE,
        FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
        UNIQUE (attempt_id, question_id)
      );

      CREATE TABLE IF NOT EXISTS exam_violations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_id INTEGER NOT NULL,
        attempt_id INTEGER NOT NULL,
        violation_type TEXT NOT NULL,
        violation_count INTEGER NOT NULL CHECK (violation_count >= 0),
        severity TEXT NOT NULL DEFAULT 'confirmed' CHECK (severity IN ('confirmed', 'uncertain')),
        details TEXT NOT NULL DEFAULT '',
        occurred_at TEXT NOT NULL,
        FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
        FOREIGN KEY (attempt_id) REFERENCES exam_attempts(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_quizzes_status ON quizzes(status);
      CREATE INDEX IF NOT EXISTS idx_questions_quiz_id ON questions(quiz_id);
      CREATE INDEX IF NOT EXISTS idx_quiz_questions_quiz_id ON quiz_questions(quiz_id);
      CREATE INDEX IF NOT EXISTS idx_quiz_questions_question_id ON quiz_questions(question_id);
      CREATE INDEX IF NOT EXISTS idx_exam_attempts_student_id ON exam_attempts(student_id);
      CREATE INDEX IF NOT EXISTS idx_exam_attempts_quiz_id ON exam_attempts(quiz_id);
      CREATE INDEX IF NOT EXISTS idx_exam_attempts_student_quiz ON exam_attempts(student_id, quiz_id);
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

  createSchema();
  migrateStudentsNullablePassword();
  migrateQuestionsForReusableBank();
  migrateQuizzesAndAttemptsColumns();
  migrateStudentAnswersTimestamp();
  migrateQuizzesResultsReleased();
  migrateCancelledStatusConstraints();
  migrateQuestionSetsAndArchiveStatus();
  migrateStudentManagementAndImports();
  repairStaleOldTableReferences();
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_questions_status ON questions(status);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_attempt
      ON exam_attempts(student_id, quiz_id)
      WHERE status = 'in_progress';
  `);
  console.log(`SQLite database initialized at ${dbPath}`);
}

const healthCheckStmt = db.prepare('SELECT ? AS ok');

function checkDatabaseHealth() {
  const row = healthCheckStmt.get(1);
  return Boolean(row && row.ok === 1);
}

function closeDatabase() {
  if (db.open) {
    db.close();
  }
}

initializeDatabase();

module.exports = {
  db,
  dbPath,
  SAFE_STUDENT_COLUMNS,
  SAFE_QUESTION_COLUMNS,
  initializeDatabase,
  checkDatabaseHealth,
  closeDatabase,
};
