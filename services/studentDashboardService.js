const { db } = require('../config/database');
const {
  listPublishedQuizzesForStudent,
  finalizeExpiredAttemptsForStudent,
} = require('./studentExamService');

const countPublishedQuizzesStmt = db.prepare(
  'SELECT COUNT(*) AS count FROM quizzes WHERE status = ?'
);

const countCompletedAttemptsStmt = db.prepare(
  `SELECT COUNT(*) AS count
   FROM exam_attempts
   WHERE student_id = ? AND status IN (?, ?, ?)`
);

const countPendingQuizzesStmt = db.prepare(
  `SELECT COUNT(*) AS count
   FROM quizzes q
   WHERE q.status = ?
     AND NOT EXISTS (
       SELECT 1
       FROM exam_attempts ea
       WHERE ea.quiz_id = q.id
         AND ea.student_id = ?
         AND ea.status IN (?, ?, ?)
     )`
);

const listStudentResultsStmt = db.prepare(
  `SELECT ea.id AS attempt_id,
          ea.quiz_id,
          q.title AS quiz_title,
          COALESCE(er.total_marks, q.total_marks) AS total_marks,
          COALESCE(er.marks_obtained, ea.score) AS score,
          COALESCE(er.percentage, CASE WHEN q.total_marks > 0 THEN ROUND((ea.score / q.total_marks) * 100, 2) ELSE 0 END) AS percentage,
          CASE WHEN q.results_released = 1 OR COALESCE(er.results_released, 0) = 1 THEN 1 ELSE 0 END AS results_released,
          ea.status,
          ea.submitted_at
   FROM exam_attempts ea
   INNER JOIN quizzes q ON q.id = ea.quiz_id
   LEFT JOIN exam_results er ON er.attempt_id = ea.id
   WHERE ea.student_id = ?
     AND ea.status IN (?, ?, ?)
   ORDER BY ea.submitted_at DESC`
);

/**
 * Returns genuine dashboard summary counts, available quizzes, and completed results
 * strictly scoped to the authenticated student.
 */
function getStudentDashboardData(student) {
  finalizeExpiredAttemptsForStudent(student.id);
  const availableQuizzes = countPublishedQuizzesStmt.get('published').count;
  const completedQuizzes = countCompletedAttemptsStmt.get(
    student.id,
    'submitted',
    'auto_submitted',
    'cancelled'
  ).count;
  const pendingQuizzes = countPendingQuizzesStmt.get(
    'published',
    student.id,
    'submitted',
    'auto_submitted',
    'cancelled'
  ).count;

  const quizzes = listPublishedQuizzesForStudent(student.id);
  const results = listStudentResultsStmt
    .all(student.id, 'submitted', 'auto_submitted', 'cancelled')
    .map((row) => {
      const released = Boolean(row.results_released);
      return {
        attempt_id: row.attempt_id,
        quiz_id: row.quiz_id,
        quiz_title: row.quiz_title,
        total_marks: row.total_marks,
        score: released ? row.score : null,
        percentage: released ? row.percentage : null,
        results_released: released,
        status: row.status,
        submitted_at: row.submitted_at,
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
      availableQuizzes,
      completedQuizzes,
      pendingQuizzes,
    },
    quizzes,
    results,
  };
}

module.exports = {
  getStudentDashboardData,
};
