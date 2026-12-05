const express = require('express');
const { requireAdminAuth } = require('../middleware/authMiddleware');
const {
  listQuestionSets,
  getQuestionSetDetails,
  createQuestionSet,
  updateQuestionSetMetadata,
  replaceQuestionSetQuestionsTx,
  deleteQuestionSetSafelyTx,
  updateQuestionInSetTx,
  deleteQuestionFromSetTx,
} = require('../services/questionSetService');

const router = express.Router();

router.use(requireAdminAuth);

// List all active (or archived if requested) question sets with question counts and quiz usage
router.get('/', async (req, res, next) => {
  try {
    const includeArchived = req.query.includeArchived === 'true';
    const sets = await listQuestionSets({ includeArchived });
    return res.status(200).json({
      status: 'ok',
      sets,
    });
  } catch (err) {
    return next(err);
  }
});

// Create a new named question set (empty or populated with questions)
router.post('/', async (req, res, next) => {
  try {
    const { title, description, questions, skip_duplicates } = req.body || {};
    const result = await createQuestionSet({
      title,
      description,
      questions,
      skipDuplicates: Boolean(skip_duplicates),
    });

    return res.status(201).json({
      status: 'ok',
      message: `Question set "${result.set.title}" created (${result.insertedCount} question(s)).`,
      ...result,
    });
  } catch (err) {
    return next(err);
  }
});

// Edit an individual question inside a question set
router.put('/questions/:questionId', async (req, res, next) => {
  try {
    const result = await updateQuestionInSetTx(req.params.questionId, req.body || {});
    return res.status(200).json({
      status: 'ok',
      message:
        result.mode === 'versioned'
          ? 'Question updated safely for future quizzes (historical attempt record preserved).'
          : 'Question updated successfully.',
      ...result,
    });
  } catch (err) {
    return next(err);
  }
});

// Delete / safely archive an individual question from a set
router.delete('/questions/:questionId', async (req, res, next) => {
  try {
    const result = await deleteQuestionFromSetTx(req.params.questionId);
    return res.status(200).json({
      status: 'ok',
      message:
        result.mode === 'archived'
          ? 'Question removed from active set (historical student answers & results preserved).'
          : 'Question deleted from set.',
      ...result,
    });
  } catch (err) {
    return next(err);
  }
});

// View a question set and all its active questions + quiz usage warnings
router.get('/:id', async (req, res, next) => {
  try {
    const details = await getQuestionSetDetails(req.params.id);
    return res.status(200).json({
      status: 'ok',
      ...details,
    });
  } catch (err) {
    return next(err);
  }
});

// Update set title and description
router.put('/:id', async (req, res, next) => {
  try {
    const { title, description } = req.body || {};
    const details = await updateQuestionSetMetadata(req.params.id, { title, description });
    return res.status(200).json({
      status: 'ok',
      message: `Question set "${details.set.title}" updated.`,
      ...details,
    });
  } catch (err) {
    return next(err);
  }
});

// Replace a question set's questions with a newly uploaded & reviewed batch
router.post('/:id/replace', async (req, res, next) => {
  try {
    const { title, description, questions, skip_duplicates } = req.body || {};
    const result = await replaceQuestionSetQuestionsTx(req.params.id, {
      title,
      description,
      questions,
      skipDuplicates: Boolean(skip_duplicates),
    });

    return res.status(200).json({
      status: 'ok',
      message: `Question set "${result.set.title}" replaced with ${result.insertedCount} question(s).`,
      ...result,
    });
  } catch (err) {
    return next(err);
  }
});

// Delete or safely archive an entire question set
router.delete('/:id', async (req, res, next) => {
  try {
    const result = await deleteQuestionSetSafelyTx(req.params.id);
    return res.status(200).json({
      status: 'ok',
      message:
        result.mode === 'archived'
          ? `Question set "${result.title}" deleted from active bank (historical quiz answers & results preserved).`
          : `Question set "${result.title}" deleted.`,
      ...result,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
