import { z } from 'zod'

export const explainResponseSchema = z.object({
  status: z.number().int().min(0).max(599),
  statusText: z.string().max(120).optional().default(''),
  contentType: z.string().max(200).optional().default(''),
  body: z.string().max(16_000).optional().default(''),
  bodyEncoding: z.enum(['utf8', 'base64']).optional().default('utf8'),
  bodyTruncated: z.boolean().optional().default(false)
})
