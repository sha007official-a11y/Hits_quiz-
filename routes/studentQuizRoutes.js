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

router.get('/quizzes', (req, res, next) => {
  try {
    const quizzes = listPublishedQuizzesForStudent(req.student.id);
    return res.status(200).json({
      status: 'ok',
      quizzes,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/quizzes/:quizId', (req, res, next) => {
  try {
    const data = getQuizDetailsForStudent(req.student.id, req.params.quizId);
    return res.status(200).json({
      status: 'ok',
      ...data,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/quizzes/:quizId/start', (req, res, next) => {
  try {
    const result = startOrResumeQuizAttempt(req.student.id, req.params.quizId);
    return res.status(result.statusCode).json({
      status: 'ok',
      autoSubmitted: result.autoSubmitted,
      attempt: result.attempt,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/attempts/:attemptId', (req, res, next) => {
  try {
    const attempt = getAttemptStateForStudent(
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

router.get('/attempts/:attemptId/questions', (req, res, next) => {
  try {
    const data = getAssignedQuestionsForAttempt(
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

router.post('/attempts/:attemptId/answer', (req, res, next) => {
  try {
    const questionId = req.body ? req.body.question_id : null;
    const selectedAnswer = req.body
      ? req.body.selected_answer ?? req.body.selected_option_id
      : null;
    const saved = saveStudentAnswer(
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

router.post('/attempts/:attemptId/submit', (req, res, next) => {
  try {
    const answers = req.body && Array.isArray(req.body.answers) ? req.body.answers : [];
    const result = submitStudentAttempt(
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

router.post('/attempts/:attemptId/violation', (req, res, next) => {
  try {
    const outcome = recordAttemptViolation(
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

router.get('/results', (req, res, next) => {
  try {
    const results = listResultsForStudent(req.student.id);
    return res.status(200).json({
      status: 'ok',
      results,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/results/:attemptId', (req, res, next) => {
  try {
    const data = getStudentResultDetails(req.student.id, req.params.attemptId);
    return res.status(200).json({
      status: 'ok',
      ...data,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/attempts/:attemptId/result', (req, res, next) => {
  try {
    const data = getStudentResultDetails(req.student.id, req.params.attemptId);
    return res.status(200).json({
      status: 'ok',
      ...data,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
