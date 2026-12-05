const { db } = require('../config/database');
const { evaluateAndFinalizeAttemptTx } = require('./resultEvaluationService');

const MAX_CONFIRMED_VIOLATIONS = 2;
const DUPLICATE_EVENT_WINDOW_MS = 3000;

const ALLOWED_VIOLATION_TYPES = new Set([
  'tab_switch',
  'window_blur',
  'focus_loss',
  'fullscreen_exit',
  'uncertain_interruption',
]);

function createViolationError(message, status = 400, code = undefined) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

const getAttemptByIdStmt = db.prepare(
  `SELECT id, student_id, quiz_id, started_at, expires_at, submitted_at, score, status, violation_count
   FROM exam_attempts
   WHERE id = ?`
);

const getQuizByIdStmt = db.prepare(
  `SELECT id, title, duration_minutes, total_questions, total_marks, results_released
   FROM quizzes
   WHERE id = ?`
);

const getLatestConfirmedViolationStmt = db.prepare(
  `SELECT id, violation_type, violation_count, occurred_at
   FROM exam_violations
   WHERE attempt_id = ? AND severity = 'confirmed'
   ORDER BY id DESC
   LIMIT 1`
);

const insertViolationStmt = db.prepare(
  `INSERT INTO exam_violations (student_id, attempt_id, violation_type, violation_count, severity, details, occurred_at)
   VALUES (?, ?, ?, ?, ?, ?, ?)`
);

const updateAttemptViolationCountStmt = db.prepare(
  `UPDATE exam_attempts
   SET violation_count = ?
   WHERE id = ? AND status = 'in_progress'`
);

const getViolationsForAttemptStmt = db.prepare(
  `SELECT id, student_id, attempt_id, violation_type, violation_count, severity, details, occurred_at
   FROM exam_violations
   WHERE attempt_id = ?
   ORDER BY id ASC`
);

function isExpired(attempt, nowMs = Date.now()) {
  if (!attempt || !attempt.expires_at) return false;
  const expMs = new Date(attempt.expires_at).getTime();
  return !Number.isNaN(expMs) && nowMs >= expMs;
}

const recordViolationTx = db.transaction(
  (studentId, attemptId, rawType, rawSeverity = 'confirmed', rawDetails = '') => {
    const id = Number.parseInt(attemptId, 10);
    if (!Number.isInteger(id) || id < 1) {
      throw createViolationError('Invalid attempt ID.', 400);
    }

    const attempt = getAttemptByIdStmt.get(id);
    if (!attempt) {
      throw createViolationError('Exam attempt not found.', 404);
    }
    if (attempt.student_id !== studentId) {
      throw createViolationError(
        'You are not authorized to access this exam attempt.',
        403
      );
    }

    const quiz = getQuizByIdStmt.get(attempt.quiz_id);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    // Never penalize already completed, submitted, auto-submitted, or cancelled attempts
    if (attempt.status !== 'in_progress') {
      return {
        counted: false,
        ignored: true,
        alreadyFinalized: true,
        cancelled: attempt.status === 'cancelled',
        violation_count: attempt.violation_count || 0,
        max_violations: MAX_CONFIRMED_VIOLATIONS,
        attempt_status: attempt.status,
      };
    }

    if (isExpired(attempt, nowMs)) {
      const finalized = evaluateAndFinalizeAttemptTx(id, 'auto_submitted', nowIso);
      return {
        counted: false,
        ignored: true,
        alreadyFinalized: true,
        cancelled: false,
        violation_count: attempt.violation_count || 0,
        max_violations: MAX_CONFIRMED_VIOLATIONS,
        attempt_status: finalized.attempt.status,
      };
    }

    const violationType = ALLOWED_VIOLATION_TYPES.has(String(rawType || '').trim())
      ? String(rawType).trim()
      : 'focus_loss';
    const severity =
      rawSeverity === 'uncertain' || violationType === 'uncertain_interruption'
        ? 'uncertain'
        : 'confirmed';
    const details = String(rawDetails || '').trim().slice(0, 250);

    // Record uncertain browser/OS events separately without counting toward cancellation
    if (severity === 'uncertain') {
      insertViolationStmt.run(
        studentId,
        id,
        violationType,
        attempt.violation_count || 0,
        'uncertain',
        details,
        nowIso
      );
      return {
        counted: false,
        uncertainRecorded: true,
        cancelled: false,
        violation_count: attempt.violation_count || 0,
        max_violations: MAX_CONFIRMED_VIOLATIONS,
        attempt_status: attempt.status,
      };
    }

    // Server-side duplicate suppression (e.g. blur + visibilitychange firing together)
    const latest = getLatestConfirmedViolationStmt.get(id);
    if (latest && latest.occurred_at) {
      const lastMs = new Date(latest.occurred_at).getTime();
      if (!Number.isNaN(lastMs) && nowMs - lastMs < DUPLICATE_EVENT_WINDOW_MS) {
        return {
          counted: false,
          duplicateIgnored: true,
          cancelled: false,
          violation_count: attempt.violation_count || 0,
          max_violations: MAX_CONFIRMED_VIOLATIONS,
          attempt_status: attempt.status,
        };
      }
    }

    // Backend solely computes next count (ignoring any frontend-supplied count)
    const nextCount = Math.min(
      MAX_CONFIRMED_VIOLATIONS,
      (attempt.violation_count || 0) + 1
    );
    const updateInfo = updateAttemptViolationCountStmt.run(nextCount, id);
    if (updateInfo.changes === 0) {
      const concurrent = getAttemptByIdStmt.get(id);
      return {
        counted: false,
        ignored: true,
        alreadyFinalized: true,
        cancelled: Boolean(concurrent && concurrent.status === 'cancelled'),
        violation_count: concurrent ? concurrent.violation_count || 0 : nextCount,
        max_violations: MAX_CONFIRMED_VIOLATIONS,
        attempt_status: concurrent ? concurrent.status : attempt.status,
      };
    }

    insertViolationStmt.run(
      studentId,
      id,
      violationType,
      nextCount,
      'confirmed',
      details,
      nowIso
    );

    if (nextCount >= MAX_CONFIRMED_VIOLATIONS) {
      const finalized = evaluateAndFinalizeAttemptTx(id, 'cancelled', nowIso);
      const cancelledAttempt = finalized.attempt;
      return {
        counted: true,
        warning: false,
        cancelled: true,
        violation_count: nextCount,
        max_violations: MAX_CONFIRMED_VIOLATIONS,
        attempt_status: cancelledAttempt.status,
        message:
          'Your examination has been cancelled because of repeated violations.',
        attempt: {
          id: cancelledAttempt.id,
          quiz_id: cancelledAttempt.quiz_id,
          quiz_title: quiz ? quiz.title : undefined,
          total_questions: quiz ? quiz.total_questions : undefined,
          total_marks: quiz ? quiz.total_marks : 0,
          started_at: cancelledAttempt.started_at,
          expires_at: cancelledAttempt.expires_at,
          submitted_at: cancelledAttempt.submitted_at,
          remaining_seconds: 0,
          server_time: nowIso,
          status: cancelledAttempt.status,
          violation_count: cancelledAttempt.violation_count,
          max_violations: MAX_CONFIRMED_VIOLATIONS,
          score: null,
          percentage: null,
          results_released: Boolean(quiz && quiz.results_released),
        },
      };
    }

    return {
      counted: true,
      warning: true,
      cancelled: false,
      violation_count: nextCount,
      max_violations: MAX_CONFIRMED_VIOLATIONS,
      attempt_status: 'in_progress',
      message:
        'Warning: You have switched away from the examination window. Please remain on the exam screen. Another detected violation may result in exam cancellation.',
    };
  }
);

function recordAttemptViolation(studentId, attemptId, payload = {}) {
  return recordViolationTx(
    studentId,
    attemptId,
    payload ? payload.violation_type : 'focus_loss',
    payload ? payload.severity : 'confirmed',
    payload ? payload.details : ''
  );
}

function listAttemptViolations(attemptId) {
  return getViolationsForAttemptStmt.all(attemptId);
}

module.exports = {
  MAX_CONFIRMED_VIOLATIONS,
  DUPLICATE_EVENT_WINDOW_MS,
  recordAttemptViolation,
  listAttemptViolations,
};
