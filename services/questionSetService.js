const { query, queryAll, queryOne, withTransaction } = require('../config/database');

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

function formatTs(val) {
  return val instanceof Date ? val.toISOString() : val;
}

async function getQuizzesUsingSet(setId, client = null) {
  return queryAll(
    `SELECT DISTINCT
       qz.id,
       qz.title,
       qz.status,
       qz.total_questions,
       (SELECT COUNT(*)::int FROM exam_attempts ea WHERE ea.quiz_id = qz.id AND ea.status = 'in_progress') AS active_attempt_count,
       (SELECT COUNT(*)::int FROM exam_attempts ea WHERE ea.quiz_id = qz.id) AS total_attempt_count
     FROM quizzes qz
     WHERE EXISTS (
       SELECT 1 FROM quiz_question_sets qqs
       WHERE qqs.quiz_id = qz.id AND qqs.question_set_id = $1
     )
     OR EXISTS (
       SELECT 1
       FROM quiz_questions qq
       INNER JOIN questions q ON q.id = qq.question_id
       WHERE qq.quiz_id = qz.id AND q.question_set_id = $1
     )
     OR EXISTS (
       SELECT 1 FROM questions q
       WHERE q.quiz_id = qz.id AND q.question_set_id = $1
     )
     ORDER BY qz.id DESC`,
    [setId],
    client
  );
}

async function countActiveApprovedQuestions(client = null) {
  const row = await queryOne(
    `SELECT COUNT(*)::int AS total
     FROM questions q
     LEFT JOIN question_sets qs ON qs.id = q.question_set_id
     WHERE q.status = 'approved'
       AND (q.question_set_id IS NULL OR qs.is_archived = 0)`,
    [],
    client
  );
  return Number(row ? row.total : 0);
}

async function getOrCreateDefaultQuestionSet(client = null) {
  let setRow = await queryOne(
    `SELECT id, title, description, is_archived, created_at, updated_at
     FROM question_sets
     WHERE LOWER(TRIM(title)) = LOWER($1) AND is_archived = 0
     ORDER BY id ASC
     LIMIT 1`,
    [DEFAULT_SET_TITLE],
    client
  );
  if (!setRow) {
    setRow = await queryOne(
      `INSERT INTO question_sets (title, description)
       VALUES ($1, $2)
       RETURNING id, title, description, is_archived, created_at, updated_at`,
      [DEFAULT_SET_TITLE, DEFAULT_SET_DESCRIPTION],
      client
    );
  }
  return setRow;
}

/**
 * Resolves the target question set from explicit ID, new set title, or defaults to General Question Bank.
 */
async function resolveOrCreateTargetSet(
  { question_set_id, set_title, set_description } = {},
  client = null
) {
  const hasExplicitSetId =
    question_set_id !== undefined && question_set_id !== null && String(question_set_id).trim() !== '';

  if (hasExplicitSetId) {
    const id = Number.parseInt(question_set_id, 10);
    if (!Number.isInteger(id) || id < 1) {
      throw createQuestionSetError('Invalid question_set_id.');
    }
    const existing = await queryOne(
      `SELECT id, title, description, is_archived, created_at, updated_at
       FROM question_sets
       WHERE id = $1`,
      [id],
      client
    );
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
    return queryOne(
      `INSERT INTO question_sets (title, description)
       VALUES ($1, $2)
       RETURNING id, title, description, is_archived, created_at, updated_at`,
      [trimmedTitle, trimmedDesc],
      client
    );
  }

  return getOrCreateDefaultQuestionSet(client);
}

async function validateAndDedupeBatchAgainstSet(
  rawQuestions,
  setId,
  { skipDuplicates = false } = {},
  client = null
) {
  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
    throw createQuestionSetError('Provide at least one valid question.');
  }

  const existingSet = new Set();
  if (setId) {
    const existingRows = await queryAll(
      `SELECT id, question_text
       FROM questions
       WHERE question_set_id = $1 AND status IN ('approved', 'draft')`,
      [setId],
      client
    );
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

async function listQuestionSets({ includeArchived = false } = {}) {
  const sql = includeArchived
    ? `SELECT
         qs.id, qs.title, qs.description, qs.is_archived, qs.created_at, qs.updated_at,
         (SELECT COUNT(*)::int FROM questions q WHERE q.question_set_id = qs.id AND q.status = 'approved') AS question_count,
         (SELECT COALESCE(SUM(q.marks), 0)::int FROM questions q WHERE q.question_set_id = qs.id AND q.status = 'approved') AS total_marks_sum
       FROM question_sets qs
       ORDER BY qs.is_archived ASC, qs.updated_at DESC, qs.id DESC`
    : `SELECT
         qs.id, qs.title, qs.description, qs.is_archived, qs.created_at, qs.updated_at,
         (
           SELECT COUNT(*)::int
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
           SELECT COALESCE(SUM(q.marks), 0)::int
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
       ORDER BY qs.updated_at DESC, qs.id DESC`;

  const rows = await queryAll(sql);
  const results = [];
  for (const row of rows) {
    const usedByQuizzes = await getQuizzesUsingSet(row.id);
    const activeQuizUsageCount = usedByQuizzes.filter(
      (qz) => qz.status === 'published' || qz.active_attempt_count > 0
    ).length;

    results.push({
      ...row,
      created_at: formatTs(row.created_at),
      updated_at: formatTs(row.updated_at),
      question_count: Number(row.question_count || 0),
      total_marks_sum: Number(row.total_marks_sum || 0),
      quiz_usage_count: usedByQuizzes.length,
      active_quiz_usage_count: activeQuizUsageCount,
      used_in_quizzes: usedByQuizzes,
    });
  }
  return results;
}

async function getQuestionSetDetails(setId, client = null) {
  const id = Number.parseInt(setId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createQuestionSetError('Invalid question set ID.');
  }

  const setRow = await queryOne(
    `SELECT id, title, description, is_archived, created_at, updated_at
     FROM question_sets
     WHERE id = $1`,
    [id],
    client
  );
  if (!setRow || setRow.is_archived === 1) {
    throw createQuestionSetError('Question set not found.', 404);
  }

  const [questions, usedByQuizzes] = await Promise.all([
    queryAll(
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
         (SELECT COUNT(*)::int FROM exam_attempt_questions eaq WHERE eaq.question_id = q.id) AS attempt_reference_count,
         (SELECT COUNT(*)::int FROM quiz_questions qq WHERE qq.question_id = q.id) AS quiz_reference_count
       FROM questions q
       WHERE q.question_set_id = $1 AND q.status = 'approved'
       ORDER BY q.id ASC`,
      [id],
      client
    ),
    getQuizzesUsingSet(id, client),
  ]);

  const activeAttemptQuizzes = usedByQuizzes.filter((qz) => qz.active_attempt_count > 0);
  const publishedQuizzes = usedByQuizzes.filter((qz) => qz.status === 'published');

  return {
    set: {
      ...setRow,
      created_at: formatTs(setRow.created_at),
      updated_at: formatTs(setRow.updated_at),
      question_count: questions.length,
      total_marks_sum: questions.reduce((sum, q) => sum + (Number(q.marks) || 0), 0),
      quiz_usage_count: usedByQuizzes.length,
    },
    questions: questions.map((q) => ({
      ...q,
      created_at: formatTs(q.created_at),
    })),
    used_in_quizzes: usedByQuizzes,
    can_delete_safely: activeAttemptQuizzes.length === 0,
    has_published_quiz_usage: publishedQuizzes.length > 0,
  };
}

async function createQuestionSet({ title, description = '', questions = [], skipDuplicates = false } = {}) {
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
    validated = await validateAndDedupeBatchAgainstSet(questions, null, { skipDuplicates });
  }

  const { setId, insertedIds } = await withTransaction(async (client) => {
    const res = await client.query(
      'INSERT INTO question_sets (title, description) VALUES ($1, $2) RETURNING id',
      [cleanTitle, cleanDescription]
    );
    const createdSetId = Number(res.rows[0].id);
    const createdQIds = [];

    for (const q of validated.accepted) {
      const qRes = await client.query(
        `INSERT INTO questions
           (quiz_id, question_set_id, question_text, option_a, option_b, option_c, option_d, correct_answer, marks, status)
         VALUES (NULL, $1, $2, $3, $4, $5, $6, $7, $8, 'approved')
         RETURNING id`,
        [
          createdSetId,
          q.question_text,
          q.option_a,
          q.option_b,
          q.option_c,
          q.option_d,
          q.correct_answer,
          q.marks,
        ]
      );
      createdQIds.push(Number(qRes.rows[0].id));
    }

    return { setId: createdSetId, insertedIds: createdQIds };
  });

  const details = await getQuestionSetDetails(setId);
  return {
    ...details,
    insertedCount: insertedIds.length,
    insertedIds,
    skippedDuplicateCount: validated.skippedDuplicateCount,
    totalBankQuestions: await countActiveApprovedQuestions(),
  };
}

async function updateQuestionSetMetadata(setId, { title, description } = {}) {
  const id = Number.parseInt(setId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createQuestionSetError('Invalid question set ID.');
  }
  const existing = await queryOne(
    'SELECT id, title, description, is_archived FROM question_sets WHERE id = $1',
    [id]
  );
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

  await query(
    'UPDATE question_sets SET title = $1, description = $2, updated_at = NOW() WHERE id = $3',
    [nextTitle, nextDescription, id]
  );
  return getQuestionSetDetails(id);
}

async function replaceQuestionSetQuestionsTx(
  setId,
  { title, description, questions, skipDuplicates = false } = {}
) {
  const id = Number.parseInt(setId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createQuestionSetError('Invalid question set ID.');
  }

  const { accepted, skippedDuplicateCount } = await validateAndDedupeBatchAgainstSet(
    questions,
    null,
    { skipDuplicates }
  );

  const stats = await withTransaction(async (client) => {
    const existingRes = await client.query(
      'SELECT id, title, description, is_archived FROM question_sets WHERE id = $1 FOR UPDATE',
      [id]
    );
    const existing = existingRes.rows[0];
    if (!existing || existing.is_archived === 1) {
      throw createQuestionSetError('Question set not found.', 404);
    }

    const nextTitle = title !== undefined && String(title).trim() ? String(title).trim() : existing.title;
    const nextDescription =
      description !== undefined ? String(description ?? '').trim() : existing.description;
    if (nextTitle.length > 150) {
      throw createQuestionSetError('Question set title must not exceed 150 characters.');
    }

    const usedByQuizzes = await getQuizzesUsingSet(id, client);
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

    await client.query(
      'UPDATE question_sets SET title = $1, description = $2, updated_at = NOW() WHERE id = $3',
      [nextTitle, nextDescription, id]
    );

    const oldQuestionsRes = await client.query(
      "SELECT id FROM questions WHERE question_set_id = $1 AND status = 'approved' ORDER BY id ASC",
      [id]
    );
    let archivedOldCount = 0;
    let deletedOldCount = 0;

    for (const oldQ of oldQuestionsRes.rows) {
      const refsRes = await client.query(
        `SELECT
           (SELECT COUNT(*)::int FROM exam_attempt_questions WHERE question_id = $1) AS attempt_question_count,
           (SELECT COUNT(*)::int FROM student_answers WHERE question_id = $1) AS student_answer_count,
           (SELECT COUNT(*)::int FROM question_evaluations WHERE question_id = $1) AS evaluation_count,
           (
             SELECT COUNT(*)::int
             FROM quiz_questions qq
             INNER JOIN quizzes qz ON qz.id = qq.quiz_id
             WHERE qq.question_id = $1 AND qz.status IN ('published', 'closed')
           ) AS non_draft_quiz_count`,
        [oldQ.id]
      );
      const refs = refsRes.rows[0];
      const hasHistoricalRefs =
        refs.attempt_question_count > 0 ||
        refs.student_answer_count > 0 ||
        refs.evaluation_count > 0 ||
        refs.non_draft_quiz_count > 0;

      if (hasHistoricalRefs) {
        await client.query("UPDATE questions SET status = 'archived' WHERE id = $1", [oldQ.id]);
        archivedOldCount += 1;
      } else {
        await client.query('DELETE FROM quiz_questions WHERE question_id = $1', [oldQ.id]);
        await client.query('DELETE FROM questions WHERE id = $1', [oldQ.id]);
        deletedOldCount += 1;
      }
    }

    const insertedIds = [];
    for (const q of accepted) {
      const insRes = await client.query(
        `INSERT INTO questions
           (quiz_id, question_set_id, question_text, option_a, option_b, option_c, option_d, correct_answer, marks, status)
         VALUES (NULL, $1, $2, $3, $4, $5, $6, $7, $8, 'approved')
         RETURNING id`,
        [id, q.question_text, q.option_a, q.option_b, q.option_c, q.option_d, q.correct_answer, q.marks]
      );
      insertedIds.push(Number(insRes.rows[0].id));
    }

    const draftLinkedRes = await client.query(
      `SELECT qz.id
       FROM quizzes qz
       INNER JOIN quiz_question_sets qqs ON qqs.quiz_id = qz.id
       WHERE qqs.question_set_id = $1 AND qz.status = 'draft'`,
      [id]
    );
    for (const dq of draftLinkedRes.rows) {
      for (const newQId of insertedIds) {
        await client.query(
          'INSERT INTO quiz_questions (quiz_id, question_id) VALUES ($1, $2) ON CONFLICT (quiz_id, question_id) DO NOTHING',
          [dq.id, newQId]
        );
      }
    }

    return { insertedIds, archivedOldCount, deletedOldCount };
  });

  const details = await getQuestionSetDetails(id);
  return {
    ...details,
    ...stats,
    insertedCount: stats.insertedIds.length,
    skippedDuplicateCount,
    totalBankQuestions: await countActiveApprovedQuestions(),
  };
}

async function deleteQuestionSetSafelyTx(setId) {
  const id = Number.parseInt(setId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createQuestionSetError('Invalid question set ID.');
  }

  return withTransaction(async (client) => {
    const existingRes = await client.query(
      'SELECT id, title, is_archived FROM question_sets WHERE id = $1 FOR UPDATE',
      [id]
    );
    const existing = existingRes.rows[0];
    if (!existing || existing.is_archived === 1) {
      throw createQuestionSetError('Question set not found.', 404);
    }

    const usedByQuizzes = await getQuizzesUsingSet(id, client);
    const inProgressQuiz = usedByQuizzes.find((qz) => qz.active_attempt_count > 0);
    if (inProgressQuiz) {
      throw createQuestionSetError(
        `Cannot delete question set while quiz "${inProgressQuiz.title}" has active in-progress student attempts.`,
        409
      );
    }

    const publishedUsingSet = usedByQuizzes.filter((qz) => qz.status === 'published');
    for (const pubQuiz of publishedUsingSet) {
      const remRes = await client.query(
        `SELECT COUNT(*)::int AS cnt
         FROM questions q
         WHERE q.status = 'approved'
           AND (q.question_set_id IS NULL OR q.question_set_id <> $1)
           AND (
             EXISTS (SELECT 1 FROM quiz_questions qq WHERE qq.quiz_id = $2 AND qq.question_id = q.id)
             OR q.quiz_id = $2
           )`,
        [id, pubQuiz.id]
      );
      const remainingWithoutSet = Number(remRes.rows[0].cnt);
      if (remainingWithoutSet < pubQuiz.total_questions) {
        throw createQuestionSetError(
          `Cannot delete question set: published quiz "${pubQuiz.title}" requires questions from this set (${remainingWithoutSet} remaining vs ${pubQuiz.total_questions} required). Unpublish or close that quiz first.`,
          409
        );
      }
    }

    const setQuestionsRes = await client.query(
      'SELECT id, status FROM questions WHERE question_set_id = $1',
      [id]
    );

    let archivedQuestionCount = 0;
    let deletedQuestionCount = 0;

    for (const q of setQuestionsRes.rows) {
      const refsRes = await client.query(
        `SELECT
           (SELECT COUNT(*)::int FROM exam_attempt_questions WHERE question_id = $1) AS attempt_question_count,
           (SELECT COUNT(*)::int FROM student_answers WHERE question_id = $1) AS student_answer_count,
           (SELECT COUNT(*)::int FROM question_evaluations WHERE question_id = $1) AS evaluation_count,
           (
             SELECT COUNT(*)::int
             FROM quiz_questions qq
             INNER JOIN quizzes qz ON qz.id = qq.quiz_id
             WHERE qq.question_id = $1 AND qz.status IN ('published', 'closed')
           ) AS non_draft_quiz_count`,
        [q.id]
      );
      const refs = refsRes.rows[0];
      const hasHistoricalRefs =
        refs.attempt_question_count > 0 ||
        refs.student_answer_count > 0 ||
        refs.evaluation_count > 0 ||
        refs.non_draft_quiz_count > 0;

      if (hasHistoricalRefs) {
        if (q.status !== 'archived') {
          await client.query("UPDATE questions SET status = 'archived' WHERE id = $1", [q.id]);
        }
        archivedQuestionCount += 1;
      } else {
        await client.query('DELETE FROM quiz_questions WHERE question_id = $1', [q.id]);
        await client.query('DELETE FROM questions WHERE id = $1', [q.id]);
        deletedQuestionCount += 1;
      }
    }

    const remQRes = await client.query(
      'SELECT COUNT(*)::int AS cnt FROM questions WHERE question_set_id = $1',
      [id]
    );
    const remNonDraftRes = await client.query(
      `SELECT COUNT(*)::int AS cnt
       FROM quiz_question_sets qqs
       INNER JOIN quizzes qz ON qz.id = qqs.quiz_id
       WHERE qqs.question_set_id = $1 AND qz.status <> 'draft'`,
      [id]
    );

    let mode = 'deleted';
    if (remQRes.rows[0].cnt > 0 || remNonDraftRes.rows[0].cnt > 0 || usedByQuizzes.length > 0) {
      await client.query(
        'UPDATE question_sets SET is_archived = 1, updated_at = NOW() WHERE id = $1',
        [id]
      );
      await client.query(
        `DELETE FROM quiz_question_sets
         WHERE question_set_id = $1
           AND quiz_id IN (
             SELECT qz.id FROM quizzes qz
             WHERE qz.status = 'draft'
               AND NOT EXISTS (SELECT 1 FROM exam_attempts ea WHERE ea.quiz_id = qz.id)
           )`,
        [id]
      );
      mode = 'archived';
    } else {
      await client.query('DELETE FROM quiz_question_sets WHERE question_set_id = $1', [id]);
      await client.query('DELETE FROM question_sets WHERE id = $1', [id]);
      mode = 'deleted';
    }

    return {
      setId: id,
      title: existing.title,
      usedByQuizCount: usedByQuizzes.length,
      mode,
      archivedQuestionCount,
      deletedQuestionCount,
      totalBankQuestions: await countActiveApprovedQuestions(client),
    };
  });
}

async function updateQuestionInSetTx(questionId, payload) {
  const id = Number.parseInt(questionId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createQuestionSetError('Invalid question ID.');
  }

  return withTransaction(async (client) => {
    const existingRes = await client.query(
      `SELECT q.id, q.quiz_id, q.question_set_id, q.question_text, q.option_a, q.option_b, q.option_c, q.option_d,
              q.correct_answer, q.marks, q.status, q.created_at,
              qs.title AS set_title, qs.is_archived AS set_is_archived
       FROM questions q
       LEFT JOIN question_sets qs ON qs.id = q.question_set_id
       WHERE q.id = $1
       FOR UPDATE OF q`,
      [id]
    );
    const existing = existingRes.rows[0];
    if (!existing || existing.status === 'archived') {
      throw createQuestionSetError('Question not found or already archived.', 404);
    }

    const activeRefRes = await client.query(
      `SELECT COUNT(*)::int AS cnt
       FROM exam_attempt_questions eaq
       INNER JOIN exam_attempts ea ON ea.id = eaq.attempt_id
       WHERE eaq.question_id = $1 AND ea.status = 'in_progress'`,
      [id]
    );
    if (activeRefRes.rows[0].cnt > 0) {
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

    if (existing.question_set_id) {
      const siblingsRes = await client.query(
        "SELECT id, question_text FROM questions WHERE question_set_id = $1 AND status IN ('approved', 'draft')",
        [existing.question_set_id]
      );
      const nextKey = normalizeQuestionTextKey(sanitized.question_text);
      const conflict = siblingsRes.rows.find(
        (s) => s.id !== id && normalizeQuestionTextKey(s.question_text) === nextKey
      );
      if (conflict) {
        throw createQuestionSetError('Another question with identical text already exists in this set.');
      }
    }

    const refsRes = await client.query(
      `SELECT
         (SELECT COUNT(*)::int FROM exam_attempt_questions WHERE question_id = $1) AS attempt_question_count,
         (SELECT COUNT(*)::int FROM student_answers WHERE question_id = $1) AS student_answer_count,
         (SELECT COUNT(*)::int FROM question_evaluations WHERE question_id = $1) AS evaluation_count`,
      [id]
    );
    const refs = refsRes.rows[0];
    const hasAttemptHistory =
      refs.attempt_question_count > 0 || refs.student_answer_count > 0 || refs.evaluation_count > 0;

    if (hasAttemptHistory) {
      await client.query("UPDATE questions SET status = 'archived' WHERE id = $1", [id]);
      const inserted = await client.query(
        `INSERT INTO questions
           (quiz_id, question_set_id, question_text, option_a, option_b, option_c, option_d, correct_answer, marks, status)
         VALUES (NULL, $1, $2, $3, $4, $5, $6, $7, $8, 'approved')
         RETURNING id`,
        [
          existing.question_set_id,
          sanitized.question_text,
          sanitized.option_a,
          sanitized.option_b,
          sanitized.option_c,
          sanitized.option_d,
          sanitized.correct_answer,
          sanitized.marks,
        ]
      );
      const newId = Number(inserted.rows[0].id);

      const draftQuizLinks = await client.query(
        `SELECT qq.quiz_id
         FROM quiz_questions qq
         INNER JOIN quizzes qz ON qz.id = qq.quiz_id
         WHERE qq.question_id = $1 AND qz.status = 'draft'`,
        [id]
      );
      for (const link of draftQuizLinks.rows) {
        await client.query(
          'DELETE FROM quiz_questions WHERE quiz_id = $1 AND question_id = $2',
          [link.quiz_id, id]
        );
        await client.query(
          'INSERT INTO quiz_questions (quiz_id, question_id) VALUES ($1, $2) ON CONFLICT (quiz_id, question_id) DO NOTHING',
          [link.quiz_id, newId]
        );
      }

      if (existing.question_set_id) {
        await client.query('UPDATE question_sets SET updated_at = NOW() WHERE id = $1', [
          existing.question_set_id,
        ]);
      }

      const fresh = await queryOne(
        `SELECT q.*, qs.title AS set_title FROM questions q LEFT JOIN question_sets qs ON qs.id = q.question_set_id WHERE q.id = $1`,
        [newId],
        client
      );
      return {
        mode: 'versioned',
        archivedQuestionId: id,
        question: { ...fresh, created_at: formatTs(fresh.created_at) },
      };
    }

    await client.query(
      `UPDATE questions
       SET question_text = $1, option_a = $2, option_b = $3, option_c = $4, option_d = $5,
           correct_answer = $6, marks = $7
       WHERE id = $8`,
      [
        sanitized.question_text,
        sanitized.option_a,
        sanitized.option_b,
        sanitized.option_c,
        sanitized.option_d,
        sanitized.correct_answer,
        sanitized.marks,
        id,
      ]
    );

    if (existing.question_set_id) {
      await client.query('UPDATE question_sets SET updated_at = NOW() WHERE id = $1', [
        existing.question_set_id,
      ]);
    }

    const updated = await queryOne(
      `SELECT q.*, qs.title AS set_title FROM questions q LEFT JOIN question_sets qs ON qs.id = q.question_set_id WHERE q.id = $1`,
      [id],
      client
    );
    return {
      mode: 'updated',
      archivedQuestionId: null,
      question: { ...updated, created_at: formatTs(updated.created_at) },
    };
  });
}

async function deleteQuestionFromSetTx(questionId) {
  const id = Number.parseInt(questionId, 10);
  if (!Number.isInteger(id) || id < 1) {
    throw createQuestionSetError('Invalid question ID.');
  }

  return withTransaction(async (client) => {
    const existingRes = await client.query(
      'SELECT id, question_set_id, status FROM questions WHERE id = $1 FOR UPDATE',
      [id]
    );
    const existing = existingRes.rows[0];
    if (!existing || existing.status === 'archived') {
      throw createQuestionSetError('Question not found or already archived.', 404);
    }

    const activeRefRes = await client.query(
      `SELECT COUNT(*)::int AS cnt
       FROM exam_attempt_questions eaq
       INNER JOIN exam_attempts ea ON ea.id = eaq.attempt_id
       WHERE eaq.question_id = $1 AND ea.status = 'in_progress'`,
      [id]
    );
    if (activeRefRes.rows[0].cnt > 0) {
      throw createQuestionSetError(
        'Cannot delete this question while a student exam attempt containing it is currently in progress.',
        409
      );
    }

    const quizzesRes = await client.query(
      `SELECT DISTINCT
         qz.id, qz.title, qz.status, qz.total_questions,
         (
           SELECT COUNT(*)::int
           FROM questions q2
           WHERE q2.status = 'approved'
             AND (
               EXISTS (SELECT 1 FROM quiz_questions qq2 WHERE qq2.quiz_id = qz.id AND qq2.question_id = q2.id)
               OR q2.quiz_id = qz.id
             )
         ) AS current_pool_count,
         (SELECT COUNT(*)::int FROM exam_attempts ea WHERE ea.quiz_id = qz.id AND ea.status = 'in_progress') AS active_attempt_count
       FROM quizzes qz
       WHERE EXISTS (
         SELECT 1 FROM quiz_questions qq WHERE qq.quiz_id = qz.id AND qq.question_id = $1
       )
       OR EXISTS (
         SELECT 1 FROM questions q WHERE q.id = $1 AND q.quiz_id = qz.id
       )
       ORDER BY qz.id DESC`,
      [id]
    );

    for (const qz of quizzesRes.rows) {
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

    const refsRes = await client.query(
      `SELECT
         (SELECT COUNT(*)::int FROM exam_attempt_questions WHERE question_id = $1) AS attempt_question_count,
         (SELECT COUNT(*)::int FROM student_answers WHERE question_id = $1) AS student_answer_count,
         (SELECT COUNT(*)::int FROM question_evaluations WHERE question_id = $1) AS evaluation_count,
         (
           SELECT COUNT(*)::int
           FROM quiz_questions qq
           INNER JOIN quizzes qz ON qz.id = qq.quiz_id
           WHERE qq.question_id = $1 AND qz.status IN ('published', 'closed')
         ) AS non_draft_quiz_count`,
      [id]
    );
    const refs = refsRes.rows[0];
    const hasHistoricalRefs =
      refs.attempt_question_count > 0 ||
      refs.student_answer_count > 0 ||
      refs.evaluation_count > 0 ||
      refs.non_draft_quiz_count > 0;

    let mode = 'deleted';
    if (hasHistoricalRefs) {
      await client.query("UPDATE questions SET status = 'archived' WHERE id = $1", [id]);
      mode = 'archived';
    } else {
      await client.query('DELETE FROM quiz_questions WHERE question_id = $1', [id]);
      await client.query('DELETE FROM questions WHERE id = $1', [id]);
      mode = 'deleted';
    }

    if (existing.question_set_id) {
      await client.query('UPDATE question_sets SET updated_at = NOW() WHERE id = $1', [
        existing.question_set_id,
      ]);
    }

    return {
      deletedQuestionId: id,
      questionSetId: existing.question_set_id,
      mode,
      totalBankQuestions: await countActiveApprovedQuestions(client),
    };
  });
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
