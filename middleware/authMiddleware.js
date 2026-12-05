const { getAdminById } = require('../services/adminService');
const { getSafeStudentById } = require('../services/studentAuthService');

/**
 * Protects admin-only API endpoints using server-side session authentication.
 * Rejects unauthenticated users and student-only sessions.
 */
function requireAdminAuth(req, res, next) {
  if (!req.session || !req.session.admin || !req.session.admin.id) {
    return res.status(401).json({
      status: 'error',
      message: 'Authentication required. Please log in as admin.',
    });
  }

  const admin = getAdminById(req.session.admin.id);
  if (!admin) {
    return req.session.destroy(() => {
      res.status(401).json({
        status: 'error',
        message: 'Session is no longer valid. Please log in again.',
      });
    });
  }

  req.admin = admin;
  return next();
}

/**
 * Protects student-only API endpoints using server-side session authentication.
 * Rejects unauthenticated users and admin-only sessions.
 */
function requireStudentAuth(req, res, next) {
  if (!req.session || !req.session.student || !req.session.student.id) {
    return res.status(401).json({
      status: 'error',
      message: 'Authentication required. Please log in as a student.',
    });
  }

  const student = getSafeStudentById(req.session.student.id);
  if (!student) {
    return req.session.destroy(() => {
      res.status(401).json({
        status: 'error',
        message: 'Session is no longer valid. Please log in again.',
      });
    });
  }

  req.student = student;
  return next();
}

/**
 * Blocks access to normal student APIs/pages until the required first-login
 * password change is completed.
 */
function requireStudentPasswordUpdated(req, res, next) {
  if (!req.student) {
    return res.status(401).json({
      status: 'error',
      message: 'Authentication required. Please log in as a student.',
    });
  }

  if (req.student.must_change_password) {
    return res.status(403).json({
      status: 'error',
      code: 'PASSWORD_CHANGE_REQUIRED',
      message: 'You must change your temporary password before accessing the student portal.',
    });
  }

  return next();
}

module.exports = {
  requireAdminAuth,
  requireStudentAuth,
  requireStudentPasswordUpdated,
};
