export function createRateLimiter({ windowMs, max, disabled = false }) {
  const buckets = new Map()

  return function rateLimit(req, res, next) {
    if (disabled) return next()
    const key = `${req.userId || req.ip}:${req.baseUrl}`
    const now = Date.now()
    const timestamps = (buckets.get(key) || []).filter((t) => now - t < windowMs)
    if (timestamps.length >= max) {
      const oldest = timestamps[0]
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000))
      res.set('Retry-After', String(retryAfterSec))
      return res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: `Rate limit exceeded. Retry in ${retryAfterSec} seconds.`
        }
      })
    }
    timestamps.push(now)
    buckets.set(key, timestamps)
    next()
  }
}
