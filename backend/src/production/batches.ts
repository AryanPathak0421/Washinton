import { Body, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Query } from '@nestjs/common'
import { z } from 'zod'
import { Can, CurrentUser, scopeOf, type Me } from '../common/access.js'
import { Valid, page, paged, rule } from '../common/http.js'
import { Db, type Sql } from '../db/db.js'
import type { Garment } from '../sales/inspection.js'
import { FloorService, garmentIds } from './floor.js'

const DRY = 'Dry clean', PROGRAMMES = ['Normal 40°', 'Delicate 30°', 'Whites 60°', DRY] as const, STATUSES = ['Building', 'Running', 'Completed', 'Cancelled'] as const
const batch = z.object({ garmentIds, programme: z.enum(PROGRAMMES), machineId: z.string().min(1).nullable().default(null) })
const query = z.object({ ...page, status: z.enum(STATUSES).optional(), hubId: z.string().optional() })
interface Batch { id: string; code: string; machineId: string | null; status: (typeof STATUSES)[number]; garmentIds: string[] }

const BATCH = `SELECT b.id, b.code, b.hub_id AS "hubId", b.city_id AS "cityId", b.machine_id AS "machineId", b.programme, b.weight_kg AS "weightKg", b.status, b.created_by AS "createdBy", b.created_at AS "createdAt", b.started_at AS "startedAt", b.completed_at AS "completedAt", ARRAY(SELECT x.garment_id FROM batch_garments x WHERE x.batch_id = b.id ORDER BY 1) AS "garmentIds"`
const SCOPE = '($1::boolean OR (b.city_id = $2 AND ($3::text IS NULL OR b.hub_id = $3)))'
/** The care label decides which programmes are safe. */
const suits = (g: Garment, programme: string) => (g.careRestriction === 'Dry clean only' ? programme === DRY : g.careRestriction !== 'Cold wash only' || programme.startsWith('Delicate'))

@Injectable()
export class BatchesService {
  constructor(@Inject(Db) private readonly db: Db, @Inject(FloorService) private readonly floor: FloorService) {}
  list = async (me: Me, q: z.infer<typeof query>) => paged(await this.db.many(`${BATCH}, count(*) OVER () AS total_rows FROM batches b WHERE ${SCOPE} AND ($4 = '' OR strpos(lower(b.code), lower($4)) > 0) AND ($5::text IS NULL OR b.status = $5) AND ($6::text IS NULL OR b.hub_id = $6) ORDER BY b.created_at DESC, b.id LIMIT $7 OFFSET $8`, [...scopeOf(me), q.q, q.status ?? null, q.hubId ?? null, q.limit, q.offset]))
  async get(me: Me, id: string, sql: Sql = this.db, lock = '') {
    const b = await sql.one<Batch>(`${BATCH} FROM batches b WHERE ${SCOPE} AND b.id = $4 ${lock}`, [...scopeOf(me), id])
    if (!b) throw new NotFoundException('Batch not found.')
    return b
  }
  create(me: Me, input: z.infer<typeof batch>) {
    return this.db.tx(async (sql) => {
      const list = await this.floor.lock(sql, me, input.garmentIds), { hubId, cityId } = list[0]!
      rule(list.every((g) => g.hubId === hubId && g.standardStage === 'Sorting' && !g.batchId), 'Only garments in sorting at one Hub that are not in another batch can be added.')
      const ironOnly = list.find((g) => g.service === 'Steam Iron'), clash = list.find((g) => !suits(g, input.programme))
      rule(!ironOnly, `${ironOnly?.code} is for steam iron only and needs no wash.`)
      rule(!clash, `${clash?.code} is marked “${clash?.careRestriction}” and does not suit this programme.`)
      const kg = list.reduce((s, g) => s + Math.round(g.weightKg * 100), 0) / 100
      if (input.machineId) {
        const m = await sql.one<{ name: string; type: string; hubId: string; capacityKg: number; maintenance: boolean }>('SELECT name, type, hub_id AS "hubId", capacity_kg AS "capacityKg", maintenance FROM machines WHERE id = $1 FOR SHARE', [input.machineId])
        rule(m?.hubId === hubId, 'Choose a machine at this Hub.')
        rule(m.type === (input.programme === DRY ? 'Dry-clean unit' : 'Washer'), `${m.name} cannot run ${input.programme}.`)
        rule(!m.maintenance, `${m.name} is under maintenance.`)
        rule(kg <= m.capacityKg, `The batch weighs ${kg} kg. ${m.name} takes up to ${m.capacityKg} kg.`)
      }
      const b = (await sql.one<{ id: string }>(`INSERT INTO batches (code, hub_id, city_id, machine_id, programme, weight_kg, created_by) SELECT 'WB-' || c.code || '-' || nextval('batch_no_seq'), $1, c.id, $3, $4, $5, $6 FROM cities c WHERE c.id = $2 RETURNING id`, [hubId, cityId, input.machineId, input.programme, kg, me.name]))!
      await sql.many('INSERT INTO batch_garments (batch_id, garment_id) SELECT $1, unnest($2::text[])', [b.id, input.garmentIds])
      await sql.many('UPDATE garments SET batch_id = $1 WHERE id = ANY($2)', [b.id, input.garmentIds])
      return this.get(me, b.id, sql)
    })
  }
  /** Locks the garments' orders, then the batch, as every floor change does. */
  private change(me: Me, id: string, from: Batch['status'], refuse: string, work: (sql: Sql, b: Batch, list: Garment[]) => Promise<unknown>) {
    return this.db.tx(async (sql) => {
      const list = await this.floor.lock(sql, me, (await this.get(me, id, sql)).garmentIds), b = await this.get(me, id, sql, 'FOR UPDATE OF b')
      rule(b.status === from, refuse)
      await work(sql, b, list)
      return this.get(me, id, sql)
    })
  }
  start = (me: Me, id: string) => this.change(me, id, 'Building', 'This batch has already started or was cancelled.', async (sql, b) => {
    const m = b.machineId ? await sql.one<{ name: string; maintenance: boolean }>('SELECT name, maintenance FROM machines WHERE id = $1 FOR UPDATE', [b.machineId]) : undefined
    rule(!m?.maintenance, `${m?.name} is under maintenance.`)
    rule(!m || !(await sql.one(`SELECT 1 FROM batches WHERE machine_id = $1 AND status = 'Running'`, [b.machineId])), `${m?.name} is running another batch.`)
    await sql.many(`UPDATE batches SET status = 'Running', started_at = now() WHERE id = $1`, [id])
    await this.floor.setStage(sql, me, b.garmentIds, 'Washing', null, b.code)
  })
  complete = (me: Me, id: string) => this.change(me, id, 'Running', 'Only a running batch can be completed.', async (sql, b, list) => {
    await sql.many(`UPDATE batches SET status = 'Completed', completed_at = now() WHERE id = $1`, [id])
    await sql.many('UPDATE garments SET batch_id = NULL WHERE batch_id = $1', [id])
    await this.floor.setStage(sql, me, b.garmentIds, 'Drying', null, b.code)
    await this.floor.syncOrders(sql, me, list)
  })
  cancel = (me: Me, id: string) => this.change(me, id, 'Building', 'Only a batch that has not started can be cancelled.', async (sql) => {
    await sql.many(`UPDATE batches SET status = 'Cancelled' WHERE id = $1`, [id])
    await sql.many('UPDATE garments SET batch_id = NULL WHERE batch_id = $1', [id])
  })
}

@Controller('batches')
export class BatchesController {
  constructor(@Inject(BatchesService) private readonly batches: BatchesService) {}
  @Can('Production', 'view') @Get()
  list(@CurrentUser() me: Me, @Query(new Valid(query)) q: z.infer<typeof query>) { return this.batches.list(me, q) }
  @Can('Production', 'view') @Get(':id')
  get(@CurrentUser() me: Me, @Param('id') id: string) { return this.batches.get(me, id) }
  @Can('Production', 'create') @Post()
  create(@CurrentUser() me: Me, @Body(new Valid(batch)) b: z.infer<typeof batch>) { return this.batches.create(me, b) }
  @Can('Production', 'edit') @Post(':id/start') @HttpCode(200)
  start(@CurrentUser() me: Me, @Param('id') id: string) { return this.batches.start(me, id) }
  @Can('Production', 'edit') @Post(':id/complete') @HttpCode(200)
  complete(@CurrentUser() me: Me, @Param('id') id: string) { return this.batches.complete(me, id) }
  @Can('Production', 'edit') @Post(':id/cancel') @HttpCode(200)
  cancel(@CurrentUser() me: Me, @Param('id') id: string) { return this.batches.cancel(me, id) }
}
