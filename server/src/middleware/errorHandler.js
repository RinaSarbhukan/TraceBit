function safeErrorDetail(err) {
  return `${err?.name || 'Error'}: ${err?.message || 'Unknown error'}`
    .replace(/\b(?:sk|pk)_(?:test|live)_[A-Za-z0-9_-]+\b/g, '[REDACTED]')
    .replace(/\bre_[A-Za-z0-9_-]+\b/g, '[REDACTED]')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, 'mongodb://[REDACTED]')
}

export function errorHandler(err, _req, res, _next) {
  if (err?.type === 'entity.too.large') {
    return res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Request payload exceeds size limit.' }
    })
  }
  const statusMap = {
    VALIDATION_ERROR: 400,
    BLOCKED_TARGET: 400,
    LIMIT_EXCEEDED: 400,
    UNAUTHENTICATED: 401,
    CONFLICT: 409,
    DOMAIN_NOT_VERIFIED: 403,
    NOT_FOUND: 404,
    TEST_ALREADY_RUNNING: 409,
    RATE_LIMITED: 429,
    UPSTREAM_ERROR: 502,
    UPSTREAM_TIMEOUT: 504
  }
  const code = err?.code && statusMap[err.code] ? err.code : 'INTERNAL'
  const status = statusMap[code] || 500
  if (status === 500) console.error('Unhandled API error:', safeErrorDetail(err))
  const message =
    status === 500
      ? process.env.NODE_ENV === 'production'
        ? 'Unexpected server error.'
        : safeErrorDetail(err)
      : err.message
  res.status(status).json({ error: { code, message } })
}

export function formatZodError(zodError) {
  return {
    error: {
      code: 'VALIDATION_ERROR',
      message: zodError.issues?.[0]?.message || 'Validation failed.',
      details: (zodError.issues || []).map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message
      }))
    }
  }
}
