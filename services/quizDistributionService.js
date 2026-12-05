const crypto = require('crypto');
const { db } = require('../config/database');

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

const countQuizQuestionsStmt = db.prepare(
  `SELECT COUNT(*) AS available_count
   FROM questions q
   WHERE ${ELIGIBLE_QUESTION_CLAUSE}
     AND (
       EXISTS (SELECT 1 FROM quiz_questions qq WHERE qq.quiz_id = ? AND qq.question_id = q.id)
       OR q.quiz_id = ?
     )`
);

const getAttemptStmt = db.prepare(
  'SELECT id, student_id, quiz_id, status FROM exam_attempts WHERE id = ?'
);
const getQuizConfigStmt = db.prepare(
  'SELECT id, total_questions FROM quizzes WHERE id = ?'
);

const getQuizQuestionIdsStmt = db.prepare(
  `SELECT q.id
   FROM questions q
   WHERE ${ELIGIBLE_QUESTION_CLAUSE}
     AND (
       EXISTS (SELECT 1 FROM quiz_questions qq WHERE qq.quiz_id = ? AND qq.question_id = q.id)
       OR q.quiz_id = ?
     )
   ORDER BY q.id ASC`
);

const getExistingAssignedStmt = db.prepare(
  `SELECT id, attempt_id, question_id, question_order, option_order
   FROM exam_attempt_questions
   WHERE attempt_id = ?
   ORDER BY question_order ASC`
);
const insertAssignedQuestionStmt = db.prepare(
  `INSERT INTO exam_attempt_questions (attempt_id, question_id, question_order, option_order)
   VALUES (?, ?, ?, ?)`
);

// Strictly omits q.correct_answer so correct answers are never exposed to student-facing callers
const getSafeAttemptQuestionsStmt = db.prepare(
  `SELECT
     eaq.question_id,
     eaq.question_order,
     eaq.option_order,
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
   WHERE eaq.attempt_id = ?
   ORDER BY eaq.question_order ASC`
);

/**
 * Validates that the configured total_questions is between 1 and available eligible bank questions.
 */
function validateQuestionCount(quizId, requestedCount) {
  const { available_count: availableCount } = countQuizQuestionsStmt.get(
    quizId,
    quizId
  );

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
 * for an exam attempt. Re-calling for an existing attempt returns the saved assignment.
 */
const assignAttemptQuestions = db.transaction((attemptId) => {
  const existing = getExistingAssignedStmt.all(attemptId);
  if (existing.length > 0) {
    return existing;
  }

  const attempt = getAttemptStmt.get(attemptId);
  if (!attempt) {
    throw createDistributionError(`Exam attempt ${attemptId} not found.`, 404);
  }

  const quiz = getQuizConfigStmt.get(attempt.quiz_id);
  if (!quiz) {
    throw createDistributionError(`Quiz ${attempt.quiz_id} not found.`, 404);
  }

  validateQuestionCount(quiz.id, quiz.total_questions);

  const bankIds = getQuizQuestionIdsStmt
    .all(quiz.id, quiz.id)
    .map((row) => row.id);
  const selectedIds = shuffleCrypto(bankIds).slice(0, quiz.total_questions);

  selectedIds.forEach((questionId, index) => {
    const randomizedOptionOrder = JSON.stringify(shuffleCrypto(OPTION_KEYS));
    insertAssignedQuestionStmt.run(
      attemptId,
      questionId,
      index + 1,
      randomizedOptionOrder
    );
  });

  return getExistingAssignedStmt.all(attemptId);
});

/**
 * Returns assigned questions for a student attempt in their saved display and option order,
 * strictly excluding correct_answer.
 */
function getStudentAttemptQuestions(attemptId) {
  const rows = getSafeAttemptQuestionsStmt.all(attemptId);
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
      marks: row.marks,
      option_order: order,
      options: order.map((key, idx) => ({
        option_id: key,
        option_key: key,
        display_label: OPTION_KEYS[idx] || key,
        text: optionMap[key],
      })),
      selected_answer: row.selected_answer || null,
      is_answered: Boolean(row.selected_answer),
      answered_at: row.answered_at || null,
    };
  });
}

module.exports = {
  OPTION_KEYS,
  shuffleCrypto,
  validateQuestionCount,
  assignAttemptQuestions,
  getStudentAttemptQuestions,
};
