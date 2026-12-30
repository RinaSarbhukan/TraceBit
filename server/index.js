import express from 'express'
import { getConfig } from './src/config/env.js'
import { createApp } from './src/app.js'
import { getMongoStore } from './src/storage/mongoConnection.js'

const config = getConfig()
if (!config.jwtSecret || config.jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must contain at least 32 characters. Set it in the server service environment.')
}

const store = await getMongoStore(config)
const { app: apiApp } = createApp({ config, store })
const app = express()
app.use(apiApp)

export default app
