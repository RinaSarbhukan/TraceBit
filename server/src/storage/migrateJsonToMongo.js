import fs from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import { MongoClient } from 'mongodb'
import { getConfig } from '../config/env.js'
import { MongoStore } from './mongoStore.js'

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) })

const config = getConfig()
if (!config.mongoUri) {
  throw new Error('MONGODB_URI is required. Add your Atlas connection string to server/.env.')
}

const raw = await fs.readFile(config.dataFile, 'utf8')
const state = JSON.parse(raw)
const groups = [
  ['collections', 'collections'],
  ['environments', 'environments'],
  ['history', 'history'],
  ['detectJobs', 'detectjobs'],
  ['verifiedDomains', 'verifieddomains'],
  ['monitors', 'monitors'],
  ['checkResults', 'checkresults'],
  ['incidents', 'incidents']
]

const client = new MongoClient(config.mongoUri)
try {
  await client.connect()
  const db = client.db(config.mongoDbName)
  await new MongoStore(db).ensureIndexes()

  let inserted = 0
  for (const [stateKey, collectionName] of groups) {
    const records = state[stateKey] || []
    if (!Array.isArray(records)) {
      throw new Error(`Expected "${stateKey}" to be an array in ${config.dataFile}.`)
    }
    if (!records.length) continue
    const result = await db.collection(collectionName).bulkWrite(
      records.map((record) => {
        const document = { ...record }
        if (collectionName === 'history' || collectionName === 'detectjobs') {
          document.createdAt = new Date(record.createdAt)
        }
        if (collectionName === 'checkresults') {
          document.checkedAt = new Date(record.checkedAt)
        }
        return {
          updateOne: {
            filter: { id: document.id },
            update: { $setOnInsert: document },
            upsert: true
          }
        }
      }),
      { ordered: true }
    )
    inserted += result.upsertedCount
  }
  console.log(`Migrated ${inserted} records to MongoDB database "${config.mongoDbName}".`)
} finally {
  await client.close()
}
