const { queryAll, queryOne } = require('../config/database');
const { finalizeAllExpiredAttemptsTx } = require('./examTimerService');

/**
 * Returns genuine PostgreSQL counts and non-PII recent activity for the admin dashboard.
 */
async function getAdminDashboardSummary() {
  await finalizeAllExpiredAttemptsTx();
  const [countsRow, recentQuizzes, recentAttempts] = await Promise.all([
    queryOne(
      `SELECT
         (SELECT COUNT(*)::int FROM students WHERE is_active = 1) AS total_students,
         (SELECT COUNT(*)::int FROM questions q LEFT JOIN question_sets qs ON qs.id = q.question_set_id WHERE q.status = 'approved' AND (q.question_set_id IS NULL OR qs.is_archived = 0)) AS total_questions,
         (SELECT COUNT(*)::int FROM quizzes) AS total_quizzes,
         (SELECT COUNT(*)::int FROM exam_attempts WHERE status IN ('submitted', 'auto_submitted', 'cancelled')) AS completed_attempts`
    ),
    queryAll(
      `SELECT id, title, status, created_at
       FROM quizzes
       ORDER BY created_at DESC, id DESC
       LIMIT 5`
    ),
    queryAll(
      `SELECT ea.id, q.title AS quiz_title, ea.status, ea.submitted_at
       FROM exam_attempts ea
       INNER JOIN quizzes q ON q.id = ea.quiz_id
       WHERE ea.status IN ('submitted', 'auto_submitted', 'cancelled') AND ea.submitted_at IS NOT NULL
       ORDER BY ea.submitted_at DESC, ea.id DESC
       LIMIT 5`
    ),
  ]);

  const mappedQuizzes = recentQuizzes.map((quiz) => ({
    type: 'quiz',
    description: `Quiz "${quiz.title}" (${quiz.status})`,
    timestamp: quiz.created_at instanceof Date ? quiz.created_at.toISOString() : quiz.created_at,
  }));

  const mappedAttempts = recentAttempts.map((attempt) => ({
    type: 'attempt',
    description: `Exam attempt ${attempt.status.replace('_', ' ')} for "${attempt.quiz_title}"`,
    timestamp:
      attempt.submitted_at instanceof Date
        ? attempt.submitted_at.toISOString()
        : attempt.submitted_at,
  }));

  const recentActivity = [...mappedQuizzes, ...mappedAttempts]
    .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)))
    .slice(0, 6);

  return {
    stats: {
      totalStudents: Number(countsRow ? countsRow.total_students : 0),
      totalQuestions: Number(countsRow ? countsRow.total_questions : 0),
      totalQuizzes: Number(countsRow ? countsRow.total_quizzes : 0),
      completedAttempts: Number(countsRow ? countsRow.completed_attempts : 0),
    },
    recentActivity,
  };
}

module.exports = {
  getAdminDashboardSummary,
};
