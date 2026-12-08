const { queryAll, queryOne, withTransaction } = require('../config/database');

function createResultError(message, status = 400, code = undefined) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function toIso(val) {
  return val instanceof Date ? val.toISOString() : val || null;
}

const VALID_ADMIN_RESULT_STATUSES = new Set([
  'submitted',
  'auto_submitted',
  'cancelled',
  'in_progress',
]);

async function getResultSummaryRow(attemptId, client = null) {
  return queryOne(
    `SELECT er.*,
            ea.violation_count AS violation_count,
            q.title AS quiz_title,
            q.results_released AS quiz_results_released,
            s.name AS student_name,
            s.roll_number AS student_roll_number,
            s.email AS student_email
     FROM exam_results er
     INNER JOIN exam_attempts ea ON ea.id = er.attempt_id
     INNER JOIN quizzes q ON q.id = er.quiz_id
     INNER JOIN students s ON s.id = er.student_id
     WHERE er.attempt_id = $1`,
    [attemptId],
    client
  );
}

async function buildEvaluatedSummary(attemptId, targetStatus, submittedAtIso, client) {
  const attempt = await queryOne(
    `SELECT id, student_id, quiz_id, started_at, expires_at, submitted_at, score, status, violation_count
     FROM exam_attempts
     WHERE id = $1
     FOR UPDATE`,
    [attemptId],
    client
  );
  if (!attempt) {
    throw createResultError('Exam attempt not found.', 404);
  }

  const existingResult = await getResultSummaryRow(attemptId, client);
  if (existingResult) {
    return { attempt, result: existingResult, alreadyEvaluated: true };
  }

  const quiz = await queryOne(
    `SELECT id, title, total_questions, marks_per_question, total_marks, results_released
     FROM quizzes
     WHERE id = $1`,
    [attempt.quiz_id],
    client
  );

  const rows = await queryAll(
    `SELECT
       eaq.question_id,
       eaq.question_order,
       eaq.option_order,
       q.correct_answer,
       COALESCE(qz.marks_per_question, q.marks) AS max_marks,
       sa.selected_answer
     FROM exam_attempt_questions eaq
     INNER JOIN exam_attempts ea ON ea.id = eaq.attempt_id
     INNER JOIN quizzes qz ON qz.id = ea.quiz_id
     INNER JOIN questions q ON q.id = eaq.question_id
     LEFT JOIN student_answers sa
       ON sa.attempt_id = eaq.attempt_id AND sa.question_id = eaq.question_id
     WHERE eaq.attempt_id = $1
     ORDER BY eaq.question_order ASC`,
    [attemptId],
    client
  );

  const finalStatus =
    attempt.status === 'in_progress'
      ? targetStatus || 'submitted'
      : attempt.status;
  const isCancelled = finalStatus === 'cancelled';

  let correctCount = 0;
  let wrongCount = 0;
  let unansweredCount = 0;
  let totalMarks = 0;
  let marksObtained = 0;
  const evaluatedAtIso = new Date().toISOString();

  const evaluatedItems = rows.map((row) => {
    const selectedOptionId = row.selected_answer
      ? String(row.selected_answer).trim().toUpperCase()
      : null;
    const correctOptionId = String(row.correct_answer).trim().toUpperCase();
    const maxMarks = Math.max(0, Number(row.max_marks) || 0);

    let answerStatus = 'unanswered';
    let marksAwarded = 0;

    if (!selectedOptionId) {
      unansweredCount += 1;
      answerStatus = 'unanswered';
      marksAwarded = 0;
    } else if (selectedOptionId === correctOptionId) {
      correctCount += 1;
      answerStatus = 'correct';
      marksAwarded = isCancelled ? 0 : maxMarks;
    } else {
      wrongCount += 1;
      answerStatus = 'wrong';
      marksAwarded = 0;
    }

    totalMarks += maxMarks;
    marksObtained += marksAwarded;

    return {
      question_id: row.question_id,
      question_order: row.question_order,
      selected_option_id: selectedOptionId,
      correct_option_id: correctOptionId,
      answer_status: answerStatus,
      marks_awarded: marksAwarded,
      max_marks: maxMarks,
    };
  });

  if (isCancelled) {
    marksObtained = 0;
  }

  const percentage =
    !isCancelled && totalMarks > 0
      ? Number(((marksObtained / totalMarks) * 100).toFixed(2))
      : 0;
  const finalSubmittedAt =
    toIso(attempt.submitted_at) || submittedAtIso || evaluatedAtIso;
  const initialReleased = quiz && quiz.results_released ? 1 : 0;

  if (attempt.status === 'in_progress') {
    const updateRes = await client.query(
      `UPDATE exam_attempts
       SET status = $1, submitted_at = $2, score = $3
       WHERE id = $4 AND status = 'in_progress'`,
      [finalStatus, finalSubmittedAt, marksObtained, attemptId]
    );
    if (updateRes.rowCount === 0) {
      const concurrentAttempt = await queryOne(
        'SELECT id, student_id, quiz_id, started_at, expires_at, submitted_at, score, status, violation_count FROM exam_attempts WHERE id = $1',
        [attemptId],
        client
      );
      const concurrentResult = await getResultSummaryRow(attemptId, client);
      if (concurrentResult) {
        return {
          attempt: concurrentAttempt,
          result: concurrentResult,
          alreadyEvaluated: true,
        };
      }
    }
  }

  const insertRes = await client.query(
    `INSERT INTO exam_results (
       attempt_id, student_id, quiz_id,
       total_questions, correct_count, wrong_count, unanswered_count,
       total_marks, marks_obtained, percentage,
       attempt_status, submitted_at, evaluated_at, results_released
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
     ON CONFLICT (attempt_id) DO NOTHING
     RETURNING id`,
    [
      attempt.id,
      attempt.student_id,
      attempt.quiz_id,
      rows.length,
      correctCount,
      wrongCount,
      unansweredCount,
      totalMarks,
      marksObtained,
      percentage,
      finalStatus,
      finalSubmittedAt,
      evaluatedAtIso,
      initialReleased,
    ]
  );

  if (insertRes.rows.length === 0) {
    const existing = await getResultSummaryRow(attemptId, client);
    const updatedAttempt = await queryOne(
      'SELECT id, student_id, quiz_id, started_at, expires_at, submitted_at, score, status, violation_count FROM exam_attempts WHERE id = $1',
      [attemptId],
      client
    );
    return {
      attempt: updatedAttempt,
      result: existing,
      alreadyEvaluated: true,
    };
  }

  const resultId = Number(insertRes.rows[0].id);

  if (evaluatedItems.length > 0) {
    const resIds = [];
    const stuIds = [];
    const quizIds = [];
    const attIds = [];
    const qIds = [];
    const orders = [];
    const selOpts = [];
    const corOpts = [];
    const ansStatuses = [];
    const awardedArr = [];
    const maxArr = [];
    const evalTimes = [];

    for (const item of evaluatedItems) {
      resIds.push(resultId);
      stuIds.push(attempt.student_id);
      quizIds.push(attempt.quiz_id);
      attIds.push(attempt.id);
      qIds.push(item.question_id);
      orders.push(item.question_order);
      selOpts.push(item.selected_option_id);
      corOpts.push(item.correct_option_id);
      ansStatuses.push(item.answer_status);
      awardedArr.push(item.marks_awarded);
      maxArr.push(item.max_marks);
      evalTimes.push(evaluatedAtIso);
    }

    await client.query(
      `INSERT INTO question_evaluations (
         result_id, student_id, quiz_id, attempt_id, question_id, question_order,
         selected_option_id, correct_option_id, answer_status,
         marks_awarded, max_marks, evaluated_at
       )
       SELECT *
       FROM UNNEST(
         $1::int[], $2::int[], $3::int[], $4::int[], $5::int[], $6::int[],
         $7::text[], $8::text[], $9::text[], $10::double precision[], $11::double precision[], $12::timestamptz[]
       )
       ON CONFLICT (attempt_id, question_id) DO NOTHING`,
      [
        resIds,
        stuIds,
        quizIds,
        attIds,
        qIds,
        orders,
        selOpts,
        corOpts,
        ansStatuses,
        awardedArr,
        maxArr,
        evalTimes,
      ]
    );
  }

  const updatedAttempt = await queryOne(
    'SELECT id, student_id, quiz_id, started_at, expires_at, submitted_at, score, status, violation_count FROM exam_attempts WHERE id = $1',
    [attemptId],
    client
  );
  const storedResult = await getResultSummaryRow(attemptId, client);

  return {
    attempt: updatedAttempt,
    result: storedResult,
    alreadyEvaluated: false,
  };
}

/**
 * Evaluates an attempt atomically inside a PostgreSQL transaction with FOR UPDATE row lock.
 */
async function evaluateAndFinalizeAttemptTx(
  attemptId,
  targetStatus = 'submitted',
  submittedAtIso = new Date().toISOString(),
  existingClient = null
) {
  return withTransaction(async (client) => {
    const attempt = await queryOne(
      'SELECT id, student_id, quiz_id, started_at, expires_at, submitted_at, score, status, violation_count FROM exam_attempts WHERE id = $1 FOR UPDATE',
      [attemptId],
      client
    );
    if (!attempt) {
      throw createResultError('Exam attempt not found.', 404);
    }

    const existingResult = await getResultSummaryRow(attemptId, client);
    if (existingResult) {
      return {
        attempt,
        result: existingResult,
        alreadyEvaluated: true,
      };
    }

    if (attempt.status !== 'in_progress') {
      return buildEvaluatedSummary(
        attemptId,
        attempt.status,
        toIso(attempt.submitted_at) || submittedAtIso,
        client
      );
    }

    return buildEvaluatedSummary(attemptId, targetStatus, submittedAtIso, client);
  }, existingClient);
}

async function backfillMissingResultsTx(existingClient = null) {
  return withTransaction(async (client) => {
    const missingRows = await queryAll(
      `SELECT ea.id, ea.status, ea.submitted_at
       FROM exam_attempts ea
       WHERE ea.status IN ('submitted', 'auto_submitted', 'cancelled')
         AND NOT EXISTS (
           SELECT 1 FROM exam_results er WHERE er.attempt_id = ea.id
         )`,
      [],
      client
    );
    for (const row of missingRows) {
      await buildEvaluatedSummary(row.id, row.status, toIso(row.submitted_at), client);
    }
    return missingRows.length;
  }, existingClient);
}

function formatQuestionEvaluationRow(row) {
  const optionMap = {
    A: row.option_a,
    B: row.option_b,
    C: row.option_c,
    D: row.option_d,
  };
  let order = ['A', 'B', 'C', 'D'];
  try {
    const parsed = JSON.parse(row.option_order || '[]');
    if (Array.isArray(parsed) && parsed.length === 4) {
      order = parsed;
    }
  } catch {
    // keep canonical order
  }

  return {
    id: row.id,
    question_id: row.question_id,
    question_number: row.question_order,
    question_text: row.question_text,
    selected_option_id: row.selected_option_id || null,
    selected_option_text: row.selected_option_id
      ? optionMap[row.selected_option_id] || null
      : null,
    correct_option_id: row.correct_option_id,
    correct_answer: row.correct_option_id,
    correct_option_text: optionMap[row.correct_option_id] || null,
    answer_status: row.answer_status,
    marks_awarded: Number(row.marks_awarded || 0),
    max_marks: Number(row.max_marks || 0),
    evaluated_at: toIso(row.evaluated_at),
    options: order.map((key, idx) => ({
      option_id: key,
      display_label: ['A', 'B', 'C', 'D'][idx] || key,
      text: optionMap[key],
    })),
  };
}

function formatSummaryForStudent(row) {
  const released = Boolean(row.quiz_results_released || row.results_released);
  return {
    result_id: row.id,
    attempt_id: row.attempt_id,
    quiz_id: row.quiz_id,
    quiz_title: row.quiz_title,
    student_name: row.student_name,
    student_roll_number: row.student_roll_number,
    total_questions: Number(row.total_questions || 0),
    correct_count: released ? Number(row.correct_count || 0) : null,
    wrong_count: released ? Number(row.wrong_count || 0) : null,
    unanswered_count: released ? Number(row.unanswered_count || 0) : null,
    total_marks: Number(row.total_marks || 0),
    marks_obtained: released ? Number(row.marks_obtained || 0) : null,
    percentage: released ? Number(row.percentage || 0) : null,
    attempt_status: row.attempt_status,
    submitted_at: toIso(row.submitted_at),
    evaluated_at: toIso(row.evaluated_at),
    results_released: released,
  };
}

async function listResultsForStudent(studentId) {
  await backfillMissingResultsTx();
  const rows = await queryAll(
    `SELECT
       er.*,
       q.title AS quiz_title,
       q.results_released AS quiz_results_released,
       s.name AS student_name,
       s.roll_number AS student_roll_number
     FROM exam_results er
     INNER JOIN quizzes q ON q.id = er.quiz_id
     INNER JOIN students s ON s.id = er.student_id
     WHERE er.student_id = $1
     ORDER BY er.submitted_at DESC, er.id DESC`,
    [studentId]
  );
  return rows.map(formatSummaryForStudent);
}

async function getQuestionEvaluationsByAttempt(attemptId) {
  return queryAll(
    `SELECT
       qe.id,
       qe.result_id,
       qe.student_id,
       qe.quiz_id,
       qe.attempt_id,
       qe.question_id,
       qe.question_order,
       qe.selected_option_id,
       qe.correct_option_id,
       qe.answer_status,
       qe.marks_awarded,
       qe.max_marks,
       qe.evaluated_at,
       q.question_text,
       q.option_a,
       q.option_b,
       q.option_c,
       q.option_d,
       eaq.option_order
     FROM question_evaluations qe
     INNER JOIN questions q ON q.id = qe.question_id
     LEFT JOIN exam_attempt_questions eaq
       ON eaq.attempt_id = qe.attempt_id AND eaq.question_id = qe.question_id
     WHERE qe.attempt_id = $1
     ORDER BY qe.question_order ASC`,
    [attemptId]
  );
}

async function getStudentResultDetails(studentId, attemptId) {
  const id = Number.parseInt(attemptId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createResultError('Invalid attempt ID.', 400);
  }

  const attempt = await queryOne(
    'SELECT id, student_id, quiz_id, started_at, expires_at, submitted_at, score, status FROM exam_attempts WHERE id = $1',
    [id]
  );
  if (!attempt) {
    throw createResultError('Exam attempt not found.', 404);
  }
  if (attempt.student_id !== studentId) {
    throw createResultError('You are not authorized to access this result.', 403);
  }
  if (attempt.status === 'in_progress') {
    throw createResultError(
      'Results are not available while the exam attempt is still in progress.',
      409,
      'ATTEMPT_IN_PROGRESS'
    );
  }

  let stored = await getResultSummaryRow(id);
  if (!stored) {
    stored = (
      await evaluateAndFinalizeAttemptTx(id, attempt.status, toIso(attempt.submitted_at))
    ).result;
  }

  const released = Boolean(stored.quiz_results_released || stored.results_released);
  if (!released) {
    throw createResultError(
      'Results have not been released by the administrator yet.',
      403,
      'RESULTS_NOT_RELEASED'
    );
  }

  const evalRows = await getQuestionEvaluationsByAttempt(id);
  return {
    result: {
      result_id: stored.id,
      attempt_id: stored.attempt_id,
      quiz_id: stored.quiz_id,
      quiz_title: stored.quiz_title,
      student_name: stored.student_name,
      student_roll_number: stored.student_roll_number,
      total_questions: Number(stored.total_questions || 0),
      correct_count: Number(stored.correct_count || 0),
      wrong_count: Number(stored.wrong_count || 0),
      unanswered_count: Number(stored.unanswered_count || 0),
      total_marks: Number(stored.total_marks || 0),
      marks_obtained: Number(stored.marks_obtained || 0),
      percentage: Number(stored.percentage || 0),
      attempt_status: stored.attempt_status,
      submitted_at: toIso(stored.submitted_at),
      evaluated_at: toIso(stored.evaluated_at),
      results_released: true,
    },
    questions: evalRows.map(formatQuestionEvaluationRow),
  };
}

function formatSummaryForAdmin(row) {
  const isEvaluated = Boolean(row.result_id);
  const statusVal = row.attempt_status || row.status;
  return {
    result_id: row.result_id || null,
    attempt_id: row.attempt_id,
    quiz_id: row.quiz_id,
    quiz_title: row.quiz_title,
    student_id: row.student_id,
    student_name: row.student_name,
    student_roll_number: row.student_roll_number,
    student_email: row.student_email,
    total_questions: Number(isEvaluated ? row.total_questions : row.quiz_total_questions),
    correct_count: isEvaluated ? Number(row.correct_count || 0) : null,
    wrong_count: isEvaluated ? Number(row.wrong_count || 0) : null,
    unanswered_count: isEvaluated ? Number(row.unanswered_count || 0) : null,
    total_marks: Number(isEvaluated ? row.total_marks : row.quiz_total_marks),
    marks_obtained: isEvaluated ? Number(row.marks_obtained || 0) : null,
    score: isEvaluated ? Number(row.marks_obtained || 0) : null,
    percentage: isEvaluated ? Number(row.percentage || 0) : null,
    attempt_status: statusVal,
    cancelled: statusVal === 'cancelled',
    is_evaluated: isEvaluated,
    violation_count: Number(row.violation_count || 0),
    violation_types: row.violation_types || '',
    started_at: toIso(row.started_at),
    submitted_at: toIso(row.submitted_at),
    evaluated_at: toIso(row.evaluated_at),
    results_released: Boolean(row.quiz_results_released || row.er_results_released),
  };
}

async function reconcileExpiredBeforeAdminRead(quizId = null, existingClient = null) {
  const { finalizeAllExpiredAttemptsTx } = require('./examTimerService');
  return finalizeAllExpiredAttemptsTx(existingClient, quizId);
}

async function getAdminResultsOverview({ client = null, skipReconcile = false } = {}) {
  if (!skipReconcile) {
    await reconcileExpiredBeforeAdminRead(null, client);
    await backfillMissingResultsTx(client);
  }
  const row = await queryOne(
    `SELECT
       (SELECT COUNT(DISTINCT student_id)::int FROM exam_attempts) AS total_students_attempted,
       (SELECT COUNT(*)::int FROM exam_attempts WHERE status IN ('submitted', 'auto_submitted')) AS total_submitted_attempts,
       (SELECT COUNT(*)::int FROM exam_attempts WHERE status = 'cancelled') AS total_cancelled_attempts,
       (SELECT COUNT(*)::int FROM exam_attempts WHERE status = 'in_progress') AS total_in_progress_attempts,
       (SELECT COUNT(DISTINCT quiz_id)::int FROM exam_results) AS quizzes_with_results,
       (SELECT COUNT(*)::int FROM students WHERE is_active = 1) AS total_registered_students,
       (SELECT ROUND(COALESCE(AVG(marks_obtained), 0)::numeric, 2)::double precision FROM exam_results) AS average_marks,
       (SELECT ROUND(COALESCE(AVG(percentage), 0)::numeric, 2)::double precision FROM exam_results) AS average_percentage`,
    [],
    client
  );
  return {
    totalStudentsAttempted: Number(row.total_students_attempted || 0),
    totalSubmittedAttempts: Number(row.total_submitted_attempts || 0),
    totalCancelledAttempts: Number(row.total_cancelled_attempts || 0),
    totalInProgressAttempts: Number(row.total_in_progress_attempts || 0),
    quizzesWithResults: Number(row.quizzes_with_results || 0),
    totalRegisteredStudents: Number(row.total_registered_students || 0),
    averageMarks: Number(row.average_marks || 0),
    averagePercentage: Number(row.average_percentage || 0),
  };
}

async function listAdminResults(filterOrQuizId = null) {
  const opts =
    filterOrQuizId && typeof filterOrQuizId === 'object'
      ? filterOrQuizId
      : { quizId: filterOrQuizId };

  const filterQuizId =
    opts.quizId !== null && opts.quizId !== undefined && opts.quizId !== ''
      ? Number.parseInt(opts.quizId, 10)
      : null;
  if (!opts.skipReconcile) {
    await reconcileExpiredBeforeAdminRead(
      Number.isInteger(filterQuizId) && filterQuizId > 0 ? filterQuizId : null
    );
    await backfillMissingResultsTx();
  }

  const conditions = [];
  const params = [];

  if (opts.quizId !== null && opts.quizId !== undefined && opts.quizId !== '') {
    const qId = Number.parseInt(opts.quizId, 10);
    if (!Number.isInteger(qId) || qId < 1) {
      throw createResultError('Invalid quiz ID filter.', 400);
    }
    const quiz = await queryOne('SELECT id FROM quizzes WHERE id = $1', [qId]);
    if (!quiz) {
      throw createResultError('Quiz not found.', 404);
    }
    params.push(qId);
    conditions.push(`ea.quiz_id = $${params.length}`);
  }

  if (opts.status && String(opts.status).trim() !== '' && String(opts.status).trim() !== 'all') {
    const normalizedStatus = String(opts.status).trim();
    if (!VALID_ADMIN_RESULT_STATUSES.has(normalizedStatus)) {
      throw createResultError('Invalid attempt status filter.', 400);
    }
    params.push(normalizedStatus);
    conditions.push(`ea.status = $${params.length}`);
  }

  if (opts.search && String(opts.search).trim() !== '') {
    const term = `%${String(opts.search).trim()}%`;
    params.push(term);
    const idx = params.length;
    conditions.push(
      `(s.name ILIKE $${idx} OR s.roll_number ILIKE $${idx} OR s.email ILIKE $${idx})`
    );
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = await queryAll(
    `SELECT
       ea.id AS attempt_id,
       ea.student_id,
       ea.quiz_id,
       ea.started_at,
       ea.submitted_at,
       ea.status,
       ea.violation_count AS violation_count,
       er.id AS result_id,
       er.total_questions,
       er.correct_count,
       er.wrong_count,
       er.unanswered_count,
       er.total_marks,
       er.marks_obtained,
       er.percentage,
       er.attempt_status,
       er.evaluated_at,
       er.results_released AS er_results_released,
       (
         SELECT STRING_AGG(ev.violation_type, ', ' ORDER BY ev.id ASC)
         FROM exam_violations ev
         WHERE ev.attempt_id = ea.id AND ev.severity = 'confirmed'
       ) AS violation_types,
       q.title AS quiz_title,
       q.total_questions AS quiz_total_questions,
       q.total_marks AS quiz_total_marks,
       q.results_released AS quiz_results_released,
       s.name AS student_name,
       s.roll_number AS student_roll_number,
       s.email AS student_email
     FROM exam_attempts ea
     INNER JOIN quizzes q ON q.id = ea.quiz_id
     INNER JOIN students s ON s.id = ea.student_id
     LEFT JOIN exam_results er ON er.attempt_id = ea.id
     ${whereClause}
     ORDER BY COALESCE(ea.submitted_at, ea.started_at) DESC, ea.id DESC`,
    params
  );

  return rows.map(formatSummaryForAdmin);
}

async function getAdminResultDetails(attemptId) {
  const id = Number.parseInt(attemptId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createResultError('Invalid attempt ID.', 400);
  }
  const { reconcileAttemptLifecycleTx } = require('./examTimerService');
  await reconcileAttemptLifecycleTx(id);
  await backfillMissingResultsTx();

  const attempt = await queryOne(
    'SELECT id, status FROM exam_attempts WHERE id = $1',
    [id]
  );
  if (!attempt) {
    throw createResultError('Exam attempt not found.', 404);
  }
  if (attempt.status === 'in_progress') {
    throw createResultError(
      'Attempt is still in progress and has not been evaluated yet.',
      409,
      'ATTEMPT_IN_PROGRESS'
    );
  }

  const stored = await getResultSummaryRow(id);
  if (!stored) {
    throw createResultError('Evaluation record not found.', 404);
  }

  const [evalRows, violations] = await Promise.all([
    getQuestionEvaluationsByAttempt(id),
    queryAll(
      `SELECT id, violation_type, violation_count, severity, details, occurred_at
       FROM exam_violations
       WHERE attempt_id = $1
       ORDER BY id ASC`,
      [id]
    ),
  ]);

  const summary = formatSummaryForAdmin({
    ...stored,
    result_id: stored.id,
    er_results_released: stored.results_released,
  });
  summary.cancellation_reason =
    stored.attempt_status === 'cancelled'
      ? 'Cancelled automatically after repeated exam violations (tab switching / focus loss / fullscreen exit).'
      : null;

  return {
    result: summary,
    questions: evalRows.map(formatQuestionEvaluationRow),
    violations: violations.map((v) => ({ ...v, occurred_at: toIso(v.occurred_at) })),
  };
}

async function setQuizResultsReleasedTx(quizId, releasedFlag) {
  const id = Number.parseInt(quizId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createResultError('Invalid quiz ID.', 400);
  }

  return withTransaction(async (client) => {
    const quiz = await queryOne(
      'SELECT id, title, total_questions, marks_per_question, total_marks, results_released FROM quizzes WHERE id = $1 FOR UPDATE',
      [id],
      client
    );
    if (!quiz) {
      throw createResultError('Quiz not found.', 404);
    }

    if (releasedFlag) {
      await reconcileExpiredBeforeAdminRead(id, client);
      await backfillMissingResultsTx(client);

      const evalCountRow = await queryOne(
        'SELECT COUNT(*)::int AS count FROM exam_results WHERE quiz_id = $1',
        [id],
        client
      );
      if (evalCountRow.count < 1) {
        throw createResultError(
          'Cannot release results before at least one attempt has been submitted and evaluated.',
          400,
          'NO_EVALUATED_RESULTS'
        );
      }
    }

    const val = releasedFlag ? 1 : 0;
    await client.query('UPDATE quizzes SET results_released = $1 WHERE id = $2', [val, id]);
    await client.query('UPDATE exam_results SET results_released = $1 WHERE quiz_id = $2', [
      val,
      id,
    ]);

    return {
      quiz_id: id,
      quiz_title: quiz.title,
      results_released: Boolean(val),
    };
  });
}

function escapeCsvCell(value) {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

async function exportAdminResultsCsv({ quizId = null, status = '', search = '' } = {}) {
  const rows = await listAdminResults({ quizId, status, search });
  const headers = [
    'Attempt ID',
    'Student Name',
    'Roll Number',
    'Email',
    'Quiz Title',
    'Attempt Status',
    'Total Questions',
    'Correct',
    'Wrong',
    'Unanswered',
    'Marks Obtained',
    'Total Marks',
    'Percentage',
    'Violation Count',
    'Violation Types',
    'Results Released',
    'Started At',
    'Submitted At',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const r of rows) {
    const isInProgress = r.attempt_status === 'in_progress';
    lines.push(
      [
        r.attempt_id,
        r.student_name,
        r.student_roll_number,
        r.student_email,
        r.quiz_title,
        r.attempt_status,
        r.total_questions,
        isInProgress ? '' : r.correct_count,
        isInProgress ? '' : r.wrong_count,
        isInProgress ? '' : r.unanswered_count,
        isInProgress ? '' : r.marks_obtained,
        r.total_marks,
        isInProgress ? '' : `${r.percentage}%`,
        r.violation_count,
        r.violation_types || '',
        r.results_released ? 'Released' : 'Hidden',
        r.started_at || '',
        r.submitted_at || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return {
    filename: `hits_quiz_results_${new Date().toISOString().slice(0, 10)}.csv`,
    csv: `${lines.join('\r\n')}\r\n`,
    rowCount: rows.length,
  };
}

async function deleteAttemptsByIdsTx(client, quizId, attemptRows) {
  const attemptIds = attemptRows.map((r) => r.id);
  const distinctStudentIds = [...new Set(attemptRows.map((r) => r.student_id))];

  const resCountRow = await queryOne(
    'SELECT COUNT(*)::int AS cnt FROM exam_results WHERE attempt_id = ANY($1::int[])',
    [attemptIds],
    client
  );
  const deletedResultsCount = Number(resCountRow ? resCountRow.cnt : 0);

  await client.query('DELETE FROM question_evaluations WHERE attempt_id = ANY($1::int[])', [attemptIds]);
  await client.query('DELETE FROM exam_results WHERE attempt_id = ANY($1::int[])', [attemptIds]);
  await client.query('DELETE FROM exam_violations WHERE attempt_id = ANY($1::int[])', [attemptIds]);
  await client.query('DELETE FROM student_answers WHERE attempt_id = ANY($1::int[])', [attemptIds]);
  await client.query('DELETE FROM exam_attempt_questions WHERE attempt_id = ANY($1::int[])', [attemptIds]);
  await client.query('DELETE FROM exam_attempts WHERE id = ANY($1::int[])', [attemptIds]);

  const remainingResultsRow = await queryOne(
    'SELECT COUNT(*)::int AS cnt FROM exam_results WHERE quiz_id = $1',
    [quizId],
    client
  );
  if (Number(remainingResultsRow ? remainingResultsRow.cnt : 0) === 0) {
    await client.query('UPDATE quizzes SET results_released = 0 WHERE id = $1', [quizId]);
  }

  return {
    deletedAttempts: attemptIds.length,
    deletedResults: deletedResultsCount,
    deletedStudents: distinctStudentIds.length,
  };
}

async function deleteAllResultsForQuiz(quizId) {
  const id = Number.parseInt(quizId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createResultError('Invalid quiz ID.', 400);
  }

  return withTransaction(async (client) => {
    const quiz = await queryOne(
      'SELECT id, title FROM quizzes WHERE id = $1 FOR UPDATE',
      [id],
      client
    );
    if (!quiz) {
      throw createResultError('Quiz not found.', 404);
    }

    await reconcileExpiredBeforeAdminRead(id, client);

    const attemptRows = await queryAll(
      'SELECT id, student_id FROM exam_attempts WHERE quiz_id = $1 FOR UPDATE',
      [id],
      client
    );
    if (attemptRows.length === 0) {
      throw createResultError(
        `No results or attempt records exist for "${quiz.title}".`,
        400,
        'NO_RESULTS_TO_DELETE'
      );
    }

    const counts = await deleteAttemptsByIdsTx(client, id, attemptRows);
    const overview = await getAdminResultsOverview({ client, skipReconcile: true });
    return {
      quiz_id: id,
      quiz_title: quiz.title,
      deleted_attempts: counts.deletedAttempts,
      deleted_results: counts.deletedResults,
      deleted_students: counts.deletedStudents,
      overview,
    };
  });
}

async function deleteSelectedResultsForQuiz(quizId, studentIds) {
  const id = Number.parseInt(quizId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createResultError('Invalid quiz ID.', 400);
  }

  if (!Array.isArray(studentIds) || studentIds.length === 0) {
    throw createResultError('Select at least one student to delete results.', 400);
  }

  const parsedIds = studentIds.map((raw) => Number.parseInt(raw, 10));
  if (parsedIds.some((sid) => !Number.isInteger(sid) || sid < 1)) {
    throw createResultError('All selected student IDs must be valid positive integers.', 400);
  }
  const uniqueStudentIds = [...new Set(parsedIds)];

  return withTransaction(async (client) => {
    const quiz = await queryOne(
      'SELECT id, title FROM quizzes WHERE id = $1 FOR UPDATE',
      [id],
      client
    );
    if (!quiz) {
      throw createResultError('Quiz not found.', 404);
    }

    await reconcileExpiredBeforeAdminRead(id, client);

    const attemptRows = await queryAll(
      `SELECT id, student_id
       FROM exam_attempts
       WHERE quiz_id = $1 AND student_id = ANY($2::int[])
       FOR UPDATE`,
      [id, uniqueStudentIds],
      client
    );

    const foundStudents = new Set(attemptRows.map((r) => r.student_id));
    const missingIds = uniqueStudentIds.filter((sid) => !foundStudents.has(sid));
    if (missingIds.length > 0) {
      throw createResultError(
        `Validation failed: student ID(s) ${missingIds.join(', ')} do not have results or attempts for "${quiz.title}".`,
        400,
        'INVALID_SELECTED_STUDENTS'
      );
    }

    const counts = await deleteAttemptsByIdsTx(client, id, attemptRows);
    const overview = await getAdminResultsOverview({ client, skipReconcile: true });
    return {
      quiz_id: id,
      quiz_title: quiz.title,
      student_ids: uniqueStudentIds,
      deleted_attempts: counts.deletedAttempts,
      deleted_results: counts.deletedResults,
      deleted_students: counts.deletedStudents,
      overview,
    };
  });
}

module.exports = {
  evaluateAndFinalizeAttemptTx,
  backfillMissingResultsTx,
  listResultsForStudent,
  getStudentResultDetails,
  getAdminResultsOverview,
  listAdminResults,
  getAdminResultDetails,
  setQuizResultsReleasedTx,
  exportAdminResultsCsv,
  deleteAllResultsForQuiz,
  deleteSelectedResultsForQuiz,
};
