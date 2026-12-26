/** Work that runs by itself: messages every few seconds, forgotten payments, backups and tidying up. Started only by the real server, not in tests. */
import { Controller, Get, Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common'
import { Can } from '../common/access.js'
import { backup, backupDir, backupMinutes, testRestore } from '../db/backup.js'
import { Db } from '../db/db.js'
import { OnlineService } from '../finance/online.js'
import { Outbox } from './outbox.js'

@Injectable()
export class Jobs implements OnApplicationShutdown {
  private readonly log = new Logger('Jobs')
  private readonly timers: NodeJS.Timeout[] = []
  private readonly busy = new Map<string, Promise<unknown>>()
  constructor(@Inject(Db) private readonly db: Db, @Inject(Outbox) private readonly outbox: Outbox, @Inject(OnlineService) private readonly online: OnlineService) {}
  start() {
    this.outbox.start()
    this.every('payments', 600, () => this.online.sweep())
    this.every('tidy', 3600, () => this.tidy())
    if (backupDir()) {
      this.every('backup', 60, () => backup(this.db))
      this.every('restore test', 3600, () => this.testBackup())
      void this.run('backup', () => backup(this.db))?.then(() => this.run('restore test', () => this.testBackup()))
    } else this.log.warn('Backups are off. Set BACKUP_DIR to turn them on.')
  }
  private every(name: string, seconds: number, work: () => Promise<unknown>) { this.timers.push(setInterval(() => void this.run(name, work), seconds * 1000)) }
  private run(name: string, work: () => Promise<unknown>) {
    if (this.busy.has(name)) return
    const job = work().catch((e: Error) => this.log.error(`${name}: ${e.message}`)).finally(() => this.busy.delete(name))
    this.busy.set(name, job)
    return job
  }
  async onApplicationShutdown() { this.timers.forEach(clearInterval); await Promise.all(this.busy.values()) }

  /** Once a day, the newest backup is restored as a test. */
  private async testBackup() { if (!(await this.db.one(`SELECT 1 FROM backup_runs WHERE restored_at > now() - interval '1 day'`))) await testRestore(this.db) }
  async tidy() {
    await this.db.many(`DELETE FROM customer_codes WHERE created_at < now() - interval '1 day'`)
    await this.db.many('DELETE FROM customer_signups WHERE expires_at < now()')
    await this.db.many('DELETE FROM mfa_challenges WHERE expires_at < now()')
    await this.db.many(`DELETE FROM request_keys WHERE created_at < now() - interval '30 days'`)
    await this.db.many(`UPDATE riders SET lat = NULL, lng = NULL, located_at = NULL WHERE located_at < now() - interval '1 day'`)
  }
}

@Controller('backups')
export class BackupsController {
  constructor(@Inject(Db) private readonly db: Db) {}
  @Can('Security', 'view') @Get()
  async list() {
    return { on: !!backupDir(), everyMinutes: backupMinutes(), lastTested: (await this.db.one<{ at: Date | null }>('SELECT max(restored_at) AS at FROM backup_runs'))?.at ?? null, runs: await this.db.many('SELECT id::text AS id, started_at AS "startedAt", finished_at AS "finishedAt", file, bytes, status, restored_at AS "restoredAt", error FROM backup_runs ORDER BY backup_runs.id DESC LIMIT 50') }
  }
}
