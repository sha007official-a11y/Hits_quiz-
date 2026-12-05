const { db } = require('../config/database');

const VALID_ANSWERS = new Set(['A', 'B', 'C', 'D']);
const DEFAULT_SET_TITLE = 'General Question Bank';
const DEFAULT_SET_DESCRIPTION = 'Default question set for existing and ungrouped Question Bank items';

function createQuestionSetError(message, status = 400, extra = {}) {
  const err = new Error(message);
  err.status = status;
  Object.assign(err, extra);
  return err;
}

function normalizeAnswerValue(raw) {
  const cleaned = String(raw ?? '')
    .trim()
    .toUpperCase();
  if (VALID_ANSWERS.has(cleaned)) return cleaned;
  const match = cleaned.match(/([A-D])/);
  return match && VALID_ANSWERS.has(match[1]) ? match[1] : null;
}

function normalizeQuestionTextKey(text) {
  return String(text ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function sanitizeQuestionInput(q, idxLabel = 'Question') {
  const questionText = String(q.question_text ?? '').trim();
  const optionA = String(q.option_a ?? '').trim();
  const optionB = String(q.option_b ?? '').trim();
  const optionC = String(q.option_c ?? '').trim();
  const optionD = String(q.option_d ?? '').trim();
  const correctAnswer = normalizeAnswerValue(q.correct_answer);
  const marks = Number.parseInt(q.marks, 10);

  if (!questionText) throw createQuestionSetError(`${idxLabel}: Question text is required.`);
  if (!optionA || !optionB || !optionC || !optionD) {
    throw createQuestionSetError(`${idxLabel}: All four options (A, B, C, D) are required.`);
  }
  if (!VALID_ANSWERS.has(correctAnswer)) {
    throw createQuestionSetError(`${idxLabel}: Confirmed correct answer (A, B, C, or D) is required.`);
  }
  if (!Number.isInteger(marks) || marks < 1) {
    throw createQuestionSetError(`${idxLabel}: Marks must be an integer of at least 1.`);
  }

  return {
    question_text: questionText,
    option_a: optionA,
    option_b: optionB,
    option_c: optionC,
    option_d: optionD,
    correct_answer: correctAnswer,
    marks,
  };
}

const getSetByIdStmt = db.prepare(
  `SELECT id, title, description, is_archived, created_at, updated_at
   FROM question_sets
   WHERE id = ?`
);

const getDefaultActiveSetStmt = db.prepare(
  `SELECT id, title, description, is_archived, created_at, updated_at
   FROM question_sets
   WHERE LOWER(TRIM(title)) = LOWER(?) AND is_archived = 0
   ORDER BY id ASC
   LIMIT 1`
);

const insertSetStmt = db.prepare(
  `INSERT INTO question_sets (title, description)
   VALUES (?, ?)`
);

const updateSetMetadataStmt = db.prepare(
  `UPDATE question_sets
   SET title = ?, description = ?, updated_at = datetime('now')
   WHERE id = ?`
);

const touchSetUpdatedAtStmt = db.prepare(
  `UPDATE question_sets SET updated_at = datetime('now') WHERE id = ?`
);

const insertQuestionIntoSetStmt = db.prepare(
  `INSERT INTO questions
     (quiz_id, question_set_id, question_text, option_a, option_b, option_c, option_d, correct_answer, marks, status)
   VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'approved')`
);

const getQuestionByIdStmt = db.prepare(
  `SELECT q.id, q.quiz_id, q.question_set_id, q.question_text, q.option_a, q.option_b, q.option_c, q.option_d,
          q.correct_answer, q.marks, q.status, q.created_at,
          qs.title AS set_title, qs.is_archived AS set_is_archived
   FROM questions q
   LEFT JOIN question_sets qs ON qs.id = q.question_set_id
   WHERE q.id = ?`
);

const getActiveQuestionTextsInSetStmt = db.prepare(
  `SELECT id, question_text
   FROM questions
   WHERE question_set_id = ? AND status IN ('approved', 'draft')`
);

const listActiveSetsStmt = db.prepare(
  `SELECT
     qs.id,
     qs.title,
     qs.description,
     qs.is_archived,
     qs.created_at,
     qs.updated_at,
     (
       SELECT COUNT(*)
       FROM questions q
       WHERE q.question_set_id = qs.id
         AND q.status = 'approved'
         AND TRIM(q.question_text) <> ''
         AND TRIM(q.option_a) <> ''
         AND TRIM(q.option_b) <> ''
         AND TRIM(q.option_c) <> ''
         AND TRIM(q.option_d) <> ''
         AND q.correct_answer IN ('A', 'B', 'C', 'D')
         AND q.marks >= 1
     ) AS question_count,
     (
       SELECT COALESCE(SUM(q.marks), 0)
       FROM questions q
       WHERE q.question_set_id = qs.id
         AND q.status = 'approved'
         AND TRIM(q.question_text) <> ''
         AND TRIM(q.option_a) <> ''
         AND TRIM(q.option_b) <> ''
         AND TRIM(q.option_c) <> ''
         AND TRIM(q.option_d) <> ''
         AND q.correct_answer IN ('A', 'B', 'C', 'D')
         AND q.marks >= 1
     ) AS total_marks_sum
   FROM question_sets qs
   WHERE qs.is_archived = 0
   ORDER BY qs.updated_at DESC, qs.id DESC`
);

const listAllSetsIncludingArchivedStmt = db.prepare(
  `SELECT
     qs.id,
     qs.title,
     qs.description,
     qs.is_archived,
     qs.created_at,
     qs.updated_at,
     (
       SELECT COUNT(*)
       FROM questions q
       WHERE q.question_set_id = qs.id
         AND q.status = 'approved'
     ) AS question_count,
     (
       SELECT COALESCE(SUM(q.marks), 0)
       FROM questions q
       WHERE q.question_set_id = qs.id
         AND q.status = 'approved'
     ) AS total_marks_sum
   FROM question_sets qs
   ORDER BY qs.is_archived ASC, qs.updated_at DESC, qs.id DESC`
);

const getQuizzesUsingSetStmt = db.prepare(
  `SELECT DISTINCT
     qz.id,
     qz.title,
     qz.status,
     qz.total_questions,
     (SELECT COUNT(*) FROM exam_attempts ea WHERE ea.quiz_id = qz.id AND ea.status = 'in_progress') AS active_attempt_count,
     (SELECT COUNT(*) FROM exam_attempts ea WHERE ea.quiz_id = qz.id) AS total_attempt_count
   FROM quizzes qz
   WHERE EXISTS (
     SELECT 1 FROM quiz_question_sets qqs
     WHERE qqs.quiz_id = qz.id AND qqs.question_set_id = ?
   )
   OR EXISTS (
     SELECT 1
     FROM quiz_questions qq
     INNER JOIN questions q ON q.id = qq.question_id
     WHERE qq.quiz_id = qz.id AND q.question_set_id = ?
   )
   OR EXISTS (
     SELECT 1 FROM questions q
     WHERE q.quiz_id = qz.id AND q.question_set_id = ?
   )
   ORDER BY qz.id DESC`
);

const getQuizzesUsingQuestionStmt = db.prepare(
  `SELECT DISTINCT
     qz.id,
     qz.title,
     qz.status,
     qz.total_questions,
     (
       SELECT COUNT(*)
       FROM questions q2
       WHERE q2.status = 'approved'
         AND (
           EXISTS (SELECT 1 FROM quiz_questions qq2 WHERE qq2.quiz_id = qz.id AND qq2.question_id = q2.id)
           OR q2.quiz_id = qz.id
         )
     ) AS current_pool_count,
     (SELECT COUNT(*) FROM exam_attempts ea WHERE ea.quiz_id = qz.id AND ea.status = 'in_progress') AS active_attempt_count,
     (SELECT COUNT(*) FROM exam_attempts ea WHERE ea.quiz_id = qz.id) AS total_attempt_count
   FROM quizzes qz
   WHERE EXISTS (
     SELECT 1 FROM quiz_questions qq WHERE qq.quiz_id = qz.id AND qq.question_id = ?
   )
   OR EXISTS (
     SELECT 1 FROM questions q WHERE q.id = ? AND q.quiz_id = qz.id
   )
   ORDER BY qz.id DESC`
);

const countActiveAttemptsForQuestionStmt = db.prepare(
  `SELECT COUNT(*) AS cnt
   FROM exam_attempt_questions eaq
   INNER JOIN exam_attempts ea ON ea.id = eaq.attempt_id
   WHERE eaq.question_id = ? AND ea.status = 'in_progress'`
);

const countHistoricalRefsForQuestionStmt = db.prepare(
  `SELECT
     (SELECT COUNT(*) FROM exam_attempt_questions WHERE question_id = ?) AS attempt_question_count,
     (SELECT COUNT(*) FROM student_answers WHERE question_id = ?) AS student_answer_count,
     (SELECT COUNT(*) FROM question_evaluations WHERE question_id = ?) AS evaluation_count,
     (
       SELECT COUNT(*)
       FROM quiz_questions qq
       INNER JOIN quizzes qz ON qz.id = qq.quiz_id
       WHERE qq.question_id = ? AND qz.status IN ('published', 'closed')
     ) AS non_draft_quiz_count`
);

const getActiveQuestionsInSetStmt = db.prepare(
  `SELECT
     q.id,
     q.question_set_id,
     q.question_text,
     q.option_a,
     q.option_b,
     q.option_c,
     q.option_d,
     q.correct_answer,
     q.marks,
     q.status,
     q.created_at,
     (
       SELECT COUNT(*)
       FROM exam_attempt_questions eaq
       WHERE eaq.question_id = q.id
     ) AS attempt_reference_count,
     (
       SELECT COUNT(*)
       FROM quiz_questions qq
       WHERE qq.question_id = q.id
     ) AS quiz_reference_count
   FROM questions q
   WHERE q.question_set_id = ? AND q.status = 'approved'
   ORDER BY q.id ASC`
);

const countActiveApprovedQuestionsStmt = db.prepare(
  `SELECT COUNT(*) AS total
   FROM questions q
   LEFT JOIN question_sets qs ON qs.id = q.question_set_id
   WHERE q.status = 'approved'
     AND (q.question_set_id IS NULL OR qs.is_archived = 0)`
);

function getOrCreateDefaultQuestionSet() {
  let setRow = getDefaultActiveSetStmt.get(DEFAULT_SET_TITLE);
  if (!setRow) {
    const res = insertSetStmt.run(DEFAULT_SET_TITLE, DEFAULT_SET_DESCRIPTION);
    setRow = getSetByIdStmt.get(Number(res.lastInsertRowid));
  }
  return setRow;
}

/**
 * Resolves the target question set from explicit ID, new set title, or defaults to General Question Bank.
 */
function resolveOrCreateTargetSet({ question_set_id, set_title, set_description } = {}) {
  const hasExplicitSetId =
    question_set_id !== undefined && question_set_id !== null && String(question_set_id).trim() !== '';

  if (hasExplicitSetId) {
    const id = Number.parseInt(question_set_id, 10);
    if (!Number.isInteger(id) || id < 1) {
      throw createQuestionSetError('Invalid question_set_id.');
    }
    const existing = getSetByIdStmt.get(id);
    if (!existing || existing.is_archived === 1) {
      throw createQuestionSetError('Target question set not found or has been deleted.', 404);
    }
    return existing;
  }

  const trimmedTitle = typeof set_title === 'string' ? set_title.trim() : '';
  if (trimmedTitle) {
    if (trimmedTitle.length > 150) {
      throw createQuestionSetError('Question set title must not exceed 150 characters.');
    }
    const trimmedDesc = typeof set_description === 'string' ? set_description.trim() : '';
    const res = insertSetStmt.run(trimmedTitle, trimmedDesc);
    return getSetByIdStmt.get(Number(res.lastInsertRowid));
  }

  return getOrCreateDefaultQuestionSet();
}

function validateAndDedupeBatchAgainstSet(rawQuestions, setId, { skipDuplicates = false } = {}) {
  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
    throw createQuestionSetError('Provide at least one valid question.');
  }

  const existingSet = new Set();
  if (setId) {
    const existingRows = getActiveQuestionTextsInSetStmt.all(setId);
    for (const row of existingRows) {
      existingSet.add(normalizeQuestionTextKey(row.question_text));
    }
  }

  const batchSeen = new Set();
  const accepted = [];
  let skippedDuplicateCount = 0;

  for (let i = 0; i < rawQuestions.length; i += 1) {
    const sanitized = sanitizeQuestionInput(rawQuestions[i], `Selected question #${i + 1}`);
    const key = normalizeQuestionTextKey(sanitized.question_text);

    const isBatchDup = batchSeen.has(key);
    const isExistingDup = existingSet.has(key);

    if (isBatchDup || isExistingDup) {
      if (skipDuplicates) {
        skippedDuplicateCount += 1;
        continue;
      }
      const preview =
        sanitized.question_text.length > 75
          ? `${sanitized.question_text.slice(0, 75)}...`
          : sanitized.question_text;
      throw createQuestionSetError(
        isBatchDup
          ? `Duplicate question in upload batch: "${preview}"`
          : `Question already exists in this question set: "${preview}"`
      );
    }

    batchSeen.add(key);
    accepted.push(sanitized);
  }

  if (accepted.length === 0) {
    throw createQuestionSetError('All submitted questions are duplicates of existing questions.');
  }

  return { accepted, skippedDuplicateCount };
}

function listQuestionSets({ includeArchived = false } = {}) {
  const rows = includeArchived ? listAllSetsIncludingArchivedStmt.all() : listActiveSetsStmt.all();
  return rows.map((row) => {
    const usedByQuizzes = getQuizzesUsingSetStmt.all(row.id, row.id, row.id);
    const activeQuizUsageCount = usedByQuizzes.filter(
      (qz) => qz.status === 'published' || qz.active_attempt_count > 0
    ).length;

    return {
      ...row,
      quiz_usage_count: usedByQuizzes.length,
      active_quiz_usage_count: activeQuizUsageCount,
      used_in_quizzes: usedByQuizzes,
    };
  });
}

function getQuestionSetDetails(setId) {
  const id = Number.parseInt(setId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createQuestionSetError('Invalid question set ID.');
  }

  const setRow = getSetByIdStmt.get(id);
  if (!setRow || setRow.is_archived === 1) {
    throw createQuestionSetError('Question set not found.', 404);
  }

  const questions = getActiveQuestionsInSetStmt.all(id);
  const usedByQuizzes = getQuizzesUsingSetStmt.all(id, id, id);
  const activeAttemptQuizzes = usedByQuizzes.filter((qz) => qz.active_attempt_count > 0);
  const publishedQuizzes = usedByQuizzes.filter((qz) => qz.status === 'published');

  return {
    set: {
      ...setRow,
      question_count: questions.length,
      total_marks_sum: questions.reduce((sum, q) => sum + (q.marks || 0), 0),
      quiz_usage_count: usedByQuizzes.length,
    },
    questions,
    used_in_quizzes: usedByQuizzes,
    can_delete_safely: activeAttemptQuizzes.length === 0,
    has_published_quiz_usage: publishedQuizzes.length > 0,
  };
}

function createQuestionSet({ title, description = '', questions = [], skipDuplicates = false } = {}) {
  const cleanTitle = String(title ?? '').trim();
  const cleanDescription = String(description ?? '').trim();

  if (!cleanTitle) {
    throw createQuestionSetError('Question set title is required.');
  }
  if (cleanTitle.length > 150) {
    throw createQuestionSetError('Question set title must not exceed 150 characters.');
  }

  let validated = { accepted: [], skippedDuplicateCount: 0 };
  if (Array.isArray(questions) && questions.length > 0) {
    validated = validateAndDedupeBatchAgainstSet(questions, null, { skipDuplicates });
  }

  const createTx = db.transaction(() => {
    const res = insertSetStmt.run(cleanTitle, cleanDescription);
    const setId = Number(res.lastInsertRowid);
    const insertedIds = [];

    for (const q of validated.accepted) {
      const qRes = insertQuestionIntoSetStmt.run(
        setId,
        q.question_text,
        q.option_a,
        q.option_b,
        q.option_c,
        q.option_d,
        q.correct_answer,
        q.marks
      );
      insertedIds.push(Number(qRes.lastInsertRowid));
    }

    return { setId, insertedIds };
  });

  const { setId, insertedIds } = createTx();
  const details = getQuestionSetDetails(setId);
  return {
    ...details,
    insertedCount: insertedIds.length,
    insertedIds,
    skippedDuplicateCount: validated.skippedDuplicateCount,
    totalBankQuestions: countActiveApprovedQuestionsStmt.get().total,
  };
}

function updateQuestionSetMetadata(setId, { title, description } = {}) {
  const id = Number.parseInt(setId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createQuestionSetError('Invalid question set ID.');
  }
  const existing = getSetByIdStmt.get(id);
  if (!existing || existing.is_archived === 1) {
    throw createQuestionSetError('Question set not found.', 404);
  }

  const nextTitle = title !== undefined ? String(title ?? '').trim() : existing.title;
  const nextDescription =
    description !== undefined ? String(description ?? '').trim() : existing.description;

  if (!nextTitle) {
    throw createQuestionSetError('Question set title is required.');
  }
  if (nextTitle.length > 150) {
    throw createQuestionSetError('Question set title must not exceed 150 characters.');
  }

  updateSetMetadataStmt.run(nextTitle, nextDescription, id);
  return getQuestionSetDetails(id);
}

function replaceQuestionSetQuestionsTx(
  setId,
  { title, description, questions, skipDuplicates = false } = {}
) {
  const id = Number.parseInt(setId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createQuestionSetError('Invalid question set ID.');
  }

  const existing = getSetByIdStmt.get(id);
  if (!existing || existing.is_archived === 1) {
    throw createQuestionSetError('Question set not found.', 404);
  }

  const nextTitle = title !== undefined && String(title).trim() ? String(title).trim() : existing.title;
  const nextDescription =
    description !== undefined ? String(description ?? '').trim() : existing.description;

  if (nextTitle.length > 150) {
    throw createQuestionSetError('Question set title must not exceed 150 characters.');
  }

  const { accepted, skippedDuplicateCount } = validateAndDedupeBatchAgainstSet(questions, null, {
    skipDuplicates,
  });

  const usedByQuizzes = getQuizzesUsingSetStmt.all(id, id, id);
  const inProgressQuiz = usedByQuizzes.find((qz) => qz.active_attempt_count > 0);
  if (inProgressQuiz) {
    throw createQuestionSetError(
      `Cannot replace question set while quiz "${inProgressQuiz.title}" has active in-progress student attempts.`,
      409
    );
  }
  const publishedQuiz = usedByQuizzes.find((qz) => qz.status === 'published');
  if (publishedQuiz) {
    throw createQuestionSetError(
      `Cannot replace question set while it is linked to published quiz "${publishedQuiz.title}". Unpublish or close that quiz first.`,
      409
    );
  }

  const replaceTx = db.transaction(() => {
    updateSetMetadataStmt.run(nextTitle, nextDescription, id);

    const oldQuestions = getActiveQuestionsInSetStmt.all(id);
    let archivedOldCount = 0;
    let deletedOldCount = 0;

    for (const oldQ of oldQuestions) {
      const refs = countHistoricalRefsForQuestionStmt.get(oldQ.id, oldQ.id, oldQ.id, oldQ.id);
      const hasHistoricalRefs =
        refs.attempt_question_count > 0 ||
        refs.student_answer_count > 0 ||
        refs.evaluation_count > 0 ||
        refs.non_draft_quiz_count > 0;

      if (hasHistoricalRefs) {
        db.prepare("UPDATE questions SET status = 'archived' WHERE id = ?").run(oldQ.id);
        archivedOldCount += 1;
      } else {
        db.prepare('DELETE FROM quiz_questions WHERE question_id = ?').run(oldQ.id);
        db.prepare('DELETE FROM questions WHERE id = ?').run(oldQ.id);
        deletedOldCount += 1;
      }
    }

    const insertedIds = [];
    for (const q of accepted) {
      const res = insertQuestionIntoSetStmt.run(
        id,
        q.question_text,
        q.option_a,
        q.option_b,
        q.option_c,
        q.option_d,
        q.correct_answer,
        q.marks
      );
      insertedIds.push(Number(res.lastInsertRowid));
    }

    // Refresh any draft quizzes explicitly linked to this question set so they use the replacement pool cleanly
    const draftLinkedQuizzes = db
      .prepare(
        `SELECT qz.id
         FROM quizzes qz
         INNER JOIN quiz_question_sets qqs ON qqs.quiz_id = qz.id
         WHERE qqs.question_set_id = ? AND qz.status = 'draft'`
      )
      .all(id);
    const insertQq = db.prepare(
      'INSERT OR IGNORE INTO quiz_questions (quiz_id, question_id) VALUES (?, ?)'
    );
    for (const dq of draftLinkedQuizzes) {
      for (const newQId of insertedIds) {
        insertQq.run(dq.id, newQId);
      }
    }

    return { insertedIds, archivedOldCount, deletedOldCount };
  });

  const stats = replaceTx();
  const details = getQuestionSetDetails(id);

  return {
    ...details,
    ...stats,
    insertedCount: stats.insertedIds.length,
    skippedDuplicateCount,
    totalBankQuestions: countActiveApprovedQuestionsStmt.get().total,
  };
}

function deleteQuestionSetSafelyTx(setId) {
  const id = Number.parseInt(setId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createQuestionSetError('Invalid question set ID.');
  }

  const existing = getSetByIdStmt.get(id);
  if (!existing || existing.is_archived === 1) {
    throw createQuestionSetError('Question set not found.', 404);
  }

  const usedByQuizzes = getQuizzesUsingSetStmt.all(id, id, id);
  const inProgressQuiz = usedByQuizzes.find((qz) => qz.active_attempt_count > 0);
  if (inProgressQuiz) {
    throw createQuestionSetError(
      `Cannot delete question set while quiz "${inProgressQuiz.title}" has active in-progress student attempts.`,
      409
    );
  }

  // Block deleting a set if a currently published quiz depends on its questions and would drop below total_questions
  const publishedUsingSet = usedByQuizzes.filter((qz) => qz.status === 'published');
  for (const pubQuiz of publishedUsingSet) {
    const remainingWithoutSet = db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM questions q
         WHERE q.status = 'approved'
           AND (q.question_set_id IS NULL OR q.question_set_id <> ?)
           AND (
             EXISTS (SELECT 1 FROM quiz_questions qq WHERE qq.quiz_id = ? AND qq.question_id = q.id)
             OR q.quiz_id = ?
           )`
      )
      .get(id, pubQuiz.id, pubQuiz.id).cnt;

    if (remainingWithoutSet < pubQuiz.total_questions) {
      throw createQuestionSetError(
        `Cannot delete question set: published quiz "${pubQuiz.title}" requires questions from this set (${remainingWithoutSet} remaining vs ${pubQuiz.total_questions} required). Unpublish or close that quiz first.`,
        409
      );
    }
  }

  const deleteTx = db.transaction(() => {
    const setQuestions = db
      .prepare('SELECT id, status FROM questions WHERE question_set_id = ?')
      .all(id);

    let archivedQuestionCount = 0;
    let deletedQuestionCount = 0;

    for (const q of setQuestions) {
      const refs = countHistoricalRefsForQuestionStmt.get(q.id, q.id, q.id, q.id);
      const hasHistoricalRefs =
        refs.attempt_question_count > 0 ||
        refs.student_answer_count > 0 ||
        refs.evaluation_count > 0 ||
        refs.non_draft_quiz_count > 0;

      if (hasHistoricalRefs) {
        if (q.status !== 'archived') {
          db.prepare("UPDATE questions SET status = 'archived' WHERE id = ?").run(q.id);
        }
        archivedQuestionCount += 1;
      } else {
        db.prepare('DELETE FROM quiz_questions WHERE question_id = ?').run(q.id);
        db.prepare('DELETE FROM questions WHERE id = ?').run(q.id);
        deletedQuestionCount += 1;
      }
    }

    const remainingQuestionsInSet = db
      .prepare('SELECT COUNT(*) AS cnt FROM questions WHERE question_set_id = ?')
      .get(id).cnt;
    const remainingNonDraftQuizLinks = db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM quiz_question_sets qqs
         INNER JOIN quizzes qz ON qz.id = qqs.quiz_id
         WHERE qqs.question_set_id = ? AND qz.status <> 'draft'`
      )
      .get(id).cnt;

    let mode = 'deleted';
    if (remainingQuestionsInSet > 0 || remainingNonDraftQuizLinks > 0 || usedByQuizzes.length > 0) {
      db.prepare(
        "UPDATE question_sets SET is_archived = 1, updated_at = datetime('now') WHERE id = ?"
      ).run(id);
      // Clean only unstarted draft quiz_question_sets pointers
      db.prepare(
        `DELETE FROM quiz_question_sets
         WHERE question_set_id = ?
           AND quiz_id IN (
             SELECT qz.id FROM quizzes qz
             WHERE qz.status = 'draft'
               AND NOT EXISTS (SELECT 1 FROM exam_attempts ea WHERE ea.quiz_id = qz.id)
           )`
      ).run(id);
      mode = 'archived';
    } else {
      db.prepare('DELETE FROM quiz_question_sets WHERE question_set_id = ?').run(id);
      db.prepare('DELETE FROM question_sets WHERE id = ?').run(id);
      mode = 'deleted';
    }

    return {
      mode,
      archivedQuestionCount,
      deletedQuestionCount,
    };
  });

  const outcome = deleteTx();
  return {
    setId: id,
    title: existing.title,
    usedByQuizCount: usedByQuizzes.length,
    ...outcome,
    totalBankQuestions: countActiveApprovedQuestionsStmt.get().total,
  };
}

function updateQuestionInSetTx(questionId, payload) {
  const id = Number.parseInt(questionId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createQuestionSetError('Invalid question ID.');
  }

  const existing = getQuestionByIdStmt.get(id);
  if (!existing || existing.status === 'archived') {
    throw createQuestionSetError('Question not found or already archived.', 404);
  }

  const activeAttemptRefs = countActiveAttemptsForQuestionStmt.get(id).cnt;
  if (activeAttemptRefs > 0) {
    throw createQuestionSetError(
      'Cannot edit this question while a student exam attempt containing it is currently in progress.',
      409
    );
  }

  const sanitized = sanitizeQuestionInput(
    {
      question_text: payload.question_text ?? existing.question_text,
      option_a: payload.option_a ?? existing.option_a,
      option_b: payload.option_b ?? existing.option_b,
      option_c: payload.option_c ?? existing.option_c,
      option_d: payload.option_d ?? existing.option_d,
      correct_answer: payload.correct_answer ?? existing.correct_answer,
      marks: payload.marks ?? existing.marks,
    },
    'Question'
  );

  // Check duplicates within the same set excluding this question
  if (existing.question_set_id) {
    const siblings = getActiveQuestionTextsInSetStmt.all(existing.question_set_id);
    const nextKey = normalizeQuestionTextKey(sanitized.question_text);
    const conflict = siblings.find(
      (s) => s.id !== id && normalizeQuestionTextKey(s.question_text) === nextKey
    );
    if (conflict) {
      throw createQuestionSetError('Another question with identical text already exists in this set.');
    }
  }

  const refs = countHistoricalRefsForQuestionStmt.get(id, id, id, id);
  const hasAttemptHistory =
    refs.attempt_question_count > 0 || refs.student_answer_count > 0 || refs.evaluation_count > 0;

  const updateTx = db.transaction(() => {
    if (hasAttemptHistory) {
      // Preserve historical question content immutably by archiving old row and inserting updated version
      db.prepare("UPDATE questions SET status = 'archived' WHERE id = ?").run(id);
      const inserted = db
        .prepare(
          `INSERT INTO questions
             (quiz_id, question_set_id, question_text, option_a, option_b, option_c, option_d, correct_answer, marks, status)
           VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'approved')`
        )
        .run(
          existing.question_set_id,
          sanitized.question_text,
          sanitized.option_a,
          sanitized.option_b,
          sanitized.option_c,
          sanitized.option_d,
          sanitized.correct_answer,
          sanitized.marks
        );
      const newId = Number(inserted.lastInsertRowid);

      // Redirect unstarted draft quiz links to the revised question ID
      const draftQuizLinks = db
        .prepare(
          `SELECT qq.quiz_id
           FROM quiz_questions qq
           INNER JOIN quizzes qz ON qz.id = qq.quiz_id
           WHERE qq.question_id = ? AND qz.status = 'draft'`
        )
        .all(id);
      for (const link of draftQuizLinks) {
        db.prepare('DELETE FROM quiz_questions WHERE quiz_id = ? AND question_id = ?').run(
          link.quiz_id,
          id
        );
        db.prepare('INSERT OR IGNORE INTO quiz_questions (quiz_id, question_id) VALUES (?, ?)').run(
          link.quiz_id,
          newId
        );
      }

      if (existing.question_set_id) {
        touchSetUpdatedAtStmt.run(existing.question_set_id);
      }
      return {
        mode: 'versioned',
        archivedQuestionId: id,
        question: getQuestionByIdStmt.get(newId),
      };
    }

    db.prepare(
      `UPDATE questions
       SET question_text = ?, option_a = ?, option_b = ?, option_c = ?, option_d = ?,
           correct_answer = ?, marks = ?
       WHERE id = ?`
    ).run(
      sanitized.question_text,
      sanitized.option_a,
      sanitized.option_b,
      sanitized.option_c,
      sanitized.option_d,
      sanitized.correct_answer,
      sanitized.marks,
      id
    );

    if (existing.question_set_id) {
      touchSetUpdatedAtStmt.run(existing.question_set_id);
    }

    return {
      mode: 'updated',
      archivedQuestionId: null,
      question: getQuestionByIdStmt.get(id),
    };
  });

  return updateTx();
}

function deleteQuestionFromSetTx(questionId) {
  const id = Number.parseInt(questionId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createQuestionSetError('Invalid question ID.');
  }

  const existing = getQuestionByIdStmt.get(id);
  if (!existing || existing.status === 'archived') {
    throw createQuestionSetError('Question not found or already archived.', 404);
  }

  const activeAttemptRefs = countActiveAttemptsForQuestionStmt.get(id).cnt;
  if (activeAttemptRefs > 0) {
    throw createQuestionSetError(
      'Cannot delete this question while a student exam attempt containing it is currently in progress.',
      409
    );
  }

  const quizzesUsingQuestion = getQuizzesUsingQuestionStmt.all(id, id);
  for (const qz of quizzesUsingQuestion) {
    if (qz.active_attempt_count > 0) {
      throw createQuestionSetError(
        `Cannot delete this question because quiz "${qz.title}" currently has active in-progress student attempts.`,
        409
      );
    }
    if (qz.status === 'published' && qz.current_pool_count - 1 < qz.total_questions) {
      throw createQuestionSetError(
        `Cannot delete this question because published quiz "${qz.title}" requires at least ${qz.total_questions} approved questions in its pool.`,
        409
      );
    }
  }

  const deleteTx = db.transaction(() => {
    const refs = countHistoricalRefsForQuestionStmt.get(id, id, id, id);
    const hasHistoricalRefs =
      refs.attempt_question_count > 0 ||
      refs.student_answer_count > 0 ||
      refs.evaluation_count > 0 ||
      refs.non_draft_quiz_count > 0;

    let mode = 'deleted';
    if (hasHistoricalRefs) {
      db.prepare("UPDATE questions SET status = 'archived' WHERE id = ?").run(id);
      mode = 'archived';
    } else {
      db.prepare('DELETE FROM quiz_questions WHERE question_id = ?').run(id);
      db.prepare('DELETE FROM questions WHERE id = ?').run(id);
      mode = 'deleted';
    }

    if (existing.question_set_id) {
      touchSetUpdatedAtStmt.run(existing.question_set_id);
    }

    return { mode };
  });

  const result = deleteTx();
  return {
    deletedQuestionId: id,
    questionSetId: existing.question_set_id,
    ...result,
    totalBankQuestions: countActiveApprovedQuestionsStmt.get().total,
  };
}

module.exports = {
  normalizeQuestionTextKey,
  sanitizeQuestionInput,
  getOrCreateDefaultQuestionSet,
  resolveOrCreateTargetSet,
  validateAndDedupeBatchAgainstSet,
  listQuestionSets,
  getQuestionSetDetails,
  createQuestionSet,
  updateQuestionSetMetadata,
  replaceQuestionSetQuestionsTx,
  deleteQuestionSetSafelyTx,
  updateQuestionInSetTx,
  deleteQuestionFromSetTx,
};
