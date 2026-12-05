const { db } = require('../config/database');

function createResultError(message, status = 400, code = undefined) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

const getAttemptForEvalStmt = db.prepare(
  `SELECT id, student_id, quiz_id, started_at, expires_at, submitted_at, score, status
   FROM exam_attempts
   WHERE id = ?`
);

const getQuizForEvalStmt = db.prepare(
  `SELECT id, title, total_questions, marks_per_question, total_marks, results_released
   FROM quizzes
   WHERE id = ?`
);

const getResultByAttemptIdStmt = db.prepare(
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
   WHERE er.attempt_id = ?`
);

const getAssignedQuestionsForEvaluationStmt = db.prepare(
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
   WHERE eaq.attempt_id = ?
   ORDER BY eaq.question_order ASC`
);

const finalizeAttemptRowStmt = db.prepare(
  `UPDATE exam_attempts
   SET status = ?, submitted_at = ?, score = ?
   WHERE id = ? AND status = 'in_progress'`
);

const insertExamResultStmt = db.prepare(
  `INSERT INTO exam_results (
     attempt_id, student_id, quiz_id,
     total_questions, correct_count, wrong_count, unanswered_count,
     total_marks, marks_obtained, percentage,
     attempt_status, submitted_at, evaluated_at, results_released
   ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
);

const insertQuestionEvaluationStmt = db.prepare(
  `INSERT INTO question_evaluations (
     result_id, student_id, quiz_id, attempt_id, question_id, question_order,
     selected_option_id, correct_option_id, answer_status,
     marks_awarded, max_marks, evaluated_at
   ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
);

const getQuestionEvaluationsByAttemptStmt = db.prepare(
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
   WHERE qe.attempt_id = ?
   ORDER BY qe.question_order ASC`
);

const listStudentResultsStmt = db.prepare(
  `SELECT
     er.*,
     q.title AS quiz_title,
     q.results_released AS quiz_results_released,
     s.name AS student_name,
     s.roll_number AS student_roll_number
   FROM exam_results er
   INNER JOIN quizzes q ON q.id = er.quiz_id
   INNER JOIN students s ON s.id = er.student_id
   WHERE er.student_id = ?
   ORDER BY er.submitted_at DESC, er.id DESC`
);

const getOverviewStatsStmt = db.prepare(
  `SELECT
     (SELECT COUNT(DISTINCT student_id) FROM exam_attempts) AS total_students_attempted,
     (SELECT COUNT(*) FROM exam_attempts WHERE status IN ('submitted', 'auto_submitted')) AS total_submitted_attempts,
     (SELECT COUNT(*) FROM exam_attempts WHERE status = 'cancelled') AS total_cancelled_attempts,
     (SELECT COUNT(*) FROM exam_attempts WHERE status = 'in_progress') AS total_in_progress_attempts,
     (SELECT COUNT(DISTINCT quiz_id) FROM exam_results) AS quizzes_with_results,
     (SELECT COUNT(*) FROM students) AS total_registered_students,
     (SELECT ROUND(COALESCE(AVG(marks_obtained), 0), 2) FROM exam_results) AS average_marks,
     (SELECT ROUND(COALESCE(AVG(percentage), 0), 2) FROM exam_results) AS average_percentage`
);

const getViolationsForAdminAuditStmt = db.prepare(
  `SELECT id, violation_type, violation_count, severity, details, occurred_at
   FROM exam_violations
   WHERE attempt_id = ?
   ORDER BY id ASC`
);

const updateQuizReleaseFlagStmt = db.prepare(
  'UPDATE quizzes SET results_released = ? WHERE id = ?'
);
const updateExamResultsReleaseFlagStmt = db.prepare(
  'UPDATE exam_results SET results_released = ? WHERE quiz_id = ?'
);
const countEvaluatedResultsForQuizStmt = db.prepare(
  'SELECT COUNT(*) AS count FROM exam_results WHERE quiz_id = ?'
);
const listExpiredActiveAttemptsForQuizStmt = db.prepare(
  `SELECT id, expires_at
   FROM exam_attempts
   WHERE quiz_id = ? AND status = 'in_progress'`
);

const listUnevaluatedCompletedAttemptsStmt = db.prepare(
  `SELECT ea.id, ea.status, ea.submitted_at
   FROM exam_attempts ea
   WHERE ea.status IN ('submitted', 'auto_submitted', 'cancelled')
     AND NOT EXISTS (
       SELECT 1 FROM exam_results er WHERE er.attempt_id = ea.id
     )`
);

function buildEvaluatedSummary(attemptId, targetStatus, submittedAtIso) {
  const attempt = getAttemptForEvalStmt.get(attemptId);
  if (!attempt) {
    throw createResultError('Exam attempt not found.', 404);
  }

  const existingResult = getResultByAttemptIdStmt.get(attemptId);
  if (existingResult) {
    return { attempt, result: existingResult, alreadyEvaluated: true };
  }

  const quiz = getQuizForEvalStmt.get(attempt.quiz_id);
  const rows = getAssignedQuestionsForEvaluationStmt.all(attemptId);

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
    attempt.submitted_at || submittedAtIso || evaluatedAtIso;
  const initialReleased = quiz && quiz.results_released ? 1 : 0;

  if (attempt.status === 'in_progress') {
    const updateInfo = finalizeAttemptRowStmt.run(
      finalStatus,
      finalSubmittedAt,
      marksObtained,
      attemptId
    );
    if (updateInfo.changes === 0) {
      const concurrentAttempt = getAttemptForEvalStmt.get(attemptId);
      const concurrentResult = getResultByAttemptIdStmt.get(attemptId);
      if (concurrentResult) {
        return {
          attempt: concurrentAttempt,
          result: concurrentResult,
          alreadyEvaluated: true,
        };
      }
    }
  }

  const insertRes = insertExamResultStmt.run(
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
    initialReleased
  );
  const resultId = Number(insertRes.lastInsertRowid);

  for (const item of evaluatedItems) {
    insertQuestionEvaluationStmt.run(
      resultId,
      attempt.student_id,
      attempt.quiz_id,
      attempt.id,
      item.question_id,
      item.question_order,
      item.selected_option_id,
      item.correct_option_id,
      item.answer_status,
      item.marks_awarded,
      item.max_marks,
      evaluatedAtIso
    );
  }

  const updatedAttempt = getAttemptForEvalStmt.get(attemptId);
  const storedResult = getResultByAttemptIdStmt.get(attemptId);

  return {
    attempt: updatedAttempt,
    result: storedResult,
    alreadyEvaluated: false,
  };
}

/**
 * Evaluates an attempt atomically inside a transaction and permanently stores
 * exam_results + question_evaluations. Guarantees each attempt is evaluated once.
 */
const evaluateAndFinalizeAttemptTx = db.transaction(
  (attemptId, targetStatus = 'submitted', submittedAtIso = new Date().toISOString()) => {
    const attempt = getAttemptForEvalStmt.get(attemptId);
    if (!attempt) {
      throw createResultError('Exam attempt not found.', 404);
    }

    const existingResult = getResultByAttemptIdStmt.get(attemptId);
    if (existingResult) {
      return {
        attempt,
        result: existingResult,
        alreadyEvaluated: true,
      };
    }

    if (attempt.status !== 'in_progress') {
      // Backfill missing evaluation for pre-Phase 3.5 finalized attempts safely once
      return buildEvaluatedSummary(
        attemptId,
        attempt.status,
        attempt.submitted_at || submittedAtIso
      );
    }

    return buildEvaluatedSummary(attemptId, targetStatus, submittedAtIso);
  }
);

const backfillMissingResultsTx = db.transaction(() => {
  const missingRows = listUnevaluatedCompletedAttemptsStmt.all();
  for (const row of missingRows) {
    buildEvaluatedSummary(row.id, row.status, row.submitted_at);
  }
  return missingRows.length;
});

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
    marks_awarded: row.marks_awarded,
    max_marks: row.max_marks,
    evaluated_at: row.evaluated_at,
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
    total_questions: row.total_questions,
    correct_count: released ? row.correct_count : null,
    wrong_count: released ? row.wrong_count : null,
    unanswered_count: released ? row.unanswered_count : null,
    total_marks: row.total_marks,
    marks_obtained: released ? row.marks_obtained : null,
    percentage: released ? row.percentage : null,
    attempt_status: row.attempt_status,
    submitted_at: row.submitted_at,
    evaluated_at: row.evaluated_at,
    results_released: released,
  };
}

function listResultsForStudent(studentId) {
  backfillMissingResultsTx();
  const rows = listStudentResultsStmt.all(studentId);
  return rows.map(formatSummaryForStudent);
}

function getStudentResultDetails(studentId, attemptId) {
  const id = Number.parseInt(attemptId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createResultError('Invalid attempt ID.', 400);
  }

  const attempt = getAttemptForEvalStmt.get(id);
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

  let stored = getResultByAttemptIdStmt.get(id);
  if (!stored) {
    stored = evaluateAndFinalizeAttemptTx(id, attempt.status, attempt.submitted_at).result;
  }

  const released = Boolean(stored.quiz_results_released || stored.results_released);
  if (!released) {
    throw createResultError(
      'Results have not been released by the administrator yet.',
      403,
      'RESULTS_NOT_RELEASED'
    );
  }

  const evalRows = getQuestionEvaluationsByAttemptStmt.all(id);
  return {
    result: {
      result_id: stored.id,
      attempt_id: stored.attempt_id,
      quiz_id: stored.quiz_id,
      quiz_title: stored.quiz_title,
      student_name: stored.student_name,
      student_roll_number: stored.student_roll_number,
      total_questions: stored.total_questions,
      correct_count: stored.correct_count,
      wrong_count: stored.wrong_count,
      unanswered_count: stored.unanswered_count,
      total_marks: stored.total_marks,
      marks_obtained: stored.marks_obtained,
      percentage: stored.percentage,
      attempt_status: stored.attempt_status,
      submitted_at: stored.submitted_at,
      evaluated_at: stored.evaluated_at,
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
    total_questions: isEvaluated ? row.total_questions : row.quiz_total_questions,
    correct_count: isEvaluated ? row.correct_count : null,
    wrong_count: isEvaluated ? row.wrong_count : null,
    unanswered_count: isEvaluated ? row.unanswered_count : null,
    total_marks: isEvaluated ? row.total_marks : row.quiz_total_marks,
    marks_obtained: isEvaluated ? row.marks_obtained : null,
    score: isEvaluated ? row.marks_obtained : null,
    percentage: isEvaluated ? row.percentage : null,
    attempt_status: statusVal,
    cancelled: statusVal === 'cancelled',
    is_evaluated: isEvaluated,
    violation_count: Number(row.violation_count || 0),
    violation_types: row.violation_types || '',
    started_at: row.started_at || null,
    submitted_at: row.submitted_at || null,
    evaluated_at: row.evaluated_at || null,
    results_released: Boolean(row.quiz_results_released || row.er_results_released),
  };
}

function getAdminResultsOverview() {
  backfillMissingResultsTx();
  const row = getOverviewStatsStmt.get();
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

const VALID_ADMIN_RESULT_STATUSES = new Set([
  'submitted',
  'auto_submitted',
  'cancelled',
  'in_progress',
]);

function listAdminResults(filterOrQuizId = null) {
  backfillMissingResultsTx();

  const opts =
    filterOrQuizId && typeof filterOrQuizId === 'object'
      ? filterOrQuizId
      : { quizId: filterOrQuizId };

  const conditions = [];
  const params = [];

  if (opts.quizId !== null && opts.quizId !== undefined && opts.quizId !== '') {
    const qId = Number.parseInt(opts.quizId, 10);
    if (!Number.isInteger(qId) || qId < 1) {
      throw createResultError('Invalid quiz ID filter.', 400);
    }
    const quiz = getQuizForEvalStmt.get(qId);
    if (!quiz) {
      throw createResultError('Quiz not found.', 404);
    }
    conditions.push('ea.quiz_id = ?');
    params.push(qId);
  }

  if (opts.status && String(opts.status).trim() !== '' && String(opts.status).trim() !== 'all') {
    const normalizedStatus = String(opts.status).trim();
    if (!VALID_ADMIN_RESULT_STATUSES.has(normalizedStatus)) {
      throw createResultError('Invalid attempt status filter.', 400);
    }
    conditions.push('ea.status = ?');
    params.push(normalizedStatus);
  }

  if (opts.search && String(opts.search).trim() !== '') {
    const term = `%${String(opts.search).trim().toLowerCase()}%`;
    conditions.push('(LOWER(s.name) LIKE ? OR LOWER(s.roll_number) LIKE ? OR LOWER(s.email) LIKE ?)');
    params.push(term, term, term);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const stmt = db.prepare(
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
         SELECT GROUP_CONCAT(ev.violation_type, ', ')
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
     ORDER BY COALESCE(ea.submitted_at, ea.started_at) DESC, ea.id DESC`
  );

  return stmt.all(...params).map(formatSummaryForAdmin);
}

function getAdminResultDetails(attemptId) {
  backfillMissingResultsTx();
  const id = Number.parseInt(attemptId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createResultError('Invalid attempt ID.', 400);
  }

  const attempt = getAttemptForEvalStmt.get(id);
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

  const stored = getResultByAttemptIdStmt.get(id);
  if (!stored) {
    throw createResultError('Evaluation record not found.', 404);
  }

  const evalRows = getQuestionEvaluationsByAttemptStmt.all(id);
  const violations = getViolationsForAdminAuditStmt.all(id);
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
    violations,
  };
}

const setQuizResultsReleasedTx = db.transaction((quizId, releasedFlag) => {
  const id = Number.parseInt(quizId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createResultError('Invalid quiz ID.', 400);
  }
  const quiz = getQuizForEvalStmt.get(id);
  if (!quiz) {
    throw createResultError('Quiz not found.', 404);
  }

  if (releasedFlag) {
    // Finalize any expired active attempts on this quiz and ensure evaluation rows exist
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const activeRows = listExpiredActiveAttemptsForQuizStmt.all(id);
    for (const row of activeRows) {
      if (row.expires_at && nowMs >= new Date(row.expires_at).getTime()) {
        evaluateAndFinalizeAttemptTx(row.id, 'auto_submitted', nowIso);
      }
    }
    backfillMissingResultsTx();

    const evaluatedCount = countEvaluatedResultsForQuizStmt.get(id).count;
    if (evaluatedCount < 1) {
      throw createResultError(
        'Cannot release results before at least one attempt has been submitted and evaluated.',
        400,
        'NO_EVALUATED_RESULTS'
      );
    }
  }

  const val = releasedFlag ? 1 : 0;
  updateQuizReleaseFlagStmt.run(val, id);
  updateExamResultsReleaseFlagStmt.run(val, id);
  return {
    quiz_id: id,
    quiz_title: quiz.title,
    results_released: Boolean(val),
  };
});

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

function exportAdminResultsCsv({ quizId = null, status = '', search = '' } = {}) {
  const rows = listAdminResults({ quizId, status, search });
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
};
