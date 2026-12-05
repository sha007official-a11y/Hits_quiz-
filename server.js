require('dotenv').config();

const crypto = require('crypto');
const path = require('path');
const express = require('express');
const session = require('express-session');
const { initializeDatabase, closeDatabase } = require('./config/database');
const { createPostgresSessionStore } = require('./config/sessionStore');
const {
  initializeAdminAccount,
  getAdminById,
} = require('./services/adminService');
const {
  initializeMissingStudentCredentials,
  getSafeStudentById,
} = require('./services/studentAuthService');
const healthRoutes = require('./routes/healthRoutes');
const adminAuthRoutes = require('./routes/adminAuthRoutes');
const adminStudentRoutes = require('./routes/adminStudentRoutes');
const adminQuestionRoutes = require('./routes/adminQuestionRoutes');
const adminQuestionSetRoutes = require('./routes/adminQuestionSetRoutes');
const adminQuizRoutes = require('./routes/adminQuizRoutes');
const adminResultRoutes = require('./routes/adminResultRoutes');
const studentAuthRoutes = require('./routes/studentAuthRoutes');
const studentQuizRoutes = require('./routes/studentQuizRoutes');
const { backfillMissingResultsTx } = require('./services/resultEvaluationService');
const { apiNotFoundHandler, errorHandler } = require('./middleware/errorHandler');

const app = express();
const PORT = Number.parseInt(process.env.PORT, 10) || 5000;
const HOST = process.env.HOST || '0.0.0.0';
const isProduction = process.env.NODE_ENV === 'production';

app.disable('x-powered-by');

let sessionSecret =
  typeof process.env.SESSION_SECRET === 'string'
    ? process.env.SESSION_SECRET.trim()
    : '';

if (!sessionSecret) {
  if (isProduction) {
    throw new Error('SESSION_SECRET environment variable must be set in production.');
  }
  sessionSecret = crypto.randomBytes(32).toString('hex');
  console.warn(
    'SESSION_SECRET is not set in .env. Using a temporary development session secret.'
  );
}

// Lazy idempotent cold-start initializer (safe for both standalone Node and Vercel serverless)
let appInitPromise = null;
function ensureAppInitialized() {
  if (!appInitPromise) {
    appInitPromise = (async () => {
      await initializeDatabase();
      await initializeAdminAccount();
      await initializeMissingStudentCredentials();
      await backfillMissingResultsTx();
    })().catch((err) => {
      appInitPromise = null;
      throw err;
    });
  }
  return appInitPromise;
}

if (isProduction) {
  // Trust reverse proxy when running behind HTTPS termination in production
  app.set('trust proxy', 1);
  if (!process.env.DATABASE_URL && process.env.USE_PGLITE !== 'true') {
    console.warn(
      'DATABASE_URL is not set in production. Configure Neon PostgreSQL DATABASE_URL in environment variables.'
    );
  }
}

// Baseline HTTP security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (isProduction) {
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  return next();
});

// Ensure PostgreSQL schema and initial seed data exist before sessions or routes run
app.use(async (req, res, next) => {
  try {
    await ensureAppInitialized();
    return next();
  } catch (err) {
    return next(err);
  }
});

// Request body parsing
app.use(express.json({ limit: '4mb' }));
app.use(express.urlencoded({ extended: true, limit: '4mb' }));

// Server-side PostgreSQL session configuration
const sessionStore = createPostgresSessionStore({ ttlMs: 1000 * 60 * 60 * 2 });
app.use(
  session({
    name: 'hits.sid',
    store: sessionStore,
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProduction,
      maxAge: 1000 * 60 * 60 * 2,
    },
  })
);

async function requireAdminPageSession(req, res, next) {
  try {
    if (!req.session || !req.session.admin || !req.session.admin.id) {
      return res.redirect('/admin-login.html');
    }

    const admin = await getAdminById(req.session.admin.id);
    if (!admin) {
      return req.session.destroy(() => {
        res.redirect('/admin-login.html');
      });
    }

    req.admin = admin;
    return next();
  } catch (err) {
    return next(err);
  }
}

// Server-side protected admin page routes (checked before static file serving)
app.get(
  ['/admin-dashboard.html', '/admin/dashboard'],
  requireAdminPageSession,
  (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'admin-dashboard.html'));
  }
);

async function requireStudentPageSession(req, res, next) {
  try {
    if (!req.session || !req.session.student || !req.session.student.id) {
      return res.redirect('/student-login.html');
    }

    const student = await getSafeStudentById(req.session.student.id);
    if (!student) {
      return req.session.destroy(() => {
        res.redirect('/student-login.html');
      });
    }

    req.student = student;
    return next();
  } catch (err) {
    return next(err);
  }
}

function requireStudentPagePasswordUpdated(req, res, next) {
  if (req.student && req.student.must_change_password) {
    return res.redirect('/student-change-password.html');
  }
  return next();
}

// Server-side protected student page routes (checked before static file serving)
app.get(
  ['/student-dashboard.html', '/student/dashboard'],
  requireStudentPageSession,
  requireStudentPagePasswordUpdated,
  (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'student-dashboard.html'));
  }
);

app.get(
  ['/student-quiz.html', '/student/quiz'],
  requireStudentPageSession,
  requireStudentPagePasswordUpdated,
  (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'student-quiz.html'));
  }
);

app.get(
  ['/student-portal.html', '/student/portal'],
  requireStudentPageSession,
  requireStudentPagePasswordUpdated,
  (req, res) => {
    res.redirect('/student-dashboard.html');
  }
);

app.get(
  ['/student-change-password.html', '/student/change-password'],
  requireStudentPageSession,
  (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'student-change-password.html'));
  }
);

// Serve static frontend files strictly from the public directory
app.use(express.static(path.join(__dirname, 'public')));

// API routes
app.use('/api', healthRoutes);
app.use('/api/admin', adminAuthRoutes);
app.use('/api/admin/students', adminStudentRoutes);
app.use('/api/admin/questions', adminQuestionRoutes);
app.use('/api/admin/question-sets', adminQuestionSetRoutes);
app.use('/api/admin/quizzes', adminQuizRoutes);
app.use('/api/admin/results', adminResultRoutes);
app.use('/api/student', studentAuthRoutes);
app.use('/api/student', studentQuizRoutes);
app.use('/api', apiNotFoundHandler);

// Page routes
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/favicon.ico', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'assets', 'favicon.ico'));
});

app.get('/admin', (req, res) => {
  res.redirect('/admin-login.html');
});

app.get('/admin/login', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin-login.html'));
});

app.get('/student', (req, res) => {
  res.redirect('/student-login.html');
});

app.get('/student/login', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'student-login.html'));
});

// Centralized error handling middleware
app.use(errorHandler);

let server = null;

async function startServer() {
  await ensureAppInitialized();
  server = app.listen(PORT, HOST, () => {
    console.log(`HITS Secure Quiz Portal server running on http://${HOST}:${PORT}`);
  });

  server.on('error', async (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use. Set a different PORT environment variable and retry.`);
    } else {
      console.error('Server error:', err.message);
    }
    await closeDatabase().catch(() => {});
    process.exit(1);
  });

  return server;
}

async function shutdown() {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
    server = null;
  }
  await closeDatabase().catch(() => {});
}

if (require.main === module) {
  startServer().catch(async (err) => {
    console.error('Failed to start server:', err);
    await closeDatabase().catch(() => {});
    process.exit(1);
  });

  process.on('SIGINT', () => {
    shutdown().finally(() => process.exit(0));
  });
  process.on('SIGTERM', () => {
    shutdown().finally(() => process.exit(0));
  });
}

module.exports = app;
module.exports.app = app;
module.exports.ensureAppInitialized = ensureAppInitialized;
module.exports.startServer = startServer;
module.exports.shutdown = shutdown;
