import crypto from 'node:crypto'

export class MongoStore {
  constructor(db) {
    this.storageType = 'mongodb'
    this.collections = {
      users: db.collection('users'),
      appMeta: db.collection('appmeta'),
      collections: db.collection('collections'),
      environments: db.collection('environments'),
      history: db.collection('history'),
      detectJobs: db.collection('detectjobs'),
      verifiedDomains: db.collection('verifieddomains'),
      monitors: db.collection('monitors'),
      checkResults: db.collection('checkresults'),
      incidents: db.collection('incidents')
    }
  }

  async ensureIndexes() {
    await Promise.all([
      this.collections.users.createIndex({ email: 1 }, { unique: true }),
      this.collections.collections.createIndex({ userId: 1, updatedAt: -1 }),
      this.collections.environments.createIndex({ userId: 1, name: 1 }, { unique: true }),
      this.collections.history.createIndex({ userId: 1, createdAt: -1 }),
      this.collections.history.createIndex({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 }),
      this.collections.detectJobs.createIndex({ userId: 1, createdAt: -1 }),
      this.collections.detectJobs.createIndex({ createdAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 }),
      this.collections.verifiedDomains.createIndex({ userId: 1, domain: 1 }, { unique: true }),
      this.collections.monitors.createIndex({ active: 1, nextRunAt: 1, lockedUntil: 1 }),
      this.collections.monitors.createIndex({ userId: 1, createdAt: -1 }),
      this.collections.checkResults.createIndex({ monitorId: 1, checkedAt: -1 }),
      this.collections.checkResults.createIndex({ checkedAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 }),
      this.collections.incidents.createIndex({ monitorId: 1, startedAt: -1 }),
      this.collections.incidents.createIndex(
        { monitorId: 1 },
        { unique: true, partialFilterExpression: { isOpen: true } }
      )
    ])
  }

  getUserById(id) {
    return this.collections.users.findOne({ id })
  }

  getUserByEmail(email) {
    return this.collections.users.findOne({ email })
  }

  async createUser({ email, passwordHash }) {
    const user = {
      id: crypto.randomUUID(),
      email,
      passwordHash,
      createdAt: new Date().toISOString()
    }
    try {
      await this.collections.users.insertOne(user)
      return user
    } catch (error) {
      if (error.code === 11000) return null
      throw error
    }
  }

  async claimLegacyData(userId) {
    let claim
    try {
      claim = await this.collections.appMeta.findOneAndUpdate(
        { _id: 'legacy-data-owner', ownerId: { $exists: false } },
        { $set: { ownerId: userId } },
        { upsert: true, returnDocument: 'after' }
      )
    } catch (error) {
      if (error.code === 11000) return false
      throw error
    }
    const metadata = claim?.value || claim
    if (metadata?.ownerId !== userId) return false

    await Promise.all([
      this.collections.collections.updateMany({ userId: 'local-user' }, { $set: { userId } }),
      this.collections.environments.updateMany({ userId: 'local-user' }, { $set: { userId } }),
      this.collections.history.updateMany({ userId: 'local-user' }, { $set: { userId } }),
      this.collections.detectJobs.updateMany({ userId: 'local-user' }, { $set: { userId } }),
      this.collections.verifiedDomains.updateMany({ userId: 'local-user' }, { $set: { userId } }),
      this.collections.monitors.updateMany({ userId: 'local-user' }, { $set: { userId } }),
      this.collections.checkResults.updateMany({ userId: 'local-user' }, { $set: { userId } }),
      this.collections.incidents.updateMany({ userId: 'local-user' }, { $set: { userId } })
    ])
    return true
  }

  async listCollections(userId) {
    const rows = await this.collections.collections
      .find({ userId })
      .sort({ updatedAt: -1 })
      .toArray()
    return rows.map((c) => ({
      id: c.id,
      name: c.name,
      source: c.source || 'manual',
      requestCount: (c.requests || []).length,
      updatedAt: c.updatedAt
    }))
  }

  getCollection(userId, id) {
    return this.collections.collections.findOne({ userId, id })
  }

  async createCollection(userId, { name, source = 'manual', requests = [] }) {
    const now = new Date().toISOString()
    const collection = {
      id: crypto.randomUUID(),
      userId,
      name,
      source,
      requests: requests.slice(0, 200).map((request, idx) => ({
        ...request,
        id: request.id || crypto.randomUUID(),
        order: request.order ?? idx
      })),
      createdAt: now,
      updatedAt: now
    }
    await this.collections.collections.insertOne(collection)
    return collection
  }

  async updateCollection(userId, id, { name }) {
    return this.collections.collections.findOneAndUpdate(
      { userId, id },
      { $set: { name, updatedAt: new Date().toISOString() } },
      { returnDocument: 'after' }
    )
  }

  async deleteCollection(userId, id) {
    const result = await this.collections.collections.deleteOne({ userId, id })
    return result.deletedCount > 0
  }

  async addRequest(userId, collectionId, requestData) {
    const collection = await this.getCollection(userId, collectionId)
    if (!collection) return { error: 'NOT_FOUND' }
    if (collection.requests.length >= 200) return { error: 'LIMIT_EXCEEDED' }
    const request = {
      ...requestData,
      id: crypto.randomUUID(),
      order: collection.requests.length
    }
    const result = await this.collections.collections.updateOne(
      { userId, id: collectionId, 'requests.199': { $exists: false } },
      { $push: { requests: request }, $set: { updatedAt: new Date().toISOString() } }
    )
    if (!result.modifiedCount) {
      const current = await this.getCollection(userId, collectionId)
      return current ? { error: 'LIMIT_EXCEEDED' } : { error: 'NOT_FOUND' }
    }
    return { request }
  }

  async updateRequest(userId, collectionId, requestId, requestData) {
    const collection = await this.getCollection(userId, collectionId)
    if (!collection) return null
    const index = collection.requests.findIndex((request) => request.id === requestId)
    if (index === -1) return null
    const updated = { ...collection.requests[index], ...requestData, id: requestId }
    const key = `requests.${index}`
    await this.collections.collections.updateOne(
      { userId, id: collectionId, [`${key}.id`]: requestId },
      { $set: { [key]: updated, updatedAt: new Date().toISOString() } }
    )
    return updated
  }

  async deleteRequest(userId, collectionId, requestId) {
    const result = await this.collections.collections.updateOne(
      { userId, id: collectionId },
      { $pull: { requests: { id: requestId } }, $set: { updatedAt: new Date().toISOString() } }
    )
    return result.modifiedCount > 0
  }

  listEnvironments(userId) {
    return this.collections.environments.find({ userId }).toArray()
  }

  getEnvironment(userId, id) {
    return this.collections.environments.findOne({ userId, id })
  }

  async createEnvironment(userId, { name, variables = [] }) {
    const now = new Date().toISOString()
    const environment = {
      id: crypto.randomUUID(),
      userId,
      name,
      variables,
      createdAt: now,
      updatedAt: now
    }
    await this.collections.environments.insertOne(environment)
    return environment
  }

  async updateEnvironment(userId, id, { name, variables }) {
    return this.collections.environments.findOneAndUpdate(
      { userId, id },
      { $set: { name, variables, updatedAt: new Date().toISOString() } },
      { returnDocument: 'after' }
    )
  }

  async deleteEnvironment(userId, id) {
    const result = await this.collections.environments.deleteOne({ userId, id })
    return result.deletedCount > 0
  }

  listHistory(userId, limit = 50) {
    return this.collections.history.find({ userId }).sort({ createdAt: -1 }).limit(limit).toArray()
  }

  async addHistory(userId, entry) {
    const item = {
      id: crypto.randomUUID(),
      userId,
      method: entry.method,
      url: entry.url,
      status: entry.status,
      durationMs: entry.durationMs,
      createdAt: new Date()
    }
    await this.collections.history.insertOne(item)
    return item
  }

  async clearHistory(userId) {
    await this.collections.history.deleteMany({ userId })
  }

  async createDetectJob(userId, { url, useAi = false, createCollection = true }) {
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
      createdAt: new Date()
    }
    await this.collections.detectJobs.insertOne(job)
    return job
  }

  getDetectJob(userId, id) {
    return this.collections.detectJobs.findOne({ userId, id })
  }

  async updateDetectJob(id, patch) {
    return this.collections.detectJobs.findOneAndUpdate(
      { id },
      { $set: patch },
      { returnDocument: 'after' }
    )
  }

  listDomains(userId) {
    return this.collections.verifiedDomains.find({ userId }).sort({ createdAt: -1 }).toArray()
  }

  getDomain(userId, id) {
    return this.collections.verifiedDomains.findOne({ userId, id })
  }

  findDomainByHost(userId, domain) {
    return this.collections.verifiedDomains.findOne({ userId, domain: domain.toLowerCase() })
  }

  async isHostnameVerified(userId, hostname) {
    const host = String(hostname || '').toLowerCase().replace(/\.$/, '')
    const domains = await this.collections.verifiedDomains
      .find({ userId, status: 'verified' }, { projection: { domain: 1 } })
      .toArray()
    return domains.some((domain) => host === domain.domain || host.endsWith(`.${domain.domain}`))
  }

  async createDomain(userId, domain) {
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
    await this.collections.verifiedDomains.insertOne(record)
    return record
  }

  async updateDomain(userId, id, patch) {
    return this.collections.verifiedDomains.findOneAndUpdate(
      { userId, id },
      { $set: { ...patch, updatedAt: new Date().toISOString() } },
      { returnDocument: 'after' }
    )
  }

  async deleteDomain(userId, id) {
    const domain = await this.getDomain(userId, id)
    if (!domain) return false
    await this.collections.verifiedDomains.deleteOne({ userId, id })
    const monitors = await this.collections.monitors.find({ userId }).toArray()
    const verifiedDomains = await this.collections.verifiedDomains
      .find({ userId, status: 'verified' }, { projection: { domain: 1 } })
      .toArray()
    const affectedIds = monitors.filter((monitor) => {
      try {
        const host = new URL(monitor.url).hostname.toLowerCase()
        return (host === domain.domain || host.endsWith(`.${domain.domain}`)) &&
          !verifiedDomains.some((verified) =>
            host === verified.domain || host.endsWith(`.${verified.domain}`)
          )
      } catch {
        return false
      }
    }).map((monitor) => monitor.id)
    if (affectedIds.length) {
      await this.collections.monitors.updateMany(
        { userId, id: { $in: affectedIds } },
        { $set: { active: false, updatedAt: new Date().toISOString() } }
      )
    }
    return true
  }

  listMonitors(userId) {
    return this.collections.monitors.find({ userId }).sort({ createdAt: -1 }).toArray()
  }

  listPublicMonitors() {
    return this.collections.monitors.find({ publicStatus: true }).toArray()
  }

  getMonitor(userId, id) {
    return this.collections.monitors.findOne({ userId, id })
  }

  getMonitorById(id) {
    return this.collections.monitors.findOne({ id })
  }

  async createMonitor(userId, data) {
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
    await this.collections.monitors.insertOne(monitor)
    return monitor
  }

  async updateMonitor(userId, id, patch) {
    return this.collections.monitors.findOneAndUpdate(
      { userId, id },
      { $set: { ...patch, updatedAt: new Date().toISOString() } },
      { returnDocument: 'after' }
    )
  }

  async updateMonitorInternal(id, patch) {
    return this.collections.monitors.findOneAndUpdate(
      { id },
      { $set: { ...patch, updatedAt: new Date().toISOString() } },
      { returnDocument: 'after' }
    )
  }

  async deleteMonitor(userId, id) {
    const result = await this.collections.monitors.deleteOne({ userId, id })
    if (!result.deletedCount) return false
    await Promise.all([
      this.collections.checkResults.deleteMany({ monitorId: id }),
      this.collections.incidents.deleteMany({ monitorId: id })
    ])
    return true
  }

  claimDueMonitor(nowMs = Date.now(), lockDurationMs = 30000) {
    const now = new Date(nowMs).toISOString()
    return this.collections.monitors.findOneAndUpdate(
      { active: true, nextRunAt: { $lte: now }, lockedUntil: { $lt: now } },
      { $set: { lockedUntil: new Date(nowMs + lockDurationMs).toISOString() } },
      { sort: { nextRunAt: 1 }, returnDocument: 'after' }
    )
  }

  async addCheckResult({ monitorId, userId, ok, statusCode, latencyMs, error, checkedAt }) {
    const item = {
      id: crypto.randomUUID(),
      monitorId,
      userId,
      ok: Boolean(ok),
      statusCode: statusCode ?? null,
      latencyMs: latencyMs ?? 0,
      error: error || null,
      checkedAt: checkedAt ? new Date(checkedAt) : new Date()
    }
    await this.collections.checkResults.insertOne(item)
    return item
  }

  async listCheckResults(monitorId, { from, to, limit = 50, cursor } = {}) {
    const conditions = [{ monitorId }]
    if (from || to) {
      const checkedAt = {}
      if (from) checkedAt.$gte = new Date(from)
      if (to) checkedAt.$lte = new Date(to)
      conditions.push({ checkedAt })
    }
    if (cursor) {
      const cursorRow = await this.collections.checkResults.findOne(
        { monitorId, id: cursor },
        { projection: { checkedAt: 1 } }
      )
      if (cursorRow) {
        conditions.push({
          $or: [
            { checkedAt: { $lt: cursorRow.checkedAt } },
            { checkedAt: cursorRow.checkedAt, id: { $lt: cursor } }
          ]
        })
      }
    }
    const rows = await this.collections.checkResults
      .find({ $and: conditions })
      .sort({ checkedAt: -1, id: -1 })
      .limit(limit + 1)
      .toArray()
    const hasMore = rows.length > limit
    const items = rows.slice(0, limit)
    return {
      items,
      nextCursor: hasMore && items.length ? items[items.length - 1].id : null
    }
  }

  getOpenIncident(monitorId) {
    return this.collections.incidents.findOne({ monitorId, isOpen: true })
  }

  async createIncident({ monitorId, userId, failureCount, lastError }) {
    const existing = await this.getOpenIncident(monitorId)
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
    try {
      await this.collections.incidents.insertOne(incident)
      return incident
    } catch (error) {
      if (error.code !== 11000) throw error
      return this.getOpenIncident(monitorId)
    }
  }

  async updateIncident(id, patch) {
    return this.collections.incidents.findOneAndUpdate(
      { id },
      { $set: patch },
      { returnDocument: 'after' }
    )
  }

  async listIncidents(monitorId, { limit = 20, cursor } = {}) {
    const conditions = [{ monitorId }]
    if (cursor) {
      const cursorRow = await this.collections.incidents.findOne(
        { monitorId, id: cursor },
        { projection: { startedAt: 1 } }
      )
      if (cursorRow) {
        conditions.push({
          $or: [
            { startedAt: { $lt: cursorRow.startedAt } },
            { startedAt: cursorRow.startedAt, id: { $lt: cursor } }
          ]
        })
      }
    }
    const rows = await this.collections.incidents
      .find({ $and: conditions })
      .sort({ startedAt: -1, id: -1 })
      .limit(limit + 1)
      .toArray()
    const hasMore = rows.length > limit
    const items = rows.slice(0, limit)
    return {
      items,
      nextCursor: hasMore && items.length ? items[items.length - 1].id : null
    }
  }
}
