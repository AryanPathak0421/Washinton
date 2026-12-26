import { Injectable, type OnApplicationShutdown } from '@nestjs/common'
import pg from 'pg'

// Dates stay 'YYYY-MM-DD' text (a JS Date would shift them by time zone). Amounts are at most numeric(12,2), which a number holds exactly enough.
pg.types.setTypeParser(1082, (v) => v)
pg.types.setTypeParser(1700, Number)
pg.types.setTypeParser(20, Number)

/** Anything that can run SQL: the pool, or one transaction. */
export class Sql {
  constructor(private readonly runner: Pick<pg.Pool, 'query'> | pg.PoolClient) {}
  async many<T = Record<string, unknown>>(text: string, values: unknown[] = []): Promise<T[]> {
    return (await (this.runner as pg.PoolClient).query(text, values)).rows as T[]
  }
  async one<T = Record<string, unknown>>(text: string, values: unknown[] = []): Promise<T | undefined> {
    return (await this.many<T>(text, values))[0]
  }
}

@Injectable()
export class Db extends Sql implements OnApplicationShutdown {
  private readonly pool: pg.Pool
  constructor(url = process.env.DATABASE_URL) {
    if (!url) throw new Error('DATABASE_URL is not set. Run "npm run db:setup", or copy .env.example to .env.')
    const pool = new pg.Pool({ connectionString: url, max: 10, connectionTimeoutMillis: 5000 })
    pool.on('error', (e) => console.error('Idle database connection failed:', e.message))
    super(pool)
    this.pool = pool
  }
  async tx<T>(work: (sql: Sql) => Promise<T>): Promise<T> {
    const client = await this.pool.connect()
    let broken: Error | undefined
    try {
      await client.query('BEGIN')
      const result = await work(new Sql(client))
      await client.query('COMMIT')
      return result
    } catch (e) {
      await client.query('ROLLBACK').catch((r: Error) => { broken = r })
      throw e
    } finally { client.release(broken) }
  }
  async onApplicationShutdown() { await this.pool.end() }
}
