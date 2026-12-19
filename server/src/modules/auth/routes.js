import { Router } from 'express'
import { z } from 'zod'
import { formatZodError } from '../../middleware/errorHandler.js'
import { createAccessToken, hashPassword, verifyPassword } from '../../utils/auth.js'

const emailSchema = z.string().trim().email().max(254).transform((email) => email.toLowerCase())
const registerSchema = z.object({
  email: emailSchema,
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128)
})
const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128)
})

function serializeUser(user) {
  return { id: user.id, email: user.email, createdAt: user.createdAt }
}

export function createAuthRouter({ store, jwtSecret }) {
  const router = Router()

  router.post('/register', async (req, res) => {
    const parsed = registerSchema.safeParse(req.body)
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error))
    const passwordHash = await hashPassword(parsed.data.password)
    const user = await store.createUser({ email: parsed.data.email, passwordHash })
    if (!user) {
      return res.status(409).json({
        error: { code: 'CONFLICT', message: 'An account with this email already exists.' }
      })
    }
    return res.status(201).json({
      token: createAccessToken(user.id, jwtSecret),
      user: serializeUser(user)
    })
  })

  router.post('/login', async (req, res) => {
    const parsed = loginSchema.safeParse(req.body)
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error))
    const user = await store.getUserByEmail(parsed.data.email)
    const validPassword = await verifyPassword(parsed.data.password, user?.passwordHash)
    if (!user || !validPassword) {
      return res.status(401).json({
        error: { code: 'UNAUTHENTICATED', message: 'Email or password is incorrect.' }
      })
    }
    return res.json({
      token: createAccessToken(user.id, jwtSecret),
      user: serializeUser(user)
    })
  })

  return router
}
