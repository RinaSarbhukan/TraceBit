import { z } from 'zod'

export const detectRequestSchema = z.object({
  url: z.string().trim().min(1, 'Website URL is required.'),
  useAi: z.boolean().optional().default(false),
  createCollection: z.boolean().optional().default(true)
})
