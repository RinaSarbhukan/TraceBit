import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createApp } from '../src/app.js'
import { createScheduler } from '../src/jobs/scheduler.js'
import { sendMonitorAlert } from '../src/jobs/alerts.js'
import { getConfig } from '../src/config/env.js'
import { computeMonitorStats } from '../src/utils/stats.js'

async function startTestServer(overrides = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tracebit-mon-'))
  const dataFile = path.join(tmpDir, 'store.json')
  const { app, store, config, scheduler } = createApp({
    authDisabled: true,
    ...overrides,
    config: { dataFile, disableRateLimit: true, enableScheduler: false, ...(overrides.config || {}) }
  })
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s))
  })
  const { port } = server.address()
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    store,
    config,
    scheduler,
    close: async () => {
      scheduler.stop()
      await new Promise((r) => server.close(r))
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  }
}

test('Monitoring integration: limits, SSRF check, scheduler claim, incidents, and deduped alerts', async () => {
  let upstreamStatus = 200
  const sentEmails = []

  const mockFetch = async (url) => {
    return {
      statusCode: upstreamStatus,
      statusText: upstreamStatus === 200 ? 'OK' : 'Server Error',
      headers: { 'content-type': 'application/json' },
      buffer: Buffer.from('{"ok":true}'),
      sizeBytes: 11,
      truncated: false,
      resolvedUrl: url
    }
  }

  const srv = await startTestServer({
    fetchFn: mockFetch,
    lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
    emailTransport: async (payload) => {
      sentEmails.push(payload)
    },
    config: { maxMonitors: 2, minIntervalSec: 60 }
  })

  try {
    // 1. SSRF blocks private targets
    const ssrfRes = await fetch(`${srv.baseUrl}/api/monitors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Local target',
        url: 'http://localhost:3000/health',
        intervalSec: 60
      })
    })
    assert.equal(ssrfRes.status, 400)
    assert.equal((await ssrfRes.json()).error.code, 'BLOCKED_TARGET')

    // 2. Enforce interval limit
    const badInterval = await fetch(`${srv.baseUrl}/api/monitors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Too fast',
        url: 'https://api.example.com/health',
        intervalSec: 10
      })
    })
    assert.equal(badInterval.status, 400)
    assert.equal((await badInterval.json()).error.code, 'LIMIT_EXCEEDED')

    // 3. Create monitor directly for any public URL without domain verification
    const monRes = await fetch(`${srv.baseUrl}/api/monitors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'API Health',
        url: 'https://api.example.com/health',
        intervalSec: 60,
        expectedStatus: 200,
        alertEmail: 'ops@example.com',
        publicStatus: true
      })
    })
    assert.equal(monRes.status, 201)
    const monitor = await monRes.json()

    // 5. Two simulated scheduler instances never double-claim the same due monitor
    const schedulerA = createScheduler({
      store: srv.store,
      config: srv.config,
      fetchFn: mockFetch,
      emailTransport: async (p) => sentEmails.push(p)
    })
    const schedulerB = createScheduler({
      store: srv.store,
      config: srv.config,
      fetchFn: mockFetch,
      emailTransport: async (p) => sentEmails.push(p)
    })
    const [ranA, ranB] = await Promise.all([schedulerA.tick(Date.now() + 1000), schedulerB.tick(Date.now() + 1000)])
    assert.equal(ranA + ranB, 1)

    // 6. 3 consecutive failures open 1 incident and send 1 DOWN alert
    upstreamStatus = 500
    await fetch(`${srv.baseUrl}/api/monitors/${monitor.id}/check`, { method: 'POST' })
    await fetch(`${srv.baseUrl}/api/monitors/${monitor.id}/check`, { method: 'POST' })
    let monAfter2 = await fetch(`${srv.baseUrl}/api/monitors/${monitor.id}`).then((r) => r.json())
    assert.equal(monAfter2.consecutiveFailures, 2)
    assert.equal(sentEmails.length, 0)

    await fetch(`${srv.baseUrl}/api/monitors/${monitor.id}/check`, { method: 'POST' })
    let monAfter3 = await fetch(`${srv.baseUrl}/api/monitors/${monitor.id}`).then((r) => r.json())
    assert.equal(monAfter3.status, 'down')
    assert.equal(sentEmails.length, 1)
    assert.match(sentEmails[0].subject, /DOWN/)

    // 4th failure does NOT send a duplicate DOWN email
    await fetch(`${srv.baseUrl}/api/monitors/${monitor.id}/check`, { method: 'POST' })
    assert.equal(sentEmails.length, 1)

    // 7. Recovery closes the incident and sends 1 RECOVERED email
    upstreamStatus = 200
    await fetch(`${srv.baseUrl}/api/monitors/${monitor.id}/check`, { method: 'POST' })
    const monRecovered = await fetch(`${srv.baseUrl}/api/monitors/${monitor.id}`).then((r) => r.json())
    assert.equal(monRecovered.status, 'up')
    assert.equal(monRecovered.consecutiveFailures, 0)
    assert.equal(sentEmails.length, 2)
    assert.match(sentEmails[1].subject, /RECOVERED/)

    const incidents = await fetch(`${srv.baseUrl}/api/monitors/${monitor.id}/incidents`).then((r) => r.json())
    assert.equal(incidents.items.length, 1)
    assert.equal(incidents.items[0].isOpen, false)

    // 8. Stats, results, and public /api/status
    const stats = await fetch(`${srv.baseUrl}/api/monitors/${monitor.id}/stats?range=24h`).then((r) => r.json())
    assert.equal(stats.checks, 6)
    assert.equal(stats.failures, 4)

    const publicStatus = await fetch(`${srv.baseUrl}/api/status`).then((r) => r.json())
    assert.equal(publicStatus.items.length, 1)
    assert.equal(publicStatus.items[0].name, 'API Health')

    // 9. Pause and resume work directly
    await fetch(`${srv.baseUrl}/api/monitors/${monitor.id}/pause`, { method: 'POST' })
    const monPaused = await fetch(`${srv.baseUrl}/api/monitors/${monitor.id}`).then((r) => r.json())
    assert.equal(monPaused.active, false)

    await fetch(`${srv.baseUrl}/api/monitors/${monitor.id}/resume`, { method: 'POST' })
    const monResumed = await fetch(`${srv.baseUrl}/api/monitors/${monitor.id}`).then((r) => r.json())
    assert.equal(monResumed.active, true)
  } finally {
    await srv.close()
  }
})

test('computeMonitorStats calculates uptime, p95 latency, and anomaly drift', () => {
  const now = Date.now()
  const results = []
  for (let i = 0; i < 10; i++) {
    results.push({
      ok: true,
      latencyMs: i === 9 ? 650 : 100 + (i % 3) * 5,
      checkedAt: new Date(now - (10 - i) * 60000).toISOString()
    })
  }
  const stats = computeMonitorStats(results, '24h', now)
  assert.equal(stats.uptimePct, 100)
  assert.equal(stats.p95LatencyMs, 650)
  assert.equal(stats.anomaly.detected, true)
})

test('Resend alert delivery uses the configured key and EMAIL_FROM sender', async () => {
  const originalFetch = globalThis.fetch
  let request
  globalThis.fetch = async (url, options) => {
    request = { url, options }
    return { ok: true, text: async () => '{"id":"email_test_123"}' }
  }

  try {
    const result = await sendMonitorAlert({
      type: 'down',
      monitor: { name: 'API Health', method: 'GET', url: 'https://api.example.com', alertEmail: 'ops@example.com' },
      incident: { failureCount: 3, startedAt: '2026-01-01T00:00:00.000Z' },
      config: { resendApiKey: 'test-resend-key', alertFromEmail: 'Tracebit <onboarding@resend.dev>' }
    })

    assert.equal(result.sent, true)
    assert.equal(result.mode, 'resend')
    assert.equal(result.messageId, 'email_test_123')
    assert.equal(request.url, 'https://api.resend.com/emails')
    assert.equal(request.options.headers.Authorization, 'Bearer test-resend-key')
    assert.deepEqual(JSON.parse(request.options.body), {
      from: 'Tracebit <onboarding@resend.dev>',
      to: ['ops@example.com'],
      subject: '[Tracebit] DOWN: API Health',
      text: 'Monitor "API Health" (GET https://api.example.com) is DOWN after 3 consecutive failures.\nLast error: Unexpected status\nStarted at: 2026-01-01T00:00:00.000Z'
    })
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Resend rejection logs provider details and remains retryable', async () => {
  const originalFetch = globalThis.fetch
  const originalConsoleError = console.error
  let loggedError
  globalThis.fetch = async () => ({
    ok: false,
    status: 403,
    text: async () => JSON.stringify({
      name: 'validation_error',
      message: 'The resend.dev domain can only send to the account email.'
    })
  })
  console.error = (...args) => {
    loggedError = args
  }

  try {
    const result = await sendMonitorAlert({
      type: 'down',
      monitor: { name: 'API Health', method: 'GET', url: 'https://api.example.com', alertEmail: 'ops@example.com' },
      incident: { failureCount: 3, startedAt: '2026-01-01T00:00:00.000Z' },
      config: { resendApiKey: 'test-resend-key', alertFromEmail: 'Tracebit <onboarding@resend.dev>' }
    })

    assert.deepEqual(result, { sent: false, reason: 'resend_403' })
    assert.deepEqual(loggedError, [
      'Resend alert failed:',
      403,
      'The resend.dev domain can only send to the account email.'
    ])
  } finally {
    globalThis.fetch = originalFetch
    console.error = originalConsoleError
  }
})

test('Resend alert without credentials is not reported as sent', async () => {
  const result = await sendMonitorAlert({
    type: 'down',
    monitor: { name: 'API Health', method: 'GET', url: 'https://api.example.com', alertEmail: 'ops@example.com' },
    incident: { failureCount: 3, startedAt: '2026-01-01T00:00:00.000Z' },
    config: { resendApiKey: '', alertFromEmail: 'Tracebit <onboarding@resend.dev>' }
  })

  assert.deepEqual(result, { sent: false, reason: 'not_configured' })
})

test('EMAIL_FROM takes precedence over the legacy ALERT_FROM_EMAIL setting', () => {
  const originalEmailFrom = process.env.EMAIL_FROM
  const originalAlertFrom = process.env.ALERT_FROM_EMAIL
  process.env.EMAIL_FROM = 'Tracebit <onboarding@resend.dev>'
  process.env.ALERT_FROM_EMAIL = 'legacy@example.com'

  try {
    assert.equal(getConfig().alertFromEmail, 'Tracebit <onboarding@resend.dev>')
  } finally {
    if (originalEmailFrom === undefined) delete process.env.EMAIL_FROM
    else process.env.EMAIL_FROM = originalEmailFrom
    if (originalAlertFrom === undefined) delete process.env.ALERT_FROM_EMAIL
    else process.env.ALERT_FROM_EMAIL = originalAlertFrom
  }
})

test('POST /api/cron/monitor-tick requires CRON_SECRET and runs due monitors', async () => {
  let called = 0
  const mockFetch = async (url) => {
    called += 1
    return {
      statusCode: 200,
      statusText: 'OK',
      headers: { 'content-type': 'application/json' },
      buffer: Buffer.from('{"ok":true}'),
      sizeBytes: 11,
      truncated: false,
      resolvedUrl: url
    }
  }

  const srv = await startTestServer({
    fetchFn: mockFetch,
    lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
    config: { cronSecret: 'test-cron-secret-value-123456' }
  })

  try {
    const monRes = await fetch(`${srv.baseUrl}/api/monitors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Cron Check', url: 'https://api.example.com/health', intervalSec: 60 })
    })
    assert.equal(monRes.status, 201)

    const unauth = await fetch(`${srv.baseUrl}/api/cron/monitor-tick`, { method: 'POST' })
    assert.equal(unauth.status, 401)
    assert.equal(called, 0)

    const wrong = await fetch(`${srv.baseUrl}/api/cron/monitor-tick`, {
      method: 'POST',
      headers: { Authorization: 'Bearer wrong-secret' }
    })
    assert.equal(wrong.status, 401)
    assert.equal(called, 0)

    const ok = await fetch(`${srv.baseUrl}/api/cron/monitor-tick`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-cron-secret-value-123456' }
    })
    assert.equal(ok.status, 200)
    const body = await ok.json()
    assert.equal(body.ok, true)
    assert.equal(body.checked, 1)
    assert.equal(called, 1)
  } finally {
    await srv.close()
  }
})
