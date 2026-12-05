const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');

const configuredTmpDir = process.env.UPLOAD_TMP_DIR;
const tmpUploadDir = configuredTmpDir
  ? path.resolve(configuredTmpDir)
  : path.join(__dirname, '..', 'uploads', 'tmp');
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB for student rosters
const MAX_QUESTION_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB for PDF/DOCX question papers

const ALLOWED_ROSTER_EXTENSIONS = new Set(['.csv', '.xlsx', '.xls']);
const ALLOWED_QUESTION_EXTENSIONS = new Set([
  '.csv',
  '.xlsx',
  '.xls',
  '.pdf',
  '.docx',
  '.txt',
]);

if (!fs.existsSync(tmpUploadDir)) {
  fs.mkdirSync(tmpUploadDir, { recursive: true });
}

function createDiskUploadMiddleware(allowedExtensions, maxBytes, errorMessage) {
  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      if (!fs.existsSync(tmpUploadDir)) {
        fs.mkdirSync(tmpUploadDir, { recursive: true });
      }
      cb(null, tmpUploadDir);
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      const safeExt = allowedExtensions.has(ext) ? ext : '';
      cb(null, `${crypto.randomUUID()}${safeExt}`);
    },
  });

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

const uploadStudentRosterMiddleware = createDiskUploadMiddleware(
  ALLOWED_ROSTER_EXTENSIONS,
  MAX_UPLOAD_BYTES,
  'Unsupported file type. Please upload a .csv, .xlsx, or .xls file.'
);

const uploadQuestionFileMiddleware = createDiskUploadMiddleware(
  ALLOWED_QUESTION_EXTENSIONS,
  MAX_QUESTION_UPLOAD_BYTES,
  'Unsupported file type. Please upload a .csv, .xlsx, .xls, .pdf, .docx, or .txt file.'
);

function removeTempFile(filePath) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch (err) {
    console.error('Failed to clean up temporary upload:', err.message);
  }
}

module.exports = {
  MAX_UPLOAD_BYTES,
  MAX_QUESTION_UPLOAD_BYTES,
  ALLOWED_EXTENSIONS: ALLOWED_ROSTER_EXTENSIONS,
  ALLOWED_QUESTION_EXTENSIONS,
  tmpUploadDir,
  uploadStudentRosterMiddleware,
  uploadQuestionFileMiddleware,
  removeTempFile,
};
