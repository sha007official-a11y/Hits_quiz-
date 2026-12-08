const express = require('express');
const { requireAdminAuth } = require('../middleware/authMiddleware');
const {
  createQuizFromBank,
  listAdminQuizzes,
  getAdminQuizDetails,
  updateDraftQuiz,
  updateQuizStatus,
  deleteDraftQuiz,
  deleteQuizPermanently,
} = require('../services/adminQuizService');
const {
  listAdminResults,
  setQuizResultsReleasedTx,
} = require('../services/resultEvaluationService');

const router = express.Router();

router.use(requireAdminAuth);

router.get('/', async (req, res, next) => {
  try {
    const quizzes = await listAdminQuizzes();
    return res.status(200).json({
      status: 'ok',
      quizzes,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const details = await getAdminQuizDetails(req.params.id);
    return res.status(200).json({
      status: 'ok',
      ...details,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const quiz = await createQuizFromBank(req.body || {});
    return res.status(201).json({
      status: 'ok',
      message: 'Quiz created successfully.',
      quiz,
    });
  } catch (err) {
    return next(err);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    const quiz = await updateDraftQuiz(req.params.id, req.body || {});
    return res.status(200).json({
      status: 'ok',
      message: 'Draft quiz updated successfully.',
      quiz,
    });
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id/status', async (req, res, next) => {
  try {
    const status = req.body ? req.body.status : '';
    const quiz = await updateQuizStatus(req.params.id, status);
    return res.status(200).json({
      status: 'ok',
      message: `Quiz status updated to ${quiz.status}.`,
      quiz,
    });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const confirmTitle = req.body ? req.body.confirm_title : undefined;
    const result = await deleteQuizPermanently(req.params.id, { confirmTitle });
    return res.status(200).json({
      status: 'ok',
      message: `Quiz "${result.title}" permanently deleted (${result.deleted_attempts} attempt(s) and ${result.deleted_results} result(s) removed; Question Bank and student records preserved).`,
      ...result,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/results', async (req, res, next) => {
  try {
    const results = await listAdminResults(req.params.id);
    return res.status(200).json({
      status: 'ok',
      results,
    });
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id/release-results', async (req, res, next) => {
  try {
    const released = Boolean(
      req.body && (req.body.released === true || req.body.released === 1 || req.body.released === 'true')
    );
    const updated = await setQuizResultsReleasedTx(req.params.id, released);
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
