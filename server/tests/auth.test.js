import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createApp } from '../src/app.js'
import { errorHandler } from '../src/middleware/errorHandler.js'
import { JsonStore } from '../src/storage/store.js'
import {
  createAccessToken,
  hashPassword,
  verifyAccessToken,
  verifyPassword
} from '../src/utils/auth.js'

const jwtSecret = 'test-jwt-secret-with-at-least-thirty-two-characters'

async function startTestServer(store) {
  const { app, scheduler } = createApp({
    store,
    config: {
      disableRateLimit: true,
      jwtSecret
    }
  })
  const server = await new Promise((resolve) => {
    const listeningServer = app.listen(0, () => resolve(listeningServer))
  })

  return {
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    close: async () => {
      scheduler.stop()
      await new Promise((resolve) => server.close(resolve))
    }
  }
}

test('JWT auth registers, logs in, and protects workspace routes', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tracebit-auth-'))
  const store = new JsonStore(path.join(tmpDir, 'store.json'))
  const srv = await startTestServer(store)

  try {
    const registration = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'Owner@Example.com', password: 'correct horse battery staple' })
    })
    assert.equal(registration.status, 201)
    const registered = await registration.json()
    assert.equal(registered.user.email, 'owner@example.com')
    assert.equal(store.getUserById(registered.user.id).passwordHash.includes('correct horse'), false)

    const currentUser = await fetch(`${srv.baseUrl}/api/me`, {
      headers: { Authorization: `Bearer ${registered.token}` }
    })
    assert.equal(currentUser.status, 200)
    assert.equal((await currentUser.json()).id, registered.user.id)

    const login = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'OWNER@example.com', password: 'correct horse battery staple' })
    })
    assert.equal(login.status, 200)
    assert.equal((await login.json()).user.id, registered.user.id)

    const privateResponse = await fetch(`${srv.baseUrl}/api/collections`)
    assert.equal(privateResponse.status, 401)
    const invalidToken = await fetch(`${srv.baseUrl}/api/me`, {
      headers: { Authorization: `Bearer ${registered.token}x` }
    })
    assert.equal(invalidToken.status, 401)
    const publicStatus = await fetch(`${srv.baseUrl}/api/status`)
    assert.equal(publicStatus.status, 200)
  } finally {
    await srv.close()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('JWT auth rejects duplicate registrations, invalid passwords, and short passwords', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tracebit-auth-'))
  const store = new JsonStore(path.join(tmpDir, 'store.json'))
  const srv = await startTestServer(store)

  try {
    const payload = JSON.stringify({ email: 'new@example.com', password: 'a secure password' })
    const created = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload
    })
    assert.equal(created.status, 201)

    const duplicate = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload
    })
    assert.equal(duplicate.status, 409)

    const badLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'new@example.com', password: 'wrong password' })
    })
    assert.equal(badLogin.status, 401)

    const shortPassword = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'short@example.com', password: 'short' })
    })
    assert.equal(shortPassword.status, 400)
  } finally {
    await srv.close()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('stored scrypt passwords validate and JWTs expire', async () => {
  const passwordHash = await hashPassword('existing account password')
  assert.equal(await verifyPassword('existing account password', passwordHash), true)
  assert.equal(await verifyPassword('incorrect password', passwordHash), false)
  assert.equal(verifyAccessToken('not.a.token', jwtSecret), null)
  const token = createAccessToken('user-id', jwtSecret, 0)
  assert.equal(verifyAccessToken(token, jwtSecret, 0), 'user-id')
  assert.equal(verifyAccessToken(token, jwtSecret, 7 * 24 * 60 * 60 * 1000), null)
})

test('unexpected API errors are logged safely but returned generically', () => {
  const originalConsoleError = console.error
  const originalNodeEnv = process.env.NODE_ENV
  let logged
  const response = {
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      return this
    }
  }
  console.error = (...args) => {
    logged = args
  }
  process.env.NODE_ENV = 'production'

  try {
    errorHandler(
      new Error('JWT verification failed for sk_test_sensitive Bearer private-token mongodb+srv://user:pass@db.example'),
      {},
      response,
      () => {}
    )

    assert.equal(response.statusCode, 500)
    assert.equal(response.body.error.message, 'Unexpected server error.')
    assert.equal(logged[0], 'Unhandled API error:')
    assert.doesNotMatch(logged[1], /sk_test_sensitive|private-token|user:pass/)
    assert.match(logged[1], /JWT verification failed/)
  } finally {
    console.error = originalConsoleError
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = originalNodeEnv
  }
})

test('development API errors expose sanitized details for diagnosis', () => {
  const originalNodeEnv = process.env.NODE_ENV
  const originalConsoleError = console.error
  const response = {
    status() { return this },
    json(body) {
      this.body = body
      return this
    }
  }
  console.error = () => {}
  process.env.NODE_ENV = 'development'

  try {
    errorHandler(
      new Error('JWT verification failed for sk_test_sensitive Bearer private-token'),
      {},
      response,
      () => {}
    )

    assert.match(response.body.error.message, /JWT verification failed/)
    assert.doesNotMatch(response.body.error.message, /sk_test_sensitive|private-token/)
  } finally {
    console.error = originalConsoleError
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = originalNodeEnv
  }
})
