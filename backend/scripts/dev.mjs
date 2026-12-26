/** Starts the local database if there is one, then rebuilds and restarts the API on every change. */
import { spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hasLocalDb, start } from './db.mjs'

const cwd = join(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = createRequire(import.meta.url).resolve('typescript/package.json')
const tsc = join(dirname(pkg), 'bin', 'tsc')
if (hasLocalDb()) start()
if (spawnSync(process.execPath, [tsc, '-p', 'tsconfig.json'], { cwd, stdio: 'inherit' }).status !== 0) process.exit(1)
const children = [
  spawn(process.execPath, [tsc, '-p', 'tsconfig.json', '--watch', '--preserveWatchOutput'], { cwd, stdio: 'inherit' }),
  spawn(process.execPath, ['--env-file-if-exists=.env', '--watch', 'dist/src/main.js'], { cwd, stdio: 'inherit' }),
]
const stop = () => { children.forEach((c) => c.kill()); process.exit() }
process.on('SIGINT', stop).on('SIGTERM', stop)
