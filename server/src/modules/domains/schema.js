import { z } from 'zod'

export function normalizeDomainInput(raw) {
  let text = String(raw || '').trim().toLowerCase()
  if (!text) return ''
  if (text.startsWith('http://') || text.startsWith('https://')) {
    try {
      text = new URL(text).hostname.toLowerCase()
    } catch {
      return ''
    }
  }
  text = text.split('/')[0].split(':')[0].replace(/\.$/, '')
  return text
}

const DOMAIN_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/

export const createDomainSchema = z.object({
  domain: z
    .string()
    .trim()
    .min(1, 'Domain is required.')
    .transform(normalizeDomainInput)
    .refine((d) => DOMAIN_RE.test(d), 'Please enter a valid domain name (e.g. api.example.com).')
})
