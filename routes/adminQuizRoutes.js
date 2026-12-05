const express = require('express');
const { requireAdminAuth } = require('../middleware/authMiddleware');
const {
  createQuizFromBank,
  listAdminQuizzes,
  getAdminQuizDetails,
  updateDraftQuiz,
  updateQuizStatus,
  deleteDraftQuiz,
} = require('../services/adminQuizService');
const {
  listAdminResults,
  setQuizResultsReleasedTx,
} = require('../services/resultEvaluationService');

const router = express.Router();

router.use(requireAdminAuth);

router.get('/', (req, res, next) => {
  try {
    const quizzes = listAdminQuizzes();
    return res.status(200).json({
      status: 'ok',
      quizzes,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', (req, res, next) => {
  try {
    const details = getAdminQuizDetails(req.params.id);
    return res.status(200).json({
      status: 'ok',
      ...details,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/', (req, res, next) => {
  try {
    const quiz = createQuizFromBank(req.body || {});
    return res.status(201).json({
      status: 'ok',
      message: 'Quiz created successfully.',
      quiz,
    });
  } catch (err) {
    return next(err);
  }
});

router.put('/:id', (req, res, next) => {
  try {
    const quiz = updateDraftQuiz(req.params.id, req.body || {});
    return res.status(200).json({
      status: 'ok',
      message: 'Draft quiz updated successfully.',
      quiz,
    });
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id/status', (req, res, next) => {
  try {
    const status = req.body ? req.body.status : '';
    const quiz = updateQuizStatus(req.params.id, status);
    return res.status(200).json({
      status: 'ok',
      message: `Quiz status updated to ${quiz.status}.`,
      quiz,
    });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', (req, res, next) => {
  try {
    const result = deleteDraftQuiz(req.params.id);
    return res.status(200).json({
      status: 'ok',
      message: `Draft quiz "${result.title}" deleted.`,
      ...result,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/results', (req, res, next) => {
  try {
    const results = listAdminResults(req.params.id);
    return res.status(200).json({
      status: 'ok',
      results,
    });
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id/release-results', (req, res, next) => {
  try {
    const released = Boolean(
      req.body && (req.body.released === true || req.body.released === 1 || req.body.released === 'true')
    );
    const updated = setQuizResultsReleasedTx(req.params.id, released);
    return res.status(200).json({
      status: 'ok',
      message: updated.results_released
        ? `Results released for "${updated.quiz_title}".`
        : `Results hidden for "${updated.quiz_title}".`,
      ...updated,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
