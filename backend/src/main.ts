import { createApp } from './app.js'
import { Db } from './db/db.js'
import { Jobs } from './insight/jobs.js'
import { migrate } from './db/migrate.js'

const app = await createApp()
const ran = await migrate(app.get(Db))
if (ran.length) console.log(`Migrations run: ${ran.join(', ')}`)
app.get(Jobs).start()
await app.listen(Number(process.env.PORT ?? 4000), process.env.HOST ?? '127.0.0.1')
console.log(`API ready at ${await app.getUrl()}/api`)
