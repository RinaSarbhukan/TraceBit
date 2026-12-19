import { verifyAccessToken } from '../utils/auth.js'

function unauthorized(res) {
  return res.status(401).json({
    error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' }
  })
}

export function createJwtAuthMiddleware({ store, jwtSecret }) {
  return async function requireJwtAuthentication(req, res, next) {
    const authorization = req.get('authorization') || ''
    const match = /^Bearer\s+(\S+)$/i.exec(authorization)
    if (!match) return unauthorized(res)

    const userId = verifyAccessToken(match[1], jwtSecret)
    if (!userId) return unauthorized(res)

    try {
      const user = await store.getUserById(userId)
      if (!user) return unauthorized(res)
      req.userId = user.id
      req.userEmail = user.email
      return next()
    } catch (error) {
      return next(error)
    }
  }
}
