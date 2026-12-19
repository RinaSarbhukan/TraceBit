import { Router } from 'express'

export function createHistoryRouter({ store }) {
  const router = Router()

  router.get('/', async (req, res) => {
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 50))
    res.json({ items: await store.listHistory(req.userId, limit), nextCursor: null })
  })

  router.delete('/', async (req, res) => {
    await store.clearHistory(req.userId)
    res.status(204).end()
  })

  return router
}
