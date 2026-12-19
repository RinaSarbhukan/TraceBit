import { Router } from 'express'
import {
  createCollectionSchema,
  updateCollectionSchema,
  saveRequestSchema,
  postmanImportSchema
} from './schema.js'
import { parsePostmanCollection, exportPostmanCollection } from './postman.js'
import { formatZodError } from '../../middleware/errorHandler.js'
import { encryptSecret, isEncrypted, MASK_VALUE } from '../../utils/crypto.js'

function sanitizeAuthForStorage(auth, existingAuth, key) {
  if (!auth || auth.type === 'none') return { type: 'none' }
  const next = { ...auth }
  const secretFields = ['token', 'password', 'value']
  for (const field of secretFields) {
    const val = next[field]
    if (val === MASK_VALUE && existingAuth && isEncrypted(existingAuth[field])) {
      next[field] = existingAuth[field]
    } else if (typeof val === 'string' && val && !val.includes('{{')) {
      next[field] = encryptSecret(val, key)
    }
  }
  return next
}

function maskAuthForResponse(auth) {
  if (!auth || auth.type === 'none') return { type: 'none' }
  const copy = { ...auth }
  for (const field of ['token', 'password', 'value']) {
    if (isEncrypted(copy[field])) {
      copy[field] = MASK_VALUE
    }
  }
  return copy
}

function serializeCollection(col) {
  return {
    id: col.id,
    name: col.name,
    source: col.source || 'manual',
    requests: (col.requests || []).map((r) => ({ ...r, auth: maskAuthForResponse(r.auth) })),
    updatedAt: col.updatedAt
  }
}

export function createCollectionsRouter({ store, config }) {
  const router = Router()

  router.get('/', async (req, res) => {
    res.json(await store.listCollections(req.userId))
  })

  router.post('/', async (req, res) => {
    const parsed = createCollectionSchema.safeParse(req.body)
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error))
    const col = await store.createCollection(req.userId, { name: parsed.data.name, source: 'manual' })
    res.status(201).json(serializeCollection(col))
  })

  router.post('/import', async (req, res) => {
    const parsed = postmanImportSchema.safeParse(req.body)
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error))
    const { name, requests } = parsePostmanCollection(parsed.data)
    const secured = requests.map((r) => ({
      ...r,
      auth: sanitizeAuthForStorage(r.auth, null, config.encryptionKey)
    }))
    const col = await store.createCollection(req.userId, { name, source: 'imported', requests: secured })
    res.status(201).json(serializeCollection(col))
  })

  router.get('/:id', async (req, res) => {
    const col = await store.getCollection(req.userId, req.params.id)
    if (!col) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Collection not found.' } })
    res.json(serializeCollection(col))
  })

  router.put('/:id', async (req, res) => {
    const parsed = updateCollectionSchema.safeParse(req.body)
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error))
    const col = await store.updateCollection(req.userId, req.params.id, parsed.data)
    if (!col) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Collection not found.' } })
    res.json(serializeCollection(col))
  })

  router.delete('/:id', async (req, res) => {
    const ok = await store.deleteCollection(req.userId, req.params.id)
    if (!ok) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Collection not found.' } })
    res.status(204).end()
  })

  router.get('/:id/export', async (req, res) => {
    const col = await store.getCollection(req.userId, req.params.id)
    if (!col) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Collection not found.' } })
    const exported = exportPostmanCollection(serializeCollection(col))
    const safeName = col.name.replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase() || 'collection'
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.postman_collection.json"`)
    res.json(exported)
  })

  router.post('/:id/requests', async (req, res) => {
    const parsed = saveRequestSchema.safeParse(req.body)
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error))
    const data = {
      ...parsed.data,
      auth: sanitizeAuthForStorage(parsed.data.auth, null, config.encryptionKey)
    }
    const result = await store.addRequest(req.userId, req.params.id, data)
    if (result.error === 'NOT_FOUND') {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Collection not found.' } })
    }
    if (result.error === 'LIMIT_EXCEEDED') {
      return res.status(400).json({ error: { code: 'LIMIT_EXCEEDED', message: 'Collection request limit (200) reached.' } })
    }
    res.status(201).json({ ...result.request, auth: maskAuthForResponse(result.request.auth) })
  })

  router.put('/:id/requests/:requestId', async (req, res) => {
    const parsed = saveRequestSchema.safeParse(req.body)
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error))
    const col = await store.getCollection(req.userId, req.params.id)
    const existing = col?.requests?.find((r) => r.id === req.params.requestId)
    const data = {
      ...parsed.data,
      auth: sanitizeAuthForStorage(parsed.data.auth, existing?.auth, config.encryptionKey)
    }
    const updated = await store.updateRequest(req.userId, req.params.id, req.params.requestId, data)
    if (!updated) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Request not found.' } })
    res.json({ ...updated, auth: maskAuthForResponse(updated.auth) })
  })

  router.delete('/:id/requests/:requestId', async (req, res) => {
    const ok = await store.deleteRequest(req.userId, req.params.id, req.params.requestId)
    if (!ok) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Request not found.' } })
    res.status(204).end()
  })

  return router
}
