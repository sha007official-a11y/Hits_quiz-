const { queryAll, queryOne, query, withTransaction } = require('../config/database');
const { validateQuestionCount } = require('./quizDistributionService');
const {
  VALID_TIMER_MODES,
  DEFAULT_PER_QUESTION_SECONDS,
  MIN_PER_QUESTION_SECONDS,
  MAX_PER_QUESTION_SECONDS,
  DEFAULT_REVIEW_PERIOD_SECONDS,
  MIN_REVIEW_PERIOD_SECONDS,
  MAX_REVIEW_PERIOD_SECONDS,
  finalizeAllExpiredAttemptsTx,
} = require('./examTimerService');

const VALID_STATUSES = new Set(['draft', 'published', 'closed']);

const ELIGIBLE_BANK_FILTER = `
  q.status = 'approved'
  AND (q.question_set_id IS NULL OR qs.is_archived = 0)
  AND TRIM(q.question_text) <> ''
  AND TRIM(q.option_a) <> ''
  AND TRIM(q.option_b) <> ''
  AND TRIM(q.option_c) <> ''
  AND TRIM(q.option_d) <> ''
  AND q.correct_answer IN ('A', 'B', 'C', 'D')
  AND q.marks >= 1
`;

const LIST_ADMIN_QUIZZES_SQL = `
  SELECT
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
    q.status,
    q.allow_multiple_attempts,
    q.max_attempts,
    q.results_released,
    q.created_at,
    (
      SELECT COUNT(*)::int
      FROM questions qs
      WHERE qs.status = 'approved'
        AND TRIM(qs.question_text) <> ''
        AND TRIM(qs.option_a) <> ''
        AND TRIM(qs.option_b) <> ''
        AND TRIM(qs.option_c) <> ''
        AND TRIM(qs.option_d) <> ''
        AND qs.correct_answer IN ('A', 'B', 'C', 'D')
        AND qs.marks >= 1
        AND (
          EXISTS (SELECT 1 FROM quiz_questions qq WHERE qq.quiz_id = q.id AND qq.question_id = qs.id)
          OR qs.quiz_id = q.id
        )
    ) AS pool_count,
    (SELECT COUNT(*)::int FROM exam_attempts ea WHERE ea.quiz_id = q.id) AS attempt_count,
    (SELECT COUNT(*)::int FROM exam_attempts ea WHERE ea.quiz_id = q.id AND ea.status = 'in_progress') AS active_attempt_count,
    (SELECT COUNT(*)::int FROM exam_attempts ea WHERE ea.quiz_id = q.id AND ea.status IN ('submitted', 'auto_submitted')) AS submitted_count,
    (SELECT COUNT(*)::int FROM exam_attempts ea WHERE ea.quiz_id = q.id AND ea.status = 'cancelled') AS cancelled_count,
    (SELECT COUNT(DISTINCT ea.student_id)::int FROM exam_attempts ea WHERE ea.quiz_id = q.id) AS attempted_students_count,
    (SELECT COUNT(*)::int FROM students st WHERE st.is_active = 1) AS total_registered_students,
    (SELECT COUNT(*)::int FROM exam_results er WHERE er.quiz_id = q.id) AS evaluated_count,
    (
      SELECT STRING_AGG(qs2.title, ', ' ORDER BY qs2.id ASC)
      FROM quiz_question_sets qqs2
      INNER JOIN question_sets qs2 ON qs2.id = qqs2.question_set_id
      WHERE qqs2.quiz_id = q.id
    ) AS selected_set_titles
  FROM quizzes q
`;

function createQuizError(message, status = 400, code = undefined) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function formatQuizRow(row) {
  if (!row) return null;
  return {
    ...row,
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
  };
}

function parsePositiveIdList(values) {
  if (!Array.isArray(values)) return [];
  return [
    ...new Set(
      values
        .map((id) => Number.parseInt(id, 10))
        .filter((id) => Number.isInteger(id) && id > 0)
    ),
  ];
}

async function resolveQuestionPool({
  questionIds,
  questionSetIds,
  useAllBankQuestions,
  poolMode,
} = {}) {
  const normalizedMode = typeof poolMode === 'string' ? poolMode.trim().toLowerCase() : '';
  const uniqueQuestionIds = parsePositiveIdList(questionIds);
  const uniqueSetIds = parsePositiveIdList(questionSetIds);

  const hasExplicitSetInput = Array.isArray(questionSetIds);
  const hasExplicitQuestionInput = Array.isArray(questionIds);

  const isAllMode =
    normalizedMode === 'all' ||
    (useAllBankQuestions === true && normalizedMode !== 'sets' && normalizedMode !== 'manual') ||
    (useAllBankQuestions === undefined &&
      !normalizedMode &&
      !hasExplicitQuestionInput &&
      !hasExplicitSetInput);

  if (isAllMode) {
    const allRows = await queryAll(
      `SELECT q.id, q.marks, q.question_set_id
       FROM questions q
       LEFT JOIN question_sets qs ON qs.id = q.question_set_id
       WHERE ${ELIGIBLE_BANK_FILTER}
       ORDER BY q.id ASC`
    );
    const derivedSetIds = [
      ...new Set(allRows.map((r) => r.question_set_id).filter((id) => Number.isInteger(id) && id > 0)),
    ];
    return {
      poolRows: allRows,
      selectedSetIds: derivedSetIds,
    };
  }

  if (uniqueSetIds.length > 0) {
    const validSets = await queryAll(
      'SELECT id FROM question_sets WHERE is_archived = 0 AND id = ANY($1::int[])',
      [uniqueSetIds]
    );

    if (validSets.length !== uniqueSetIds.length) {
      throw createQuizError(
        'One or more selected question sets do not exist or have been deleted.'
      );
    }
  }

  if (normalizedMode === 'manual' || (uniqueQuestionIds.length > 0 && normalizedMode !== 'sets')) {
    if (uniqueQuestionIds.length === 0) {
      throw createQuizError('Please select at least one approved question for this quiz pool.');
    }

    const rows = await queryAll(
      `SELECT q.id, q.marks, q.question_set_id
       FROM questions q
       LEFT JOIN question_sets qs ON qs.id = q.question_set_id
       WHERE ${ELIGIBLE_BANK_FILTER} AND q.id = ANY($1::int[])
       ORDER BY q.id ASC`,
      [uniqueQuestionIds]
    );

    if (rows.length !== uniqueQuestionIds.length) {
      throw createQuizError(
        'One or more selected questions are incomplete, unapproved, archived, or do not exist in the Question Bank.'
      );
    }

    if (uniqueSetIds.length > 0) {
      const allowedSetIds = new Set(uniqueSetIds);
      const outside = rows.find((r) => !allowedSetIds.has(r.question_set_id));
      if (outside) {
        throw createQuizError(
          'Selected questions must strictly belong to the chosen question sets (questions from unselected sets are not allowed).'
        );
      }
    }

    const derivedSetIds =
      uniqueSetIds.length > 0
        ? uniqueSetIds
        : [
            ...new Set(
              rows.map((r) => r.question_set_id).filter((id) => Number.isInteger(id) && id > 0)
            ),
          ];

    return {
      poolRows: rows,
      selectedSetIds: derivedSetIds,
    };
  }

  if (normalizedMode === 'sets' || hasExplicitSetInput) {
    if (uniqueSetIds.length === 0) {
      throw createQuizError('Select at least one question set for this quiz.');
    }

    const rows = await queryAll(
      `SELECT q.id, q.marks, q.question_set_id
       FROM questions q
       INNER JOIN question_sets qs ON qs.id = q.question_set_id
       WHERE ${ELIGIBLE_BANK_FILTER} AND q.question_set_id = ANY($1::int[])
       ORDER BY q.id ASC`,
      [uniqueSetIds]
    );

    if (rows.length === 0) {
      throw createQuizError('The selected question set(s) contain 0 approved questions.');
    }

    return {
      poolRows: rows,
      selectedSetIds: uniqueSetIds,
    };
  }

  throw createQuizError('Please select at least one question set or individual question for the quiz pool.');
}

function parseOptionalPositiveInt(value, fieldLabel) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return null;
  }
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1) {
    throw createQuizError(`${fieldLabel} must be a positive integer.`);
  }
  return num;
}

function calculateTotalMarks(poolRows, totalQuestions, marksPerQuestion, requestedTotalMarks) {
  if (marksPerQuestion !== null) {
    return totalQuestions * marksPerQuestion;
  }

  if (requestedTotalMarks !== null) {
    return requestedTotalMarks;
  }

  const distinctMarks = new Set(poolRows.map((r) => r.marks));
  if (distinctMarks.size === 1) {
    return totalQuestions * poolRows[0].marks;
  }

  const totalPoolMarks = poolRows.reduce((sum, r) => sum + Number(r.marks), 0);
  const avgMarks = totalPoolMarks / poolRows.length;
  return Math.max(totalQuestions, Math.round(avgMarks * totalQuestions));
}

function resolveTimerConfiguration(payload, totalQuestions) {
  const hasPerQuestionInput =
    payload.per_question_seconds !== undefined &&
    payload.per_question_seconds !== null &&
    String(payload.per_question_seconds).trim() !== '';
  const hasReviewInput =
    payload.review_period_seconds !== undefined &&
    payload.review_period_seconds !== null &&
    String(payload.review_period_seconds).trim() !== '';
  const hasDurationInput =
    payload.duration_minutes !== undefined &&
    payload.duration_minutes !== null &&
    String(payload.duration_minutes).trim() !== '';

  let timerMode;
  if (payload.timer_mode !== undefined && payload.timer_mode !== null && String(payload.timer_mode).trim() !== '') {
    timerMode = String(payload.timer_mode).trim().toLowerCase();
    if (!VALID_TIMER_MODES.has(timerMode)) {
      throw createQuizError('Invalid timer_mode. Allowed: per_question, overall.');
    }
  } else if (!hasPerQuestionInput && !hasReviewInput && hasDurationInput) {
    // Preserve backward compatibility for API callers specifying duration_minutes only
    timerMode = 'overall';
  } else {
    timerMode = 'per_question';
  }

  let perQuestionSeconds = DEFAULT_PER_QUESTION_SECONDS;
  if (hasPerQuestionInput) {
    perQuestionSeconds = Number(payload.per_question_seconds);
  }
  if (
    !Number.isInteger(perQuestionSeconds) ||
    perQuestionSeconds < MIN_PER_QUESTION_SECONDS ||
    perQuestionSeconds > MAX_PER_QUESTION_SECONDS
  ) {
    throw createQuizError(
      `Time per question must be a whole number between ${MIN_PER_QUESTION_SECONDS} and ${MAX_PER_QUESTION_SECONDS} seconds.`
    );
  }

  let reviewPeriodSeconds = DEFAULT_REVIEW_PERIOD_SECONDS;
  if (hasReviewInput) {
    reviewPeriodSeconds = Number(payload.review_period_seconds);
  }
  if (
    !Number.isInteger(reviewPeriodSeconds) ||
    reviewPeriodSeconds < MIN_REVIEW_PERIOD_SECONDS ||
    reviewPeriodSeconds > MAX_REVIEW_PERIOD_SECONDS
  ) {
    throw createQuizError(
      `Review period must be a whole number between ${MIN_REVIEW_PERIOD_SECONDS} and ${MAX_REVIEW_PERIOD_SECONDS} seconds.`
    );
  }

  let durationMinutes;
  if (timerMode === 'overall') {
    durationMinutes = Number(payload.duration_minutes);
    if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 600) {
      throw createQuizError('Quiz duration must be an integer between 1 and 600 minutes.');
    }
  } else {
    const safeQs = Number.isInteger(totalQuestions) && totalQuestions > 0 ? totalQuestions : 1;
    durationMinutes = Math.max(
      1,
      Math.ceil((safeQs * perQuestionSeconds + reviewPeriodSeconds) / 60)
    );
  }

  return {
    timerMode,
    perQuestionSeconds,
    reviewPeriodSeconds,
    durationMinutes,
  };
}

async function validateAndNormalizeQuizPayload(payload) {
  const title = String(payload.title ?? '').trim();
  const description = String(payload.description ?? '').trim();
  const totalQuestions = Number(payload.total_questions);
  const marksPerQuestion = parseOptionalPositiveInt(
    payload.marks_per_question,
    'Marks per question'
  );
  const requestedTotalMarks = parseOptionalPositiveInt(
    payload.total_marks,
    'Total marks'
  );
  const maxAttempts =
    parseOptionalPositiveInt(payload.max_attempts, 'Maximum attempts per student') ||
    (payload.allow_multiple_attempts ? 2 : 1);
  const status = String(payload.status ?? 'draft').trim().toLowerCase();

  if (!title) {
    throw createQuizError('Quiz title is required.');
  }
  if (title.length > 200) {
    throw createQuizError('Quiz title must not exceed 200 characters.');
  }
  if (!Number.isInteger(totalQuestions) || totalQuestions < 1) {
    throw createQuizError('Number of questions per student must be at least 1.');
  }
  if (maxAttempts < 1 || maxAttempts > 20) {
    throw createQuizError('Maximum attempts per student must be between 1 and 20.');
  }
  if (!VALID_STATUSES.has(status)) {
    throw createQuizError('Invalid quiz status. Allowed: draft, published, closed.');
  }

  const timerCfg = resolveTimerConfiguration(payload, totalQuestions);

  const { poolRows, selectedSetIds } = await resolveQuestionPool({
    questionIds: payload.question_ids,
    questionSetIds: payload.question_set_ids,
    useAllBankQuestions: payload.use_all_bank_questions,
    poolMode: payload.pool_mode,
  });

  if (poolRows.length === 0) {
    throw createQuizError(
      'The Question Bank has no eligible approved questions yet. Import and approve questions first.'
    );
  }

  if (totalQuestions > poolRows.length) {
    throw createQuizError(
      `Questions per student (${totalQuestions}) cannot exceed eligible approved questions (${poolRows.length}).`
    );
  }

  const totalMarks = calculateTotalMarks(
    poolRows,
    totalQuestions,
    marksPerQuestion,
    requestedTotalMarks
  );

  return {
    title,
    description,
    durationMinutes: timerCfg.durationMinutes,
    timerMode: timerCfg.timerMode,
    perQuestionSeconds: timerCfg.perQuestionSeconds,
    reviewPeriodSeconds: timerCfg.reviewPeriodSeconds,
    totalQuestions,
    marksPerQuestion,
    totalMarks,
    status,
    allowMultiple: maxAttempts > 1 ? 1 : 0,
    maxAttempts,
    poolRows,
    selectedSetIds,
  };
}

async function getAdminQuizRow(quizId) {
  const row = await queryOne(
    `${LIST_ADMIN_QUIZZES_SQL} WHERE q.id = $1`,
    [quizId]
  );
  return formatQuizRow(row);
}

async function createQuizFromBank(payload) {
  const cfg = await validateAndNormalizeQuizPayload(payload);

  const quizId = await withTransaction(async (client) => {
    const res = await client.query(
      `INSERT INTO quizzes (
         title, description, duration_minutes, timer_mode, per_question_seconds, review_period_seconds,
         total_questions, marks_per_question, total_marks, status, allow_multiple_attempts, max_attempts
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING id`,
      [
        cfg.title,
        cfg.description,
        cfg.durationMinutes,
        cfg.timerMode,
        cfg.perQuestionSeconds,
        cfg.reviewPeriodSeconds,
        cfg.totalQuestions,
        cfg.marksPerQuestion,
        cfg.totalMarks,
        cfg.status,
        cfg.allowMultiple,
        cfg.maxAttempts,
      ]
    );
    const createdId = Number(res.rows[0].id);

    for (const row of cfg.poolRows) {
      await client.query(
        'INSERT INTO quiz_questions (quiz_id, question_id) VALUES ($1, $2) ON CONFLICT (quiz_id, question_id) DO NOTHING',
        [createdId, row.id]
      );
    }
    for (const setId of cfg.selectedSetIds) {
      await client.query(
        'INSERT INTO quiz_question_sets (quiz_id, question_set_id) VALUES ($1, $2) ON CONFLICT (quiz_id, question_set_id) DO NOTHING',
        [createdId, setId]
      );
    }

    return createdId;
  });

  return getAdminQuizRow(quizId);
}

async function listAdminQuizzes() {
  await finalizeAllExpiredAttemptsTx();
  const rows = await queryAll(
    `${LIST_ADMIN_QUIZZES_SQL} ORDER BY q.created_at DESC, q.id DESC`
  );
  return rows.map(formatQuizRow);
}

async function getAdminQuizDetails(quizId) {
  const id = Number.parseInt(quizId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createQuizError('Invalid quiz ID.');
  }

  await finalizeAllExpiredAttemptsTx(null, id);
  const quiz = await getAdminQuizRow(id);
  if (!quiz) {
    throw createQuizError('Quiz not found.', 404);
  }

  const [poolQuestions, explicitSetRows, totalBankRow] = await Promise.all([
    queryAll(
      `SELECT qs.id, qs.question_set_id, qset.title AS set_title, qs.question_text, qs.marks
       FROM questions qs
       LEFT JOIN question_sets qset ON qset.id = qs.question_set_id
       WHERE qs.status = 'approved'
         AND (qs.question_set_id IS NULL OR qset.is_archived = 0)
         AND (
           EXISTS (SELECT 1 FROM quiz_questions qq WHERE qq.quiz_id = $1 AND qq.question_id = qs.id)
           OR qs.quiz_id = $1
         )
       ORDER BY qs.id ASC`,
      [id]
    ),
    queryAll(
      'SELECT question_set_id FROM quiz_question_sets WHERE quiz_id = $1 ORDER BY question_set_id ASC',
      [id]
    ),
    queryOne(
      `SELECT COUNT(*)::int AS total
       FROM questions q
       LEFT JOIN question_sets qs ON qs.id = q.question_set_id
       WHERE ${ELIGIBLE_BANK_FILTER}`
    ),
  ]);

  const explicitSetIds = explicitSetRows.map((r) => r.question_set_id);
  const questionSetIds =
    explicitSetIds.length > 0
      ? explicitSetIds
      : [
          ...new Set(
            poolQuestions
              .map((q) => q.question_set_id)
              .filter((sid) => Number.isInteger(sid) && sid > 0)
          ),
        ];

  return {
    quiz,
    totalBankApproved: Number(totalBankRow ? totalBankRow.total : 0),
    question_ids: poolQuestions.map((q) => q.id),
    question_set_ids: questionSetIds,
    poolQuestions,
  };
}

async function updateDraftQuiz(quizId, payload) {
  const id = Number.parseInt(quizId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createQuizError('Invalid quiz ID.');
  }

  const existing = await queryOne('SELECT id, status FROM quizzes WHERE id = $1', [id]);
  if (!existing) {
    throw createQuizError('Quiz not found.', 404);
  }

  await finalizeAllExpiredAttemptsTx(null, id);

  const activeRow = await queryOne(
    "SELECT COUNT(*)::int AS count FROM exam_attempts WHERE quiz_id = $1 AND status = 'in_progress'",
    [id]
  );
  if (activeRow.count > 0) {
    throw createQuizError(
      'Cannot edit a quiz while students have active in-progress attempts.',
      409
    );
  }

  if (existing.status !== 'draft') {
    throw createQuizError(
      'Only draft quizzes can be edited. Unpublish the quiz first if no active attempts exist.',
      409
    );
  }

  const cfg = await validateAndNormalizeQuizPayload(payload);

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE quizzes
       SET title = $1,
           description = $2,
           duration_minutes = $3,
           timer_mode = $4,
           per_question_seconds = $5,
           review_period_seconds = $6,
           total_questions = $7,
           marks_per_question = $8,
           total_marks = $9,
           status = $10,
           allow_multiple_attempts = $11,
           max_attempts = $12
       WHERE id = $13`,
      [
        cfg.title,
        cfg.description,
        cfg.durationMinutes,
        cfg.timerMode,
        cfg.perQuestionSeconds,
        cfg.reviewPeriodSeconds,
        cfg.totalQuestions,
        cfg.marksPerQuestion,
        cfg.totalMarks,
        cfg.status,
        cfg.allowMultiple,
        cfg.maxAttempts,
        id,
      ]
    );

    await client.query('DELETE FROM quiz_questions WHERE quiz_id = $1', [id]);
    for (const row of cfg.poolRows) {
      await client.query(
        'INSERT INTO quiz_questions (quiz_id, question_id) VALUES ($1, $2) ON CONFLICT (quiz_id, question_id) DO NOTHING',
        [id, row.id]
      );
    }

    await client.query('DELETE FROM quiz_question_sets WHERE quiz_id = $1', [id]);
    for (const setId of cfg.selectedSetIds) {
      await client.query(
        'INSERT INTO quiz_question_sets (quiz_id, question_set_id) VALUES ($1, $2) ON CONFLICT (quiz_id, question_set_id) DO NOTHING',
        [id, setId]
      );
    }
  });

  return getAdminQuizRow(id);
}

async function updateQuizStatus(quizId, nextStatus) {
  const id = Number.parseInt(quizId, 10);
  const status = String(nextStatus ?? '').trim().toLowerCase();

  if (!Number.isInteger(id) || id < 1) {
    throw createQuizError('Invalid quiz ID.');
  }
  if (!VALID_STATUSES.has(status)) {
    throw createQuizError('Invalid quiz status. Allowed: draft, published, closed.');
  }

  const quiz = await queryOne(
    'SELECT id, status, total_questions FROM quizzes WHERE id = $1',
    [id]
  );
  if (!quiz) {
    throw createQuizError('Quiz not found.', 404);
  }

  if (status === 'draft' && quiz.status === 'published') {
    await finalizeAllExpiredAttemptsTx(null, id);
    const activeRow = await queryOne(
      "SELECT COUNT(*)::int AS count FROM exam_attempts WHERE quiz_id = $1 AND status = 'in_progress'",
      [id]
    );
    if (activeRow.count > 0) {
      throw createQuizError(
        `Cannot unpublish quiz: ${activeRow.count} student attempt(s) are currently in progress.`,
        409
      );
    }
  }

  if (status === 'published') {
    try {
      await validateQuestionCount(id, quiz.total_questions);
    } catch (err) {
      throw createQuizError(err.message, 400);
    }
  }

  await query('UPDATE quizzes SET status = $1 WHERE id = $2', [status, id]);
  return getAdminQuizRow(id);
}

async function deleteDraftQuiz(quizId) {
  const id = Number.parseInt(quizId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createQuizError('Invalid quiz ID.');
  }

  const quiz = await queryOne('SELECT id, title, status FROM quizzes WHERE id = $1', [id]);
  if (!quiz) {
    throw createQuizError('Quiz not found.', 404);
  }

  if (quiz.status !== 'draft') {
    throw createQuizError('Only draft quizzes can be deleted.', 409);
  }

  const totalAttemptsRow = await queryOne(
    'SELECT COUNT(*)::int AS count FROM exam_attempts WHERE quiz_id = $1',
    [id]
  );
  if (totalAttemptsRow.count > 0) {
    throw createQuizError(
      'Cannot delete a quiz that already has student attempt records.',
      409
    );
  }

  await query('DELETE FROM quizzes WHERE id = $1', [id]);
  return { deletedId: id, title: quiz.title };
}

/**
 * Permanently deletes a quiz (draft, published, or closed) and all quiz-specific records
 * inside an atomic transaction while preserving shared Question Bank questions and student accounts.
 */
async function deleteQuizPermanently(quizId, { confirmTitle } = {}) {
  const id = Number.parseInt(quizId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createQuizError('Invalid quiz ID.');
  }

  return withTransaction(async (client) => {
    const quiz = await queryOne(
      'SELECT id, title, status FROM quizzes WHERE id = $1 FOR UPDATE',
      [id],
      client
    );
    if (!quiz) {
      throw createQuizError('Quiz not found.', 404);
    }

    const expectedTitle = String(quiz.title || '').trim();
    const providedTitle = String(confirmTitle ?? '').trim();
    if (!providedTitle || providedTitle !== expectedTitle) {
      throw createQuizError(
        `Confirmation failed. Please type the exact quiz name "${expectedTitle}" to permanently delete this quiz.`,
        400,
        'CONFIRM_TITLE_MISMATCH'
      );
    }

    await finalizeAllExpiredAttemptsTx(client, id);

    const activeRow = await queryOne(
      "SELECT COUNT(*)::int AS count FROM exam_attempts WHERE quiz_id = $1 AND status = 'in_progress'",
      [id],
      client
    );
    if (activeRow && activeRow.count > 0) {
      throw createQuizError(
        `Cannot delete quiz "${expectedTitle}": ${activeRow.count} active student attempt(s) are currently in progress. Close the quiz or wait until active attempts conclude.`,
        409,
        'ACTIVE_ATTEMPTS_EXIST'
      );
    }

    const attemptRows = await queryAll(
      'SELECT id FROM exam_attempts WHERE quiz_id = $1 FOR UPDATE',
      [id],
      client
    );
    const attemptIds = attemptRows.map((r) => r.id);

    const resultCountRow = await queryOne(
      'SELECT COUNT(*)::int AS cnt FROM exam_results WHERE quiz_id = $1',
      [id],
      client
    );
    const deletedResultsCount = Number(resultCountRow ? resultCountRow.cnt : 0);

    // Detach any legacy quiz_id links without ever deleting shared Question Bank rows
    await client.query('UPDATE questions SET quiz_id = NULL WHERE quiz_id = $1', [id]);

    if (attemptIds.length > 0) {
      await client.query(
        'DELETE FROM question_evaluations WHERE quiz_id = $1 OR attempt_id = ANY($2::int[])',
        [id, attemptIds]
      );
      await client.query(
        'DELETE FROM exam_results WHERE quiz_id = $1 OR attempt_id = ANY($2::int[])',
        [id, attemptIds]
      );
      await client.query('DELETE FROM exam_violations WHERE attempt_id = ANY($1::int[])', [attemptIds]);
      await client.query('DELETE FROM student_answers WHERE attempt_id = ANY($1::int[])', [attemptIds]);
      await client.query('DELETE FROM exam_attempt_questions WHERE attempt_id = ANY($1::int[])', [
        attemptIds,
      ]);
      await client.query('DELETE FROM exam_attempts WHERE quiz_id = $1', [id]);
    } else {
      await client.query('DELETE FROM question_evaluations WHERE quiz_id = $1', [id]);
      await client.query('DELETE FROM exam_results WHERE quiz_id = $1', [id]);
    }

    await client.query('DELETE FROM quiz_questions WHERE quiz_id = $1', [id]);
    await client.query('DELETE FROM quiz_question_sets WHERE quiz_id = $1', [id]);
    await client.query('DELETE FROM quizzes WHERE id = $1', [id]);

    return {
      deletedId: id,
      title: quiz.title,
      previous_status: quiz.status,
      deleted_attempts: attemptIds.length,
      deleted_results: deletedResultsCount,
    };
  });
}

module.exports = {
  createQuizFromBank,
  listAdminQuizzes,
  getAdminQuizDetails,
  updateDraftQuiz,
  updateQuizStatus,
  deleteDraftQuiz,
  deleteQuizPermanently,
};
