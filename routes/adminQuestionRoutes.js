const express = require('express');
const { requireAdminAuth } = require('../middleware/authMiddleware');
const {
  uploadQuestionFileMiddleware,
  removeTempFile,
} = require('../middleware/uploadMiddleware');
const {
  extractQuestionsFromFile,
  saveApprovedQuestions,
  addSingleQuestion,
  listQuestionBank,
} = require('../services/questionImportService');

const router = express.Router();

router.use(requireAdminAuth);

router.post(
  '/extract',
  uploadQuestionFileMiddleware,
  async (req, res, next) => {
    const tempPath = req.file ? req.file.path : null;
    try {
      if (!req.file) {
        return res.status(400).json({
          status: 'error',
          message: 'Please select a question file to upload.',
        });
      }

      const questionSetId =
        req.body && req.body.question_set_id ? req.body.question_set_id : req.query.question_set_id;
      const result = await extractQuestionsFromFile(
        tempPath,
        req.file.originalname,
        { questionSetId }
      );

      return res.status(200).json({
        status: 'ok',
        message: `Extracted ${result.summary.totalExtracted} question(s) for review.`,
        ...result,
      });
    } catch (err) {
      return next(err);
    } finally {
      removeTempFile(tempPath);
    }
  }
);

router.post('/approve', (req, res, next) => {
  try {
    const body = req.body || {};
    const questions = body.questions || null;
    const result = saveApprovedQuestions(questions, {
      question_set_id: body.question_set_id,
      set_title: body.set_title,
      set_description: body.set_description,
      skip_duplicates: Boolean(body.skip_duplicates),
    });

    const setLabel = result.questionSet ? ` into "${result.questionSet.title}"` : '';
    return res.status(201).json({
      status: 'ok',
      message: `Imported ${result.importedCount} approved question(s)${setLabel}.`,
      ...result,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/', (req, res, next) => {
  try {
    const result = addSingleQuestion(req.body || {});
    return res.status(201).json({
      status: 'ok',
      message: result.questionSet
        ? `Question added to "${result.questionSet.title}".`
        : 'Question added to Question Bank.',
      ...result,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/', (req, res, next) => {
  try {
    const all = req.query.all === 'true';
    const result = listQuestionBank({
      search: req.query.search,
      page: req.query.page,
      limit: req.query.limit,
      all,
      questionSetId: req.query.question_set_id,
    });
    return res.status(200).json({
      status: 'ok',
      ...result,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
