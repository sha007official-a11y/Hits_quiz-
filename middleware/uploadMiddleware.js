const path = require('path');
const multer = require('multer');

// Respect Vercel's 4.5 MB serverless function request body ceiling
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const MAX_QUESTION_UPLOAD_BYTES = 4 * 1024 * 1024;

const ALLOWED_ROSTER_EXTENSIONS = new Set(['.csv', '.xlsx', '.xls']);
const ALLOWED_QUESTION_EXTENSIONS = new Set([
  '.csv',
  '.xlsx',
  '.xls',
  '.pdf',
  '.docx',
  '.txt',
]);

function createMemoryUploadMiddleware(allowedExtensions, maxBytes, errorMessage) {
  const storage = multer.memoryStorage();

  function fileFilter(req, file, cb) {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!allowedExtensions.has(ext)) {
      const err = new Error(errorMessage);
      err.status = 400;
      return cb(err);
    }
    return cb(null, true);
  }

  const uploader = multer({
    storage,
    fileFilter,
    limits: {
      fileSize: maxBytes,
      files: 1,
    },
  }).single('file');

  return function handleSingleUpload(req, res, next) {
    uploader(req, res, (err) => {
      if (!err) {
        return next();
      }

      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          const mb = Math.round(maxBytes / (1024 * 1024));
          return res.status(400).json({
            status: 'error',
            message: `Uploaded file exceeds the ${mb} MB size limit.`,
          });
        }
        return res.status(400).json({
          status: 'error',
          message: `File upload error: ${err.message}`,
        });
      }

      return res.status(err.status || 400).json({
        status: 'error',
        message: err.message || 'Invalid file upload.',
      });
    });
  };
}

const uploadStudentRosterMiddleware = createMemoryUploadMiddleware(
  ALLOWED_ROSTER_EXTENSIONS,
  MAX_UPLOAD_BYTES,
  'Unsupported file type. Please upload a .csv, .xlsx, or .xls file.'
);

const uploadQuestionFileMiddleware = createMemoryUploadMiddleware(
  ALLOWED_QUESTION_EXTENSIONS,
  MAX_QUESTION_UPLOAD_BYTES,
  'Unsupported file type. Please upload a .csv, .xlsx, .xls, .pdf, .docx, or .txt file.'
);

function removeTempFile() {
  // No-op with memoryStorage (kept for call-site compatibility)
}

module.exports = {
  MAX_UPLOAD_BYTES,
  MAX_QUESTION_UPLOAD_BYTES,
  ALLOWED_EXTENSIONS: ALLOWED_ROSTER_EXTENSIONS,
  ALLOWED_QUESTION_EXTENSIONS,
  uploadStudentRosterMiddleware,
  uploadQuestionFileMiddleware,
  removeTempFile,
};
