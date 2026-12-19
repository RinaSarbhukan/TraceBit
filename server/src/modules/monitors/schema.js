import { z } from 'zod'

export const monitorHeaderSchema = z.object({
  key: z.string().trim().min(1),
  value: z.string().default(''),
  secret: z.boolean().optional().default(false),
  enabled: z.boolean().optional().default(true)
})

export const monitorBodySchema = z.object({
  name: z.string().trim().min(1, 'Monitor name is required.').max(100),
  url: z.string().trim().min(1, 'Monitor URL is required.'),
  method: z.enum(['GET', 'HEAD', 'POST']).optional().default('GET'),
  headers: z.array(monitorHeaderSchema).optional().default([]),
  expectedStatus: z.number().int().min(100).max(599).optional().default(200),
  timeoutMs: z.number().int().min(500).optional().default(10000),
  intervalSec: z.number().int().optional().default(300),
  alertEmail: z.string().trim().email('Invalid alert email address.').or(z.literal('')).optional().default(''),
  publicStatus: z.boolean().optional().default(false)
})
