import { clerkClient as defaultClerkClient, getAuth as defaultGetAuth } from '@clerk/express'

function unauthorized(res) {
  return res.status(401).json({
    error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' }
  })
}

export function createClerkAuthMiddleware({
  store,
  clerkClient = defaultClerkClient,
  getAuthFn = defaultGetAuth
}) {
  return async function requireClerkAuthentication(req, res, next) {
    const auth = getAuthFn(req)
    if (!auth.isAuthenticated || !auth.userId) return unauthorized(res)

    try {
      let user = await store.getUserByClerkId(auth.userId)
      if (!user) {
        const clerkUser = await clerkClient.users.getUser(auth.userId)
        const primaryEmail = clerkUser.emailAddresses.find(
          (address) => address.id === clerkUser.primaryEmailAddressId
        )
        if (!primaryEmail || primaryEmail.verification?.status !== 'verified') {
          return res.status(403).json({
            error: { code: 'EMAIL_NOT_VERIFIED', message: 'Verify your primary email before continuing.' }
          })
        }

        const email = primaryEmail.emailAddress.toLowerCase()
        const existingUser = await store.getUserByEmail(email)
        if (existingUser) {
          user = await store.linkClerkUser(existingUser.id, auth.userId)
          if (!user) {
            return res.status(409).json({
              error: { code: 'ACCOUNT_LINK_CONFLICT', message: 'This account is already linked to another sign-in.' }
            })
          }
        } else {
          user = await store.createClerkUser({ email, clerkUserId: auth.userId })
          if (!user) {
            user = await store.getUserByClerkId(auth.userId)
            if (!user) {
              return res.status(409).json({
                error: { code: 'ACCOUNT_LINK_CONFLICT', message: 'This email is already linked to another account.' }
              })
            }
          }
        }
      }

      await store.claimLegacyData(user.id)
      req.userId = user.id
      req.userEmail = user.email
      return next()
    } catch (error) {
      return next(error)
    }
  }
}
