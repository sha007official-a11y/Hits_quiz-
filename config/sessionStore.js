const session = require('express-session');
const { db } = require('./database');

db.exec(`
  CREATE TABLE IF NOT EXISTS sessions (
    sid TEXT PRIMARY KEY,
    sess TEXT NOT NULL,
    expired INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_expired ON sessions(expired);
`);

const getSessionStmt = db.prepare(
  'SELECT sess, expired FROM sessions WHERE sid = ?'
);
const upsertSessionStmt = db.prepare(
  `INSERT INTO sessions (sid, sess, expired)
   VALUES (?, ?, ?)
   ON CONFLICT(sid) DO UPDATE SET
     sess = excluded.sess,
     expired = excluded.expired`
);
const deleteSessionStmt = db.prepare('DELETE FROM sessions WHERE sid = ?');
const touchSessionStmt = db.prepare(
  'UPDATE sessions SET expired = ? WHERE sid = ?'
);
const pruneExpiredStmt = db.prepare('DELETE FROM sessions WHERE expired <= ?');

class SQLiteSessionStore extends session.Store {
  constructor(options = {}) {
    super();
    this.defaultTtlMs = options.ttlMs || 1000 * 60 * 60 * 2;
  }

  getExpirationTime(sess) {
    if (sess && sess.cookie && sess.cookie.expires) {
      const expiresAt = new Date(sess.cookie.expires).getTime();
      if (!Number.isNaN(expiresAt)) {
        return expiresAt;
      }
    }
    const maxAge =
      sess && sess.cookie && typeof sess.cookie.maxAge === 'number'
        ? sess.cookie.maxAge
        : this.defaultTtlMs;
    return Date.now() + maxAge;
  }

  get(sid, callback) {
    try {
      const row = getSessionStmt.get(sid);
      if (!row) {
        return callback(null, null);
      }
      if (row.expired <= Date.now()) {
        deleteSessionStmt.run(sid);
        return callback(null, null);
      }
      return callback(null, JSON.parse(row.sess));
    } catch (err) {
      return callback(err);
    }
  }

  set(sid, sess, callback) {
    try {
      const expired = this.getExpirationTime(sess);
      upsertSessionStmt.run(sid, JSON.stringify(sess), expired);
      if (callback) callback(null);
    } catch (err) {
      if (callback) callback(err);
    }
  }

  destroy(sid, callback) {
    try {
      deleteSessionStmt.run(sid);
      if (callback) callback(null);
    } catch (err) {
      if (callback) callback(err);
    }
  }

  touch(sid, sess, callback) {
    try {
      const expired = this.getExpirationTime(sess);
      touchSessionStmt.run(expired, sid);
      if (callback) callback(null);
    } catch (err) {
      if (callback) callback(err);
    }
  }

  pruneExpired() {
    pruneExpiredStmt.run(Date.now());
  }
}

module.exports = { SQLiteSessionStore };
