import { z } from 'zod'

export const envVariableSchema = z.object({
  key: z.string().trim().min(1, 'Variable key is required.'),
  value: z.string().default(''),
  secret: z.boolean().optional().default(false)
})

export const environmentBodySchema = z.object({
  name: z.string().trim().min(1, 'Environment name is required.').max(80),
  variables: z.array(envVariableSchema).max(100, 'Maximum 100 variables per environment.').default([])
})
