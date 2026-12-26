export function createRateLimiter({
  windowMs = 60_000,
  max = 60,
  maxKeys = 5000,
  message = 'Too many requests, please try again later.',
} = {}) {
  const buckets = new Map();

  function prune(now) {
    for (const [key, entry] of buckets) {
      if (entry.resetAt <= now) {
        buckets.delete(key);
      }
    }
    while (buckets.size > maxKeys) {
      const oldestKey = buckets.keys().next().value;
      buckets.delete(oldestKey);
    }
  }

  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    const ip =
      (typeof req.ip === 'string' && req.ip) ||
      req.socket?.remoteAddress ||
      'unknown';

    if (buckets.size >= maxKeys) {
      prune(now);
    }

    let entry = buckets.get(ip);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(ip, entry);
    }

    entry.count += 1;

    if (entry.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({ error: message });
    }

    return next();
  };
}
