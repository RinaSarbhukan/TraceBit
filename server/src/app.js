import { fileURLToPath, pathToFileURL } from 'node:url'
import crypto from 'node:crypto'
import dotenv from 'dotenv'
import { MongoClient } from 'mongodb'
import express from 'express'
import cors from 'cors'
import { getConfig } from './config/env.js'
import { JsonStore } from './storage/store.js'
import { MongoStore } from './storage/mongoStore.js'
import { createRateLimiter } from './middleware/rateLimit.js'
import { errorHandler } from './middleware/errorHandler.js'
import { createJwtAuthMiddleware } from './middleware/jwtAuth.js'
import { createAuthRouter } from './modules/auth/routes.js'
import { createProxyRouter } from './modules/proxy/routes.js'
import { createCollectionsRouter } from './modules/collections/routes.js'
import { createEnvironmentsRouter } from './modules/environments/routes.js'
import { createHistoryRouter } from './modules/history/routes.js'
import { createDetectRouter } from './modules/detect/routes.js'
import { createMonitorsRouter, createPublicStatusRouter } from './modules/monitors/routes.js'
import { createScheduler } from './jobs/scheduler.js'
import { createAiRouter } from './modules/ai/routes.js'

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) })

export function createApp(overrides = {}) {
  const config = { ...getConfig(), ...overrides.config }
  if (overrides.authDisabled !== true && (!config.jwtSecret || config.jwtSecret.length < 32)) {
    throw new Error('JWT_SECRET must contain at least 32 characters. Add a secure JWT secret to server/.env.')
  }
  const store = overrides.store || new JsonStore(config.dataFile)

  const scheduler = createScheduler({
    store,
    config,
    fetchFn: overrides.fetchFn,
    emailTransport: overrides.emailTransport,
    pollIntervalMs: overrides.pollIntervalMs || 5000
  })

  const app = express()
  const clientOrigins = config.clientOrigin.split(',').map((origin) => origin.trim()).filter(Boolean)
  app.use(cors({ origin: clientOrigins }))
  app.use(express.json({ limit: '1mb' }))

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      db: store.storageType || 'file',
      scheduler: scheduler.isRunning() ? 'running' : 'stopped',
      lastHeartbeatAt: scheduler.getLastHeartbeat()
    })
  })

  // Public unauthenticated status page endpoint
  app.use('/api/status', createPublicStatusRouter({ store }))

  // Scheduled monitor check endpoint (protected by CRON_SECRET bearer token)
  app.post('/api/cron/monitor-tick', async (req, res, next) => {
    const secret = config.cronSecret
    const authHeader = req.headers.authorization || ''
    const expected = `Bearer ${secret}`
    const providedBuf = Buffer.from(authHeader)
    const expectedBuf = Buffer.from(expected)
    if (!secret || providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
      return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Unauthorized.' } })
    }
    try {
      const checked = await scheduler.tick(Date.now())
      return res.json({ ok: true, checked })
    } catch (err) {
      return next(err)
    }
  })

  app.use(
    '/api/auth',
    createRateLimiter({ windowMs: 15 * 60_000, max: 20, disabled: config.disableRateLimit }),
    createAuthRouter({ store, jwtSecret: config.jwtSecret })
  )

  if (overrides.authDisabled === true) {
    app.use('/api', (req, _res, next) => {
      req.userId = req.headers['x-tracebit-user'] || 'local-user'
      next()
    })
  } else {
    app.use('/api', createJwtAuthMiddleware({ store, jwtSecret: config.jwtSecret }))
  }

  app.get('/api/me', async (req, res) => {
    const user = await store.getUserById(req.userId)
    if (!user) {
      return res.status(401).json({
        error: { code: 'UNAUTHENTICATED', message: 'Your account no longer exists.' }
      })
    }
    return res.json({
      id: user.id,
      email: user.email,
      createdAt: user.createdAt,
      limits: {
        maxMonitors: config.maxMonitors,
        minIntervalSec: config.minIntervalSec,
        maxVus: 50,
        maxTestSec: 60,
        aiDailyLimit: 25
      }
    })
  })

  const proxyLimiter = createRateLimiter({ windowMs: 60_000, max: 60, disabled: config.disableRateLimit })
  const detectLimiter = createRateLimiter({ windowMs: 3_600_000, max: 10, disabled: config.disableRateLimit })
  const generalLimiter = createRateLimiter({ windowMs: 60_000, max: 300, disabled: config.disableRateLimit })
  const aiLimiter = createRateLimiter({ windowMs: 24 * 60 * 60_000, max: 25, disabled: config.disableRateLimit })

  app.use('/api/ai', aiLimiter, createAiRouter({ config, fetchFn: overrides.groqFetch }))
  app.use('/api/proxy', proxyLimiter, createProxyRouter({ store, config, fetchFn: overrides.fetchFn }))
  app.use('/api/collections', generalLimiter, createCollectionsRouter({ store, config }))
  app.use('/api/environments', generalLimiter, createEnvironmentsRouter({ store, config }))
  app.use('/api/history', generalLimiter, createHistoryRouter({ store }))
  app.use(
    '/api/detect',
    detectLimiter,
    createDetectRouter({ store, fetchFn: overrides.fetchFn, lookupFn: overrides.lookupFn })
  )
  app.use(
    '/api/monitors',
    generalLimiter,
    createMonitorsRouter({
      store,
      config,
      fetchFn: overrides.fetchFn,
      lookupFn: overrides.lookupFn,
      emailTransport: overrides.emailTransport
    })
  )

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'API route not found.' } })
  })

  app.use(errorHandler)
  return { app, store, config, scheduler }
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (isDirectRun) {
  startServer().catch((error) => {
    console.error('Failed to start Tracebit:', error.message)
    process.exitCode = 1
  })
}

async function startServer() {
  const config = getConfig()
  if (!config.mongoUri) {
    throw new Error('MONGODB_URI is required. Add your Atlas connection string to server/.env.')
  }
  if (!config.jwtSecret || config.jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must contain at least 32 characters. Add a secure JWT secret to server/.env.')
  }

  const client = new MongoClient(config.mongoUri)
  try {
    await client.connect()
    const store = new MongoStore(client.db(config.mongoDbName))
    await store.ensureIndexes()
    const { app, scheduler } = createApp({ config, store })
    if (config.enableScheduler) scheduler.start()
    const server = app.listen(config.port, () => {
      console.log(`Tracebit API connected to MongoDB database "${config.mongoDbName}" on port ${config.port}`)
    })

    const shutdown = () => {
      scheduler.stop()
      server.close(() => {
        client.close().catch((error) => {
          console.error('Failed to close MongoDB connection:', error.message)
          process.exitCode = 1
        })
      })
    }
    process.once('SIGINT', shutdown)
    process.once('SIGTERM', shutdown)
  } catch (error) {
    await client.close()
    throw error
  }
}
