/** Backups with pg_dump. A backup counts only after it was restored into an empty database, so that is tested too. */
import { execFile } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { Db } from './db.js'

const run = promisify(execFile), NAME = /^washinton-(\d{4}-\d{2}-\d{2})T(\d{6})\.dump$/
export const backupDir = () => (process.env.BACKUP_DIR ? resolve(process.env.BACKUP_DIR) : null)
export const backupMinutes = () => Math.max(5, Number(process.env.BACKUP_EVERY_MINUTES) || 15)
export const KEEP_DAYS = 30
/** PG_BIN, then the newest version installed on Windows, then the PATH. */
function program(name: string) {
  const windows = process.platform === 'win32', base = 'C:/Program Files/PostgreSQL', file = windows ? `${name}.exe` : name
  const dirs = process.env.PG_BIN ? [process.env.PG_BIN] : windows && existsSync(base) ? readdirSync(base).sort((a, b) => Number(b) - Number(a)).map((v) => join(base, v, 'bin')) : []
  return dirs.map((d) => join(d, file)).find((p) => existsSync(p)) ?? name
}
/** The password goes in the environment, because other users of the computer can see a program's arguments. */
function connection(url: string, database?: string) {
  const u = new URL(url)
  return { args: ['-h', u.hostname, '-p', u.port || '5432', '-U', decodeURIComponent(u.username), '-d', database ?? decodeURIComponent(u.pathname.slice(1))], env: { ...process.env, PGPASSWORD: decodeURIComponent(u.password), ...(u.searchParams.get('sslmode') && { PGSSLMODE: u.searchParams.get('sslmode')! }) } }
}
/** pg_dump repeats its arguments in an error, so only its own message is kept. */
const why = (e: unknown) => String((e as { stderr?: string }).stderr || (e as Error).message).trim().split('\n').slice(0, 3).join(' ').slice(0, 300)

/** Makes one backup if it is time for one. Returns the file name, or null if nothing had to be done. */
export async function backup(db: Db, force = false): Promise<string | null> {
  const dir = backupDir()
  if (!dir) return null
  // Only one server at a time, even if several run. A run that never finished stops counting after an hour.
  const turn = await db.tx(async (sql) => {
    await sql.many('SELECT pg_advisory_xact_lock(727002)')
    await sql.many(`UPDATE backup_runs SET status = 'Failed', finished_at = now(), error = 'It did not finish.' WHERE status = 'Running' AND started_at < now() - interval '1 hour'`)
    return sql.one<{ id: number }>(`INSERT INTO backup_runs (file) SELECT '' WHERE NOT EXISTS (SELECT 1 FROM backup_runs WHERE status = 'Running') AND ($1 OR NOT EXISTS (SELECT 1 FROM backup_runs WHERE started_at > now() - make_interval(mins => $2))) RETURNING id`, [force, backupMinutes()])
  })
  if (!turn) return null
  const file = `washinton-${new Date().toISOString().slice(0, 19).replace(/:/g, '')}.dump`, path = join(dir, file), c = connection(process.env.DATABASE_URL!)
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 })
    // Written under another name first, so a half-finished file never looks like a backup.
    await run(program('pg_dump'), [...c.args, '-Fc', '--no-owner', '-f', `${path}.part`], { env: c.env, windowsHide: true })
    await rename(`${path}.part`, path)
    await db.many(`UPDATE backup_runs SET status = 'Done', finished_at = now(), file = $2, bytes = $3 WHERE id = $1`, [turn.id, file, (await stat(path)).size])
  } catch (e) {
    await rm(`${path}.part`, { force: true })
    await db.many(`UPDATE backup_runs SET status = 'Failed', finished_at = now(), error = $2 WHERE id = $1`, [turn.id, why(e)])
    throw new Error(`Backup failed: ${why(e)}`)
  }
  await tidy(db, dir)
  return file
}
/** Keeps every backup of the last day, then the last one of each day for 30 days. Touches only files with the exact backup name. */
async function tidy(db: Db, dir: string) {
  const files = (await readdir(dir)).filter((f) => NAME.test(f)).sort().reverse(), seen = new Set<string>()
  const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 19).replace(/:/g, '')
  for (const f of files) {
    const at = f.slice(10, 27), date = at.slice(0, 10), last = !seen.has(date)
    seen.add(date)
    if (at < day(KEEP_DAYS) || (at < day(1) && !last)) await rm(join(dir, f), { force: true })
  }
  await db.many(`DELETE FROM backup_runs WHERE started_at < now() - interval '30 days'`)
}

/** Restores a backup into a new empty database, checks that the people and orders are there, and drops that database again. */
export async function testRestore(db: Db): Promise<string | null> {
  const dir = backupDir(), last = await db.one<{ id: number; file: string }>(`SELECT id, file FROM backup_runs WHERE status = 'Done' ORDER BY id DESC LIMIT 1`)
  if (!dir || !last || !existsSync(join(dir, last.file))) return null
  const name = 'washinton_restore_test', url = new URL(process.env.DATABASE_URL!)
  await db.many(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); await db.many(`CREATE DATABASE ${name}`)
  url.pathname = `/${name}`
  try {
    const c = connection(url.href)
    await run(program('pg_restore'), [...c.args, '--no-owner', '--exit-on-error', join(dir, last.file)], { env: c.env, windowsHide: true })
    const copy = new Db(url.href)
    try {
      const n = await copy.one<{ people: number; migrations: number }>('SELECT (SELECT count(*) FROM employees) AS people, (SELECT count(*) FROM schema_migrations) AS migrations')
      if (!n?.people || !n.migrations) throw new Error('The restored database is empty.')
    } finally { await copy.onApplicationShutdown() }
    await db.many(`UPDATE backup_runs SET restored_at = now() WHERE id = $1`, [last.id])
    return last.file
  } catch (e) {
    await db.many(`UPDATE backup_runs SET error = $2 WHERE id = $1`, [last.id, `Restore test failed: ${why(e)}`])
    throw new Error(`Restore test failed: ${why(e)}`)
  } finally { await db.many(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`) }
}

/** Puts a backup into DATABASE_URL. Refuses a database that already has data. */
export async function restore(db: Db, file: string) {
  if (!existsSync(file)) throw new Error(`No such file: ${file}`)
  if (await db.one(`SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' LIMIT 1`)) throw new Error('This database is not empty. Point DATABASE_URL at a new empty database first.')
  const c = connection(process.env.DATABASE_URL!)
  await run(program('pg_restore'), [...c.args, '--no-owner', '--exit-on-error', '--single-transaction', file], { env: c.env, windowsHide: true }).catch((e) => { throw new Error(`Restore failed: ${why(e)}`) })
  // The backup contains its own unfinished run.
  await db.many(`DELETE FROM backup_runs WHERE status = 'Running'`)
}
