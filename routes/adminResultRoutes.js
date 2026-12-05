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

router.get('/overview', async (req, res, next) => {
  try {
    const overview = await getAdminResultsOverview();
    return res.status(200).json({
      status: 'ok',
      overview,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/export', async (req, res, next) => {
  try {
    const query = req.query || {};
    const { filename, csv } = await exportAdminResultsCsv({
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

router.get('/', async (req, res, next) => {
  try {
    const query = req.query || {};
    const overview = await getAdminResultsOverview();
    const results = await listAdminResults({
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

router.get('/:attemptId', async (req, res, next) => {
  try {
    const data = await getAdminResultDetails(req.params.attemptId);
    return res.status(200).json({
      status: 'ok',
      ...data,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
