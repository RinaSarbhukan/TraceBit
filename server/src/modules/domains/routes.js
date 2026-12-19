import { Router } from 'express'
import { createDomainSchema } from './schema.js'
import { serializeDomain, verifyDomainOwnership } from './service.js'
import { formatZodError } from '../../middleware/errorHandler.js'
import { assertPublicUrl, safeFetch } from '../../utils/ssrf.js'

export function createDomainsRouter({ store, resolveTxtFn, fetchFn = safeFetch, lookupFn }) {
  const router = Router()

  router.get('/', async (req, res) => {
    res.json((await store.listDomains(req.userId)).map(serializeDomain))
  })

  router.post('/', async (req, res, next) => {
    const parsed = createDomainSchema.safeParse(req.body)
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error))

    const existing = await store.findDomainByHost(req.userId, parsed.data.domain)
    if (existing) {
      return res.status(200).json(serializeDomain(existing))
    }

    try {
      await assertPublicUrl(`https://${parsed.data.domain}`, lookupFn)
    } catch (err) {
      if (err.code === 'BLOCKED_TARGET') return next(err)
      // Allow adding domains even before DNS resolves publicly unless explicitly blocked
    }

    const created = await store.createDomain(req.userId, parsed.data.domain)
    res.status(201).json(serializeDomain(created))
  })

  router.post('/:id/verify', async (req, res) => {
    const dom = await store.getDomain(req.userId, req.params.id)
    if (!dom) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Domain not found.' } })

    const result = await verifyDomainOwnership(dom, { resolveTxtFn, fetchFn })
    if (result.verified) {
      const updated = await store.updateDomain(req.userId, dom.id, {
        status: 'verified',
        method: result.method,
        verifiedAt: new Date().toISOString()
      })
      return res.json({ status: 'verified', method: updated.method, verifiedAt: updated.verifiedAt })
    }
    return res.json({ status: 'pending', reason: result.reason })
  })

  router.delete('/:id', async (req, res) => {
    const ok = await store.deleteDomain(req.userId, req.params.id)
    if (!ok) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Domain not found.' } })
    res.status(204).end()
  })

  return router
}
