const { queryAll, queryOne } = require('../config/database');
const {
  listPublishedQuizzesForStudent,
  finalizeExpiredAttemptsForStudent,
} = require('./studentExamService');

/**
 * Returns genuine dashboard summary counts, available quizzes, and completed results
 * strictly scoped to the authenticated student.
 */
async function getStudentDashboardData(student) {
  await finalizeExpiredAttemptsForStudent(student.id);

  const [countsRow, quizzes, resultRows] = await Promise.all([
    queryOne(
      `SELECT
         (SELECT COUNT(*)::int FROM quizzes WHERE status = 'published') AS available_quizzes,
         (SELECT COUNT(*)::int FROM exam_attempts WHERE student_id = $1 AND status IN ('submitted', 'auto_submitted', 'cancelled')) AS completed_quizzes,
         (SELECT COUNT(*)::int
          FROM quizzes q
          WHERE q.status = 'published'
            AND NOT EXISTS (
              SELECT 1
              FROM exam_attempts ea
              WHERE ea.quiz_id = q.id
                AND ea.student_id = $1
                AND ea.status IN ('submitted', 'auto_submitted', 'cancelled')
            )
         ) AS pending_quizzes`,
      [student.id]
    ),
    listPublishedQuizzesForStudent(student.id),
    queryAll(
      `SELECT ea.id AS attempt_id,
              ea.quiz_id,
              q.title AS quiz_title,
              COALESCE(er.total_marks, q.total_marks) AS total_marks,
              COALESCE(er.marks_obtained, ea.score) AS score,
              COALESCE(
                er.percentage,
                CASE WHEN q.total_marks > 0 THEN ROUND(((ea.score / q.total_marks) * 100)::numeric, 2)::double precision ELSE 0 END
              ) AS percentage,
              CASE WHEN q.results_released = 1 OR COALESCE(er.results_released, 0) = 1 THEN 1 ELSE 0 END AS results_released,
              ea.status,
              ea.submitted_at
       FROM exam_attempts ea
       INNER JOIN quizzes q ON q.id = ea.quiz_id
       LEFT JOIN exam_results er ON er.attempt_id = ea.id
       WHERE ea.student_id = $1
         AND ea.status IN ('submitted', 'auto_submitted', 'cancelled')
       ORDER BY ea.submitted_at DESC NULLS LAST, ea.id DESC`,
      [student.id]
    ),
  ]);

  const results = resultRows.map((row) => {
    const released = Boolean(row.results_released);
    return {
      attempt_id: row.attempt_id,
      quiz_id: row.quiz_id,
      quiz_title: row.quiz_title,
      total_marks: Number(row.total_marks || 0),
      score: released ? Number(row.score || 0) : null,
      percentage: released ? Number(row.percentage || 0) : null,
      results_released: released,
      status: row.status,
      submitted_at:
        row.submitted_at instanceof Date ? row.submitted_at.toISOString() : row.submitted_at,
    };
  });

  return {
    student: {
      name: student.name,
      roll_number: student.roll_number,
      email: student.email,
      must_change_password: student.must_change_password,
    },
    summary: {
      availableQuizzes: Number(countsRow ? countsRow.available_quizzes : 0),
      completedQuizzes: Number(countsRow ? countsRow.completed_quizzes : 0),
      pendingQuizzes: Number(countsRow ? countsRow.pending_quizzes : 0),
    },
    quizzes,
    results,
  };
}

module.exports = {
  getStudentDashboardData,
};
