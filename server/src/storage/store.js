import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

function emptyState() {
  return {
    users: [],
    legacyDataOwnerId: null,
    collections: [],
    environments: [],
    history: [],
    detectJobs: [],
    verifiedDomains: [],
    monitors: [],
    checkResults: [],
    incidents: []
  }
}

export class JsonStore {
  constructor(filePath) {
    this.filePath = filePath
    this.state = emptyState()
    this._load()
  }

  _load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8')
        const parsed = JSON.parse(raw)
        this.state = {
          users: Array.isArray(parsed.users) ? parsed.users : [],
          legacyDataOwnerId: parsed.legacyDataOwnerId || null,
          collections: Array.isArray(parsed.collections) ? parsed.collections : [],
          environments: Array.isArray(parsed.environments) ? parsed.environments : [],
          history: Array.isArray(parsed.history) ? parsed.history : [],
          detectJobs: Array.isArray(parsed.detectJobs) ? parsed.detectJobs : [],
          verifiedDomains: Array.isArray(parsed.verifiedDomains) ? parsed.verifiedDomains : [],
          monitors: Array.isArray(parsed.monitors) ? parsed.monitors : [],
          checkResults: Array.isArray(parsed.checkResults) ? parsed.checkResults : [],
          incidents: Array.isArray(parsed.incidents) ? parsed.incidents : []
        }
      } else {
        this._save()
      }
    } catch {
      this.state = emptyState()
    }
  }

  getUserById(id) {
    return this.state.users.find((user) => user.id === id) || null
  }

  getUserByEmail(email) {
    return this.state.users.find((user) => user.email === email) || null
  }

  createUser({ email, passwordHash }) {
    if (this.getUserByEmail(email)) return null
    const user = {
      id: crypto.randomUUID(),
      email,
      passwordHash,
      createdAt: new Date().toISOString()
    }
    this.state.users.push(user)
    this._save()
    return user
  }

  claimLegacyData(userId) {
    if (this.state.legacyDataOwnerId) return false
    this.state.legacyDataOwnerId = userId
    for (const name of [
      'collections',
      'environments',
      'history',
      'detectJobs',
      'verifiedDomains',
      'monitors',
      'checkResults',
      'incidents'
    ]) {
      for (const record of this.state[name]) {
        if (record.userId === 'local-user') record.userId = userId
      }
    }
    this._save()
    return true
  }

  _save() {
    try {
      const dir = path.dirname(this.filePath)
      fs.mkdirSync(dir, { recursive: true })
      const tmp = `${this.filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8')
      fs.renameSync(tmp, this.filePath)
    } catch (err) {
      console.error('Failed to persist store:', err.message)
    }
  }

  // Collections
  listCollections(userId) {
    return this.state.collections
      .filter((c) => c.userId === userId)
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
      .map((c) => ({
        id: c.id,
        name: c.name,
        source: c.source || 'manual',
        requestCount: c.requests.length,
        updatedAt: c.updatedAt
      }))
  }

  getCollection(userId, id) {
    return this.state.collections.find((c) => c.userId === userId && c.id === id) || null
  }

  createCollection(userId, { name, source = 'manual', requests = [] }) {
    const now = new Date().toISOString()
    const col = {
      id: crypto.randomUUID(),
      userId,
      name,
      source,
      requests: requests.slice(0, 200).map((r, idx) => ({
        ...r,
        id: r.id || crypto.randomUUID(),
        order: r.order ?? idx
      })),
      createdAt: now,
      updatedAt: now
    }
    this.state.collections.push(col)
    this._save()
    return col
  }

  updateCollection(userId, id, { name }) {
    const col = this.getCollection(userId, id)
    if (!col) return null
    col.name = name
    col.updatedAt = new Date().toISOString()
    this._save()
    return col
  }

  deleteCollection(userId, id) {
    const idx = this.state.collections.findIndex((c) => c.userId === userId && c.id === id)
    if (idx === -1) return false
    this.state.collections.splice(idx, 1)
    this._save()
    return true
  }

  addRequest(userId, collectionId, reqData) {
    const col = this.getCollection(userId, collectionId)
    if (!col) return { error: 'NOT_FOUND' }
    if (col.requests.length >= 200) return { error: 'LIMIT_EXCEEDED' }
    const saved = {
      ...reqData,
      id: crypto.randomUUID(),
      order: col.requests.length
    }
    col.requests.push(saved)
    col.updatedAt = new Date().toISOString()
    this._save()
    return { request: saved }
  }

  updateRequest(userId, collectionId, requestId, reqData) {
    const col = this.getCollection(userId, collectionId)
    if (!col) return null
    const idx = col.requests.findIndex((r) => r.id === requestId)
    if (idx === -1) return null
    const updated = { ...col.requests[idx], ...reqData, id: requestId }
    col.requests[idx] = updated
    col.updatedAt = new Date().toISOString()
    this._save()
    return updated
  }

  deleteRequest(userId, collectionId, requestId) {
    const col = this.getCollection(userId, collectionId)
    if (!col) return false
    const idx = col.requests.findIndex((r) => r.id === requestId)
    if (idx === -1) return false
    col.requests.splice(idx, 1)
    col.updatedAt = new Date().toISOString()
    this._save()
    return true
  }

  // Environments
  listEnvironments(userId) {
    return this.state.environments.filter((e) => e.userId === userId)
  }

  getEnvironment(userId, id) {
    return this.state.environments.find((e) => e.userId === userId && e.id === id) || null
  }

  createEnvironment(userId, { name, variables = [] }) {
    const now = new Date().toISOString()
    const env = {
      id: crypto.randomUUID(),
      userId,
      name,
      variables,
      createdAt: now,
      updatedAt: now
    }
    this.state.environments.push(env)
    this._save()
    return env
  }

  updateEnvironment(userId, id, { name, variables }) {
    const env = this.getEnvironment(userId, id)
    if (!env) return null
    env.name = name
    env.variables = variables
    env.updatedAt = new Date().toISOString()
    this._save()
    return env
  }

  deleteEnvironment(userId, id) {
    const idx = this.state.environments.findIndex((e) => e.userId === userId && e.id === id)
    if (idx === -1) return false
    this.state.environments.splice(idx, 1)
    this._save()
    return true
  }

  // History
  listHistory(userId, limit = 50) {
    return this.state.history.filter((h) => h.userId === userId).slice(0, limit)
  }

  addHistory(userId, entry) {
    const item = {
      id: crypto.randomUUID(),
      userId,
      method: entry.method,
      url: entry.url,
      status: entry.status,
      durationMs: entry.durationMs,
      createdAt: new Date().toISOString()
    }
    this.state.history.unshift(item)
    const userItems = this.state.history.filter((h) => h.userId === userId)
    if (userItems.length > 50) {
      const dropIds = new Set(userItems.slice(50).map((h) => h.id))
      this.state.history = this.state.history.filter((h) => !dropIds.has(h.id))
    }
    this._save()
    return item
  }

  clearHistory(userId) {
    this.state.history = this.state.history.filter((h) => h.userId !== userId)
    this._save()
  }

  // Detect jobs
  createDetectJob(userId, { url, useAi = false, createCollection = true }) {
    const job = {
      id: crypto.randomUUID(),
      userId,
      url,
      useAi,
      createCollection,
      status: 'detecting',
      endpoints: [],
      collectionId: null,
      error: null,
      createdAt: new Date().toISOString()
    }
    this.state.detectJobs.unshift(job)
    if (this.state.detectJobs.length > 100) this.state.detectJobs.length = 100
    this._save()
    return job
  }

  getDetectJob(userId, id) {
    return this.state.detectJobs.find((j) => j.userId === userId && j.id === id) || null
  }

  updateDetectJob(id, patch) {
    const job = this.state.detectJobs.find((j) => j.id === id)
    if (!job) return null
    Object.assign(job, patch)
    this._save()
    return job
  }

  // Verified Domains
  listDomains(userId) {
    return this.state.verifiedDomains
      .filter((d) => d.userId === userId)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  }

  getDomain(userId, id) {
    return this.state.verifiedDomains.find((d) => d.userId === userId && d.id === id) || null
  }

  findDomainByHost(userId, domain) {
    const lower = domain.toLowerCase()
    return this.state.verifiedDomains.find((d) => d.userId === userId && d.domain === lower) || null
  }

  isHostnameVerified(userId, hostname) {
    const host = String(hostname || '').toLowerCase().replace(/\.$/, '')
    return this.state.verifiedDomains.some(
      (d) =>
        d.userId === userId &&
        d.status === 'verified' &&
        (host === d.domain || host.endsWith(`.${d.domain}`))
    )
  }

  createDomain(userId, domain) {
    const now = new Date().toISOString()
    const record = {
      id: crypto.randomUUID(),
      userId,
      domain: domain.toLowerCase(),
      token: crypto.randomBytes(16).toString('hex'),
      status: 'pending',
      method: null,
      verifiedAt: null,
      createdAt: now,
      updatedAt: now
    }
    this.state.verifiedDomains.push(record)
    this._save()
    return record
  }

  updateDomain(userId, id, patch) {
    const dom = this.getDomain(userId, id)
    if (!dom) return null
    Object.assign(dom, patch, { updatedAt: new Date().toISOString() })
    this._save()
    return dom
  }

  deleteDomain(userId, id) {
    const idx = this.state.verifiedDomains.findIndex((d) => d.userId === userId && d.id === id)
    if (idx === -1) return false
    const removed = this.state.verifiedDomains[idx]
    this.state.verifiedDomains.splice(idx, 1)
    // Pause monitors targeting this domain (DB Schema §3)
    for (const mon of this.state.monitors) {
      if (mon.userId !== userId) continue
      try {
        const h = new URL(mon.url).hostname.toLowerCase()
        if ((h === removed.domain || h.endsWith(`.${removed.domain}`)) && !this.isHostnameVerified(userId, h)) {
          mon.active = false
        }
      } catch {
        // ignore invalid url
      }
    }
    this._save()
    return true
  }

  // Monitors
  listMonitors(userId) {
    return this.state.monitors
      .filter((m) => m.userId === userId)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  }

  listPublicMonitors() {
    return this.state.monitors.filter((m) => m.publicStatus === true)
  }

  getMonitor(userId, id) {
    return this.state.monitors.find((m) => m.userId === userId && m.id === id) || null
  }

  getMonitorById(id) {
    return this.state.monitors.find((m) => m.id === id) || null
  }

  createMonitor(userId, data) {
    const now = new Date().toISOString()
    const monitor = {
      id: crypto.randomUUID(),
      userId,
      name: data.name,
      url: data.url,
      method: data.method || 'GET',
      headers: data.headers || [],
      expectedStatus: data.expectedStatus ?? 200,
      timeoutMs: data.timeoutMs ?? 10000,
      intervalSec: data.intervalSec ?? 300,
      alertEmail: data.alertEmail || '',
      publicStatus: Boolean(data.publicStatus),
      active: true,
      status: 'pending',
      nextRunAt: now,
      lockedUntil: new Date(0).toISOString(),
      consecutiveFailures: 0,
      openIncidentId: null,
      lastCheckedAt: null,
      lastLatencyMs: null,
      lastAlertAt: null,
      createdAt: now,
      updatedAt: now
    }
    this.state.monitors.push(monitor)
    this._save()
    return monitor
  }

  updateMonitor(userId, id, patch) {
    const mon = this.getMonitor(userId, id)
    if (!mon) return null
    Object.assign(mon, patch, { updatedAt: new Date().toISOString() })
    this._save()
    return mon
  }

  updateMonitorInternal(id, patch) {
    const mon = this.getMonitorById(id)
    if (!mon) return null
    Object.assign(mon, patch, { updatedAt: new Date().toISOString() })
    this._save()
    return mon
  }

  deleteMonitor(userId, id) {
    const idx = this.state.monitors.findIndex((m) => m.userId === userId && m.id === id)
    if (idx === -1) return false
    this.state.monitors.splice(idx, 1)
    this.state.checkResults = this.state.checkResults.filter((r) => r.monitorId !== id)
    this.state.incidents = this.state.incidents.filter((inc) => inc.monitorId !== id)
    this._save()
    return true
  }

  // Atomic claim matching TDD §7: active && nextRunAt <= now && lockedUntil < now
  claimDueMonitor(nowMs = Date.now(), lockDurationMs = 30000) {
    const candidates = this.state.monitors
      .filter(
        (m) =>
          m.active === true &&
          new Date(m.nextRunAt).getTime() <= nowMs &&
          new Date(m.lockedUntil).getTime() < nowMs
      )
      .sort((a, b) => new Date(a.nextRunAt).getTime() - new Date(b.nextRunAt).getTime())

    if (candidates.length === 0) return null
    const chosen = candidates[0]
    chosen.lockedUntil = new Date(nowMs + lockDurationMs).toISOString()
    this._save()
    return chosen
  }

  // Check Results (30-day TTL pruning)
  addCheckResult({ monitorId, userId, ok, statusCode, latencyMs, error, checkedAt }) {
    const item = {
      id: crypto.randomUUID(),
      monitorId,
      userId,
      ok: Boolean(ok),
      statusCode: statusCode ?? null,
      latencyMs: latencyMs ?? 0,
      error: error || null,
      checkedAt: checkedAt || new Date().toISOString()
    }
    this.state.checkResults.unshift(item)
    const cutoffMs = Date.now() - 30 * 24 * 60 * 60 * 1000
    if (this.state.checkResults.length > 5000) {
      this.state.checkResults = this.state.checkResults.filter(
        (r) => new Date(r.checkedAt).getTime() >= cutoffMs
      )
      if (this.state.checkResults.length > 5000) this.state.checkResults.length = 5000
    }
    this._save()
    return item
  }

  listCheckResults(monitorId, { from, to, limit = 50, cursor } = {}) {
    let rows = this.state.checkResults.filter((r) => r.monitorId === monitorId)
    if (from) {
      const fromMs = new Date(from).getTime()
      rows = rows.filter((r) => new Date(r.checkedAt).getTime() >= fromMs)
    }
    if (to) {
      const toMs = new Date(to).getTime()
      rows = rows.filter((r) => new Date(r.checkedAt).getTime() <= toMs)
    }
    rows.sort((a, b) => String(b.checkedAt).localeCompare(String(a.checkedAt)))
    let startIdx = 0
    if (cursor) {
      const foundIdx = rows.findIndex((r) => r.id === cursor)
      if (foundIdx >= 0) startIdx = foundIdx + 1
    }
    const page = rows.slice(startIdx, startIdx + limit)
    const nextCursor = startIdx + limit < rows.length && page.length > 0 ? page[page.length - 1].id : null
    return { items: page, nextCursor }
  }

  // Incidents
  getOpenIncident(monitorId) {
    return this.state.incidents.find((inc) => inc.monitorId === monitorId && inc.isOpen === true) || null
  }

  createIncident({ monitorId, userId, failureCount, lastError }) {
    const existing = this.getOpenIncident(monitorId)
    if (existing) return existing
    const incident = {
      id: crypto.randomUUID(),
      monitorId,
      userId,
      isOpen: true,
      startedAt: new Date().toISOString(),
      resolvedAt: null,
      failureCount: failureCount ?? 3,
      lastError: lastError || null,
      downEmailSentAt: null,
      recoveryEmailSentAt: null
    }
    this.state.incidents.unshift(incident)
    this._save()
    return incident
  }

  updateIncident(id, patch) {
    const inc = this.state.incidents.find((i) => i.id === id)
    if (!inc) return null
    Object.assign(inc, patch)
    this._save()
    return inc
  }

  listIncidents(monitorId, { limit = 20, cursor } = {}) {
    const rows = this.state.incidents
      .filter((i) => i.monitorId === monitorId)
      .sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)))
    let startIdx = 0
    if (cursor) {
      const foundIdx = rows.findIndex((i) => i.id === cursor)
      if (foundIdx >= 0) startIdx = foundIdx + 1
    }
    const page = rows.slice(startIdx, startIdx + limit)
    const nextCursor = startIdx + limit < rows.length && page.length > 0 ? page[page.length - 1].id : null
    return { items: page, nextCursor }
  }
}
