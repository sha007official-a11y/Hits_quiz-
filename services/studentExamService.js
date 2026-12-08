const { queryAll, queryOne, withTransaction } = require('../config/database');
const {
  assignAttemptQuestions,
  getStudentAttemptQuestions,
  getPerQuestionProgressSummary,
  getPerQuestionBundle,
} = require('./quizDistributionService');
const {
  evaluateAndFinalizeAttemptTx,
} = require('./resultEvaluationService');
const {
  DEFAULT_PER_QUESTION_SECONDS,
  DEFAULT_REVIEW_PERIOD_SECONDS,
  ATTEMPT_SELECT_COLUMNS,
  toIso,
  toMs,
  computeRemainingSeconds,
  computeAttemptTotalCeilingMs,
  buildInitialAttemptTiming,
  stampQuestionWindowTx,
  markQuestionCompletedTx,
  reconcileAttemptLifecycleTx,
  finalizeExpiredAttemptsForStudentTx,
} = require('./examTimerService');

function createExamError(message, status = 400, code = undefined) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

async function gradeAndFinalizeAttempt(attemptId, targetStatus, submittedAtIso, client = null) {
  const evaluated = await evaluateAndFinalizeAttemptTx(
    attemptId,
    targetStatus,
    submittedAtIso,
    client
  );
  return evaluated.attempt;
}

async function finalizeExpiredAttemptsForStudent(studentId, existingClient = null) {
  return finalizeExpiredAttemptsForStudentTx(studentId, existingClient);
}

async function formatAttemptResponse(attempt, quiz, includeQuestions = false, client = null) {
  const nowMs = Date.now();
  const isFinalized = attempt.status !== 'in_progress';
  const timerMode =
    attempt.timer_mode === 'per_question' || (quiz && quiz.timer_mode === 'per_question' && !attempt.timer_mode)
      ? 'per_question'
      : 'overall';
  const currentPhase =
    timerMode === 'per_question'
      ? attempt.current_phase === 'review'
        ? 'review'
        : 'question'
      : 'overall';
  const currentQuestionOrder = Math.max(1, Number(attempt.current_question_order) || 1);

  let questionsPayload;
  let questionProgressPayload;
  if (includeQuestions && !isFinalized) {
    if (timerMode === 'per_question' && currentPhase === 'question') {
      const bundle = await getPerQuestionBundle(attempt.id, currentQuestionOrder, client);
      questionsPayload = bundle.questions;
      questionProgressPayload = bundle.questionProgress;
    } else {
      questionsPayload = await getStudentAttemptQuestions(attempt.id, client);
      if (timerMode === 'per_question') {
        questionProgressPayload = await getPerQuestionProgressSummary(
          attempt.id,
          currentQuestionOrder,
          client
        );
      }
    }
  }

  let resolvedTotalMarks = quiz ? Number(quiz.total_marks || 0) : 0;
  if (
    !isFinalized &&
    quiz &&
    Number(quiz.marks_per_question) > 0 &&
    Number(quiz.total_questions) > 0
  ) {
    resolvedTotalMarks = Number(quiz.marks_per_question) * Number(quiz.total_questions);
  } else if (
    !isFinalized &&
    Array.isArray(questionsPayload) &&
    (timerMode !== 'per_question' || currentPhase === 'review')
  ) {
    const sumMarks = questionsPayload.reduce((acc, q) => acc + Number(q.marks || 0), 0);
    if (sumMarks > 0) resolvedTotalMarks = sumMarks;
  } else {
    const maxMarksRow = await queryOne(
      `SELECT COALESCE(SUM(COALESCE(qz.marks_per_question, q.marks)), 0)::double precision AS max_marks
       FROM exam_attempt_questions eaq
       INNER JOIN exam_attempts ea ON ea.id = eaq.attempt_id
       INNER JOIN quizzes qz ON qz.id = ea.quiz_id
       INNER JOIN questions q ON q.id = eaq.question_id
       WHERE eaq.attempt_id = $1`,
      [attempt.id],
      client
    );
    if (maxMarksRow && maxMarksRow.max_marks > 0) {
      resolvedTotalMarks = Number(maxMarksRow.max_marks);
    }
  }

  const released = Boolean(quiz && quiz.results_released);
  const percentage =
    isFinalized && released && resolvedTotalMarks > 0
      ? Number(((Number(attempt.score || 0) / resolvedTotalMarks) * 100).toFixed(2))
      : isFinalized && released
        ? 0
        : null;

  const perQuestionSeconds =
    Number(attempt.per_question_seconds) ||
    (quiz && Number(quiz.per_question_seconds)) ||
    DEFAULT_PER_QUESTION_SECONDS;
  const reviewPeriodSeconds =
    Number(attempt.review_period_seconds) ||
    (quiz && Number(quiz.review_period_seconds)) ||
    DEFAULT_REVIEW_PERIOD_SECONDS;
  const activeDeadlineIso =
    timerMode === 'per_question'
      ? toIso(attempt.phase_expires_at || attempt.expires_at)
      : toIso(attempt.expires_at);

  const payload = {
    id: attempt.id,
    quiz_id: attempt.quiz_id,
    quiz_title: quiz ? quiz.title : undefined,
    duration_minutes: quiz ? quiz.duration_minutes : undefined,
    timer_mode: timerMode,
    per_question_seconds: perQuestionSeconds,
    review_period_seconds: reviewPeriodSeconds,
    current_phase: currentPhase,
    current_question_order: currentQuestionOrder,
    total_questions: quiz ? quiz.total_questions : undefined,
    total_marks: resolvedTotalMarks,
    started_at: toIso(attempt.started_at),
    expires_at: toIso(attempt.expires_at),
    phase_started_at: toIso(attempt.phase_started_at || attempt.started_at),
    phase_expires_at: activeDeadlineIso,
    review_started_at: toIso(attempt.review_started_at),
    review_expires_at: toIso(attempt.review_expires_at),
    submitted_at: toIso(attempt.submitted_at),
    remaining_seconds:
      !isFinalized ? computeRemainingSeconds(attempt.expires_at, nowMs) : 0,
    phase_remaining_seconds:
      !isFinalized ? computeRemainingSeconds(activeDeadlineIso, nowMs) : 0,
    server_time: new Date(nowMs).toISOString(),
    status: attempt.status,
    violation_count: attempt.violation_count || 0,
    max_violations: 2,
    score: isFinalized && released ? Number(attempt.score || 0) : null,
    percentage,
    results_released: released,
  };

  if (includeQuestions && !isFinalized) {
    payload.questions = questionsPayload;
    if (questionProgressPayload !== undefined) {
      payload.question_progress = questionProgressPayload;
    }
  }

  return payload;
}

async function listPublishedQuizzesForStudent(studentId) {
  await finalizeExpiredAttemptsForStudent(studentId);
  const rows = await queryAll(
    `SELECT
       q.id,
       q.title,
       q.description,
       q.duration_minutes,
       q.timer_mode,
       q.per_question_seconds,
       q.review_period_seconds,
       q.total_questions,
       q.marks_per_question,
       q.total_marks,
       q.allow_multiple_attempts,
       q.max_attempts,
       q.results_released,
       q.created_at,
       (
         SELECT ea.id
         FROM exam_attempts ea
         WHERE ea.quiz_id = q.id AND ea.student_id = $1
         ORDER BY ea.id DESC
         LIMIT 1
       ) AS latest_attempt_id,
       (
         SELECT ea.status
         FROM exam_attempts ea
         WHERE ea.quiz_id = q.id AND ea.student_id = $1
         ORDER BY ea.id DESC
         LIMIT 1
       ) AS latest_attempt_status,
       (
         SELECT ea.score
         FROM exam_attempts ea
         WHERE ea.quiz_id = q.id AND ea.student_id = $1
         ORDER BY ea.id DESC
         LIMIT 1
       ) AS latest_attempt_score,
       (
         SELECT COUNT(*)::int
         FROM exam_attempts ea
         WHERE ea.quiz_id = q.id AND ea.student_id = $1 AND ea.status IN ('submitted', 'auto_submitted', 'cancelled')
       ) AS completed_attempts,
       (
         SELECT COUNT(*)::int
         FROM exam_attempts ea
         WHERE ea.quiz_id = q.id AND ea.student_id = $1 AND ea.status = 'in_progress'
       ) AS active_attempts
     FROM quizzes q
     WHERE q.status = 'published'
     ORDER BY q.created_at DESC, q.id DESC`,
    [studentId]
  );

  return rows.map((row) => {
    const maxAttempts = row.max_attempts || 1;
    const completedAttempts = Number(row.completed_attempts || 0);
    const hasActiveAttempt = Number(row.active_attempts || 0) > 0;
    const limitReached = !hasActiveAttempt && completedAttempts >= maxAttempts;

    let availabilityStatus = 'Available';
    if (hasActiveAttempt) {
      availabilityStatus = 'In Progress';
    } else if (limitReached) {
      availabilityStatus = 'Completed';
    }

    return {
      id: row.id,
      title: row.title,
      description: row.description,
      duration_minutes: row.duration_minutes,
      timer_mode: row.timer_mode === 'per_question' ? 'per_question' : 'overall',
      per_question_seconds: Number(row.per_question_seconds) || DEFAULT_PER_QUESTION_SECONDS,
      review_period_seconds: Number(row.review_period_seconds) || DEFAULT_REVIEW_PERIOD_SECONDS,
      total_questions: row.total_questions,
      total_marks: row.total_marks,
      max_attempts: maxAttempts,
      completed_attempts: completedAttempts,
      has_active_attempt: hasActiveAttempt,
      can_start: !limitReached,
      availability_status: availabilityStatus,
      latest_attempt_id: row.latest_attempt_id || null,
      latest_attempt_status: row.latest_attempt_status || null,
      latest_attempt_results_released: Boolean(row.results_released),
      latest_attempt_score:
        Boolean(row.results_released) &&
        row.latest_attempt_status &&
        row.latest_attempt_status !== 'in_progress'
          ? Number(row.latest_attempt_score || 0)
          : null,
      created_at: toIso(row.created_at),
    };
  });
}

async function getQuizDetailsForStudent(studentId, quizId) {
  const id = Number.parseInt(quizId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createExamError('Invalid quiz ID.', 400);
  }

  return withTransaction(async (client) => {
    const quiz = await queryOne(
      `SELECT id, title, description, duration_minutes, timer_mode,
              per_question_seconds, review_period_seconds, total_questions,
              marks_per_question, total_marks, status, allow_multiple_attempts, max_attempts,
              results_released
       FROM quizzes
       WHERE id = $1`,
      [id],
      client
    );
    if (!quiz || quiz.status !== 'published') {
      throw createExamError('Published quiz not found.', 404);
    }

    let latestAttempt = await queryOne(
      `SELECT ${ATTEMPT_SELECT_COLUMNS}
       FROM exam_attempts
       WHERE student_id = $1 AND quiz_id = $2
       ORDER BY id DESC
       LIMIT 1
       FOR UPDATE`,
      [studentId, id],
      client
    );

    if (latestAttempt && latestAttempt.status === 'in_progress') {
      const reconciled = await reconcileAttemptLifecycleTx(latestAttempt.id, client, Date.now(), {
        prefetchedAttempt: latestAttempt,
        prefetchedQuiz: quiz,
      });
      latestAttempt = reconciled.attempt;
    }

    const maxAttempts = quiz.max_attempts || 1;
    const completedRow = await queryOne(
      `SELECT COUNT(*)::int AS count
       FROM exam_attempts
       WHERE student_id = $1 AND quiz_id = $2 AND status IN ('submitted', 'auto_submitted', 'cancelled')`,
      [studentId, id],
      client
    );
    const completedAttempts = Number(completedRow.count);
    const hasActiveAttempt = Boolean(latestAttempt && latestAttempt.status === 'in_progress');
    const attemptsRemaining = Math.max(0, maxAttempts - completedAttempts);
    const eligibleToStart = hasActiveAttempt || completedAttempts < maxAttempts;

    return {
      quiz: {
        id: quiz.id,
        title: quiz.title,
        description: quiz.description,
        duration_minutes: quiz.duration_minutes,
        timer_mode: quiz.timer_mode === 'per_question' ? 'per_question' : 'overall',
        per_question_seconds: Number(quiz.per_question_seconds) || DEFAULT_PER_QUESTION_SECONDS,
        review_period_seconds: Number(quiz.review_period_seconds) || DEFAULT_REVIEW_PERIOD_SECONDS,
        total_questions: quiz.total_questions,
        total_marks: quiz.total_marks,
        max_attempts: maxAttempts,
        completed_attempts: completedAttempts,
        attempts_remaining: attemptsRemaining,
        eligible_to_start: eligibleToStart,
        allow_multiple_attempts: maxAttempts > 1,
      },
      attempt: latestAttempt
        ? await formatAttemptResponse(latestAttempt, quiz, hasActiveAttempt, client)
        : null,
    };
  });
}

/**
 * Starts a new exam attempt (assigning randomized questions & starting server timer)
 * or resumes an active unexpired attempt without resetting questions or timer.
 * Uses FOR UPDATE row locking and retries gracefully on concurrent start races (23505).
 */
async function startOrResumeQuizAttempt(studentId, quizId) {
  const id = Number.parseInt(quizId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createExamError('Invalid quiz ID.', 400);
  }

  const runAttemptTx = async () =>
    withTransaction(async (client) => {
      const quiz = await queryOne(
        `SELECT id, title, description, duration_minutes, timer_mode,
                per_question_seconds, review_period_seconds, total_questions,
                marks_per_question, total_marks, status, allow_multiple_attempts, max_attempts,
                results_released
         FROM quizzes
         WHERE id = $1`,
        [id],
        client
      );
      if (!quiz || quiz.status !== 'published') {
        throw createExamError('This quiz is not available.', 404);
      }

      const maxAttempts = quiz.max_attempts || 1;
      const existing = await queryOne(
        `SELECT ${ATTEMPT_SELECT_COLUMNS}
         FROM exam_attempts
         WHERE student_id = $1 AND quiz_id = $2
         ORDER BY id DESC
         LIMIT 1
         FOR UPDATE`,
        [studentId, id],
        client
      );

      if (existing) {
        if (existing.status === 'in_progress') {
          await assignAttemptQuestions(existing.id, client);
          const reconciled = await reconcileAttemptLifecycleTx(existing.id, client);
          const activeAttempt = reconciled.attempt;

          if (reconciled.autoSubmitted || activeAttempt.status !== 'in_progress') {
            const compRow = await queryOne(
              `SELECT COUNT(*)::int AS count
               FROM exam_attempts
               WHERE student_id = $1 AND quiz_id = $2 AND status IN ('submitted', 'auto_submitted', 'cancelled')`,
              [studentId, id],
              client
            );
            if (compRow.count >= maxAttempts) {
              return {
                mode: 'expired_finalized',
                attemptPayload: await formatAttemptResponse(activeAttempt, quiz, false, client),
              };
            }
          } else {
            return {
              mode: 'resumed',
              attemptPayload: await formatAttemptResponse(activeAttempt, quiz, true, client),
            };
          }
        } else {
          const compRow = await queryOne(
            `SELECT COUNT(*)::int AS count
             FROM exam_attempts
             WHERE student_id = $1 AND quiz_id = $2 AND status IN ('submitted', 'auto_submitted', 'cancelled')`,
            [studentId, id],
            client
          );
          if (compRow.count >= maxAttempts) {
            throw createExamError(
              'You have reached the maximum allowed attempts for this quiz.',
              409,
              'ATTEMPT_ALREADY_COMPLETED'
            );
          }
        }
      }

      const nowMs = Date.now();
      const timing = buildInitialAttemptTiming(quiz, quiz.total_questions, nowMs);

      const insertRes = await client.query(
        `INSERT INTO exam_attempts (
           student_id, quiz_id, started_at, expires_at, status,
           timer_mode, per_question_seconds, review_period_seconds,
           current_phase, current_question_order, phase_started_at, phase_expires_at,
           review_started_at, review_expires_at
         )
         VALUES ($1, $2, $3, $4, 'in_progress', $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING ${ATTEMPT_SELECT_COLUMNS}`,
        [
          studentId,
          id,
          timing.startedAtIso,
          timing.expiresAtIso,
          timing.timerMode,
          timing.perQuestionSeconds,
          timing.reviewPeriodSeconds,
          timing.currentPhase,
          timing.currentQuestionOrder,
          timing.phaseStartedAtIso,
          timing.phaseExpiresAtIso,
          timing.reviewStartedAtIso,
          timing.reviewExpiresAtIso,
        ]
      );
      const createdAttempt = insertRes.rows[0];

      await assignAttemptQuestions(createdAttempt.id, client);
      if (timing.timerMode === 'per_question') {
        await stampQuestionWindowTx(
          client,
          createdAttempt.id,
          1,
          toMs(timing.phaseStartedAtIso),
          toMs(timing.phaseExpiresAtIso)
        );
      }

      return {
        mode: 'started',
        attemptPayload: await formatAttemptResponse(createdAttempt, quiz, true, client),
      };
    });

  let outcome;
  try {
    outcome = await runAttemptTx();
  } catch (err) {
    // Handle concurrent first-attempt race hitting partial unique index idx_unique_active_attempt
    if (err && err.code === '23505') {
      outcome = await runAttemptTx();
    } else {
      throw err;
    }
  }

  if (outcome.mode === 'expired_finalized') {
    return {
      statusCode: 200,
      autoSubmitted: true,
      attempt: outcome.attemptPayload,
    };
  }

  return {
    statusCode: outcome.mode === 'started' ? 201 : 200,
    autoSubmitted: false,
    attempt: outcome.attemptPayload,
  };
}

async function requireOwnedAttempt(studentId, attemptId, client, forUpdate = false) {
  const id = Number.parseInt(attemptId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createExamError('Invalid attempt ID.', 400);
  }

  const lockSql = forUpdate ? ' FOR UPDATE OF ea' : '';
  const row = await queryOne(
    `SELECT ea.id, ea.student_id, ea.quiz_id, ea.started_at, ea.expires_at, ea.submitted_at,
            ea.score, ea.status, ea.violation_count, ea.timer_mode, ea.per_question_seconds,
            ea.review_period_seconds, ea.current_phase, ea.current_question_order,
            ea.phase_started_at, ea.phase_expires_at, ea.review_started_at, ea.review_expires_at,
            qz.id AS qz_id, qz.title AS qz_title, qz.description AS qz_description,
            qz.duration_minutes AS qz_duration_minutes, qz.timer_mode AS qz_timer_mode,
            qz.per_question_seconds AS qz_per_question_seconds,
            qz.review_period_seconds AS qz_review_period_seconds,
            qz.total_questions AS qz_total_questions,
            qz.marks_per_question AS qz_marks_per_question,
            qz.total_marks AS qz_total_marks, qz.status AS qz_status,
            qz.allow_multiple_attempts AS qz_allow_multiple_attempts,
            qz.max_attempts AS qz_max_attempts, qz.results_released AS qz_results_released
     FROM exam_attempts ea
     INNER JOIN quizzes qz ON qz.id = ea.quiz_id
     WHERE ea.id = $1${lockSql}`,
    [id],
    client
  );
  if (!row) {
    throw createExamError('Exam attempt not found.', 404);
  }

  if (row.student_id !== studentId) {
    throw createExamError('You are not authorized to access this exam attempt.', 403);
  }

  const attempt = {
    id: row.id,
    student_id: row.student_id,
    quiz_id: row.quiz_id,
    started_at: row.started_at,
    expires_at: row.expires_at,
    submitted_at: row.submitted_at,
    score: row.score,
    status: row.status,
    violation_count: row.violation_count,
    timer_mode: row.timer_mode,
    per_question_seconds: row.per_question_seconds,
    review_period_seconds: row.review_period_seconds,
    current_phase: row.current_phase,
    current_question_order: row.current_question_order,
    phase_started_at: row.phase_started_at,
    phase_expires_at: row.phase_expires_at,
    review_started_at: row.review_started_at,
    review_expires_at: row.review_expires_at,
  };
  const quiz = {
    id: row.qz_id,
    title: row.qz_title,
    description: row.qz_description,
    duration_minutes: row.qz_duration_minutes,
    timer_mode: row.qz_timer_mode,
    per_question_seconds: row.qz_per_question_seconds,
    review_period_seconds: row.qz_review_period_seconds,
    total_questions: row.qz_total_questions,
    marks_per_question: row.qz_marks_per_question,
    total_marks: row.qz_total_marks,
    status: row.qz_status,
    allow_multiple_attempts: row.qz_allow_multiple_attempts,
    max_attempts: row.qz_max_attempts,
    results_released: row.qz_results_released,
  };
  return { attempt, quiz };
}

async function getAttemptStateForStudent(studentId, attemptId) {
  return withTransaction(async (client) => {
    const { attempt: initialAttempt, quiz } = await requireOwnedAttempt(
      studentId,
      attemptId,
      client,
      true
    );

    let attempt = initialAttempt;
    if (attempt.status === 'in_progress') {
      const reconciled = await reconcileAttemptLifecycleTx(attempt.id, client, Date.now(), {
        prefetchedAttempt: initialAttempt,
        prefetchedQuiz: quiz,
      });
      attempt = reconciled.attempt;
    }

    return formatAttemptResponse(
      attempt,
      quiz,
      attempt.status === 'in_progress',
      client
    );
  });
}

function validateSelectedOptionForAssignedQuestion(assignedRow, rawAnswer) {
  const answer = String(rawAnswer ?? '').trim().toUpperCase();
  if (!['A', 'B', 'C', 'D'].includes(answer)) {
    throw createExamError('Selected answer must be A, B, C, or D.', 400);
  }

  let optionOrder = ['A', 'B', 'C', 'D'];
  try {
    const parsed = JSON.parse(assignedRow.option_order || '[]');
    if (Array.isArray(parsed) && parsed.length > 0) {
      optionOrder = parsed;
    }
  } catch {
    // fallback to canonical option keys
  }

  const optionTextByKey = {
    A: assignedRow.option_a,
    B: assignedRow.option_b,
    C: assignedRow.option_c,
    D: assignedRow.option_d,
  };

  if (
    !optionOrder.includes(answer) ||
    typeof optionTextByKey[answer] !== 'string' ||
    optionTextByKey[answer].trim() === ''
  ) {
    throw createExamError('Selected option does not belong to this question.', 400);
  }

  return answer;
}

async function saveStudentAnswer(studentId, attemptId, questionId, selectedAnswer) {
  return withTransaction(async (client) => {
    const { attempt: initialAttempt, quiz } = await requireOwnedAttempt(studentId, attemptId, client, true);

    if (initialAttempt.status === 'cancelled') {
      throw createExamError(
        'Your examination has been cancelled because of repeated violations.',
        409,
        'ATTEMPT_CANCELLED'
      );
    }

    if (initialAttempt.status !== 'in_progress') {
      throw createExamError(
        'This exam attempt has already been submitted.',
        409,
        'ATTEMPT_ALREADY_SUBMITTED'
      );
    }

    const reconciled = await reconcileAttemptLifecycleTx(initialAttempt.id, client, Date.now(), {
      prefetchedAttempt: initialAttempt,
      prefetchedQuiz: quiz,
      skipStampCheck: true,
    });
    const attempt = reconciled.attempt;

    if (reconciled.autoSubmitted || attempt.status !== 'in_progress') {
      throw createExamError(
        'Exam time has expired. Your attempt has been automatically submitted.',
        409,
        'ATTEMPT_EXPIRED'
      );
    }

    const qId = Number.parseInt(questionId, 10);
    if (!Number.isInteger(qId) || qId < 1) {
      throw createExamError('Invalid question ID.', 400);
    }

    const assignedRow = await queryOne(
      `SELECT eaq.question_order, eaq.option_order, q.option_a, q.option_b, q.option_c, q.option_d
       FROM exam_attempt_questions eaq
       INNER JOIN questions q ON q.id = eaq.question_id
       WHERE eaq.attempt_id = $1 AND eaq.question_id = $2`,
      [attempt.id, qId],
      client
    );
    if (!assignedRow) {
      throw createExamError(
        'This question is not assigned to your exam attempt.',
        403
      );
    }

    if (attempt.timer_mode === 'per_question' && attempt.current_phase === 'question') {
      const assignedOrder = Number(assignedRow.question_order);
      const activeOrder = Number(attempt.current_question_order || 1);
      if (assignedOrder < activeOrder) {
        throw createExamError(
          'Previous questions are locked until the Review Period begins.',
          409,
          'QUESTION_PHASE_LOCKED'
        );
      }
      if (assignedOrder > activeOrder) {
        throw createExamError(
          'You cannot skip ahead to a future question before its timer starts.',
          409,
          'QUESTION_NOT_YET_AVAILABLE'
        );
      }
    }

    const answer = validateSelectedOptionForAssignedQuestion(
      assignedRow,
      selectedAnswer
    );
    const answeredAtIso = new Date().toISOString();

    const savedRow = await queryOne(
      `INSERT INTO student_answers (attempt_id, question_id, selected_answer, answered_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT(attempt_id, question_id) DO UPDATE SET
         selected_answer = EXCLUDED.selected_answer,
         answered_at = EXCLUDED.answered_at
       RETURNING id, attempt_id, question_id, selected_answer, answered_at`,
      [attempt.id, qId, answer, answeredAtIso],
      client
    );

    const activeDeadlineIso =
      attempt.timer_mode === 'per_question'
        ? toIso(attempt.phase_expires_at || attempt.expires_at)
        : toIso(attempt.expires_at);

    return {
      id: savedRow ? savedRow.id : null,
      student_id: attempt.student_id,
      quiz_id: quiz ? quiz.id : attempt.quiz_id,
      attempt_id: attempt.id,
      question_id: qId,
      question_order: Number(assignedRow.question_order),
      selected_answer: answer,
      is_answered: true,
      answered_at: savedRow ? toIso(savedRow.answered_at) : answeredAtIso,
      current_phase: attempt.current_phase,
      current_question_order: Number(attempt.current_question_order || 1),
      remaining_seconds: computeRemainingSeconds(attempt.expires_at),
      phase_remaining_seconds: computeRemainingSeconds(activeDeadlineIso),
    };
  });
}

async function advanceAttemptQuestion(
  studentId,
  attemptId,
  { fromQuestionOrder = null, questionId = null, selectedAnswer = null } = {}
) {
  return withTransaction(async (client) => {
    const { attempt: initialAttempt, quiz } = await requireOwnedAttempt(
      studentId,
      attemptId,
      client,
      true
    );

    if (initialAttempt.status === 'cancelled') {
      throw createExamError(
        'Your examination has been cancelled because of repeated violations.',
        409,
        'ATTEMPT_CANCELLED'
      );
    }

    if (initialAttempt.status !== 'in_progress') {
      return {
        alreadyFinalized: true,
        alreadyAdvanced: true,
        attempt: await formatAttemptResponse(initialAttempt, quiz, false, client),
      };
    }

    const nowMs = Date.now();
    const reconciled = await reconcileAttemptLifecycleTx(initialAttempt.id, client, nowMs, {
      prefetchedAttempt: initialAttempt,
      prefetchedQuiz: quiz,
      skipStampCheck: true,
    });
    const attempt = reconciled.attempt;

    if (reconciled.autoSubmitted || attempt.status !== 'in_progress') {
      return {
        alreadyFinalized: true,
        alreadyAdvanced: true,
        attempt: await formatAttemptResponse(attempt, quiz, false, client),
      };
    }

    if (attempt.timer_mode !== 'per_question') {
      throw createExamError(
        'Question advancing is only available for per-question timed quizzes.',
        400,
        'INVALID_TIMER_MODE'
      );
    }

    const expectedOrder =
      fromQuestionOrder !== null && fromQuestionOrder !== undefined && String(fromQuestionOrder).trim() !== ''
        ? Number.parseInt(fromQuestionOrder, 10)
        : Number(attempt.current_question_order || 1);

    if (!Number.isInteger(expectedOrder) || expectedOrder < 1) {
      throw createExamError('Invalid from_question_order.', 400);
    }

    if (
      attempt.current_phase !== 'question' ||
      Number(attempt.current_question_order) !== expectedOrder
    ) {
      return {
        alreadyFinalized: false,
        alreadyAdvanced: true,
        attempt: await formatAttemptResponse(attempt, quiz, true, client),
      };
    }

    const currentRow = await queryOne(
      `SELECT eaq.question_id, eaq.question_order, eaq.option_order,
              q.option_a, q.option_b, q.option_c, q.option_d,
              (SELECT COUNT(*)::int FROM exam_attempt_questions WHERE attempt_id = $1) AS total_assigned
       FROM exam_attempt_questions eaq
       INNER JOIN questions q ON q.id = eaq.question_id
       WHERE eaq.attempt_id = $1 AND eaq.question_order = $2`,
      [attempt.id, expectedOrder],
      client
    );
    if (!currentRow) {
      throw createExamError('Current question record not found.', 404);
    }

    let hasSavedAnswer = false;
    if (
      selectedAnswer !== null &&
      selectedAnswer !== undefined &&
      String(selectedAnswer).trim() !== ''
    ) {
      const parsedQid =
        questionId !== null && questionId !== undefined && String(questionId).trim() !== ''
          ? Number.parseInt(questionId, 10)
          : currentRow.question_id;
      if (parsedQid !== currentRow.question_id) {
        throw createExamError(
          'Provided question_id does not match the active question.',
          409,
          'QUESTION_MISMATCH'
        );
      }
      const validAns = validateSelectedOptionForAssignedQuestion(currentRow, selectedAnswer);
      await client.query(
        `INSERT INTO student_answers (attempt_id, question_id, selected_answer, answered_at)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT(attempt_id, question_id) DO UPDATE SET
           selected_answer = EXCLUDED.selected_answer,
           answered_at = EXCLUDED.answered_at`,
        [attempt.id, currentRow.question_id, validAns, new Date(nowMs).toISOString()]
      );
      hasSavedAnswer = true;
    }

    if (!hasSavedAnswer) {
      const savedAnsRow = await queryOne(
        `SELECT selected_answer
         FROM student_answers
         WHERE attempt_id = $1 AND question_id = $2`,
        [attempt.id, currentRow.question_id],
        client
      );
      hasSavedAnswer = Boolean(savedAnsRow && savedAnsRow.selected_answer);
    }
    if (!hasSavedAnswer) {
      throw createExamError(
        'Select an answer before proceeding early, or wait for the 60-second timer to advance automatically.',
        409,
        'ANSWER_REQUIRED_TO_ADVANCE'
      );
    }

    const totalQuestions = Math.max(
      1,
      Number(currentRow.total_assigned || 0) || Number(quiz ? quiz.total_questions : 1)
    );
    const perQMs =
      Math.max(1, Number(attempt.per_question_seconds) || DEFAULT_PER_QUESTION_SECONDS) * 1000;
    const revMs =
      Math.max(1, Number(attempt.review_period_seconds) || DEFAULT_REVIEW_PERIOD_SECONDS) * 1000;

    let nextPhase = 'question';
    let nextOrder = expectedOrder;
    const nextStartIso = new Date(nowMs).toISOString();
    let nextPhaseExpMs;
    let nextRevStartedIso = null;
    let nextRevExpiresIso = null;
    let nextExpiresMs;

    if (expectedOrder < totalQuestions) {
      nextOrder = expectedOrder + 1;
      nextPhaseExpMs = nowMs + perQMs;
      const nextPhaseExpIso = new Date(nextPhaseExpMs).toISOString();
      await client.query(
        `UPDATE exam_attempt_questions
         SET completed_at = CASE
               WHEN question_order = $2 THEN COALESCE(completed_at, $1::timestamptz)
               ELSE completed_at
             END,
             started_at = CASE
               WHEN question_order = $3 THEN COALESCE(started_at, $1::timestamptz)
               ELSE started_at
             END,
             expires_at = CASE
               WHEN question_order = $3 THEN COALESCE(expires_at, $4::timestamptz)
               ELSE expires_at
             END
         WHERE attempt_id = $5 AND question_order IN ($2, $3)`,
        [nextStartIso, expectedOrder, nextOrder, nextPhaseExpIso, attempt.id]
      );
      nextExpiresMs = computeAttemptTotalCeilingMs(
        nextPhaseExpMs,
        nextOrder,
        totalQuestions,
        perQMs,
        revMs
      );
    } else {
      await markQuestionCompletedTx(client, attempt.id, expectedOrder, nowMs);
      nextPhase = 'review';
      nextPhaseExpMs = nowMs + revMs;
      nextRevStartedIso = nextStartIso;
      nextRevExpiresIso = new Date(nextPhaseExpMs).toISOString();
      nextExpiresMs = nextPhaseExpMs;
    }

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
        nextPhase,
        nextOrder,
        nextStartIso,
        new Date(nextPhaseExpMs).toISOString(),
        nextRevStartedIso,
        nextRevExpiresIso,
        new Date(nextExpiresMs).toISOString(),
        attempt.id,
      ],
      client
    );

    return {
      alreadyFinalized: false,
      alreadyAdvanced: false,
      attempt: await formatAttemptResponse(updated, quiz, true, client),
    };
  });
}

async function submitStudentAttempt(studentId, attemptId, answers = []) {
  return withTransaction(async (client) => {
    const { attempt: initialAttempt, quiz } = await requireOwnedAttempt(studentId, attemptId, client, true);

    if (initialAttempt.status !== 'in_progress') {
      return {
        alreadySubmitted: true,
        attempt: await formatAttemptResponse(initialAttempt, quiz, false, client),
      };
    }

    const reconciled = await reconcileAttemptLifecycleTx(initialAttempt.id, client, Date.now(), {
      prefetchedAttempt: initialAttempt,
      prefetchedQuiz: quiz,
      skipStampCheck: true,
    });
    const attempt = reconciled.attempt;

    if (reconciled.autoSubmitted || attempt.status !== 'in_progress') {
      return {
        alreadySubmitted: true,
        attempt: await formatAttemptResponse(attempt, quiz, false, client),
      };
    }

    if (attempt.timer_mode === 'per_question' && attempt.current_phase !== 'review') {
      throw createExamError(
        'Manual submission is unlocked once you reach the Review Period.',
        409,
        'REVIEW_PHASE_REQUIRED'
      );
    }

    if (Array.isArray(answers) && answers.length > 0) {
      for (const item of answers) {
        const qId = Number.parseInt(item && item.question_id, 10);
        const ans = String((item && item.selected_answer) ?? '')
          .trim()
          .toUpperCase();

        if (!Number.isInteger(qId) || qId < 1) {
          throw createExamError('Invalid question ID in submitted answers.', 400);
        }
        const assignedRow = await queryOne(
          `SELECT eaq.option_order, q.option_a, q.option_b, q.option_c, q.option_d
           FROM exam_attempt_questions eaq
           INNER JOIN questions q ON q.id = eaq.question_id
           WHERE eaq.attempt_id = $1 AND eaq.question_id = $2`,
          [attempt.id, qId],
          client
        );
        if (!assignedRow) {
          throw createExamError(
            'Cannot submit answer for a question not assigned to this attempt.',
            403
          );
        }
        if (ans) {
          const validAns = validateSelectedOptionForAssignedQuestion(assignedRow, ans);
          await client.query(
            `INSERT INTO student_answers (attempt_id, question_id, selected_answer, answered_at)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT(attempt_id, question_id) DO UPDATE SET
               selected_answer = EXCLUDED.selected_answer,
               answered_at = EXCLUDED.answered_at`,
            [attempt.id, qId, validAns, new Date().toISOString()]
          );
        }
      }
    }

    const finalized = await gradeAndFinalizeAttempt(
      attempt.id,
      'submitted',
      new Date().toISOString(),
      client
    );

    return {
      alreadySubmitted: false,
      attempt: await formatAttemptResponse(finalized, quiz, false, client),
    };
  });
}

async function getAssignedQuestionsForAttempt(studentId, attemptId) {
  return withTransaction(async (client) => {
    const { attempt: initialAttempt, quiz } = await requireOwnedAttempt(studentId, attemptId, client, true);

    if (initialAttempt.status === 'cancelled') {
      throw createExamError(
        'Your examination has been cancelled because of repeated violations.',
        409,
        'ATTEMPT_CANCELLED'
      );
    }

    if (initialAttempt.status !== 'in_progress') {
      throw createExamError(
        'This exam attempt has already been submitted.',
        409,
        'ATTEMPT_ALREADY_SUBMITTED'
      );
    }

    const reconciled = await reconcileAttemptLifecycleTx(initialAttempt.id, client, Date.now(), {
      prefetchedAttempt: initialAttempt,
      prefetchedQuiz: quiz,
    });
    const attempt = reconciled.attempt;

    if (reconciled.autoSubmitted || attempt.status !== 'in_progress') {
      throw createExamError(
        'Exam time has expired. Your attempt has been automatically submitted.',
        409,
        'ATTEMPT_EXPIRED'
      );
    }

    const isQuestionPhase =
      attempt.timer_mode === 'per_question' && attempt.current_phase === 'question';
    const currentOrder = Math.max(1, Number(attempt.current_question_order) || 1);

    const questions = await getStudentAttemptQuestions(
      attempt.id,
      client,
      isQuestionPhase ? { questionOrder: currentOrder } : {}
    );

    return {
      attempt_id: attempt.id,
      quiz_id: attempt.quiz_id,
      timer_mode: attempt.timer_mode === 'per_question' ? 'per_question' : 'overall',
      current_phase: attempt.current_phase,
      current_question_order: currentOrder,
      questions,
      question_progress:
        attempt.timer_mode === 'per_question'
          ? await getPerQuestionProgressSummary(attempt.id, currentOrder, client)
          : undefined,
    };
  });
}

module.exports = {
  listPublishedQuizzesForStudent,
  finalizeExpiredAttemptsForStudent,
  getQuizDetailsForStudent,
  startOrResumeQuizAttempt,
  getAttemptStateForStudent,
  getAssignedQuestionsForAttempt,
  saveStudentAnswer,
  advanceAttemptQuestion,
  submitStudentAttempt,
};
