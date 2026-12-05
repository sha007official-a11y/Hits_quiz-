const { db } = require('../config/database');
const { validateQuestionCount } = require('./quizDistributionService');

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

const getAllEligibleQuestionRowsStmt = db.prepare(
  `SELECT q.id, q.marks, q.question_set_id
   FROM questions q
   LEFT JOIN question_sets qs ON qs.id = q.question_set_id
   WHERE ${ELIGIBLE_BANK_FILTER}
   ORDER BY q.id ASC`
);

const insertQuizStmt = db.prepare(
  `INSERT INTO quizzes (
     title, description, duration_minutes, total_questions,
     marks_per_question, total_marks, status, allow_multiple_attempts, max_attempts
   ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
);

const updateDraftQuizStmt = db.prepare(
  `UPDATE quizzes
   SET title = ?,
       description = ?,
       duration_minutes = ?,
       total_questions = ?,
       marks_per_question = ?,
       total_marks = ?,
       status = ?,
       allow_multiple_attempts = ?,
       max_attempts = ?
   WHERE id = ?`
);

const insertQuizQuestionStmt = db.prepare(
  'INSERT OR IGNORE INTO quiz_questions (quiz_id, question_id) VALUES (?, ?)'
);
const deleteQuizQuestionsByQuizStmt = db.prepare(
  'DELETE FROM quiz_questions WHERE quiz_id = ?'
);
const insertQuizQuestionSetStmt = db.prepare(
  'INSERT OR IGNORE INTO quiz_question_sets (quiz_id, question_set_id) VALUES (?, ?)'
);
const deleteQuizQuestionSetsByQuizStmt = db.prepare(
  'DELETE FROM quiz_question_sets WHERE quiz_id = ?'
);
const getLinkedQuestionSetIdsStmt = db.prepare(
  'SELECT question_set_id FROM quiz_question_sets WHERE quiz_id = ? ORDER BY question_set_id ASC'
);
const deleteQuizByIdStmt = db.prepare('DELETE FROM quizzes WHERE id = ?');

const getQuizByIdStmt = db.prepare(
  `SELECT id, title, description, duration_minutes, total_questions,
          marks_per_question, total_marks, status, allow_multiple_attempts, max_attempts,
          results_released, created_at
   FROM quizzes
   WHERE id = ?`
);

const countActiveAttemptsStmt = db.prepare(
  "SELECT COUNT(*) AS count FROM exam_attempts WHERE quiz_id = ? AND status = 'in_progress'"
);
const countAllAttemptsStmt = db.prepare(
  'SELECT COUNT(*) AS count FROM exam_attempts WHERE quiz_id = ?'
);

const listAdminQuizzesStmt = db.prepare(
  `SELECT
     q.id,
     q.title,
     q.description,
     q.duration_minutes,
     q.total_questions,
     q.marks_per_question,
     q.total_marks,
     q.status,
     q.allow_multiple_attempts,
     q.max_attempts,
     q.results_released,
     q.created_at,
     (
       SELECT COUNT(*)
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
     (SELECT COUNT(*) FROM exam_attempts ea WHERE ea.quiz_id = q.id) AS attempt_count,
     (SELECT COUNT(*) FROM exam_attempts ea WHERE ea.quiz_id = q.id AND ea.status = 'in_progress') AS active_attempt_count,
     (SELECT COUNT(*) FROM exam_attempts ea WHERE ea.quiz_id = q.id AND ea.status IN ('submitted', 'auto_submitted')) AS submitted_count,
     (SELECT COUNT(*) FROM exam_attempts ea WHERE ea.quiz_id = q.id AND ea.status = 'cancelled') AS cancelled_count,
     (SELECT COUNT(DISTINCT ea.student_id) FROM exam_attempts ea WHERE ea.quiz_id = q.id) AS attempted_students_count,
     (SELECT COUNT(*) FROM students st WHERE st.is_active = 1) AS total_registered_students,
     (SELECT COUNT(*) FROM exam_results er WHERE er.quiz_id = q.id) AS evaluated_count,
     (
       SELECT GROUP_CONCAT(qs2.title, ', ')
       FROM quiz_question_sets qqs2
       INNER JOIN question_sets qs2 ON qs2.id = qqs2.question_set_id
       WHERE qqs2.quiz_id = q.id
     ) AS selected_set_titles
   FROM quizzes q
   ORDER BY q.created_at DESC, q.id DESC`
);

const getLinkedQuestionIdsStmt = db.prepare(
  `SELECT qs.id, qs.question_set_id, qset.title AS set_title, qs.question_text, qs.marks
   FROM questions qs
   LEFT JOIN question_sets qset ON qset.id = qs.question_set_id
   WHERE qs.status = 'approved'
     AND (qs.question_set_id IS NULL OR qset.is_archived = 0)
     AND (
       EXISTS (SELECT 1 FROM quiz_questions qq WHERE qq.quiz_id = ? AND qq.question_id = qs.id)
       OR qs.quiz_id = ?
     )
   ORDER BY qs.id ASC`
);

const updateQuizStatusStmt = db.prepare(
  'UPDATE quizzes SET status = ? WHERE id = ?'
);

function createQuizError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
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

function resolveQuestionPool({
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

  // Explicit or default "all sets / all approved bank questions"
  const isAllMode =
    normalizedMode === 'all' ||
    (useAllBankQuestions === true && normalizedMode !== 'sets' && normalizedMode !== 'manual') ||
    (useAllBankQuestions === undefined &&
      !normalizedMode &&
      !hasExplicitQuestionInput &&
      !hasExplicitSetInput);

  if (isAllMode) {
    const allRows = getAllEligibleQuestionRowsStmt.all();
    const derivedSetIds = [
      ...new Set(allRows.map((r) => r.question_set_id).filter((id) => Number.isInteger(id) && id > 0)),
    ];
    return {
      poolRows: allRows,
      selectedSetIds: derivedSetIds,
    };
  }

  // Validate requested sets if any were provided
  if (uniqueSetIds.length > 0) {
    const setPlaceholders = uniqueSetIds.map(() => '?').join(',');
    const validSets = db
      .prepare(
        `SELECT id FROM question_sets WHERE is_archived = 0 AND id IN (${setPlaceholders})`
      )
      .all(...uniqueSetIds);

    if (validSets.length !== uniqueSetIds.length) {
      throw createQuizError(
        'One or more selected question sets do not exist or have been deleted.'
      );
    }
  }

  // Manual question selection (either standalone or scoped inside chosen sets)
  if (normalizedMode === 'manual' || (uniqueQuestionIds.length > 0 && normalizedMode !== 'sets')) {
    if (uniqueQuestionIds.length === 0) {
      throw createQuizError('Please select at least one approved question for this quiz pool.');
    }

    const qPlaceholders = uniqueQuestionIds.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT q.id, q.marks, q.question_set_id
         FROM questions q
         LEFT JOIN question_sets qs ON qs.id = q.question_set_id
         WHERE ${ELIGIBLE_BANK_FILTER} AND q.id IN (${qPlaceholders})
         ORDER BY q.id ASC`
      )
      .all(...uniqueQuestionIds);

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

  // Combined question set mode (one set or multiple sets combined into one pool)
  if (normalizedMode === 'sets' || hasExplicitSetInput) {
    if (uniqueSetIds.length === 0) {
      throw createQuizError('Select at least one question set for this quiz.');
    }

    const setPlaceholders = uniqueSetIds.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT q.id, q.marks, q.question_set_id
         FROM questions q
         INNER JOIN question_sets qs ON qs.id = q.question_set_id
         WHERE ${ELIGIBLE_BANK_FILTER} AND q.question_set_id IN (${setPlaceholders})
         ORDER BY q.id ASC`
      )
      .all(...uniqueSetIds);

    if (rows.length === 0) {
      throw createQuizError(
        'The selected question set(s) contain 0 approved questions.'
      );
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

  const totalPoolMarks = poolRows.reduce((sum, r) => sum + r.marks, 0);
  const avgMarks = totalPoolMarks / poolRows.length;
  return Math.max(totalQuestions, Math.round(avgMarks * totalQuestions));
}

function validateAndNormalizeQuizPayload(payload) {
  const title = String(payload.title ?? '').trim();
  const description = String(payload.description ?? '').trim();
  const durationMinutes = Number(payload.duration_minutes);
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
  const useAll = Boolean(payload.use_all_bank_questions);

  if (!title) {
    throw createQuizError('Quiz title is required.');
  }
  if (title.length > 200) {
    throw createQuizError('Quiz title must not exceed 200 characters.');
  }
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 600) {
    throw createQuizError('Quiz duration must be an integer between 1 and 600 minutes.');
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

  const { poolRows, selectedSetIds } = resolveQuestionPool({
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
    durationMinutes,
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

function createQuizFromBank(payload) {
  const cfg = validateAndNormalizeQuizPayload(payload);

  const createTx = db.transaction(() => {
    const res = insertQuizStmt.run(
      cfg.title,
      cfg.description,
      cfg.durationMinutes,
      cfg.totalQuestions,
      cfg.marksPerQuestion,
      cfg.totalMarks,
      cfg.status,
      cfg.allowMultiple,
      cfg.maxAttempts
    );
    const quizId = Number(res.lastInsertRowid);

    for (const row of cfg.poolRows) {
      insertQuizQuestionStmt.run(quizId, row.id);
    }
    for (const setId of cfg.selectedSetIds) {
      insertQuizQuestionSetStmt.run(quizId, setId);
    }

    return quizId;
  });

  const quizId = createTx();
  return listAdminQuizzesStmt.all().find((q) => q.id === quizId);
}

function listAdminQuizzes() {
  return listAdminQuizzesStmt.all();
}

function getAdminQuizDetails(quizId) {
  const id = Number.parseInt(quizId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createQuizError('Invalid quiz ID.');
  }

  const quiz = listAdminQuizzesStmt.all().find((q) => q.id === id);
  if (!quiz) {
    throw createQuizError('Quiz not found.', 404);
  }

  const poolQuestions = getLinkedQuestionIdsStmt.all(id, id);
  const explicitSetIds = getLinkedQuestionSetIdsStmt.all(id).map((r) => r.question_set_id);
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
  const totalBankApproved = getAllEligibleQuestionRowsStmt.all().length;

  return {
    quiz,
    totalBankApproved,
    question_ids: poolQuestions.map((q) => q.id),
    question_set_ids: questionSetIds,
    poolQuestions,
  };
}

function updateDraftQuiz(quizId, payload) {
  const id = Number.parseInt(quizId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createQuizError('Invalid quiz ID.');
  }

  const existing = getQuizByIdStmt.get(id);
  if (!existing) {
    throw createQuizError('Quiz not found.', 404);
  }

  const activeCount = countActiveAttemptsStmt.get(id).count;
  if (activeCount > 0) {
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

  const cfg = validateAndNormalizeQuizPayload(payload);

  const updateTx = db.transaction(() => {
    updateDraftQuizStmt.run(
      cfg.title,
      cfg.description,
      cfg.durationMinutes,
      cfg.totalQuestions,
      cfg.marksPerQuestion,
      cfg.totalMarks,
      cfg.status,
      cfg.allowMultiple,
      cfg.maxAttempts,
      id
    );

    deleteQuizQuestionsByQuizStmt.run(id);
    for (const row of cfg.poolRows) {
      insertQuizQuestionStmt.run(id, row.id);
    }
    deleteQuizQuestionSetsByQuizStmt.run(id);
    for (const setId of cfg.selectedSetIds) {
      insertQuizQuestionSetStmt.run(id, setId);
    }
  });

  updateTx();
  return listAdminQuizzesStmt.all().find((q) => q.id === id);
}

function updateQuizStatus(quizId, nextStatus) {
  const id = Number.parseInt(quizId, 10);
  const status = String(nextStatus ?? '').trim().toLowerCase();

  if (!Number.isInteger(id) || id < 1) {
    throw createQuizError('Invalid quiz ID.');
  }
  if (!VALID_STATUSES.has(status)) {
    throw createQuizError('Invalid quiz status. Allowed: draft, published, closed.');
  }

  const quiz = getQuizByIdStmt.get(id);
  if (!quiz) {
    throw createQuizError('Quiz not found.', 404);
  }

  if (status === 'draft' && quiz.status === 'published') {
    const activeCount = countActiveAttemptsStmt.get(id).count;
    if (activeCount > 0) {
      throw createQuizError(
        `Cannot unpublish quiz: ${activeCount} student attempt(s) are currently in progress.`,
        409
      );
    }
  }

  if (status === 'published') {
    try {
      validateQuestionCount(id, quiz.total_questions);
    } catch (err) {
      throw createQuizError(err.message, 400);
    }
  }

  updateQuizStatusStmt.run(status, id);
  return listAdminQuizzesStmt.all().find((q) => q.id === id);
}

function deleteDraftQuiz(quizId) {
  const id = Number.parseInt(quizId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createQuizError('Invalid quiz ID.');
  }

  const quiz = getQuizByIdStmt.get(id);
  if (!quiz) {
    throw createQuizError('Quiz not found.', 404);
  }

  if (quiz.status !== 'draft') {
    throw createQuizError(
      'Only draft quizzes can be deleted.',
      409
    );
  }

  const totalAttempts = countAllAttemptsStmt.get(id).count;
  if (totalAttempts > 0) {
    throw createQuizError(
      'Cannot delete a quiz that already has student attempt records.',
      409
    );
  }

  deleteQuizByIdStmt.run(id);
  return { deletedId: id, title: quiz.title };
}

module.exports = {
  createQuizFromBank,
  listAdminQuizzes,
  getAdminQuizDetails,
  updateDraftQuiz,
  updateQuizStatus,
  deleteDraftQuiz,
};
