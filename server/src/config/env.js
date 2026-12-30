import path from 'node:path'
import crypto from 'node:crypto'

function resolveEncryptionKey() {
  const raw = process.env.ENCRYPTION_KEY
  if (raw && raw.length >= 32) {
    if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, 'hex')
    return crypto.createHash('sha256').update(raw).digest()
  }
  // Deterministic local dev fallback key when ENCRYPTION_KEY env var is not configured
  return crypto.createHash('sha256').update('tracebit-local-dev-encryption-key-v1').digest()
}

export function getConfig() {
  const disableRateLimit =
    process.env.DISABLE_RATE_LIMIT === 'true' ||
    (process.env.NODE_ENV !== 'production' && process.env.DISABLE_RATE_LIMIT !== 'false')
  return {
    port: Number(process.env.PORT || 3001),
    clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
    allowLocalhostProxy:
      process.env.ALLOW_LOCALHOST_PROXY === 'true' && process.env.NODE_ENV !== 'production',
    dataFile: process.env.PINGPILOT_DATA_FILE || path.resolve(process.cwd(), 'data', 'store.json'),
    mongoUri: process.env.MONGODB_URI || '',
    mongoDbName: process.env.MONGODB_DB || 'tracebit',
    encryptionKey: resolveEncryptionKey(),
    jwtSecret: process.env.JWT_SECRET || '',
    cronSecret: process.env.CRON_SECRET || '',
    disableRateLimit,
    enableScheduler: process.env.ENABLE_SCHEDULER !== 'false',
    resendApiKey: process.env.RESEND_API_KEY || '',
    alertFromEmail: process.env.EMAIL_FROM || process.env.ALERT_FROM_EMAIL || 'Tracebit <onboarding@resend.dev>',
    groqApiKey: process.env.GROQ_API_KEY || '',
    groqModel: process.env.GROQ_MODEL || 'openai/gpt-oss-20b',
    maxMonitors: Number(process.env.MAX_MONITORS || 10),
    minIntervalSec: Number(process.env.MIN_INTERVAL_SEC || 60)
  }
}
