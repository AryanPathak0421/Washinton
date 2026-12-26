import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Db } from './db.js'

/** Runs each new file in backend/migrations once, in name order. Never edit a file that has already run: add a new one. */
export async function migrate(db: Db, dir = join(process.cwd(), 'migrations')) {
  return db.tx(async (sql) => {
    await sql.many('SELECT pg_advisory_xact_lock(727001)')
    await sql.many('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, ran_at timestamptz NOT NULL DEFAULT now())')
    const done = new Set((await sql.many<{ name: string }>('SELECT name FROM schema_migrations')).map((r) => r.name)), ran: string[] = []
    for (const name of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
      if (done.has(name)) continue
      await sql.many(await readFile(join(dir, name), 'utf8'))
      await sql.many('INSERT INTO schema_migrations (name) VALUES ($1)', [name])
      ran.push(name)
    }
    return ran
  })
}
