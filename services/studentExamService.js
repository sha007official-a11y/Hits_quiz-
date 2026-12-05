const { db } = require('../config/database');
const {
  assignAttemptQuestions,
  getStudentAttemptQuestions,
} = require('./quizDistributionService');
const {
  evaluateAndFinalizeAttemptTx,
} = require('./resultEvaluationService');

const getPublishedQuizzesForStudentStmt = db.prepare(
  `SELECT
     q.id,
     q.title,
     q.description,
     q.duration_minutes,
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
       WHERE ea.quiz_id = q.id AND ea.student_id = ?
       ORDER BY ea.id DESC
       LIMIT 1
     ) AS latest_attempt_id,
     (
       SELECT ea.status
       FROM exam_attempts ea
       WHERE ea.quiz_id = q.id AND ea.student_id = ?
       ORDER BY ea.id DESC
       LIMIT 1
     ) AS latest_attempt_status,
     (
       SELECT ea.score
       FROM exam_attempts ea
       WHERE ea.quiz_id = q.id AND ea.student_id = ?
       ORDER BY ea.id DESC
       LIMIT 1
     ) AS latest_attempt_score,
     (
       SELECT COUNT(*)
       FROM exam_attempts ea
       WHERE ea.quiz_id = q.id AND ea.student_id = ? AND ea.status IN ('submitted', 'auto_submitted', 'cancelled')
     ) AS completed_attempts,
     (
       SELECT COUNT(*)
       FROM exam_attempts ea
       WHERE ea.quiz_id = q.id AND ea.student_id = ? AND ea.status = 'in_progress'
     ) AS active_attempts
   FROM quizzes q
   WHERE q.status = 'published'
   ORDER BY q.created_at DESC, q.id DESC`
);

const getQuizByIdStmt = db.prepare(
  `SELECT id, title, description, duration_minutes, total_questions,
          marks_per_question, total_marks, status, allow_multiple_attempts, max_attempts,
          results_released
   FROM quizzes
   WHERE id = ?`
);

const countCompletedStudentAttemptsStmt = db.prepare(
  `SELECT COUNT(*) AS count
   FROM exam_attempts
   WHERE student_id = ? AND quiz_id = ? AND status IN ('submitted', 'auto_submitted', 'cancelled')`
);

const getLatestAttemptForStudentQuizStmt = db.prepare(
  `SELECT id, student_id, quiz_id, started_at, expires_at, submitted_at, score, status, violation_count
   FROM exam_attempts
   WHERE student_id = ? AND quiz_id = ?
   ORDER BY id DESC
   LIMIT 1`
);

const getAttemptByIdStmt = db.prepare(
  `SELECT id, student_id, quiz_id, started_at, expires_at, submitted_at, score, status, violation_count
   FROM exam_attempts
   WHERE id = ?`
);

const insertAttemptStmt = db.prepare(
  `INSERT INTO exam_attempts (student_id, quiz_id, started_at, expires_at, status)
   VALUES (?, ?, ?, ?, 'in_progress')`
);

const checkAssignedQuestionStmt = db.prepare(
  `SELECT eaq.option_order, q.option_a, q.option_b, q.option_c, q.option_d
   FROM exam_attempt_questions eaq
   INNER JOIN questions q ON q.id = eaq.question_id
   WHERE eaq.attempt_id = ? AND eaq.question_id = ?`
);

const upsertStudentAnswerStmt = db.prepare(
  `INSERT INTO student_answers (attempt_id, question_id, selected_answer, answered_at)
   VALUES (?, ?, ?, ?)
   ON CONFLICT(attempt_id, question_id) DO UPDATE SET
     selected_answer = excluded.selected_answer,
     answered_at = excluded.answered_at`
);

const getSavedAnswerStmt = db.prepare(
  `SELECT id, attempt_id, question_id, selected_answer, answered_at
   FROM student_answers
   WHERE attempt_id = ? AND question_id = ?`
);

const computeAttemptScoreStmt = db.prepare(
  `SELECT COALESCE(SUM(
     CASE WHEN sa.selected_answer = q.correct_answer
       THEN COALESCE(qz.marks_per_question, q.marks)
       ELSE 0
     END
   ), 0) AS earned_score,
   COALESCE(SUM(COALESCE(qz.marks_per_question, q.marks)), 0) AS max_marks
   FROM exam_attempt_questions eaq
   INNER JOIN exam_attempts ea ON ea.id = eaq.attempt_id
   INNER JOIN quizzes qz ON qz.id = ea.quiz_id
   INNER JOIN questions q ON q.id = eaq.question_id
   LEFT JOIN student_answers sa
     ON sa.attempt_id = eaq.attempt_id AND sa.question_id = eaq.question_id
   WHERE eaq.attempt_id = ?`
);

const finalizeAttemptStmt = db.prepare(
  `UPDATE exam_attempts
   SET status = ?, submitted_at = ?, score = ?
   WHERE id = ? AND status = 'in_progress'`
);

const listActiveAttemptsForStudentStmt = db.prepare(
  `SELECT id, expires_at
   FROM exam_attempts
   WHERE student_id = ? AND status = 'in_progress'`
);

function createExamError(message, status = 400, code = undefined) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function computeRemainingSeconds(expiresAtIso, nowMs = Date.now()) {
  if (!expiresAtIso) return 0;
  const expMs = new Date(expiresAtIso).getTime();
  if (Number.isNaN(expMs)) return 0;
  return Math.max(0, Math.floor((expMs - nowMs) / 1000));
}

function isAttemptExpired(attempt, nowMs = Date.now()) {
  if (!attempt || !attempt.expires_at) return false;
  const expMs = new Date(attempt.expires_at).getTime();
  if (Number.isNaN(expMs)) return false;
  return nowMs >= expMs;
}

/**
 * Evaluates answers on the backend and permanently persists exam_results and
 * question_evaluations inside a transaction (evaluated at most once).
 */
const gradeAndFinalizeAttempt = db.transaction((attemptId, targetStatus, submittedAtIso) => {
  const evaluated = evaluateAndFinalizeAttemptTx(
    attemptId,
    targetStatus,
    submittedAtIso
  );
  return evaluated.attempt;
});

const finalizeExpiredAttemptsForStudent = db.transaction((studentId) => {
  const activeRows = listActiveAttemptsForStudentStmt.all(studentId);
  const nowMs = Date.now();
  const submittedAtIso = new Date(nowMs).toISOString();
  let finalizedCount = 0;

  for (const row of activeRows) {
    if (isAttemptExpired(row, nowMs)) {
      gradeAndFinalizeAttempt(row.id, 'auto_submitted', submittedAtIso);
      finalizedCount += 1;
    }
  }

  return finalizedCount;
});

function formatAttemptResponse(attempt, quiz, includeQuestions = false) {
  const nowMs = Date.now();
  const maxMarksRow = computeAttemptScoreStmt.get(attempt.id);
  const resolvedTotalMarks =
    maxMarksRow && maxMarksRow.max_marks > 0
      ? maxMarksRow.max_marks
      : (quiz ? quiz.total_marks : 0);
  const isFinalized = attempt.status !== 'in_progress';
  const released = Boolean(quiz && quiz.results_released);
  const percentage =
    isFinalized && released && resolvedTotalMarks > 0
      ? Number(((Number(attempt.score || 0) / resolvedTotalMarks) * 100).toFixed(2))
      : isFinalized && released
        ? 0
        : null;

  const payload = {
    id: attempt.id,
    quiz_id: attempt.quiz_id,
    quiz_title: quiz ? quiz.title : undefined,
    duration_minutes: quiz ? quiz.duration_minutes : undefined,
    total_questions: quiz ? quiz.total_questions : undefined,
    total_marks: resolvedTotalMarks,
    started_at: attempt.started_at,
    expires_at: attempt.expires_at,
    submitted_at: attempt.submitted_at,
    remaining_seconds:
      attempt.status === 'in_progress'
        ? computeRemainingSeconds(attempt.expires_at, nowMs)
        : 0,
    server_time: new Date(nowMs).toISOString(),
    status: attempt.status,
    violation_count: attempt.violation_count || 0,
    max_violations: 2,
    score: isFinalized && released ? attempt.score : null,
    percentage,
    results_released: released,
  };

  if (includeQuestions && attempt.status === 'in_progress') {
    payload.questions = getStudentAttemptQuestions(attempt.id);
  }

  return payload;
}

function listPublishedQuizzesForStudent(studentId) {
  finalizeExpiredAttemptsForStudent(studentId);
  const rows = getPublishedQuizzesForStudentStmt.all(
    studentId,
    studentId,
    studentId,
    studentId,
    studentId
  );

  return rows.map((row) => {
    const maxAttempts = row.max_attempts || 1;
    const completedAttempts = row.completed_attempts || 0;
    const hasActiveAttempt = (row.active_attempts || 0) > 0;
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
          ? row.latest_attempt_score
          : null,
      created_at: row.created_at,
    };
  });
}

const getQuizDetailsTx = db.transaction((studentId, id) => {
  const quiz = getQuizByIdStmt.get(id);
  if (!quiz || quiz.status !== 'published') {
    throw createExamError('Published quiz not found.', 404);
  }

  let latestAttempt = getLatestAttemptForStudentQuizStmt.get(studentId, id);
  if (latestAttempt && latestAttempt.status === 'in_progress' && isAttemptExpired(latestAttempt)) {
    latestAttempt = gradeAndFinalizeAttempt(
      latestAttempt.id,
      'auto_submitted',
      new Date().toISOString()
    );
  }

  const maxAttempts = quiz.max_attempts || 1;
  const completedAttempts = countCompletedStudentAttemptsStmt.get(studentId, id).count;
  const hasActiveAttempt = Boolean(latestAttempt && latestAttempt.status === 'in_progress');
  const attemptsRemaining = Math.max(0, maxAttempts - completedAttempts);
  const eligibleToStart = hasActiveAttempt || completedAttempts < maxAttempts;

  return {
    quiz: {
      id: quiz.id,
      title: quiz.title,
      description: quiz.description,
      duration_minutes: quiz.duration_minutes,
      total_questions: quiz.total_questions,
      total_marks: quiz.total_marks,
      max_attempts: maxAttempts,
      completed_attempts: completedAttempts,
      attempts_remaining: attemptsRemaining,
      eligible_to_start: eligibleToStart,
      allow_multiple_attempts: maxAttempts > 1,
    },
    attempt: latestAttempt ? formatAttemptResponse(latestAttempt, quiz, false) : null,
  };
});

function getQuizDetailsForStudent(studentId, quizId) {
  const id = Number.parseInt(quizId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createExamError('Invalid quiz ID.', 400);
  }

  return getQuizDetailsTx(studentId, id);
}

/**
 * Starts a new exam attempt (assigning randomized questions & starting server timer)
 * or resumes an active unexpired attempt without resetting questions or timer.
 */
const startOrResumeAttemptTx = db.transaction((studentId, quizId) => {
  const quiz = getQuizByIdStmt.get(quizId);
  if (!quiz || quiz.status !== 'published') {
    throw createExamError('This quiz is not available.', 404);
  }

  const maxAttempts = quiz.max_attempts || 1;
  const existing = getLatestAttemptForStudentQuizStmt.get(studentId, quizId);
  if (existing) {
    if (existing.status === 'in_progress') {
      if (isAttemptExpired(existing)) {
        const finalized = gradeAndFinalizeAttempt(
          existing.id,
          'auto_submitted',
          new Date().toISOString()
        );
        const completedCount = countCompletedStudentAttemptsStmt.get(studentId, quizId).count;
        if (completedCount >= maxAttempts) {
          return { mode: 'expired_finalized', attempt: finalized, quiz };
        }
      } else {
        // Ensure assigned questions exist (idempotent) and resume without resetting timer
        assignAttemptQuestions(existing.id);
        return { mode: 'resumed', attempt: existing, quiz };
      }
    } else {
      const completedCount = countCompletedStudentAttemptsStmt.get(studentId, quizId).count;
      if (completedCount >= maxAttempts) {
        throw createExamError(
          'You have reached the maximum allowed attempts for this quiz.',
          409,
          'ATTEMPT_ALREADY_COMPLETED'
        );
      }
    }
  }

  const nowMs = Date.now();
  const startedAtIso = new Date(nowMs).toISOString();
  const expiresAtIso = new Date(
    nowMs + quiz.duration_minutes * 60 * 1000
  ).toISOString();

  const insertRes = insertAttemptStmt.run(
    studentId,
    quizId,
    startedAtIso,
    expiresAtIso
  );
  const attemptId = Number(insertRes.lastInsertRowid);

  assignAttemptQuestions(attemptId);
  const createdAttempt = getAttemptByIdStmt.get(attemptId);
  return { mode: 'started', attempt: createdAttempt, quiz };
});

function startOrResumeQuizAttempt(studentId, quizId) {
  const id = Number.parseInt(quizId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createExamError('Invalid quiz ID.', 400);
  }

  const { mode, attempt, quiz } = startOrResumeAttemptTx(studentId, id);

  if (mode === 'expired_finalized') {
    return {
      statusCode: 200,
      autoSubmitted: true,
      attempt: formatAttemptResponse(attempt, quiz, false),
    };
  }

  return {
    statusCode: mode === 'started' ? 201 : 200,
    autoSubmitted: false,
    attempt: formatAttemptResponse(attempt, quiz, true),
  };
}

function requireOwnedAttempt(studentId, attemptId) {
  const id = Number.parseInt(attemptId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createExamError('Invalid attempt ID.', 400);
  }

  const attempt = getAttemptByIdStmt.get(id);
  if (!attempt) {
    throw createExamError('Exam attempt not found.', 404);
  }

  if (attempt.student_id !== studentId) {
    throw createExamError('You are not authorized to access this exam attempt.', 403);
  }

  const quiz = getQuizByIdStmt.get(attempt.quiz_id);
  return { attempt, quiz };
}

const getAttemptStateTx = db.transaction((studentId, attemptId) => {
  const { attempt: initialAttempt, quiz } = requireOwnedAttempt(
    studentId,
    attemptId
  );

  let attempt = initialAttempt;
  if (attempt.status === 'in_progress' && isAttemptExpired(attempt)) {
    attempt = gradeAndFinalizeAttempt(
      attempt.id,
      'auto_submitted',
      new Date().toISOString()
    );
  }

  return formatAttemptResponse(
    attempt,
    quiz,
    attempt.status === 'in_progress'
  );
});

function getAttemptStateForStudent(studentId, attemptId) {
  return getAttemptStateTx(studentId, attemptId);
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
    throw createExamError(
      'Selected option does not belong to this question.',
      400
    );
  }

  return answer;
}

const saveStudentAnswerTx = db.transaction(
  (studentId, attemptId, questionId, selectedAnswer) => {
    const { attempt, quiz } = requireOwnedAttempt(studentId, attemptId);

    if (attempt.status === 'cancelled') {
      throw createExamError(
        'Your examination has been cancelled because of repeated violations.',
        409,
        'ATTEMPT_CANCELLED'
      );
    }

    if (attempt.status !== 'in_progress') {
      throw createExamError(
        'This exam attempt has already been submitted.',
        409,
        'ATTEMPT_ALREADY_SUBMITTED'
      );
    }

    if (isAttemptExpired(attempt)) {
      gradeAndFinalizeAttempt(
        attempt.id,
        'auto_submitted',
        new Date().toISOString()
      );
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

    const assignedRow = checkAssignedQuestionStmt.get(attempt.id, qId);
    if (!assignedRow) {
      throw createExamError(
        'This question is not assigned to your exam attempt.',
        403
      );
    }

    const answer = validateSelectedOptionForAssignedQuestion(
      assignedRow,
      selectedAnswer
    );
    const answeredAtIso = new Date().toISOString();

    upsertStudentAnswerStmt.run(attempt.id, qId, answer, answeredAtIso);
    const savedRow = getSavedAnswerStmt.get(attempt.id, qId);

    return {
      id: savedRow ? savedRow.id : null,
      student_id: attempt.student_id,
      quiz_id: quiz ? quiz.id : attempt.quiz_id,
      attempt_id: attempt.id,
      question_id: qId,
      selected_answer: answer,
      is_answered: true,
      answered_at: savedRow ? savedRow.answered_at : answeredAtIso,
      remaining_seconds: computeRemainingSeconds(attempt.expires_at),
    };
  }
);

function saveStudentAnswer(studentId, attemptId, questionId, selectedAnswer) {
  return saveStudentAnswerTx(studentId, attemptId, questionId, selectedAnswer);
}

const submitAttemptTx = db.transaction((studentId, attemptId, answers) => {
  const { attempt, quiz } = requireOwnedAttempt(studentId, attemptId);

  if (attempt.status !== 'in_progress') {
    return { attempt, quiz, alreadySubmitted: true };
  }

  const expired = isAttemptExpired(attempt);

  if (Array.isArray(answers) && answers.length > 0 && !expired) {
    for (const item of answers) {
      const qId = Number.parseInt(item && item.question_id, 10);
      const ans = String((item && item.selected_answer) ?? '')
        .trim()
        .toUpperCase();

      if (!Number.isInteger(qId) || qId < 1) {
        throw createExamError('Invalid question ID in submitted answers.', 400);
      }
      const assignedRow = checkAssignedQuestionStmt.get(attempt.id, qId);
      if (!assignedRow) {
        throw createExamError(
          'Cannot submit answer for a question not assigned to this attempt.',
          403
        );
      }
      if (ans) {
        const validAns = validateSelectedOptionForAssignedQuestion(
          assignedRow,
          ans
        );
        upsertStudentAnswerStmt.run(
          attempt.id,
          qId,
          validAns,
          new Date().toISOString()
        );
      }
    }
  }

  const finalStatus = expired ? 'auto_submitted' : 'submitted';
  const finalized = gradeAndFinalizeAttempt(
    attempt.id,
    finalStatus,
    new Date().toISOString()
  );

  return { attempt: finalized, quiz, alreadySubmitted: false };
});

function submitStudentAttempt(studentId, attemptId, answers = []) {
  const { attempt, quiz, alreadySubmitted } = submitAttemptTx(
    studentId,
    attemptId,
    answers
  );
  return {
    alreadySubmitted,
    attempt: formatAttemptResponse(attempt, quiz, false),
  };
}

const getAssignedQuestionsTx = db.transaction((studentId, attemptId) => {
  const { attempt } = requireOwnedAttempt(studentId, attemptId);

  if (attempt.status === 'cancelled') {
    throw createExamError(
      'Your examination has been cancelled because of repeated violations.',
      409,
      'ATTEMPT_CANCELLED'
    );
  }

  if (attempt.status !== 'in_progress') {
    throw createExamError(
      'This exam attempt has already been submitted.',
      409,
      'ATTEMPT_ALREADY_SUBMITTED'
    );
  }

  if (isAttemptExpired(attempt)) {
    gradeAndFinalizeAttempt(
      attempt.id,
      'auto_submitted',
      new Date().toISOString()
    );
    throw createExamError(
      'Exam time has expired. Your attempt has been automatically submitted.',
      409,
      'ATTEMPT_EXPIRED'
    );
  }

  return {
    attempt_id: attempt.id,
    quiz_id: attempt.quiz_id,
    questions: getStudentAttemptQuestions(attempt.id),
  };
});

function getAssignedQuestionsForAttempt(studentId, attemptId) {
  return getAssignedQuestionsTx(studentId, attemptId);
}

module.exports = {
  listPublishedQuizzesForStudent,
  finalizeExpiredAttemptsForStudent,
  getQuizDetailsForStudent,
  startOrResumeQuizAttempt,
  getAttemptStateForStudent,
  getAssignedQuestionsForAttempt,
  saveStudentAnswer,
  submitStudentAttempt,
};
