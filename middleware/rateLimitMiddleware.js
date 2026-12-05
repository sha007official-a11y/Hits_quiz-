const { withTransaction } = require('../config/database');

/**
 * Serverless-safe sliding-window login rate limiter stored in PostgreSQL
 * (`login_rate_limits`) so limits share state across concurrent Vercel instances.
 */
function createLoginRateLimiter({
  windowMs = 15 * 60 * 1000,
  maxAttempts = 15,
  keySelector = null,
} = {}) {
  return async function loginRateLimiter(req, res, next) {
    try {
      const now = Date.now();
      const ip = req.ip || req.socket?.remoteAddress || 'unknown';
      const extraKey = typeof keySelector === 'function' ? keySelector(req) : '';
      const compositeKey = extraKey ? `${ip}:${extraKey}` : ip;

      const check = await withTransaction(async (client) => {
        // Opportunistic cleanup of stale records (>24h)
        await client.query(
          "DELETE FROM login_rate_limits WHERE updated_at < NOW() - INTERVAL '24 hours'"
        );

        await client.query(
          `INSERT INTO login_rate_limits (composite_key, attempts_json, updated_at)
           VALUES ($1, '[]'::jsonb, NOW())
           ON CONFLICT (composite_key) DO NOTHING`,
          [compositeKey]
        );

        const rowRes = await client.query(
          'SELECT attempts_json FROM login_rate_limits WHERE composite_key = $1 FOR UPDATE',
          [compositeKey]
        );

        const rawList = rowRes.rows[0] ? rowRes.rows[0].attempts_json : [];
        const existing = (Array.isArray(rawList) ? rawList : []).filter(
          (ts) => typeof ts === 'number' && now - ts < windowMs
        );

        if (existing.length >= maxAttempts) {
          const oldest = existing[0];
          const retryAfterSeconds = Math.max(
            1,
            Math.ceil((windowMs - (now - oldest)) / 1000)
          );
          await client.query(
            'UPDATE login_rate_limits SET attempts_json = $1::jsonb, updated_at = NOW() WHERE composite_key = $2',
            [JSON.stringify(existing), compositeKey]
          );
          return { blocked: true, retryAfterSeconds };
        }

        existing.push(now);
        await client.query(
          'UPDATE login_rate_limits SET attempts_json = $1::jsonb, updated_at = NOW() WHERE composite_key = $2',
          [JSON.stringify(existing), compositeKey]
        );
        return { blocked: false };
      });

      if (check.blocked) {
        res.set('Retry-After', String(check.retryAfterSeconds));
        return res.status(429).json({
          status: 'error',
          message: 'Too many login attempts. Please wait a few minutes and try again.',
        });
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

/**
 * Failed-attempt-only PostgreSQL rate limiter helper (used for admin login so
 * legitimate repeated logins never trigger lockouts, while brute-force attempts
 * across serverless instances are tracked and throttled).
 */
function createFailedLoginTracker({
  windowMs = 15 * 60 * 1000,
  maxAttempts = 10,
  keySelector = null,
} = {}) {
  function resolveKey(req) {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const extraKey = typeof keySelector === 'function' ? keySelector(req) : '';
    return extraKey ? `${ip}:${extraKey}` : ip;
  }

  async function checkBlocked(req) {
    const now = Date.now();
    const compositeKey = resolveKey(req);
    const res = await withTransaction(async (client) => {
      const rowRes = await client.query(
        'SELECT attempts_json FROM login_rate_limits WHERE composite_key = $1',
        [compositeKey]
      );
      if (!rowRes.rows[0]) {
        return { blocked: false };
      }
      const rawList = rowRes.rows[0].attempts_json;
      const existing = (Array.isArray(rawList) ? rawList : []).filter(
        (ts) => typeof ts === 'number' && now - ts < windowMs
      );
      if (existing.length >= maxAttempts) {
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((windowMs - (now - existing[0])) / 1000)
        );
        return { blocked: true, retryAfterSeconds };
      }
      return { blocked: false };
    });
    return res;
  }

  async function recordFailure(req) {
    const now = Date.now();
    const compositeKey = resolveKey(req);
    await withTransaction(async (client) => {
      await client.query(
        `INSERT INTO login_rate_limits (composite_key, attempts_json, updated_at)
         VALUES ($1, '[]'::jsonb, NOW())
         ON CONFLICT (composite_key) DO NOTHING`,
        [compositeKey]
      );
      const rowRes = await client.query(
        'SELECT attempts_json FROM login_rate_limits WHERE composite_key = $1 FOR UPDATE',
        [compositeKey]
      );
      const rawList = rowRes.rows[0] ? rowRes.rows[0].attempts_json : [];
      const existing = (Array.isArray(rawList) ? rawList : []).filter(
        (ts) => typeof ts === 'number' && now - ts < windowMs
      );
      existing.push(now);
      await client.query(
        'UPDATE login_rate_limits SET attempts_json = $1::jsonb, updated_at = NOW() WHERE composite_key = $2',
        [JSON.stringify(existing), compositeKey]
      );
    });
  }

  async function clearFailures(req) {
    const compositeKey = resolveKey(req);
    await withTransaction((client) =>
      client.query('DELETE FROM login_rate_limits WHERE composite_key = $1', [compositeKey])
    );
  }

  return {
    checkBlocked,
    recordFailure,
    clearFailures,
  };
}

module.exports = {
  createLoginRateLimiter,
  createFailedLoginTracker,
};
