const express = require('express');
const { requireAdminAuth } = require('../middleware/authMiddleware');
const {
  uploadStudentRosterMiddleware,
} = require('../middleware/uploadMiddleware');
const {
  importStudentsFromFile,
  listStudents,
  getStudentCount,
} = require('../services/studentImportService');
const {
  listStudentImportFiles,
  removeStudentsByIdsTx,
  deleteStudentImportFileTx,
} = require('../services/studentManagementService');

const router = express.Router();

// Protect all student management routes for authenticated admins only
router.use(requireAdminAuth);

router.post('/import', uploadStudentRosterMiddleware, async (req, res, next) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({
        status: 'error',
        message: 'Please select a CSV or Excel file to upload.',
      });
    }

    const result = await importStudentsFromFile(
      req.file.buffer,
      req.file.originalname,
      req.file.mimetype
    );

    return res.status(200).json({
      status: 'ok',
      message: `Processed ${result.summary.totalRows} row(s): ${result.summary.importedCount} imported, ${result.summary.duplicateCount} duplicate(s).`,
      ...result,
    });
  } catch (err) {
    if (err.status === 400 && err.summary) {
      return res.status(400).json({
        status: 'error',
        message: err.message,
        summary: err.summary,
        invalid: err.invalid || [],
      });
    }
    return next(err);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const result = await listStudents({
      search: req.query.search,
      page: req.query.page,
      limit: req.query.limit,
    });

    return res.status(200).json({
      status: 'ok',
      ...result,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/count', async (req, res, next) => {
  try {
    const totalStudents = await getStudentCount();
    return res.status(200).json({
      status: 'ok',
      totalStudents,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/imports', async (req, res, next) => {
  try {
    const files = await listStudentImportFiles();
    return res.status(200).json({
      status: 'ok',
      files,
    });
  } catch (err) {
    return next(err);
  }
});

router.delete('/imports/:id', async (req, res, next) => {
  try {
    const body = req.body || {};
    const removeExclusiveStudents = Boolean(
      body.removeStudents === true ||
        body.removeStudents === 'true' ||
        req.query.removeStudents === 'true'
    );
    const cancelActiveExams = Boolean(
      body.cancelActiveExams === true ||
        body.cancelActiveExams === 'true' ||
        req.query.cancelActiveExams === 'true'
    );

    const result = await deleteStudentImportFileTx(req.params.id, {
      removeExclusiveStudents,
      cancelActiveExams,
    });

    const msg = result.studentsRemoved && result.studentRemovalSummary
      ? `Deleted file "${result.originalFilename}" and removed ${result.studentRemovalSummary.removedCount} exclusive student(s).`
      : `Deleted imported file "${result.originalFilename}". All student accounts remain intact.`;

    return res.status(200).json({
      status: 'ok',
      message: msg,
      ...result,
    });
  } catch (err) {
    if (err.status === 409 && err.code) {
      return res.status(409).json({
        status: 'error',
        code: err.code,
        message: err.message,
        activeExams: err.activeExams || [],
      });
    }
    return next(err);
  }
});

router.delete('/bulk', async (req, res, next) => {
  try {
    const body = req.body || {};
    const result = await removeStudentsByIdsTx(body.studentIds, {
      cancelActiveExams: Boolean(body.cancelActiveExams === true || body.cancelActiveExams === 'true'),
    });

    return res.status(200).json({
      status: 'ok',
      message: `Removed ${result.removedCount} student(s) (${result.softDeletedCount} deactivated with history preserved, ${result.hardDeletedCount} deleted).`,
      ...result,
    });
  } catch (err) {
    if (err.status === 409 && err.code) {
      return res.status(409).json({
        status: 'error',
        code: err.code,
        message: err.message,
        activeExams: err.activeExams || [],
      });
    }
    return next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const body = req.body || {};
    const cancelActiveExams = Boolean(
      body.cancelActiveExams === true ||
        body.cancelActiveExams === 'true' ||
        req.query.cancelActiveExams === 'true'
    );

    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id < 1) {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid student ID.',
      });
    }

    const result = await removeStudentsByIdsTx([id], { cancelActiveExams });
    const removed = result.removedStudents[0];

    return res.status(200).json({
      status: 'ok',
      message:
        removed.deletion_mode === 'deactivated'
          ? `Removed ${removed.name} (${removed.roll_number}) from active roster (historical exam records preserved).`
          : `Deleted ${removed.name} (${removed.roll_number}).`,
      ...result,
    });
  } catch (err) {
    if (err.status === 409 && err.code) {
      return res.status(409).json({
        status: 'error',
        code: err.code,
        message: err.message,
        activeExams: err.activeExams || [],
      });
    }
    return next(err);
  }
});

module.exports = router;
