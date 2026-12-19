import express from 'express'
import { MongoClient } from 'mongodb'
import { getConfig } from './src/config/env.js'
import { createApp } from './src/app.js'
import { MongoStore } from './src/storage/mongoStore.js'

const config = getConfig()
if (!config.mongoUri) {
  throw new Error('MONGODB_URI is required. Add your Atlas connection string to the server service environment.')
}
if (!config.jwtSecret || config.jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must contain at least 32 characters. Set it in the server service environment.')
}

const mongoClient = new MongoClient(config.mongoUri)
await mongoClient.connect()
const store = new MongoStore(mongoClient.db(config.mongoDbName))
await store.ensureIndexes()

const { app: apiApp } = createApp({ config, store })
const app = express()
app.use(apiApp)

export default app
