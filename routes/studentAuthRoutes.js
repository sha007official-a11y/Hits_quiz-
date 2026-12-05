const express = require('express');
const {
  authenticateStudent,
  changeStudentPassword,
} = require('../services/studentAuthService');
const { getStudentDashboardData } = require('../services/studentDashboardService');
const {
  requireStudentAuth,
  requireStudentPasswordUpdated,
} = require('../middleware/authMiddleware');
const { createLoginRateLimiter } = require('../middleware/rateLimitMiddleware');

const router = express.Router();

const studentLoginLimiter = createLoginRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxAttempts: Number.parseInt(process.env.STUDENT_LOGIN_MAX_ATTEMPTS, 10) || 15,
  keySelector: (req) => {
    const email = req.body && typeof req.body.email === 'string'
      ? req.body.email.trim().toLowerCase()
      : '';
    return email || 'anonymous';
  },
});

router.post('/login', studentLoginLimiter, async (req, res, next) => {
  try {
    const rawEmail = req.body && req.body.email;
    const rawPassword = req.body && req.body.password;

    const email = typeof rawEmail === 'string' ? rawEmail.trim() : '';
    const password = typeof rawPassword === 'string' ? rawPassword : '';

    if (!email || !password) {
      return res.status(400).json({
        status: 'error',
        message: 'College email and password are required.',
      });
    }

    const authResult = await authenticateStudent(email, password);
    if (!authResult.ok) {
      if (authResult.reason === 'not_registered') {
        return res.status(401).json({
          status: 'error',
          message: 'This email is not registered. Please contact your administrator.',
        });
      }

      return res.status(401).json({
        status: 'error',
        message: 'Incorrect password. Please verify your credentials and try again.',
      });
    }

    return req.session.regenerate((regenErr) => {
      if (regenErr) {
        return next(regenErr);
      }

      req.session.student = {
        id: authResult.studentId,
        roll_number: authResult.student.roll_number,
        role: 'student',
      };

      return req.session.save((saveErr) => {
        if (saveErr) {
          return next(saveErr);
        }

        return res.status(200).json({
          status: 'ok',
          message: 'Login successful.',
          student: authResult.student,
        });
      });
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', (req, res, next) => {
  const cookieOptions = {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  };

  if (!req.session) {
    res.clearCookie('hits.sid', cookieOptions);
    return res.status(200).json({
      status: 'ok',
      message: 'Logged out successfully.',
    });
  }

  return req.session.destroy((err) => {
    if (err) {
      return next(err);
    }

    res.clearCookie('hits.sid', cookieOptions);
    return res.status(200).json({
      status: 'ok',
      message: 'Logged out successfully.',
    });
  });
});

router.get('/me', requireStudentAuth, (req, res) => {
  return res.status(200).json({
    status: 'ok',
    student: {
      name: req.student.name,
      roll_number: req.student.roll_number,
      email: req.student.email,
      must_change_password: req.student.must_change_password,
    },
  });
});

router.post('/change-password', requireStudentAuth, async (req, res, next) => {
  try {
    const newPassword = req.body ? req.body.newPassword : '';
    const confirmPassword = req.body ? req.body.confirmPassword : '';

    const updatedStudent = await changeStudentPassword(
      req.student.id,
      newPassword,
      confirmPassword
    );

    return res.status(200).json({
      status: 'ok',
      message: 'Password changed successfully.',
      student: updatedStudent,
    });
  } catch (err) {
    return next(err);
  }
});

router.get(
  '/portal-status',
  requireStudentAuth,
  requireStudentPasswordUpdated,
  (req, res) => {
    return res.status(200).json({
      status: 'ok',
      message: 'Student portal access granted.',
      student: {
        name: req.student.name,
        roll_number: req.student.roll_number,
        email: req.student.email,
        must_change_password: req.student.must_change_password,
      },
    });
  }
);

router.get(
  '/dashboard',
  requireStudentAuth,
  requireStudentPasswordUpdated,
  async (req, res, next) => {
    try {
      const dashboard = await getStudentDashboardData(req.student);
      return res.status(200).json({
        status: 'ok',
        ...dashboard,
      });
    } catch (err) {
      return next(err);
    }
  }
);

module.exports = router;
