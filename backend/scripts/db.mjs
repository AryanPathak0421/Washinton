/** Runs a private PostgreSQL for this project in backend/.pgdata. Any PostgreSQL already installed as a service is left alone. */
import { execFileSync, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const data = join(root, '.pgdata'), envFile = join(root, '.env'), PORT = process.env.LOCAL_DB_PORT || '5440', USER = 'washinton'
const exe = process.platform === 'win32' ? '.exe' : ''

function binDir() {
  if (process.env.PG_BIN) return process.env.PG_BIN
  const base = 'C:/Program Files/PostgreSQL'
  const found = existsSync(base) ? readdirSync(base).filter((v) => existsSync(join(base, v, 'bin', 'initdb.exe'))).sort((a, b) => Number(b) - Number(a))[0] : undefined
  return found ? join(base, found, 'bin') : ''
}
const bin = (name) => { const dir = binDir(); return dir ? join(dir, name + exe) : name }
const running = () => spawnSync(bin('pg_ctl'), ['status', '-D', data], { stdio: 'ignore' }).status === 0

export const hasLocalDb = () => existsSync(join(data, 'PG_VERSION'))
export function start() {
  if (running()) return
  // stdio is ignored because the server would otherwise hold this process's output open.
  const { status } = spawnSync(bin('pg_ctl'), ['start', '-w', '-D', data, '-l', join(data, 'server.log')], { stdio: 'ignore', windowsHide: true })
  if (status !== 0) throw new Error(`PostgreSQL did not start. See ${join(data, 'server.log')}`)
}
function setup() {
  if (hasLocalDb()) { start(); console.log('The local database already exists and is running.'); return }
  if (existsSync(envFile)) throw new Error('backend/.env already exists. Move it away before setting up a new local database.')
  const password = randomBytes(18).toString('base64url'), pwFile = join(root, '.pgpw.tmp')
  writeFileSync(pwFile, password, { mode: 0o600 })
  try {
    execFileSync(bin('initdb'), ['-D', data, '-U', USER, '-A', 'scram-sha-256', '--pwfile', pwFile, '-E', 'UTF8', '--locale=C'], { stdio: 'ignore' })
  } finally { rmSync(pwFile, { force: true }) }
  appendFileSync(join(data, 'postgresql.conf'), `\nport = ${PORT}\nlisten_addresses = '127.0.0.1'\nmax_wal_size = '128MB'\nmin_wal_size = '32MB'\n`)
  // The folder was created just now, so a failed first start leaves nothing worth keeping.
  try { start() } catch (e) { rmSync(data, { recursive: true, force: true }); throw new Error(`PostgreSQL could not start on port ${PORT}. If the port is in use, set LOCAL_DB_PORT.`, { cause: e }) }
  const env = { ...process.env, PGPASSWORD: password }
  for (const name of ['washinton', 'washinton_test']) execFileSync(bin('createdb'), ['-h', '127.0.0.1', '-p', PORT, '-U', USER, name], { env })
  const url = (name) => `postgresql://${USER}:${password}@127.0.0.1:${PORT}/${name}`
  writeFileSync(envFile, [`DATABASE_URL=${url('washinton')}`, `TEST_DATABASE_URL=${url('washinton_test')}`, 'HOST=127.0.0.1', 'PORT=4000', 'CORS_ORIGINS=http://localhost:5173', `APP_KEY=${randomBytes(32).toString('base64')}`, `SEED_PASSWORD=${randomBytes(9).toString('base64url')}`, ''].join('\n'), { mode: 0o600 })
  console.log(`Local database created on port ${PORT}. Settings are in backend/.env.`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const command = process.argv[2]
  if (command === 'setup') setup()
  else if (command === 'start') { start(); console.log('PostgreSQL is running.') }
  else if (command === 'stop') { if (running()) execFileSync(bin('pg_ctl'), ['stop', '-m', 'fast', '-D', data], { stdio: 'inherit' }) }
  else { console.error('Use: setup, start or stop'); process.exitCode = 1 }
}
