const { queryAll, withTransaction } = require('../config/database');
const { evaluateAndFinalizeAttemptTx } = require('./resultEvaluationService');
const { reconcileAttemptLifecycleTx } = require('./examTimerService');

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

function isExpired(attempt, nowMs = Date.now()) {
  if (!attempt || !attempt.expires_at) return false;
  const expMs = new Date(attempt.expires_at).getTime();
  return !Number.isNaN(expMs) && nowMs >= expMs;
}

function toIso(val) {
  return val instanceof Date ? val.toISOString() : val;
}

async function recordAttemptViolation(studentId, attemptId, payload = {}) {
  const id = Number.parseInt(attemptId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createViolationError('Invalid attempt ID.', 400);
  }

  const rawType = payload ? payload.violation_type : 'focus_loss';
  const rawSeverity = payload ? payload.severity : 'confirmed';
  const rawDetails = payload ? payload.details : '';

  return withTransaction(async (client) => {
    const attemptRes = await client.query(
      `SELECT ea.id, ea.student_id, ea.quiz_id, ea.started_at, ea.expires_at, ea.submitted_at,
              ea.score, ea.status, ea.violation_count, ea.timer_mode, ea.per_question_seconds,
              ea.review_period_seconds, ea.current_phase, ea.current_question_order,
              ea.phase_started_at, ea.phase_expires_at, ea.review_started_at, ea.review_expires_at,
              qz.id AS qz_id, qz.title AS qz_title, qz.duration_minutes AS qz_duration_minutes,
              qz.total_questions AS qz_total_questions, qz.total_marks AS qz_total_marks,
              qz.results_released AS qz_results_released
       FROM exam_attempts ea
       LEFT JOIN quizzes qz ON qz.id = ea.quiz_id
       WHERE ea.id = $1
       FOR UPDATE OF ea`,
      [id]
    );
    const attempt = attemptRes.rows[0];
    if (!attempt) {
      throw createViolationError('Exam attempt not found.', 404);
    }
    if (attempt.student_id !== studentId) {
      throw createViolationError(
        'You are not authorized to access this exam attempt.',
        403
      );
    }

    const quiz = attempt.qz_id
      ? {
          id: attempt.qz_id,
          title: attempt.qz_title,
          duration_minutes: attempt.qz_duration_minutes,
          total_questions: attempt.qz_total_questions,
          total_marks: attempt.qz_total_marks,
          results_released: attempt.qz_results_released,
        }
      : null;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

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

    if (attempt.status === 'in_progress') {
      const reconciled = await reconcileAttemptLifecycleTx(id, client, nowMs, {
        prefetchedAttempt: attempt,
        prefetchedQuiz: quiz,
        skipStampCheck: true,
      });
      if (reconciled.autoSubmitted || reconciled.attempt.status !== 'in_progress') {
        const finalizedAttempt = reconciled.attempt;
        return {
          counted: false,
          ignored: true,
          alreadyFinalized: true,
          cancelled: finalizedAttempt.status === 'cancelled',
          violation_count: finalizedAttempt.violation_count || 0,
          max_violations: MAX_CONFIRMED_VIOLATIONS,
          attempt_status: finalizedAttempt.status,
        };
      }
    }

    const violationType = ALLOWED_VIOLATION_TYPES.has(String(rawType || '').trim())
      ? String(rawType).trim()
      : 'focus_loss';
    const severity =
      rawSeverity === 'uncertain' || violationType === 'uncertain_interruption'
        ? 'uncertain'
        : 'confirmed';
    const details = String(rawDetails || '').trim().slice(0, 250);

    if (severity === 'uncertain') {
      await client.query(
        `INSERT INTO exam_violations (student_id, attempt_id, violation_type, violation_count, severity, details, occurred_at)
         VALUES ($1, $2, $3, $4, 'uncertain', $5, $6)`,
        [studentId, id, violationType, attempt.violation_count || 0, details, nowIso]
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

    if ((attempt.violation_count || 0) > 0) {
      const latestRes = await client.query(
        `SELECT id, violation_type, violation_count, occurred_at
         FROM exam_violations
         WHERE attempt_id = $1 AND severity = 'confirmed'
         ORDER BY id DESC
         LIMIT 1`,
        [id]
      );
      const latest = latestRes.rows[0];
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
    }

    const nextCount = Math.min(
      MAX_CONFIRMED_VIOLATIONS,
      (attempt.violation_count || 0) + 1
    );

    const updRes = await client.query(
      `UPDATE exam_attempts
       SET violation_count = $1
       WHERE id = $2 AND status = 'in_progress'`,
      [nextCount, id]
    );
    if (updRes.rowCount === 0) {
      const concurrentRes = await client.query(
        'SELECT status, violation_count FROM exam_attempts WHERE id = $1',
        [id]
      );
      const concurrent = concurrentRes.rows[0];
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

    await client.query(
      `INSERT INTO exam_violations (student_id, attempt_id, violation_type, violation_count, severity, details, occurred_at)
       VALUES ($1, $2, $3, $4, 'confirmed', $5, $6)`,
      [studentId, id, violationType, nextCount, details, nowIso]
    );

    if (nextCount >= MAX_CONFIRMED_VIOLATIONS) {
      const finalized = await evaluateAndFinalizeAttemptTx(id, 'cancelled', nowIso, client);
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
          started_at: toIso(cancelledAttempt.started_at),
          expires_at: toIso(cancelledAttempt.expires_at),
          submitted_at: toIso(cancelledAttempt.submitted_at),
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
  });
}

async function listAttemptViolations(attemptId) {
  const rows = await queryAll(
    `SELECT id, student_id, attempt_id, violation_type, violation_count, severity, details, occurred_at
     FROM exam_violations
     WHERE attempt_id = $1
     ORDER BY id ASC`,
    [attemptId]
  );
  return rows.map((r) => ({ ...r, occurred_at: toIso(r.occurred_at) }));
}

module.exports = {
  MAX_CONFIRMED_VIOLATIONS,
  DUPLICATE_EVENT_WINDOW_MS,
  recordAttemptViolation,
  listAttemptViolations,
};
