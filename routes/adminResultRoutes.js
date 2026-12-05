const express = require('express');
const { requireAdminAuth } = require('../middleware/authMiddleware');
const {
  getAdminResultsOverview,
  listAdminResults,
  getAdminResultDetails,
  exportAdminResultsCsv,
} = require('../services/resultEvaluationService');

const router = express.Router();

router.use(requireAdminAuth);

router.get('/overview', (req, res, next) => {
  try {
    const overview = getAdminResultsOverview();
    return res.status(200).json({
      status: 'ok',
      overview,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/export', (req, res, next) => {
  try {
    const query = req.query || {};
    const { filename, csv } = exportAdminResultsCsv({
      quizId: query.quizId || null,
      status: query.status || '',
      search: query.search || '',
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(csv);
  } catch (err) {
    return next(err);
  }
});

router.get('/', (req, res, next) => {
  try {
    const query = req.query || {};
    const overview = getAdminResultsOverview();
    const results = listAdminResults({
      quizId: query.quizId || null,
      search: query.search || '',
      status: query.status || '',
    });
    return res.status(200).json({
      status: 'ok',
      overview,
      results,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:attemptId', (req, res, next) => {
  try {
    const data = getAdminResultDetails(req.params.attemptId);
    return res.status(200).json({
      status: 'ok',
      ...data,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
