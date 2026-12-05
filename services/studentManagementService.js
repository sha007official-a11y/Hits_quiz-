const fs = require('fs');
const path = require('path');
const { db } = require('../config/database');
const { getRostersDir } = require('./studentImportService');
const { evaluateAndFinalizeAttemptTx } = require('./resultEvaluationService');

function createManagementError(message, status = 400, extra = {}) {
  const err = new Error(message);
  err.status = status;
  Object.assign(err, extra);
  return err;
}

function unlinkStoredRosterFileSafely(storedFilename) {
  if (!storedFilename || typeof storedFilename !== 'string') return false;
  const trimmed = storedFilename.trim();
  const base = path.basename(trimmed);
  if (!base || base !== trimmed || base.includes('..')) {
    throw createManagementError('Invalid stored roster filename reference.', 400);
  }

  const rostersRoot = path.resolve(getRostersDir());
  const targetPath = path.resolve(rostersRoot, base);
  if (!targetPath.startsWith(`${rostersRoot}${path.sep}`)) {
    throw createManagementError('Forbidden file path.', 403);
  }

  if (fs.existsSync(targetPath)) {
    fs.unlinkSync(targetPath);
    return true;
  }
  return false;
}

function purgeSessionsForStudents(studentIds) {
  const idSet = new Set(studentIds);
  if (idSet.size === 0) return 0;

  const rows = db.prepare('SELECT sid, sess FROM sessions').all();
  const deleteSessStmt = db.prepare('DELETE FROM sessions WHERE sid = ?');
  let purged = 0;

  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.sess);
      const sessStudentId = parsed && parsed.student ? Number(parsed.student.id) : null;
      if (sessStudentId && idSet.has(sessStudentId)) {
        deleteSessStmt.run(row.sid);
        purged += 1;
      }
    } catch {
      // Ignore malformed session entries
    }
  }
  return purged;
}

function listStudentImportFiles() {
  const rostersRoot = path.resolve(getRostersDir());
  const rows = db
    .prepare(
      `SELECT
         sif.id,
         sif.original_filename,
         sif.stored_filename,
         sif.file_size_bytes,
         sif.total_rows,
         sif.imported_count,
         sif.duplicate_count,
         sif.status,
         sif.created_at,
         (
           SELECT COUNT(DISTINCT sir.student_id)
           FROM student_import_records sir
           INNER JOIN students s ON s.id = sir.student_id
           WHERE sir.import_file_id = sif.id AND s.is_active = 1
         ) AS active_linked_count,
         (
           SELECT COUNT(DISTINCT sir.student_id)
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
    )
    .all();

  return rows.map((row) => {
    const safeBase = path.basename(row.stored_filename || '');
    const fullPath = safeBase ? path.resolve(rostersRoot, safeBase) : '';
    const fileExists =
      Boolean(fullPath) &&
      fullPath.startsWith(`${rostersRoot}${path.sep}`) &&
      fs.existsSync(fullPath);

    return {
      id: row.id,
      original_filename: row.original_filename,
      file_size_bytes: row.file_size_bytes,
      total_rows: row.total_rows,
      imported_count: row.imported_count,
      duplicate_count: row.duplicate_count,
      status: row.status,
      created_at: row.created_at,
      active_linked_count: row.active_linked_count,
      exclusive_active_count: row.exclusive_active_count,
      file_exists_on_disk: fileExists,
    };
  });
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
 * Safely removes individual or bulk students inside a transaction:
 * - Blocks by default if any selected student has an active in_progress exam (409),
 *   unless cancelActiveExams is explicitly true.
 * - Soft-deletes (is_active = 0) students with historical exam attempts/results/answers
 *   so all exam history remains intact.
 * - Hard-deletes students with zero exam attempts.
 * - Destroys removed students' active sessions immediately.
 */
function removeStudentsByIdsTx(studentIds, { cancelActiveExams = false } = {}) {
  const uniqueIds = parsePositiveIdArray(studentIds);
  if (uniqueIds.length === 0) {
    throw createManagementError('Select at least one valid student to remove.');
  }

  const placeholders = uniqueIds.map(() => '?').join(',');
  const activeStudents = db
    .prepare(
      `SELECT id, roll_number, name, email
       FROM students
       WHERE is_active = 1 AND id IN (${placeholders})
       ORDER BY id ASC`
    )
    .all(...uniqueIds);

  if (activeStudents.length === 0) {
    throw createManagementError('No matching active student accounts were found.', 404);
  }

  const targetIds = activeStudents.map((s) => s.id);
  const targetPlaceholders = targetIds.map(() => '?').join(',');

  const activeExamRows = db
    .prepare(
      `SELECT ea.id AS attempt_id, ea.student_id, ea.quiz_id, ea.violation_count,
              s.name AS student_name, s.roll_number, qz.title AS quiz_title
       FROM exam_attempts ea
       INNER JOIN students s ON s.id = ea.student_id
       INNER JOIN quizzes qz ON qz.id = ea.quiz_id
       WHERE ea.student_id IN (${targetPlaceholders}) AND ea.status = 'in_progress'`
    )
    .all(...targetIds);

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

  const runRemovalTx = db.transaction(() => {
    let cancelledActiveCount = 0;
    const nowIso = new Date().toISOString();

    for (const activeRow of activeExamRows) {
      db.prepare(
        `INSERT INTO exam_violations
           (student_id, attempt_id, violation_type, violation_count, severity, details, occurred_at)
         VALUES (?, ?, 'admin_removal', ?, 'confirmed', ?, ?)`
      ).run(
        activeRow.student_id,
        activeRow.attempt_id,
        activeRow.violation_count,
        'Active exam attempt cancelled automatically when administrator removed the student account.',
        nowIso
      );
      evaluateAndFinalizeAttemptTx(activeRow.attempt_id, 'cancelled', nowIso);
      cancelledActiveCount += 1;
    }

    const countAttemptsStmt = db.prepare(
      `SELECT
         (SELECT COUNT(*) FROM exam_attempts WHERE student_id = ?) AS attempts_count,
         (SELECT COUNT(*) FROM exam_results WHERE student_id = ?) AS results_count,
         (SELECT COUNT(*) FROM question_evaluations WHERE student_id = ?) AS evals_count`
    );
    const softDeleteStmt = db.prepare(
      `UPDATE students
       SET is_active = 0, deleted_at = datetime('now')
       WHERE id = ? AND is_active = 1`
    );
    const hardDeleteStmt = db.prepare('DELETE FROM students WHERE id = ?');

    let softDeletedCount = 0;
    let hardDeletedCount = 0;
    const removedStudents = [];

    for (const st of activeStudents) {
      const refs = countAttemptsStmt.get(st.id, st.id, st.id);
      const hasHistory =
        refs.attempts_count > 0 || refs.results_count > 0 || refs.evals_count > 0;

      if (hasHistory) {
        softDeleteStmt.run(st.id);
        softDeletedCount += 1;
        removedStudents.push({ ...st, deletion_mode: 'deactivated' });
      } else {
        hardDeleteStmt.run(st.id);
        hardDeletedCount += 1;
        removedStudents.push({ ...st, deletion_mode: 'deleted' });
      }
    }

    purgeSessionsForStudents(targetIds);

    return {
      removedCount: removedStudents.length,
      softDeletedCount,
      hardDeletedCount,
      cancelledActiveAttemptCount: cancelledActiveCount,
      removedStudents,
    };
  });

  return runRemovalTx();
}

function deleteStudentImportFileTx(
  importId,
  { removeExclusiveStudents = false, cancelActiveExams = false } = {}
) {
  const id = Number.parseInt(importId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createManagementError('Invalid import file ID.');
  }

  const importRow = db
    .prepare('SELECT id, original_filename, stored_filename FROM student_import_files WHERE id = ?')
    .get(id);

  if (!importRow) {
    throw createManagementError('Imported CSV/Excel file record not found.', 404);
  }

  const executeTx = db.transaction(() => {
    let studentRemovalSummary = null;

    if (removeExclusiveStudents) {
      const exclusiveStudentIds = db
        .prepare(
          `SELECT DISTINCT sir.student_id AS id
           FROM student_import_records sir
           INNER JOIN students s ON s.id = sir.student_id
           WHERE sir.import_file_id = ?
             AND s.is_active = 1
             AND NOT EXISTS (
               SELECT 1
               FROM student_import_records sir2
               WHERE sir2.student_id = sir.student_id
                 AND sir2.import_file_id <> ?
             )`
        )
        .all(id, id)
        .map((r) => r.id);

      if (exclusiveStudentIds.length > 0) {
        studentRemovalSummary = removeStudentsByIdsTx(exclusiveStudentIds, {
          cancelActiveExams,
        });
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

    db.prepare('DELETE FROM student_import_files WHERE id = ?').run(id);
    return studentRemovalSummary;
  });

  const studentRemovalSummary = executeTx();
  const fileDeletedFromDisk = unlinkStoredRosterFileSafely(importRow.stored_filename);

  return {
    deletedImportId: id,
    originalFilename: importRow.original_filename,
    fileDeletedFromDisk,
    studentsRemoved: Boolean(removeExclusiveStudents),
    studentRemovalSummary,
  };
}

module.exports = {
  listStudentImportFiles,
  removeStudentsByIdsTx,
  deleteStudentImportFileTx,
};
