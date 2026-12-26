/** Machines and the extra sections on the stage board. */
import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Put } from '@nestjs/common'
import { z } from 'zod'
import { Can, CurrentUser, atPlace, isOwner, scopeOf, type Me } from '../common/access.js'
import { audit } from '../common/audit.js'
import { Valid, rule } from '../common/http.js'
import { Db, type Sql } from '../db/db.js'
import { text } from '../org/places.js'

export const FLOOR = ['Sorting', 'Washing', 'Drying', 'Finishing / Ironing'] as const
export const STAGES = ['Inspection', 'Awaiting Approval', 'Held', ...FLOOR, 'QC', 'Folding / Packing', 'Ready'] as const
const machine = z.object({ code: text(20).transform((v) => v.toUpperCase()), name: text(60), type: z.enum(['Washer', 'Dryer', 'Iron station', 'Dry-clean unit']), hubId: z.string().min(1), capacityKg: z.number().min(1).max(1000), maintenance: z.boolean().default(false), lastServiceOn: z.iso.date('Enter a date.').nullable().default(null) })
const section = z.object({ name: text(30), after: z.enum(['Sorting', 'Drying', 'Finishing / Ironing']), hubId: z.string().min(1).nullable() })
export interface Section { id: string; name: string; after: string; hubId: string | null }

const MACHINE = `SELECT m.id, m.code, m.name, m.type, m.hub_id AS "hubId", m.city_id AS "cityId", m.capacity_kg AS "capacityKg", CASE WHEN m.maintenance THEN 'Maintenance' WHEN EXISTS (SELECT 1 FROM batches b WHERE b.machine_id = m.id AND b.status = 'Running') THEN 'Running' ELSE 'Available' END AS status, m.last_service_on AS "lastServiceOn" FROM machines m`
const SECTION = 'SELECT s.id, s.name, s.after, s.hub_id AS "hubId" FROM production_sections s'

@Injectable()
export class MachinesService {
  constructor(@Inject(Db) private readonly db: Db) {}
  /** The Hub, once it is certain that this person works there. */
  private async hub(sql: Sql, me: Me, id: string) {
    const h = await sql.one<{ cityId: string }>(`SELECT city_id AS "cityId" FROM locations WHERE id = $1 AND type = 'Hub'`, [id])
    rule(h, 'Choose a Hub. Production happens only at Hubs.')
    atPlace(me, h.cityId, id)
    return h.cityId
  }
  machines = (me: Me) => this.db.many(`${MACHINE} WHERE $1::boolean OR (m.city_id = $2 AND ($3::text IS NULL OR m.hub_id = $3)) ORDER BY m.code`, scopeOf(me))
  saveMachine(me: Me, m: z.infer<typeof machine>, id?: string) {
    return this.db.tx(async (sql) => {
      const cityId = await this.hub(sql, me, m.hubId)
      if (id) {
        const before = await sql.one<{ hubId: string }>('SELECT hub_id AS "hubId" FROM machines WHERE id = $1 FOR UPDATE', [id])
        if (!before) throw new NotFoundException('Machine not found.')
        await this.hub(sql, me, before.hubId)
        const busy = await sql.one<{ code: string }>(`SELECT code FROM batches WHERE machine_id = $1 AND status IN ('Building', 'Running') AND (status = 'Running' OR hub_id <> $2 OR weight_kg > $3 OR NOT $4::boolean) LIMIT 1`, [id, m.hubId, m.capacityKg, !m.maintenance])
        rule(!busy, `Batch ${busy?.code} uses this machine. Complete or cancel it first.`)
      }
      const v = [m.code, m.name, m.type, m.hubId, cityId, m.capacityKg, m.maintenance, m.lastServiceOn]
      const row = await sql.one<{ id: string }>(id
        ? 'UPDATE machines SET code = $1, name = $2, type = $3, hub_id = $4, city_id = $5, capacity_kg = $6, maintenance = $7, last_service_on = $8 WHERE id = $9 RETURNING id'
        : 'INSERT INTO machines (code, name, type, hub_id, city_id, capacity_kg, maintenance, last_service_on) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id', id ? [...v, id] : v)
      await audit(sql, me, 'Configuration', id ? 'Machine updated' : 'Machine added', m.code, { after: `${m.capacityKg} kg${m.maintenance ? ', maintenance' : ''}`, cityId })
      return sql.one(`${MACHINE} WHERE m.id = $1`, [row!.id])
    })
  }

  sections = (me: Me) => this.db.many(`${SECTION} LEFT JOIN locations l ON l.id = s.hub_id WHERE s.hub_id IS NULL OR $1::boolean OR (l.city_id = $2 AND ($3::text IS NULL OR l.id = $3)) ORDER BY s.created_at, s.id`, scopeOf(me))
  private async access(sql: Sql, me: Me, hubId: string | null) {
    if (hubId) return this.hub(sql, me, hubId)
    if (!isOwner(me)) throw new ForbiddenException('Only the Owner can manage a section for every Hub.')
    return null
  }
  private async lockSection(sql: Sql, me: Me, id: string) {
    const s = await sql.one<Section>(`${SECTION} WHERE s.id = $1 FOR UPDATE`, [id])
    if (!s) throw new NotFoundException('Section not found.')
    return { ...s, cityId: await this.access(sql, me, s.hubId) }
  }
  saveSection(me: Me, s: z.infer<typeof section>, id?: string) {
    return this.db.tx(async (sql) => {
      const before = id ? await this.lockSection(sql, me, id) : undefined, cityId = await this.access(sql, me, s.hubId)
      rule(!STAGES.some((x) => x.toLowerCase() === s.name.toLowerCase()), `${s.name} is a standard stage. Choose another name.`)
      if (before) rule(!(await sql.one('SELECT 1 FROM garments WHERE section_id = $1 AND (stage <> $2 OR ($3::text IS NOT NULL AND hub_id <> $3))', [id, s.after, s.hubId])), 'Garments in this section would no longer fit. Move them on first.')
      const row = await sql.one<Section>(id
        ? 'UPDATE production_sections SET name = $1, after = $2, hub_id = $3 WHERE id = $4 RETURNING id, name, after, hub_id AS "hubId"'
        : 'INSERT INTO production_sections (name, after, hub_id) VALUES ($1, $2, $3) RETURNING id, name, after, hub_id AS "hubId"', id ? [s.name, s.after, s.hubId, id] : [s.name, s.after, s.hubId])
      await audit(sql, me, 'Configuration', before ? 'Production section updated' : 'Production section created', s.name, { before: before?.name, after: `After ${s.after.toLowerCase()}`, cityId })
      return row
    })
  }
  removeSection(me: Me, id: string) {
    return this.db.tx(async (sql) => {
      const s = await this.lockSection(sql, me, id), inside = (await sql.one<{ n: number }>('SELECT count(*) AS n FROM garments WHERE section_id = $1', [id]))!.n
      rule(!inside, `${s.name} still has ${inside} garment${inside === 1 ? '' : 's'}. Move them on first.`)
      await sql.many('DELETE FROM production_sections WHERE id = $1', [id])
      await audit(sql, me, 'Configuration', 'Production section removed', s.name, { cityId: s.cityId })
    })
  }
}

@Controller()
export class MachinesController {
  constructor(@Inject(MachinesService) private readonly service: MachinesService) {}
  @Can('Production', 'view') @Get('machines')
  machines(@CurrentUser() me: Me) { return this.service.machines(me) }
  @Can('Production', 'approve') @Post('machines')
  addMachine(@CurrentUser() me: Me, @Body(new Valid(machine)) b: z.infer<typeof machine>) { return this.service.saveMachine(me, b) }
  @Can('Production', 'approve') @Put('machines/:id')
  editMachine(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(machine)) b: z.infer<typeof machine>) { return this.service.saveMachine(me, b, id) }
  @Can('Production', 'view') @Get('production/sections')
  sections(@CurrentUser() me: Me) { return this.service.sections(me) }
  @Can('Production', 'approve') @Post('production/sections')
  addSection(@CurrentUser() me: Me, @Body(new Valid(section)) b: z.infer<typeof section>) { return this.service.saveSection(me, b) }
  @Can('Production', 'approve') @Put('production/sections/:id')
  editSection(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(section)) b: z.infer<typeof section>) { return this.service.saveSection(me, b, id) }
  @Can('Production', 'approve') @Delete('production/sections/:id') @HttpCode(204)
  removeSection(@CurrentUser() me: Me, @Param('id') id: string) { return this.service.removeSection(me, id) }
}
