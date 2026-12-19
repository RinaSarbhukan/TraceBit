import { Router } from 'express'
import { detectRequestSchema } from './schema.js'
import { runDetectJob } from './service.js'
import { assertPublicUrl, safeFetch } from '../../utils/ssrf.js'
import { formatZodError } from '../../middleware/errorHandler.js'

export function createDetectRouter({ store, fetchFn = safeFetch, lookupFn }) {
  const router = Router()

  router.post('/', async (req, res, next) => {
    const parsed = detectRequestSchema.safeParse(req.body)
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error))

    try {
      await assertPublicUrl(parsed.data.url, lookupFn)
    } catch (err) {
      return next(err)
    }

    const job = await store.createDetectJob(req.userId, parsed.data)

    // Execute detection asynchronously within 30s budget
    setImmediate(() => {
      runDetectJob({ job, store, userId: req.userId, fetchFn })
        .catch((err) => console.error('Detection job failed:', err.message))
    })

    return res.status(202).json({ id: job.id, status: job.status })
  })

  router.get('/:id', async (req, res) => {
    const job = await store.getDetectJob(req.userId, req.params.id)
    if (!job) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Detection job not found.' } })
    return res.json({
      id: job.id,
      status: job.status,
      collectionId: job.collectionId,
      endpoints: job.endpoints,
      error: job.error
    })
  })

  return router
}
