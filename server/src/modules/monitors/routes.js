import { Router } from 'express'
import { monitorBodySchema } from './schema.js'
import { formatZodError } from '../../middleware/errorHandler.js'
import { assertPublicUrl, safeFetch } from '../../utils/ssrf.js'
import { encryptSecret, isEncrypted, MASK_VALUE } from '../../utils/crypto.js'
import { computeMonitorStats } from '../../utils/stats.js'
import { executeMonitorCheck } from '../../jobs/scheduler.js'

function maskHeaders(headers = []) {
  return headers.map((h) => ({
    ...h,
    value: h.secret || isEncrypted(h.value) ? MASK_VALUE : h.value
  }))
}

function prepareHeaders(headers = [], existingHeaders = [], key) {
  const prevByKey = new Map(existingHeaders.map((h) => [h.key.toLowerCase(), h]))
  return headers.map((h) => {
    if (!h.secret) return { key: h.key, value: h.value, secret: false, enabled: h.enabled !== false }
    const prev = prevByKey.get(h.key.toLowerCase())
    if (h.value === MASK_VALUE && prev && isEncrypted(prev.value)) {
      return { key: h.key, value: prev.value, secret: true, enabled: h.enabled !== false }
    }
    return { key: h.key, value: encryptSecret(h.value, key), secret: true, enabled: h.enabled !== false }
  })
}

function serializeMonitor(m) {
  return {
    id: m.id,
    name: m.name,
    url: m.url,
    method: m.method,
    headers: maskHeaders(m.headers),
    expectedStatus: m.expectedStatus,
    timeoutMs: m.timeoutMs,
    intervalSec: m.intervalSec,
    alertEmail: m.alertEmail,
    publicStatus: Boolean(m.publicStatus),
    active: Boolean(m.active),
    status: m.status,
    consecutiveFailures: m.consecutiveFailures,
    openIncidentId: m.openIncidentId,
    lastCheckedAt: m.lastCheckedAt,
    lastLatencyMs: m.lastLatencyMs,
    nextRunAt: m.nextRunAt,
    createdAt: m.createdAt,
    updatedAt: m.updatedAt
  }
}

export function createMonitorsRouter({ store, config, fetchFn = safeFetch, lookupFn, emailTransport }) {
  const router = Router()

  async function validateMonitorTarget(payload) {
    if (payload.intervalSec < config.minIntervalSec) {
      const err = new Error(`Minimum monitor interval is ${config.minIntervalSec} seconds.`)
      err.code = 'LIMIT_EXCEEDED'
      throw err
    }
    if (payload.timeoutMs > 30000) {
      const err = new Error('Maximum monitor timeout is 30000 ms.')
      err.code = 'LIMIT_EXCEEDED'
      throw err
    }
    const { url } = await assertPublicUrl(payload.url, lookupFn)
    return url
  }

  router.get('/', async (req, res) => {
    res.json((await store.listMonitors(req.userId)).map(serializeMonitor))
  })

  router.post('/', async (req, res, next) => {
    const parsed = monitorBodySchema.safeParse(req.body)
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error))

    if ((await store.listMonitors(req.userId)).length >= config.maxMonitors) {
      return res.status(400).json({
        error: { code: 'LIMIT_EXCEEDED', message: `Maximum monitor limit (${config.maxMonitors}) reached.` }
      })
    }

    try {
      await validateMonitorTarget(parsed.data)
    } catch (err) {
      return next(err)
    }

    const headers = prepareHeaders(parsed.data.headers, [], config.encryptionKey)
    const created = await store.createMonitor(req.userId, { ...parsed.data, headers })
    res.status(201).json(serializeMonitor(created))
  })

  router.get('/:id', async (req, res) => {
    const mon = await store.getMonitor(req.userId, req.params.id)
    if (!mon) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Monitor not found.' } })
    res.json(serializeMonitor(mon))
  })

  router.put('/:id', async (req, res, next) => {
    const existing = await store.getMonitor(req.userId, req.params.id)
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Monitor not found.' } })

    const parsed = monitorBodySchema.safeParse(req.body)
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error))

    try {
      await validateMonitorTarget(parsed.data)
    } catch (err) {
      return next(err)
    }

    const headers = prepareHeaders(parsed.data.headers, existing.headers, config.encryptionKey)
    const updated = await store.updateMonitor(req.userId, req.params.id, { ...parsed.data, headers })
    res.json(serializeMonitor(updated))
  })

  router.delete('/:id', async (req, res) => {
    const ok = await store.deleteMonitor(req.userId, req.params.id)
    if (!ok) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Monitor not found.' } })
    res.status(204).end()
  })

  router.post('/:id/pause', async (req, res) => {
    const updated = await store.updateMonitor(req.userId, req.params.id, { active: false })
    if (!updated) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Monitor not found.' } })
    res.json(serializeMonitor(updated))
  })

  router.post('/:id/resume', async (req, res) => {
    const mon = await store.getMonitor(req.userId, req.params.id)
    if (!mon) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Monitor not found.' } })
    const updated = await store.updateMonitor(req.userId, req.params.id, {
      active: true,
      nextRunAt: new Date().toISOString()
    })
    res.json(serializeMonitor(updated))
  })

  router.post('/:id/check', async (req, res) => {
    const mon = await store.getMonitor(req.userId, req.params.id)
    if (!mon) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Monitor not found.' } })
    const result = await executeMonitorCheck({ monitor: mon, store, config, fetchFn, emailTransport })
    const refreshed = await store.getMonitor(req.userId, req.params.id)
    res.json({ result, monitor: serializeMonitor(refreshed) })
  })

  router.get('/:id/results', async (req, res) => {
    const mon = await store.getMonitor(req.userId, req.params.id)
    if (!mon) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Monitor not found.' } })
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20))
    const page = await store.listCheckResults(mon.id, {
      from: req.query.from,
      to: req.query.to,
      limit,
      cursor: req.query.cursor
    })
    res.json(page)
  })

  router.get('/:id/incidents', async (req, res) => {
    const mon = await store.getMonitor(req.userId, req.params.id)
    if (!mon) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Monitor not found.' } })
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20))
    res.json(await store.listIncidents(mon.id, { limit, cursor: req.query.cursor }))
  })

  router.get('/:id/stats', async (req, res) => {
    const mon = await store.getMonitor(req.userId, req.params.id)
    if (!mon) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Monitor not found.' } })
    const range = ['24h', '7d', '30d'].includes(req.query.range) ? req.query.range : '24h'
    const { items } = await store.listCheckResults(mon.id, { limit: 5000 })
    res.json(computeMonitorStats(items, range))
  })

  return router
}

export function createPublicStatusRouter({ store }) {
  const router = Router()

  router.get('/', async (_req, res) => {
    const monitors = await store.listPublicMonitors()
    const items = await Promise.all(monitors.map(async (m) => {
      const { items: results } = await store.listCheckResults(m.id, { limit: 2000 })
      const stats24h = computeMonitorStats(results, '24h')
      return {
        id: m.id,
        name: m.name,
        status: m.status,
        uptimePct: stats24h.uptimePct,
        avgLatencyMs: stats24h.avgLatencyMs,
        lastLatencyMs: m.lastLatencyMs,
        lastCheckedAt: m.lastCheckedAt
      }
    }))
    res.json({ items })
  })

  return router
}
