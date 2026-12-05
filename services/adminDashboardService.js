const { db } = require('../config/database');

const countStudentsStmt = db.prepare('SELECT COUNT(*) AS count FROM students WHERE is_active = 1');
const countQuestionsStmt = db.prepare(
  "SELECT COUNT(*) AS count FROM questions WHERE status = 'approved'"
);
const countQuizzesStmt = db.prepare('SELECT COUNT(*) AS count FROM quizzes');
const countCompletedAttemptsStmt = db.prepare(
  'SELECT COUNT(*) AS count FROM exam_attempts WHERE status IN (?, ?, ?)'
);

const recentQuizzesStmt = db.prepare(
  `SELECT id, title, status, created_at
   FROM quizzes
   ORDER BY created_at DESC, id DESC
   LIMIT ?`
);

const recentCompletedAttemptsStmt = db.prepare(
  `SELECT ea.id, q.title AS quiz_title, ea.status, ea.submitted_at
   FROM exam_attempts ea
   INNER JOIN quizzes q ON q.id = ea.quiz_id
   WHERE ea.status IN (?, ?, ?) AND ea.submitted_at IS NOT NULL
   ORDER BY ea.submitted_at DESC, ea.id DESC
   LIMIT ?`
);

/**
 * Returns genuine SQLite counts and non-PII recent activity for the admin dashboard.
 */
function getAdminDashboardSummary() {
  const totalStudents = countStudentsStmt.get().count;
  const totalQuestions = countQuestionsStmt.get().count;
  const totalQuizzes = countQuizzesStmt.get().count;
  const completedAttempts = countCompletedAttemptsStmt.get(
    'submitted',
    'auto_submitted',
    'cancelled'
  ).count;

  const recentQuizzes = recentQuizzesStmt.all(5).map((quiz) => ({
    type: 'quiz',
    description: `Quiz "${quiz.title}" (${quiz.status})`,
    timestamp: quiz.created_at,
  }));

  const recentAttempts = recentCompletedAttemptsStmt
    .all('submitted', 'auto_submitted', 'cancelled', 5)
    .map((attempt) => ({
      type: 'attempt',
      description: `Exam attempt ${attempt.status.replace('_', ' ')} for "${attempt.quiz_title}"`,
      timestamp: attempt.submitted_at,
    }));

  const recentActivity = [...recentQuizzes, ...recentAttempts]
    .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)))
    .slice(0, 6);

  return {
    stats: {
      totalStudents,
      totalQuestions,
      totalQuizzes,
      completedAttempts,
    },
    recentActivity,
  };
}

module.exports = {
  getAdminDashboardSummary,
};
