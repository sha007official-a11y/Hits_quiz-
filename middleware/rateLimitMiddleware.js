/**
 * Lightweight sliding-window login rate limiter.
 * Limits repeated login attempts per IP+identifier without requiring external stores.
 */
function createLoginRateLimiter({
  windowMs = 15 * 60 * 1000,
  maxAttempts = 15,
  keySelector = null,
} = {}) {
  const attemptsByKey = new Map();

  function pruneStale(now) {
    if (attemptsByKey.size < 1000) return;
    for (const [key, timestamps] of attemptsByKey.entries()) {
      const fresh = timestamps.filter((ts) => now - ts < windowMs);
      if (fresh.length === 0) {
        attemptsByKey.delete(key);
      } else {
        attemptsByKey.set(key, fresh);
      }
    }
  }

  return function loginRateLimiter(req, res, next) {
    const now = Date.now();
    pruneStale(now);

    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const extraKey = typeof keySelector === 'function' ? keySelector(req) : '';
    const compositeKey = extraKey ? `${ip}:${extraKey}` : ip;

    const existing = (attemptsByKey.get(compositeKey) || []).filter(
      (ts) => now - ts < windowMs
    );

    if (existing.length >= maxAttempts) {
      const oldest = existing[0];
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((windowMs - (now - oldest)) / 1000)
      );
      res.set('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        status: 'error',
        message: 'Too many login attempts. Please wait a few minutes and try again.',
      });
    }

    existing.push(now);
    attemptsByKey.set(compositeKey, existing);
    return next();
  };
}

module.exports = {
  createLoginRateLimiter,
};
