import { MongoClient } from 'mongodb'
import { MongoStore } from './mongoStore.js'

let cachedPromise = null

export function getMongoStore(config) {
  if (!config.mongoUri) {
    throw new Error('MONGODB_URI is required. Add your Atlas connection string to the server service environment.')
  }
  if (!cachedPromise) {
    cachedPromise = (async () => {
      const client = new MongoClient(config.mongoUri)
      try {
        await client.connect()
        const store = new MongoStore(client.db(config.mongoDbName))
        await store.ensureIndexes()
        return store
      } catch (error) {
        cachedPromise = null
        await client.close().catch(() => {})
        throw error
      }
    })()
  }
  return cachedPromise
}
