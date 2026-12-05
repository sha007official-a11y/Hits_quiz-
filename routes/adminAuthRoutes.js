const express = require('express');
const { authenticateAdmin } = require('../services/adminService');
const { getAdminDashboardSummary } = require('../services/adminDashboardService');
const { requireAdminAuth } = require('../middleware/authMiddleware');
const { createFailedLoginTracker } = require('../middleware/rateLimitMiddleware');

const router = express.Router();

const adminLoginTracker = createFailedLoginTracker({
  windowMs: 15 * 60 * 1000,
  maxAttempts: Number.parseInt(process.env.ADMIN_LOGIN_MAX_ATTEMPTS, 10) || 10,
  keySelector: (req) => {
    const username =
      req.body && typeof req.body.username === 'string'
        ? req.body.username.trim().toLowerCase()
        : '';
    return `admin:${username || 'anonymous'}`;
  },
});

router.post('/login', async (req, res, next) => {
  try {
    const rawUsername = req.body && req.body.username;
    const rawPassword = req.body && req.body.password;

    const username = typeof rawUsername === 'string' ? rawUsername.trim() : '';
    const password = typeof rawPassword === 'string' ? rawPassword : '';

    if (!username || !password.trim()) {
      return res.status(400).json({
        status: 'error',
        message: 'Username and password are required.',
      });
    }

    const lockState = await adminLoginTracker.checkBlocked(req);
    if (lockState.blocked) {
      res.set('Retry-After', String(lockState.retryAfterSeconds));
      return res.status(429).json({
        status: 'error',
        message: 'Too many failed admin login attempts. Please wait a few minutes and try again.',
      });
    }

    const admin = await authenticateAdmin(username, password);
    if (!admin) {
      await adminLoginTracker.recordFailure(req);
      return res.status(401).json({
        status: 'error',
        message: 'Invalid username or password.',
      });
    }

    await adminLoginTracker.clearFailures(req);

    return req.session.regenerate((regenErr) => {
      if (regenErr) {
        return next(regenErr);
      }

      req.session.admin = {
        id: admin.id,
        username: admin.username,
        role: 'admin',
      };

      return req.session.save((saveErr) => {
        if (saveErr) {
          return next(saveErr);
        }

        return res.status(200).json({
          status: 'ok',
          message: 'Login successful.',
          admin: {
            id: admin.id,
            username: admin.username,
            created_at: admin.created_at,
          },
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

router.get('/me', requireAdminAuth, (req, res) => {
  return res.status(200).json({
    status: 'ok',
    admin: {
      id: req.admin.id,
      username: req.admin.username,
      created_at: req.admin.created_at,
    },
  });
});

router.get('/dashboard', requireAdminAuth, async (req, res, next) => {
  try {
    const dashboard = await getAdminDashboardSummary();
    return res.status(200).json({
      status: 'ok',
      admin: {
        id: req.admin.id,
        username: req.admin.username,
      },
      ...dashboard,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
