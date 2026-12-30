import { handleSchedule } from '@vercel/schedules'
import { getConfig } from '../src/config/env.js'
import { createScheduler } from '../src/jobs/scheduler.js'
import { getMongoStore } from '../src/storage/mongoConnection.js'

export const POST = handleSchedule(async (metadata) => {
  const config = getConfig()
  const store = await getMongoStore(config)
  const scheduler = createScheduler({ store, config })
  const checked = await scheduler.tick(Date.now())
  console.log(
    `monitor-tick run ${metadata.executionId} scheduledAt=${metadata.scheduledAt.toISOString()} checked=${checked}`
  )
})
