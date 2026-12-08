const { queryAll, queryOne, withTransaction } = require('../config/database');
const { evaluateAndFinalizeAttemptTx } = require('./resultEvaluationService');

const VALID_TIMER_MODES = new Set(['overall', 'per_question']);

const DEFAULT_PER_QUESTION_SECONDS = 60;
const MIN_PER_QUESTION_SECONDS = 10;
const MAX_PER_QUESTION_SECONDS = 600;

const DEFAULT_REVIEW_PERIOD_SECONDS = 180;
const MIN_REVIEW_PERIOD_SECONDS = 10;
const MAX_REVIEW_PERIOD_SECONDS = 1800;

const ATTEMPT_SELECT_COLUMNS = `
  id, student_id, quiz_id, started_at, expires_at, submitted_at, score, status, violation_count,
  timer_mode, per_question_seconds, review_period_seconds,
  current_phase, current_question_order, phase_started_at, phase_expires_at,
  review_started_at, review_expires_at
`;

function createTimerError(message, status = 400, code = undefined) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function toIso(val) {
  return val instanceof Date ? val.toISOString() : val || null;
}

function toMs(val) {
  if (!val) return null;
  const ms = new Date(val).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function computeRemainingSeconds(expiresAtIso, nowMs = Date.now()) {
  const expMs = toMs(expiresAtIso);
  if (expMs === null) return 0;
  return Math.max(0, Math.floor((expMs - nowMs) / 1000));
}

function isAttemptExpired(attempt, nowMs = Date.now()) {
  if (!attempt || !attempt.expires_at) return false;
  const expMs = toMs(attempt.expires_at);
  return expMs !== null && nowMs >= expMs;
}

function computeAttemptTotalCeilingMs(
  phaseExpMs,
  currentOrder,
  totalQuestions,
  perQMs,
  revMs
) {
  const remainingQuestions = Math.max(0, totalQuestions - currentOrder);
  return phaseExpMs + remainingQuestions * perQMs + revMs;
}

function normalizeQuizTimerConfig(quiz) {
  const mode = quiz && quiz.timer_mode === 'per_question' ? 'per_question' : 'overall';
  const perQuestionSeconds =
    quiz && Number.isInteger(Number(quiz.per_question_seconds)) && Number(quiz.per_question_seconds) > 0
      ? Number(quiz.per_question_seconds)
      : DEFAULT_PER_QUESTION_SECONDS;
  const reviewPeriodSeconds =
    quiz && Number.isInteger(Number(quiz.review_period_seconds)) && Number(quiz.review_period_seconds) > 0
      ? Number(quiz.review_period_seconds)
      : DEFAULT_REVIEW_PERIOD_SECONDS;
  return {
    timerMode: mode,
    perQuestionSeconds,
    reviewPeriodSeconds,
  };
}

function buildInitialAttemptTiming(quiz, totalQuestionsCount, nowMs = Date.now()) {
  const cfg = normalizeQuizTimerConfig(quiz);
  const startedAtIso = new Date(nowMs).toISOString();

  if (cfg.timerMode === 'per_question') {
    const totalQs = Math.max(1, Number(totalQuestionsCount || (quiz && quiz.total_questions) || 1));
    const perQMs = cfg.perQuestionSeconds * 1000;
    const revMs = cfg.reviewPeriodSeconds * 1000;
    const phaseExpiresMs = nowMs + perQMs;
    const ceilingExpiresMs = computeAttemptTotalCeilingMs(
      phaseExpiresMs,
      1,
      totalQs,
      perQMs,
      revMs
    );

    return {
      timerMode: 'per_question',
      perQuestionSeconds: cfg.perQuestionSeconds,
      reviewPeriodSeconds: cfg.reviewPeriodSeconds,
      currentPhase: 'question',
      currentQuestionOrder: 1,
      startedAtIso,
      phaseStartedAtIso: startedAtIso,
      phaseExpiresAtIso: new Date(phaseExpiresMs).toISOString(),
      expiresAtIso: new Date(ceilingExpiresMs).toISOString(),
      reviewStartedAtIso: null,
      reviewExpiresAtIso: null,
    };
  }

  const overallExpiresIso = new Date(
    nowMs + Math.max(1, Number(quiz && quiz.duration_minutes) || 1) * 60 * 1000
  ).toISOString();

  return {
    timerMode: 'overall',
    perQuestionSeconds: cfg.perQuestionSeconds,
    reviewPeriodSeconds: cfg.reviewPeriodSeconds,
    currentPhase: 'overall',
    currentQuestionOrder: 1,
    startedAtIso,
    phaseStartedAtIso: startedAtIso,
    phaseExpiresAtIso: overallExpiresIso,
    expiresAtIso: overallExpiresIso,
    reviewStartedAtIso: null,
    reviewExpiresAtIso: null,
  };
}

async function stampQuestionWindowTx(client, attemptId, questionOrder, startMs, expMs) {
  await client.query(
    `UPDATE exam_attempt_questions
     SET started_at = COALESCE(started_at, $1),
         expires_at = COALESCE(expires_at, $2)
     WHERE attempt_id = $3 AND question_order = $4`,
    [new Date(startMs).toISOString(), new Date(expMs).toISOString(), attemptId, questionOrder]
  );
}

async function markQuestionCompletedTx(client, attemptId, questionOrder, completedAtMs) {
  await client.query(
    `UPDATE exam_attempt_questions
     SET completed_at = COALESCE(completed_at, $1)
     WHERE attempt_id = $2 AND question_order = $3`,
    [new Date(completedAtMs).toISOString(), attemptId, questionOrder]
  );
}

/**
 * Reconciles an exam attempt's phase, question progression, review period, and expiry
 * deterministically from authoritative PostgreSQL timestamps inside a FOR UPDATE lock.
 * Works identically on Vercel serverless across refreshes, disconnects, and admin sweeps.
 */
async function reconcileAttemptLifecycleTx(
  attemptId,
  existingClient = null,
  nowMs = Date.now(),
  options = {}
) {
  const {
    prefetchedAttempt = null,
    prefetchedQuiz = null,
    skipStampCheck = false,
  } = options || {};

  return withTransaction(async (client) => {
    const attempt =
      prefetchedAttempt && Number(prefetchedAttempt.id) === Number(attemptId)
        ? prefetchedAttempt
        : await queryOne(
            `SELECT ${ATTEMPT_SELECT_COLUMNS}
             FROM exam_attempts
             WHERE id = $1
             FOR UPDATE`,
            [attemptId],
            client
          );
    if (!attempt) {
      throw createTimerError('Exam attempt not found.', 404);
    }

    if (attempt.status !== 'in_progress') {
      return { attempt, changed: false, autoSubmitted: false };
    }

    if (attempt.timer_mode !== 'per_question') {
      if (isAttemptExpired(attempt, nowMs)) {
        const finalized = await evaluateAndFinalizeAttemptTx(
          attempt.id,
          'auto_submitted',
          new Date(nowMs).toISOString(),
          client
        );
        return { attempt: finalized.attempt, changed: true, autoSubmitted: true };
      }
      return { attempt, changed: false, autoSubmitted: false };
    }

    const fastPhaseStartMs = toMs(attempt.phase_started_at);
    const fastPhaseExpMs = toMs(attempt.phase_expires_at);
    const fastExpiresMs = toMs(attempt.expires_at);
    const fastRevStartMs = toMs(attempt.review_started_at);
    const fastRevExpMs = toMs(attempt.review_expires_at);

    if (
      attempt.current_phase === 'question' &&
      fastPhaseStartMs !== null &&
      fastPhaseExpMs !== null &&
      fastExpiresMs !== null &&
      nowMs < fastPhaseExpMs
    ) {
      if (!skipStampCheck) {
        const currentOrd = Math.max(1, Number(attempt.current_question_order) || 1);
        await client.query(
          `UPDATE exam_attempt_questions
           SET started_at = COALESCE(started_at, $1),
               expires_at = COALESCE(expires_at, $2)
           WHERE attempt_id = $3
             AND question_order = $4
             AND (started_at IS NULL OR expires_at IS NULL)`,
          [
            new Date(fastPhaseStartMs).toISOString(),
            new Date(fastPhaseExpMs).toISOString(),
            attempt.id,
            currentOrd,
          ]
        );
      }
      return { attempt, changed: false, autoSubmitted: false };
    }

    if (
      attempt.current_phase === 'review' &&
      fastPhaseStartMs !== null &&
      fastPhaseExpMs !== null &&
      fastExpiresMs !== null &&
      fastRevStartMs !== null &&
      fastRevExpMs !== null &&
      nowMs < fastRevExpMs
    ) {
      return { attempt, changed: false, autoSubmitted: false };
    }

    const quiz =
      prefetchedQuiz && Number(prefetchedQuiz.id) === Number(attempt.quiz_id)
        ? prefetchedQuiz
        : await queryOne(
            'SELECT id, total_questions, timer_mode, per_question_seconds, review_period_seconds FROM quizzes WHERE id = $1',
            [attempt.quiz_id],
            client
          );
    const eaqRows = await queryAll(
      `SELECT id, question_id, question_order, started_at, expires_at, completed_at
       FROM exam_attempt_questions
       WHERE attempt_id = $1
       ORDER BY question_order ASC`,
      [attempt.id],
      client
    );

    const totalQuestions = Math.max(
      1,
      eaqRows.length || Number(quiz && quiz.total_questions) || 1
    );
    const perQMs =
      Math.max(1, Number(attempt.per_question_seconds) || DEFAULT_PER_QUESTION_SECONDS) * 1000;
    const revMs =
      Math.max(1, Number(attempt.review_period_seconds) || DEFAULT_REVIEW_PERIOD_SECONDS) * 1000;

    let currentPhase =
      attempt.current_phase === 'review' || attempt.current_phase === 'question'
        ? attempt.current_phase
        : 'question';
    let currentOrder = Math.max(
      1,
      Math.min(totalQuestions, Number(attempt.current_question_order) || 1)
    );
    let phaseStartMs = toMs(attempt.phase_started_at) ?? toMs(attempt.started_at) ?? nowMs;
    let phaseExpMs = toMs(attempt.phase_expires_at) ?? phaseStartMs + perQMs;
    let revStartMs = toMs(attempt.review_started_at);
    let revExpMs = toMs(attempt.review_expires_at);
    let expiresMs =
      toMs(attempt.expires_at) ??
      computeAttemptTotalCeilingMs(phaseExpMs, currentOrder, totalQuestions, perQMs, revMs);

    let changed =
      attempt.current_phase !== currentPhase ||
      !attempt.phase_started_at ||
      !attempt.phase_expires_at ||
      !attempt.expires_at;

    if (currentPhase === 'question') {
      const currentRow = eaqRows.find((r) => Number(r.question_order) === currentOrder);
      if (currentRow && (!currentRow.started_at || !currentRow.expires_at)) {
        await stampQuestionWindowTx(client, attempt.id, currentOrder, phaseStartMs, phaseExpMs);
      }

      while (currentPhase === 'question' && nowMs >= phaseExpMs) {
        await markQuestionCompletedTx(client, attempt.id, currentOrder, phaseExpMs);
        changed = true;

        if (currentOrder < totalQuestions) {
          currentOrder += 1;
          phaseStartMs = phaseExpMs;
          phaseExpMs = phaseStartMs + perQMs;
          await stampQuestionWindowTx(client, attempt.id, currentOrder, phaseStartMs, phaseExpMs);
          expiresMs = computeAttemptTotalCeilingMs(
            phaseExpMs,
            currentOrder,
            totalQuestions,
            perQMs,
            revMs
          );
        } else {
          currentPhase = 'review';
          revStartMs = phaseExpMs;
          revExpMs = revStartMs + revMs;
          phaseStartMs = revStartMs;
          phaseExpMs = revExpMs;
          expiresMs = revExpMs;
        }
      }
    }

    if (currentPhase === 'review') {
      if (revStartMs === null || revExpMs === null) {
        revStartMs = phaseStartMs;
        revExpMs = revStartMs + revMs;
        phaseExpMs = revExpMs;
        expiresMs = revExpMs;
        changed = true;
      }

      if (nowMs >= revExpMs) {
        await client.query(
          `UPDATE exam_attempts
           SET current_phase = 'review',
               current_question_order = $1,
               phase_started_at = $2,
               phase_expires_at = $3,
               review_started_at = $4,
               review_expires_at = $5,
               expires_at = $6
           WHERE id = $7`,
          [
            currentOrder,
            new Date(phaseStartMs).toISOString(),
            new Date(phaseExpMs).toISOString(),
            new Date(revStartMs).toISOString(),
            new Date(revExpMs).toISOString(),
            new Date(expiresMs).toISOString(),
            attempt.id,
          ]
        );

        const finalized = await evaluateAndFinalizeAttemptTx(
          attempt.id,
          'auto_submitted',
          new Date(revExpMs).toISOString(),
          client
        );
        return { attempt: finalized.attempt, changed: true, autoSubmitted: true };
      }
    }

    if (changed) {
      const updated = await queryOne(
        `UPDATE exam_attempts
         SET current_phase = $1,
             current_question_order = $2,
             phase_started_at = $3,
             phase_expires_at = $4,
             review_started_at = $5,
             review_expires_at = $6,
             expires_at = $7
         WHERE id = $8
         RETURNING ${ATTEMPT_SELECT_COLUMNS}`,
        [
          currentPhase,
          currentOrder,
          new Date(phaseStartMs).toISOString(),
          new Date(phaseExpMs).toISOString(),
          revStartMs !== null ? new Date(revStartMs).toISOString() : null,
          revExpMs !== null ? new Date(revExpMs).toISOString() : null,
          new Date(expiresMs).toISOString(),
          attempt.id,
        ],
        client
      );
      return { attempt: updated, changed: true, autoSubmitted: false };
    }

    return { attempt, changed: false, autoSubmitted: false };
  }, existingClient);
}

/**
 * Reconciles active attempts for one student (advancing phases or auto-submitting expired ones).
 */
async function finalizeExpiredAttemptsForStudentTx(
  studentId,
  existingClient = null,
  nowMs = Date.now()
) {
  return withTransaction(async (client) => {
    const activeRes = await client.query(
      `SELECT id
       FROM exam_attempts
       WHERE student_id = $1 AND status = 'in_progress'
       FOR UPDATE`,
      [studentId]
    );
    let finalizedCount = 0;
    for (const row of activeRes.rows) {
      const outcome = await reconcileAttemptLifecycleTx(row.id, client, nowMs);
      if (outcome.autoSubmitted) {
        finalizedCount += 1;
      }
    }
    return finalizedCount;
  }, existingClient);
}

/**
 * Finalizes all globally expired in-progress attempts safely for admin dashboard/result views.
 */
async function finalizeAllExpiredAttemptsTx(
  existingClient = null,
  quizId = null,
  nowMs = Date.now()
) {
  return withTransaction(async (client) => {
    const nowIso = new Date(nowMs).toISOString();
    const params = [nowIso];
    let quizFilterSql = '';
    if (Number.isInteger(quizId) && quizId > 0) {
      params.push(quizId);
      quizFilterSql = ` AND quiz_id = $${params.length}`;
    }

    const expiredRows = await queryAll(
      `SELECT id
       FROM exam_attempts
       WHERE status = 'in_progress'
         AND expires_at IS NOT NULL
         AND expires_at <= $1${quizFilterSql}
       ORDER BY id ASC
       FOR UPDATE SKIP LOCKED`,
      params,
      client
    );

    let finalizedCount = 0;
    for (const row of expiredRows) {
      const outcome = await reconcileAttemptLifecycleTx(row.id, client, nowMs);
      if (outcome.autoSubmitted) {
        finalizedCount += 1;
      }
    }
    return finalizedCount;
  }, existingClient);
}

module.exports = {
  VALID_TIMER_MODES,
  DEFAULT_PER_QUESTION_SECONDS,
  MIN_PER_QUESTION_SECONDS,
  MAX_PER_QUESTION_SECONDS,
  DEFAULT_REVIEW_PERIOD_SECONDS,
  MIN_REVIEW_PERIOD_SECONDS,
  MAX_REVIEW_PERIOD_SECONDS,
  ATTEMPT_SELECT_COLUMNS,
  toIso,
  toMs,
  computeRemainingSeconds,
  isAttemptExpired,
  computeAttemptTotalCeilingMs,
  normalizeQuizTimerConfig,
  buildInitialAttemptTiming,
  stampQuestionWindowTx,
  markQuestionCompletedTx,
  reconcileAttemptLifecycleTx,
  finalizeExpiredAttemptsForStudentTx,
  finalizeAllExpiredAttemptsTx,
};
