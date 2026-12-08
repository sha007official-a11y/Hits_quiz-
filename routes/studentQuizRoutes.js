const express = require('express');
const {
  requireStudentAuth,
  requireStudentPasswordUpdated,
} = require('../middleware/authMiddleware');
const {
  listPublishedQuizzesForStudent,
  getQuizDetailsForStudent,
  startOrResumeQuizAttempt,
  getAttemptStateForStudent,
  getAssignedQuestionsForAttempt,
  saveStudentAnswer,
  advanceAttemptQuestion,
  submitStudentAttempt,
} = require('../services/studentExamService');
const {
  listResultsForStudent,
  getStudentResultDetails,
} = require('../services/resultEvaluationService');
const { recordAttemptViolation } = require('../services/violationService');

const router = express.Router();

router.use(requireStudentAuth);
router.use(requireStudentPasswordUpdated);

router.get('/quizzes', async (req, res, next) => {
  try {
    const quizzes = await listPublishedQuizzesForStudent(req.student.id);
    return res.status(200).json({
      status: 'ok',
      quizzes,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/quizzes/:quizId', async (req, res, next) => {
  try {
    const data = await getQuizDetailsForStudent(req.student.id, req.params.quizId);
    return res.status(200).json({
      status: 'ok',
      ...data,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/quizzes/:quizId/start', async (req, res, next) => {
  try {
    const result = await startOrResumeQuizAttempt(req.student.id, req.params.quizId);
    return res.status(result.statusCode).json({
      status: 'ok',
      autoSubmitted: result.autoSubmitted,
      attempt: result.attempt,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/attempts/:attemptId', async (req, res, next) => {
  try {
    const attempt = await getAttemptStateForStudent(
      req.student.id,
      req.params.attemptId
    );
    return res.status(200).json({
      status: 'ok',
      attempt,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/attempts/:attemptId/questions', async (req, res, next) => {
  try {
    const data = await getAssignedQuestionsForAttempt(
      req.student.id,
      req.params.attemptId
    );
    return res.status(200).json({
      status: 'ok',
      ...data,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/attempts/:attemptId/answer', async (req, res, next) => {
  try {
    const questionId = req.body ? req.body.question_id : null;
    const selectedAnswer = req.body
      ? req.body.selected_answer ?? req.body.selected_option_id
      : null;
    const saved = await saveStudentAnswer(
      req.student.id,
      req.params.attemptId,
      questionId,
      selectedAnswer
    );
    return res.status(200).json({
      status: 'ok',
      saved,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/attempts/:attemptId/advance', async (req, res, next) => {
  try {
    const body = req.body || {};
    const outcome = await advanceAttemptQuestion(req.student.id, req.params.attemptId, {
      fromQuestionOrder: body.from_question_order,
      questionId: body.question_id,
      selectedAnswer: body.selected_answer ?? body.selected_option_id,
    });
    return res.status(200).json({
      status: 'ok',
      ...outcome,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/attempts/:attemptId/submit', async (req, res, next) => {
  try {
    const answers = req.body && Array.isArray(req.body.answers) ? req.body.answers : [];
    const result = await submitStudentAttempt(
      req.student.id,
      req.params.attemptId,
      answers
    );
    return res.status(200).json({
      status: 'ok',
      message:
        result.attempt.status === 'auto_submitted'
          ? 'Exam time expired; your attempt was automatically submitted.'
          : 'Quiz submitted successfully.',
      ...result,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/attempts/:attemptId/violation', async (req, res, next) => {
  try {
    const outcome = await recordAttemptViolation(
      req.student.id,
      req.params.attemptId,
      req.body || {}
    );
    return res.status(200).json({
      status: 'ok',
      ...outcome,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/results', async (req, res, next) => {
  try {
    const results = await listResultsForStudent(req.student.id);
    return res.status(200).json({
      status: 'ok',
      results,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/results/:attemptId', async (req, res, next) => {
  try {
    const data = await getStudentResultDetails(req.student.id, req.params.attemptId);
    return res.status(200).json({
      status: 'ok',
      ...data,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/attempts/:attemptId/result', async (req, res, next) => {
  try {
    const data = await getStudentResultDetails(req.student.id, req.params.attemptId);
    return res.status(200).json({
      status: 'ok',
      ...data,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
