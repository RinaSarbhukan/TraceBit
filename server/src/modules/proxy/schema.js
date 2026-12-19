import { z } from 'zod'

export const kvRowSchema = z.object({
  key: z.string().default(''),
  value: z.string().default(''),
  enabled: z.boolean().optional().default(true)
})

export const authSchema = z.object({
  type: z.enum(['none', 'bearer', 'basic', 'apikey']).default('none'),
  token: z.string().optional(),
  username: z.string().optional(),
  password: z.string().optional(),
  key: z.string().optional(),
  value: z.string().optional(),
  in: z.enum(['header', 'query']).optional()
}).default({ type: 'none' })

export const bodySchema = z.object({
  type: z.enum(['none', 'json', 'text', 'form']).default('none'),
  content: z.string().max(1024 * 1024).optional().default('')
}).default({ type: 'none', content: '' })

export const assertionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('status_equals'), value: z.union([z.number(), z.string()]) }),
  z.object({ type: z.literal('json_path_equals'), path: z.string().min(1), value: z.any() }),
  z.object({ type: z.literal('json_path_exists'), path: z.string().min(1) }),
  z.object({ type: z.literal('header_equals'), name: z.string().min(1), value: z.string() }),
  z.object({ type: z.literal('body_contains'), value: z.string() }),
  z.object({ type: z.literal('response_time_lt'), value: z.union([z.number(), z.string()]) })
])

export const scriptsSchema = z.object({
  preRequest: z.string().max(64 * 1024).optional().default(''),
  postResponse: z.string().max(64 * 1024).optional().default('')
}).default({ preRequest: '', postResponse: '' })

export const settingsSchema = z.object({
  timeoutMs: z.number().min(500).max(30000).optional().default(15000),
  followRedirects: z.boolean().optional().default(true),
  maxRedirects: z.number().min(0).max(5).optional().default(5),
  saveToHistory: z.boolean().optional().default(true)
}).default({
  timeoutMs: 15000,
  followRedirects: true,
  maxRedirects: 5,
  saveToHistory: true
})

export const requestObjectSchema = z.object({
  id: z.string().optional(),
  name: z.string().max(120).optional().default('Untitled request'),
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']),
  url: z.string().trim().min(1, 'URL is required.'),
  headers: z.array(kvRowSchema).optional().default([]),
  params: z.array(kvRowSchema).optional().default([]),
  body: bodySchema,
  auth: authSchema,
  assertions: z.array(assertionSchema).optional().default([]),
  scripts: scriptsSchema,
  settings: settingsSchema,
  order: z.number().optional()
})

export const proxySendSchema = z.object({
  request: requestObjectSchema,
  environmentId: z.string().nullable().optional(),
  collectionId: z.string().nullable().optional()
})
