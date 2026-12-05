const { queryAll, withTransaction } = require('../config/database');
const { evaluateAndFinalizeAttemptTx } = require('./resultEvaluationService');

function createManagementError(message, status = 400, extra = {}) {
  const err = new Error(message);
  err.status = status;
  Object.assign(err, extra);
  return err;
}

async function purgeSessionsForStudents(studentIds, client) {
  const idSet = new Set(studentIds);
  if (idSet.size === 0) return 0;

  const res = await client.query('SELECT sid, sess FROM "session"');
  let purged = 0;

  for (const row of res.rows) {
    try {
      const parsed = typeof row.sess === 'string' ? JSON.parse(row.sess) : row.sess;
      const sessStudentId = parsed && parsed.student ? Number(parsed.student.id) : null;
      if (sessStudentId && idSet.has(sessStudentId)) {
        await client.query('DELETE FROM "session" WHERE sid = $1', [row.sid]);
        purged += 1;
      }
    } catch {
      // Ignore malformed session entries
    }
  }
  return purged;
}

async function listStudentImportFiles() {
  const rows = await queryAll(
    `SELECT
       sif.id,
       sif.original_filename,
       sif.file_size_bytes,
       sif.total_rows,
       sif.imported_count,
       sif.duplicate_count,
       sif.status,
       sif.created_at,
       (sif.file_content IS NOT NULL) AS file_exists_on_disk,
       (
         SELECT COUNT(DISTINCT sir.student_id)::int
         FROM student_import_records sir
         INNER JOIN students s ON s.id = sir.student_id
         WHERE sir.import_file_id = sif.id AND s.is_active = 1
       ) AS active_linked_count,
       (
         SELECT COUNT(DISTINCT sir.student_id)::int
         FROM student_import_records sir
         INNER JOIN students s ON s.id = sir.student_id
         WHERE sir.import_file_id = sif.id
           AND s.is_active = 1
           AND NOT EXISTS (
             SELECT 1
             FROM student_import_records sir2
             WHERE sir2.student_id = sir.student_id
               AND sir2.import_file_id <> sif.id
           )
       ) AS exclusive_active_count
     FROM student_import_files sif
     ORDER BY sif.created_at DESC, sif.id DESC`
  );

  return rows.map((row) => ({
    id: row.id,
    original_filename: row.original_filename,
    file_size_bytes: Number(row.file_size_bytes || 0),
    total_rows: Number(row.total_rows || 0),
    imported_count: Number(row.imported_count || 0),
    duplicate_count: Number(row.duplicate_count || 0),
    status: row.status,
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    active_linked_count: Number(row.active_linked_count || 0),
    exclusive_active_count: Number(row.exclusive_active_count || 0),
    file_exists_on_disk: Boolean(row.file_exists_on_disk),
  }));
}

function parsePositiveIdArray(ids) {
  if (!Array.isArray(ids)) return [];
  return [
    ...new Set(
      ids
        .map((val) => Number.parseInt(val, 10))
        .filter((num) => Number.isInteger(num) && num > 0)
    ),
  ];
}

/**
 * Safely removes individual or bulk students inside a PostgreSQL transaction:
 * - Uses row locking (`FOR UPDATE`) to prevent race conditions during active exams.
 * - Blocks by default if any selected student has an active in_progress exam (409),
 *   unless cancelActiveExams is explicitly true.
 * - Soft-deletes (is_active = 0) students with historical exam attempts/results/answers.
 * - Hard-deletes students with zero exam attempts.
 * - Destroys removed students' active sessions immediately.
 */
async function removeStudentsByIdsTx(
  studentIds,
  { cancelActiveExams = false } = {},
  existingClient = null
) {
  const uniqueIds = parsePositiveIdArray(studentIds);
  if (uniqueIds.length === 0) {
    throw createManagementError('Select at least one valid student to remove.');
  }

  return withTransaction(async (client) => {
    const activeStudentsRes = await client.query(
      `SELECT id, roll_number, name, email
       FROM students
       WHERE is_active = 1 AND id = ANY($1::int[])
       ORDER BY id ASC
       FOR UPDATE`,
      [uniqueIds]
    );
    const activeStudents = activeStudentsRes.rows;

    if (activeStudents.length === 0) {
      throw createManagementError('No matching active student accounts were found.', 404);
    }

    const targetIds = activeStudents.map((s) => s.id);
    const activeExamsRes = await client.query(
      `SELECT ea.id AS attempt_id, ea.student_id, ea.quiz_id, ea.violation_count,
              s.name AS student_name, s.roll_number, qz.title AS quiz_title
       FROM exam_attempts ea
       INNER JOIN students s ON s.id = ea.student_id
       INNER JOIN quizzes qz ON qz.id = ea.quiz_id
       WHERE ea.student_id = ANY($1::int[]) AND ea.status = 'in_progress'
       FOR UPDATE OF ea`,
      [targetIds]
    );
    const activeExamRows = activeExamsRes.rows;

    if (activeExamRows.length > 0 && !cancelActiveExams) {
      const namesPreview = activeExamRows
        .map((r) => `${r.student_name} (${r.roll_number}) in "${r.quiz_title}"`)
        .join(', ');
      throw createManagementError(
        `Cannot remove student(s) currently taking an active exam without explicit cancellation: ${namesPreview}.`,
        409,
        {
          code: 'ACTIVE_EXAM_IN_PROGRESS',
          activeExams: activeExamRows.map((r) => ({
            attempt_id: r.attempt_id,
            student_id: r.student_id,
            student_name: r.student_name,
            roll_number: r.roll_number,
            quiz_title: r.quiz_title,
          })),
        }
      );
    }

    let cancelledActiveCount = 0;
    const nowIso = new Date().toISOString();

    for (const activeRow of activeExamRows) {
      await client.query(
        `INSERT INTO exam_violations
           (student_id, attempt_id, violation_type, violation_count, severity, details, occurred_at)
         VALUES ($1, $2, 'admin_removal', $3, 'confirmed', $4, $5)`,
        [
          activeRow.student_id,
          activeRow.attempt_id,
          activeRow.violation_count,
          'Active exam attempt cancelled automatically when administrator removed the student account.',
          nowIso,
        ]
      );
      await evaluateAndFinalizeAttemptTx(activeRow.attempt_id, 'cancelled', nowIso, client);
      cancelledActiveCount += 1;
    }

    let softDeletedCount = 0;
    let hardDeletedCount = 0;
    const removedStudents = [];

    for (const st of activeStudents) {
      const refsRes = await client.query(
        `SELECT
           (SELECT COUNT(*)::int FROM exam_attempts WHERE student_id = $1) AS attempts_count,
           (SELECT COUNT(*)::int FROM exam_results WHERE student_id = $1) AS results_count,
           (SELECT COUNT(*)::int FROM question_evaluations WHERE student_id = $1) AS evals_count`,
        [st.id]
      );
      const refs = refsRes.rows[0];
      const hasHistory =
        refs.attempts_count > 0 || refs.results_count > 0 || refs.evals_count > 0;

      if (hasHistory) {
        await client.query(
          `UPDATE students
           SET is_active = 0, deleted_at = NOW()
           WHERE id = $1 AND is_active = 1`,
          [st.id]
        );
        softDeletedCount += 1;
        removedStudents.push({ ...st, deletion_mode: 'deactivated' });
      } else {
        await client.query('DELETE FROM students WHERE id = $1', [st.id]);
        hardDeletedCount += 1;
        removedStudents.push({ ...st, deletion_mode: 'deleted' });
      }
    }

    await purgeSessionsForStudents(targetIds, client);

    return {
      removedCount: removedStudents.length,
      softDeletedCount,
      hardDeletedCount,
      cancelledActiveAttemptCount: cancelledActiveCount,
      removedStudents,
    };
  }, existingClient);
}

async function deleteStudentImportFileTx(
  importId,
  { removeExclusiveStudents = false, cancelActiveExams = false } = {}
) {
  const id = Number.parseInt(importId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createManagementError('Invalid import file ID.');
  }

  return withTransaction(async (client) => {
    const fileRes = await client.query(
      'SELECT id, original_filename, (file_content IS NOT NULL) AS had_file FROM student_import_files WHERE id = $1 FOR UPDATE',
      [id]
    );
    const importRow = fileRes.rows[0];

    if (!importRow) {
      throw createManagementError('Imported CSV/Excel file record not found.', 404);
    }

    let studentRemovalSummary = null;

    if (removeExclusiveStudents) {
      const exRes = await client.query(
        `SELECT DISTINCT sir.student_id AS id
         FROM student_import_records sir
         INNER JOIN students s ON s.id = sir.student_id
         WHERE sir.import_file_id = $1
           AND s.is_active = 1
           AND NOT EXISTS (
             SELECT 1
             FROM student_import_records sir2
             WHERE sir2.student_id = sir.student_id
               AND sir2.import_file_id <> $1
           )`,
        [id]
      );
      const exclusiveStudentIds = exRes.rows.map((r) => r.id);

      if (exclusiveStudentIds.length > 0) {
        studentRemovalSummary = await removeStudentsByIdsTx(
          exclusiveStudentIds,
          { cancelActiveExams },
          client
        );
      } else {
        studentRemovalSummary = {
          removedCount: 0,
          softDeletedCount: 0,
          hardDeletedCount: 0,
          cancelledActiveAttemptCount: 0,
          removedStudents: [],
        };
      }
    }

    await client.query('DELETE FROM student_import_files WHERE id = $1', [id]);

    return {
      deletedImportId: id,
      originalFilename: importRow.original_filename,
      fileDeletedFromDisk: Boolean(importRow.had_file),
      studentsRemoved: Boolean(removeExclusiveStudents),
      studentRemovalSummary,
    };
  });
}

module.exports = {
  listStudentImportFiles,
  removeStudentsByIdsTx,
  deleteStudentImportFileTx,
};
