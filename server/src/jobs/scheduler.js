import { safeFetch } from '../utils/ssrf.js'
import { decryptSecret, isEncrypted } from '../utils/crypto.js'
import { sendMonitorAlert } from './alerts.js'

const FAILURE_THRESHOLD = 3
const MAX_CONCURRENCY = 20

export async function executeMonitorCheck({
  monitor,
  store,
  config,
  fetchFn = safeFetch,
  emailTransport
}) {
  const headers = {}
  for (const h of monitor.headers || []) {
    if (h.enabled === false || !h.key) continue
    headers[h.key] = isEncrypted(h.value) ? decryptSecret(h.value, config.encryptionKey) : String(h.value ?? '')
  }

  const started = performance.now()
  let ok = false
  let statusCode = null
  let error = null

  try {
    const res = await fetchFn(monitor.url, {
      method: monitor.method || 'GET',
      headers,
      timeoutMs: monitor.timeoutMs || 10000,
      maxBytes: 512 * 1024,
      followRedirects: true
    })
    statusCode = res.statusCode
    ok = statusCode === (monitor.expectedStatus ?? 200)
    if (!ok) {
      error = `Expected status ${monitor.expectedStatus ?? 200}, received ${statusCode}`
    }
  } catch (err) {
    error = err?.message || 'Target check failed'
  }

  const latencyMs = Math.max(1, Math.round(performance.now() - started))
  const now = new Date()
  const nowIso = now.toISOString()
  const nextRunAt = new Date(now.getTime() + (monitor.intervalSec || 300) * 1000).toISOString()

  const result = await store.addCheckResult({
    monitorId: monitor.id,
    userId: monitor.userId,
    ok,
    statusCode,
    latencyMs,
    error,
    checkedAt: nowIso
  })

  if (ok) {
    const openIncidentId = monitor.openIncidentId
    await store.updateMonitorInternal(monitor.id, {
      status: 'up',
      consecutiveFailures: 0,
      openIncidentId: null,
      lastCheckedAt: nowIso,
      lastLatencyMs: latencyMs,
      nextRunAt,
      lockedUntil: new Date(0).toISOString()
    })

    if (openIncidentId) {
      const closed = await store.updateIncident(openIncidentId, {
        isOpen: false,
        resolvedAt: nowIso
      })
      if (closed) {
        const alertRes = await sendMonitorAlert({
          type: 'recovered',
          monitor,
          incident: closed,
          config,
          emailTransport
        })
        if (alertRes.sent) {
          await store.updateIncident(closed.id, { recoveryEmailSentAt: nowIso })
        }
      }
    }
  } else {
    const nextFailures = (monitor.consecutiveFailures || 0) + 1
    let openIncidentId = monitor.openIncidentId
    let nextStatus = monitor.status === 'down' ? 'down' : nextFailures >= FAILURE_THRESHOLD ? 'down' : monitor.status

    if (nextFailures >= FAILURE_THRESHOLD) {
      nextStatus = 'down'
      if (!openIncidentId) {
        const incident = await store.createIncident({
          monitorId: monitor.id,
          userId: monitor.userId,
          failureCount: nextFailures,
          lastError: error
        })
        openIncidentId = incident.id
        const alertRes = await sendMonitorAlert({
          type: 'down',
          monitor,
          incident,
          config,
          emailTransport
        })
        if (alertRes.sent) {
          await store.updateIncident(incident.id, { downEmailSentAt: nowIso })
          await store.updateMonitorInternal(monitor.id, { lastAlertAt: nowIso })
        }
      } else {
        const currentInc = await store.getOpenIncident(monitor.id)
        if (currentInc) {
          const updatedIncident = await store.updateIncident(currentInc.id, {
            failureCount: (currentInc.failureCount || 0) + 1,
            lastError: error
          })
          if (updatedIncident && !updatedIncident.downEmailSentAt) {
            const alertRes = await sendMonitorAlert({
              type: 'down',
              monitor,
              incident: updatedIncident,
              config,
              emailTransport
            })
            if (alertRes.sent) {
              await store.updateIncident(updatedIncident.id, { downEmailSentAt: nowIso })
              await store.updateMonitorInternal(monitor.id, { lastAlertAt: nowIso })
            }
          }
        }
      }
    }

    await store.updateMonitorInternal(monitor.id, {
      status: nextStatus,
      consecutiveFailures: nextFailures,
      openIncidentId,
      lastCheckedAt: nowIso,
      lastLatencyMs: latencyMs,
      nextRunAt,
      lockedUntil: new Date(0).toISOString()
    })
  }

  return result
}

export function createScheduler({ store, config, fetchFn = safeFetch, emailTransport, pollIntervalMs = 5000 }) {
  let timer = null
  let running = false
  let ticking = false
  let lastHeartbeatAt = null

  async function tick(nowMs = Date.now()) {
    lastHeartbeatAt = new Date(nowMs).toISOString()
    if (ticking) return 0
    ticking = true
    try {
      const claimed = []
      for (let i = 0; i < MAX_CONCURRENCY; i++) {
        const m = await store.claimDueMonitor(nowMs)
        if (!m) break
        claimed.push(m)
      }
      if (claimed.length === 0) return 0
      await Promise.allSettled(
        claimed.map((monitor) =>
          executeMonitorCheck({ monitor, store, config, fetchFn, emailTransport })
        )
      )
      return claimed.length
    } finally {
      ticking = false
    }
  }

  function start() {
    if (running) return
    running = true
    lastHeartbeatAt = new Date().toISOString()
    timer = setInterval(() => {
      tick().catch((err) => console.error('Scheduler tick error:', err.message))
    }, pollIntervalMs)
    if (typeof timer.unref === 'function') timer.unref()
  }

  function stop() {
    running = false
    if (timer) clearInterval(timer)
    timer = null
  }

  return {
    start,
    stop,
    tick,
    isRunning: () => running,
    getLastHeartbeat: () => lastHeartbeatAt
  }
}
