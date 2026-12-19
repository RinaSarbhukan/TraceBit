import crypto from 'node:crypto'

export const MASK_VALUE = '********'
const PREFIX = 'enc:v1:'

export function isEncrypted(value) {
  return typeof value === 'string' && value.startsWith(PREFIX)
}

export function encryptSecret(plaintext, key) {
  if (plaintext == null || plaintext === '') return ''
  if (isEncrypted(plaintext)) return plaintext
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${PREFIX}${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`
}

export function decryptSecret(stored, key) {
  if (stored == null || stored === '') return ''
  if (!isEncrypted(stored)) return String(stored)
  const parts = stored.slice(PREFIX.length).split(':')
  if (parts.length !== 3) throw new Error('Invalid encrypted secret format')
  const [ivHex, tagHex, cipherHex] = parts
  const iv = Buffer.from(ivHex, 'hex')
  const tag = Buffer.from(tagHex, 'hex')
  const ciphertext = Buffer.from(cipherHex, 'hex')
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
}
