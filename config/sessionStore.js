const session = require('express-session');
const connectPgSimple = require('connect-pg-simple');
const { pool } = require('./database');

const PgStore = connectPgSimple(session);

function createPostgresSessionStore({ ttlMs = 1000 * 60 * 60 * 2 } = {}) {
  return new PgStore({
    pool,
    tableName: 'session',
    ttl: Math.max(60, Math.floor(ttlMs / 1000)),
    createTableIfMissing: false, // Managed cleanly by initializeDatabase()
    pruneSessionInterval: false, // Serverless-safe: avoid background timers keeping lambdas alive
  });
}

module.exports = {
  createPostgresSessionStore,
};
