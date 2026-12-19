import crypto from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(crypto.scrypt)
const TOKEN_LIFETIME_SECONDS = 7 * 24 * 60 * 60

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16)
  const derivedKey = await scrypt(password, salt, 64)
  return `$scrypt$${salt.toString('hex')}$${derivedKey.toString('hex')}`
}

export async function verifyPassword(password, passwordHash) {
  const match = /^\$scrypt\$([a-f0-9]{32})\$([a-f0-9]{128})$/i.exec(passwordHash || '')
  if (!match) return false

  const salt = Buffer.from(match[1], 'hex')
  const expected = Buffer.from(match[2], 'hex')
  const actual = await scrypt(password, salt, expected.length)
  return crypto.timingSafeEqual(expected, actual)
}

export function createAccessToken(userId, secret, now = Date.now()) {
  const issuedAt = Math.floor(now / 1000)
  const header = encodeBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const payload = encodeBase64Url(JSON.stringify({
    sub: userId,
    iat: issuedAt,
    exp: issuedAt + TOKEN_LIFETIME_SECONDS
  }))
  const content = `${header}.${payload}`
  const signature = crypto.createHmac('sha256', secret).update(content).digest('base64url')
  return `${content}.${signature}`
}

export function verifyAccessToken(token, secret, now = Date.now()) {
  if (typeof token !== 'string') return null
  const parts = token.split('.')
  if (parts.length !== 3) return null

  const [headerPart, payloadPart, signaturePart] = parts
  const content = `${headerPart}.${payloadPart}`
  const expected = crypto.createHmac('sha256', secret).update(content).digest()
  let actual
  let header
  let payload
  try {
    actual = Buffer.from(signaturePart, 'base64url')
    header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8'))
    payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'))
  } catch {
    return null
  }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(expected, actual)) return null
  if (header.alg !== 'HS256' || typeof payload.sub !== 'string' || !payload.sub) return null
  if (!Number.isInteger(payload.exp) || payload.exp <= Math.floor(now / 1000)) return null
  return payload.sub
}

function encodeBase64Url(value) {
  return Buffer.from(value).toString('base64url')
}
