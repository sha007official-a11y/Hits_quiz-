const crypto = require('crypto');
const { queryAll, withTransaction } = require('../config/database');

const OPTION_KEYS = ['A', 'B', 'C', 'D'];

const ELIGIBLE_QUESTION_CLAUSE = `
  q.status = 'approved'
  AND TRIM(q.question_text) <> ''
  AND TRIM(q.option_a) <> ''
  AND TRIM(q.option_b) <> ''
  AND TRIM(q.option_c) <> ''
  AND TRIM(q.option_d) <> ''
  AND q.correct_answer IN ('A', 'B', 'C', 'D')
  AND q.marks >= 1
`;

function createDistributionError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/**
 * Cryptographically secure Fisher-Yates shuffle on the backend.
 */
function shuffleCrypto(items) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    const temp = copy[i];
    copy[i] = copy[j];
    copy[j] = temp;
  }
  return copy;
}

/**
 * Validates that the configured total_questions is between 1 and available eligible bank questions.
 */
async function validateQuestionCount(quizId, requestedCount, client = null) {
  const exec = async (c) => {
    const res = await c.query(
      `SELECT COUNT(*)::int AS available_count
       FROM questions q
       WHERE ${ELIGIBLE_QUESTION_CLAUSE}
         AND (
           EXISTS (SELECT 1 FROM quiz_questions qq WHERE qq.quiz_id = $1 AND qq.question_id = q.id)
           OR q.quiz_id = $1
         )`,
      [quizId]
    );
    return Number(res.rows[0] ? res.rows[0].available_count : 0);
  };

  const availableCount = client
    ? await exec(client)
    : await withTransaction(async (c) => exec(c));

  if (!Number.isInteger(requestedCount) || requestedCount < 1) {
    throw createDistributionError('total_questions must be an integer of at least 1.', 400);
  }
  if (availableCount < 1) {
    throw createDistributionError(
      'Quiz has no approved questions linked from the Question Bank.',
      400
    );
  }
  if (requestedCount > availableCount) {
    throw createDistributionError(
      `Configured total_questions (${requestedCount}) exceeds available approved questions (${availableCount}).`,
      400
    );
  }

  return availableCount;
}

/**
 * Assigns a persistent, independently randomized subset of questions and option orders
 * for an exam attempt inside a transaction with row locking.
 */
async function assignAttemptQuestions(attemptId, existingClient = null) {
  return withTransaction(async (client) => {
    const existingRes = await client.query(
      `SELECT id, attempt_id, question_id, question_order, option_order
       FROM exam_attempt_questions
       WHERE attempt_id = $1
       ORDER BY question_order ASC`,
      [attemptId]
    );
    if (existingRes.rows.length > 0) {
      return existingRes.rows;
    }

    const attemptRes = await client.query(
      'SELECT id, student_id, quiz_id, status FROM exam_attempts WHERE id = $1 FOR UPDATE',
      [attemptId]
    );
    const attempt = attemptRes.rows[0];
    if (!attempt) {
      throw createDistributionError(`Exam attempt ${attemptId} not found.`, 404);
    }

    const quizRes = await client.query(
      'SELECT id, total_questions FROM quizzes WHERE id = $1',
      [attempt.quiz_id]
    );
    const quiz = quizRes.rows[0];
    if (!quiz) {
      throw createDistributionError(`Quiz ${attempt.quiz_id} not found.`, 404);
    }

    await validateQuestionCount(quiz.id, quiz.total_questions, client);

    const bankRes = await client.query(
      `SELECT q.id
       FROM questions q
       WHERE ${ELIGIBLE_QUESTION_CLAUSE}
         AND (
           EXISTS (SELECT 1 FROM quiz_questions qq WHERE qq.quiz_id = $1 AND qq.question_id = q.id)
           OR q.quiz_id = $1
         )
       ORDER BY q.id ASC`,
      [quiz.id]
    );
    const bankIds = bankRes.rows.map((row) => row.id);
    const selectedIds = shuffleCrypto(bankIds).slice(0, quiz.total_questions);

    if (selectedIds.length > 0) {
      const orders = [];
      const optionOrders = [];
      for (let index = 0; index < selectedIds.length; index += 1) {
        orders.push(index + 1);
        optionOrders.push(JSON.stringify(shuffleCrypto(OPTION_KEYS)));
      }
      await client.query(
        `INSERT INTO exam_attempt_questions (attempt_id, question_id, question_order, option_order)
         SELECT $1, u.question_id, u.question_order, u.option_order
         FROM UNNEST($2::int[], $3::int[], $4::text[]) AS u(question_id, question_order, option_order)
         ON CONFLICT (attempt_id, question_id) DO NOTHING`,
        [attemptId, selectedIds, orders, optionOrders]
      );
    }

    const finalRes = await client.query(
      `SELECT id, attempt_id, question_id, question_order, option_order
       FROM exam_attempt_questions
       WHERE attempt_id = $1
       ORDER BY question_order ASC`,
      [attemptId]
    );
    return finalRes.rows;
  }, existingClient);
}

/**
 * Returns assigned questions for a student attempt in their saved display and option order,
 * strictly excluding correct_answer.
 */
async function getStudentAttemptQuestions(
  attemptId,
  existingClient = null,
  { questionOrder = null } = {}
) {
  const params = [attemptId];
  let orderFilterSql = '';
  if (Number.isInteger(questionOrder) && questionOrder >= 1) {
    params.push(questionOrder);
    orderFilterSql = ` AND eaq.question_order = $${params.length}`;
  }

  const rows = await queryAll(
    `SELECT
       eaq.question_id,
       eaq.question_order,
       eaq.option_order,
       eaq.started_at,
       eaq.expires_at,
       eaq.completed_at,
       q.question_text,
       q.option_a,
       q.option_b,
       q.option_c,
       q.option_d,
       COALESCE(qz.marks_per_question, q.marks) AS marks,
       sa.selected_answer,
       sa.answered_at
     FROM exam_attempt_questions eaq
     INNER JOIN exam_attempts ea ON ea.id = eaq.attempt_id
     INNER JOIN quizzes qz ON qz.id = ea.quiz_id
     INNER JOIN questions q ON eaq.question_id = q.id
     LEFT JOIN student_answers sa
       ON sa.attempt_id = eaq.attempt_id AND sa.question_id = eaq.question_id
     WHERE eaq.attempt_id = $1${orderFilterSql}
     ORDER BY eaq.question_order ASC`,
    params,
    existingClient
  );

  return rows.map((row) => {
    const optionMap = {
      A: row.option_a,
      B: row.option_b,
      C: row.option_c,
      D: row.option_d,
    };
    const order = JSON.parse(row.option_order);

    return {
      question_id: row.question_id,
      question_number: row.question_order,
      question_order: row.question_order,
      question_text: row.question_text,
      marks: Number(row.marks || 0),
      option_order: order,
      options: order.map((key, idx) => ({
        option_id: key,
        option_key: key,
        display_label: OPTION_KEYS[idx] || key,
        text: optionMap[key],
      })),
      selected_answer: row.selected_answer || null,
      is_answered: Boolean(row.selected_answer),
      answered_at:
        row.answered_at instanceof Date ? row.answered_at.toISOString() : row.answered_at || null,
      started_at:
        row.started_at instanceof Date ? row.started_at.toISOString() : row.started_at || null,
      expires_at:
        row.expires_at instanceof Date ? row.expires_at.toISOString() : row.expires_at || null,
      completed_at:
        row.completed_at instanceof Date ? row.completed_at.toISOString() : row.completed_at || null,
    };
  });
}

async function getPerQuestionProgressSummary(attemptId, currentOrder, existingClient = null) {
  const rows = await queryAll(
    `SELECT
       eaq.question_order,
       (sa.selected_answer IS NOT NULL) AS is_answered,
       (eaq.completed_at IS NOT NULL) AS is_completed
     FROM exam_attempt_questions eaq
     LEFT JOIN student_answers sa
       ON sa.attempt_id = eaq.attempt_id AND sa.question_id = eaq.question_id
     WHERE eaq.attempt_id = $1
     ORDER BY eaq.question_order ASC`,
    [attemptId],
    existingClient
  );

  return rows.map((row) => {
    const order = Number(row.question_order);
    let state = 'upcoming';
    if (order === Number(currentOrder)) {
      state = 'current';
    } else if (order < Number(currentOrder) || row.is_completed) {
      state = 'completed';
    }
    return {
      question_order: order,
      is_answered: Boolean(row.is_answered),
      state,
    };
  });
}

async function getPerQuestionBundle(attemptId, currentOrder, existingClient = null) {
  const rows = await queryAll(
    `SELECT
       eaq.question_order,
       (sa.selected_answer IS NOT NULL) AS is_answered,
       (eaq.completed_at IS NOT NULL) AS is_completed,
       CASE WHEN eaq.question_order = $2 THEN eaq.question_id ELSE NULL END AS question_id,
       CASE WHEN eaq.question_order = $2 THEN eaq.option_order ELSE NULL END AS option_order,
       CASE WHEN eaq.question_order = $2 THEN eaq.started_at ELSE NULL END AS started_at,
       CASE WHEN eaq.question_order = $2 THEN eaq.expires_at ELSE NULL END AS expires_at,
       CASE WHEN eaq.question_order = $2 THEN eaq.completed_at ELSE NULL END AS completed_at,
       q.question_text,
       q.option_a,
       q.option_b,
       q.option_c,
       q.option_d,
       CASE WHEN eaq.question_order = $2 THEN COALESCE(qz.marks_per_question, q.marks) ELSE NULL END AS marks,
       CASE WHEN eaq.question_order = $2 THEN sa.selected_answer ELSE NULL END AS selected_answer,
       CASE WHEN eaq.question_order = $2 THEN sa.answered_at ELSE NULL END AS answered_at
     FROM exam_attempt_questions eaq
     INNER JOIN exam_attempts ea ON ea.id = eaq.attempt_id
     INNER JOIN quizzes qz ON qz.id = ea.quiz_id
     LEFT JOIN questions q ON q.id = eaq.question_id AND eaq.question_order = $2
     LEFT JOIN student_answers sa
       ON sa.attempt_id = eaq.attempt_id AND sa.question_id = eaq.question_id
     WHERE eaq.attempt_id = $1
     ORDER BY eaq.question_order ASC`,
    [attemptId, currentOrder],
    existingClient
  );

  const questions = [];
  const questionProgress = [];

  for (const row of rows) {
    const order = Number(row.question_order);
    let state = 'upcoming';
    if (order === Number(currentOrder)) {
      state = 'current';
    } else if (order < Number(currentOrder) || row.is_completed) {
      state = 'completed';
    }
    questionProgress.push({
      question_order: order,
      is_answered: Boolean(row.is_answered),
      state,
    });

    if (order === Number(currentOrder) && row.question_id) {
      const optionMap = {
        A: row.option_a,
        B: row.option_b,
        C: row.option_c,
        D: row.option_d,
      };
      const optOrder = JSON.parse(row.option_order);
      questions.push({
        question_id: row.question_id,
        question_number: order,
        question_order: order,
        question_text: row.question_text,
        marks: Number(row.marks || 0),
        option_order: optOrder,
        options: optOrder.map((key, idx) => ({
          option_id: key,
          option_key: key,
          display_label: OPTION_KEYS[idx] || key,
          text: optionMap[key],
        })),
        selected_answer: row.selected_answer || null,
        is_answered: Boolean(row.selected_answer),
        answered_at:
          row.answered_at instanceof Date ? row.answered_at.toISOString() : row.answered_at || null,
        started_at:
          row.started_at instanceof Date ? row.started_at.toISOString() : row.started_at || null,
        expires_at:
          row.expires_at instanceof Date ? row.expires_at.toISOString() : row.expires_at || null,
        completed_at:
          row.completed_at instanceof Date ? row.completed_at.toISOString() : row.completed_at || null,
      });
    }
  }

  return { questions, questionProgress };
}

module.exports = {
  OPTION_KEYS,
  shuffleCrypto,
  validateQuestionCount,
  assignAttemptQuestions,
  getStudentAttemptQuestions,
  getPerQuestionProgressSummary,
  getPerQuestionBundle,
};
