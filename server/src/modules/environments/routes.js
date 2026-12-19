import { Router } from 'express'
import { environmentBodySchema } from './schema.js'
import { formatZodError } from '../../middleware/errorHandler.js'
import { encryptSecret, isEncrypted, MASK_VALUE } from '../../utils/crypto.js'

function maskEnv(env) {
  return {
    id: env.id,
    name: env.name,
    variables: (env.variables || []).map((v) => ({
      key: v.key,
      value: v.secret ? MASK_VALUE : v.value,
      secret: Boolean(v.secret)
    })),
    createdAt: env.createdAt,
    updatedAt: env.updatedAt
  }
}

function prepareVariables(variables, existingEnv, key) {
  const existingByKey = new Map((existingEnv?.variables || []).map((v) => [v.key, v]))
  return variables.map((v) => {
    if (!v.secret) return { key: v.key, value: v.value, secret: false }
    const prev = existingByKey.get(v.key)
    if (v.value === MASK_VALUE && prev && prev.secret && isEncrypted(prev.value)) {
      return { key: v.key, value: prev.value, secret: true }
    }
    return { key: v.key, value: encryptSecret(v.value, key), secret: true }
  })
}

export function createEnvironmentsRouter({ store, config }) {
  const router = Router()

  router.get('/', async (req, res) => {
    res.json((await store.listEnvironments(req.userId)).map(maskEnv))
  })

  router.post('/', async (req, res) => {
    const parsed = environmentBodySchema.safeParse(req.body)
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error))

    const existing = (await store.listEnvironments(req.userId)).find(
      (e) => e.name.toLowerCase() === parsed.data.name.toLowerCase()
    )
    if (existing) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'An environment with that name already exists.' } })
    }

    const variables = prepareVariables(parsed.data.variables, null, config.encryptionKey)
    const created = await store.createEnvironment(req.userId, { name: parsed.data.name, variables })
    res.status(201).json(maskEnv(created))
  })

  router.put('/:id', async (req, res) => {
    const parsed = environmentBodySchema.safeParse(req.body)
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error))

    const existing = await store.getEnvironment(req.userId, req.params.id)
    if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Environment not found.' } })

    const variables = prepareVariables(parsed.data.variables, existing, config.encryptionKey)
    const updated = await store.updateEnvironment(req.userId, req.params.id, { name: parsed.data.name, variables })
    res.json(maskEnv(updated))
  })

  router.delete('/:id', async (req, res) => {
    const ok = await store.deleteEnvironment(req.userId, req.params.id)
    if (!ok) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Environment not found.' } })
    res.status(204).end()
  })

  return router
}
