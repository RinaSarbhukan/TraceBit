import { z } from 'zod'
import { requestObjectSchema } from '../proxy/schema.js'

export const createCollectionSchema = z.object({
  name: z.string().trim().min(1, 'Collection name is required.').max(100)
})

export const updateCollectionSchema = createCollectionSchema

export const saveRequestSchema = requestObjectSchema

export const postmanImportSchema = z.object({
  info: z.object({
    name: z.string().optional()
  }).passthrough().optional(),
  name: z.string().optional(),
  item: z.array(z.any()).optional().default([])
}).passthrough()
