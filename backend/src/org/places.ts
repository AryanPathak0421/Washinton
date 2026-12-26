/** Cities and their locations. Each city has exactly one Hub, created together with it. Spokes only collect. */
import { Body, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Put } from '@nestjs/common'
import { z } from 'zod'
import { Can, CurrentUser, inCity, scopeOf, type Me } from '../common/access.js'
import { audit } from '../common/audit.js'
import { Valid, rule } from '../common/http.js'
import { Db, type Sql } from '../db/db.js'

const PLACE_STATUS = ['Planned', 'Setup in Progress', 'Ready for Launch', 'Active', 'Temporarily Suspended', 'Closed'] as const
export const text = (max = 200) => z.string().trim().min(1, 'Required.').max(max)
export const pin = z.string().trim().regex(/^[1-9]\d{5}$/, 'Enter a 6-digit PIN code.')
export const phone = z.string().trim().regex(/^\+?[\d ]{10,16}$/, 'Enter a valid phone number.')
const status = z.enum(PLACE_STATUS), spot = { address: text(500), locality: text(), pin, phone }
const city = z.object({ name: text(80), code: z.string().trim().toUpperCase().regex(/^[A-Z]{2,5}$/, 'Use 2 to 5 letters.'), state: text(80), status, managerId: z.string().min(1).nullable(), pins: z.array(pin).max(500).transform((v) => [...new Set(v)]), notes: z.string().trim().max(2000).default(''), hub: z.object(spot) })
const cityStatus = z.object({ status, reason: text(500) })
const hub = z.object({ name: text(120), status, ...spot }), spoke = hub.extend({ cityId: z.string().min(1) })
type CityInput = z.infer<typeof city>

export const TODAY = `(now() AT TIME ZONE 'Asia/Kolkata')::date`
const CITY = `SELECT c.id, c.code, c.name, c.state, c.status, c.manager_id AS "managerId", c.pins, c.launch_date AS "launchDate", c.notes FROM cities c`
const LOCATION = `SELECT l.id, l.code, l.name, l.type, l.city_id AS "cityId", l.status, l.address, l.locality, l.pin, l.phone, l.opened_on AS "openedOn" FROM locations l`
const LOCATION_SCOPE = '($1::boolean OR (l.city_id = $2 AND ($3::text IS NULL OR l.id = $3)))'
interface City { id: string; code: string; name: string; status: string; managerId: string | null }
interface Location { id: string; name: string; type: 'Hub' | 'Spoke'; cityId: string; status: string }

@Injectable()
export class PlacesService {
  constructor(@Inject(Db) private readonly db: Db) {}
  cities = (me: Me) => this.db.many(`${CITY} WHERE $1::boolean OR c.id = $2 ORDER BY c.name`, scopeOf(me).slice(0, 2))
  locations = (me: Me) => this.db.many(`${LOCATION} WHERE ${LOCATION_SCOPE} ORDER BY l.city_id, l.type, l.code`, scopeOf(me))
  async location(me: Me, id: string) {
    const row = await this.db.one(`${LOCATION} WHERE ${LOCATION_SCOPE} AND l.id = $4`, [...scopeOf(me), id])
    if (!row) throw new NotFoundException('Location not found.')
    return row
  }

  saveCity(me: Me, input: CityInput, id?: string) {
    inCity(me, id)
    return this.db.tx(async (sql) => {
      const before = id ? await this.lockCity(sql, id) : undefined
      rule(input.status !== 'Active' || input.managerId, 'Assign a City Manager before making the city active.')
      const v = [input.name, input.code, input.state, input.status, input.managerId, input.pins, input.notes]
      if (input.managerId && input.managerId !== before?.managerId) await this.checkManager(sql, input.managerId, id)
      const saved = before
        ? await sql.one<{ id: string }>(`UPDATE cities SET name = $1, code = $2, state = $3, status = $4::text, manager_id = $5, pins = $6, notes = $7, launch_date = COALESCE(launch_date, CASE WHEN $4::text = 'Active' THEN ${TODAY} END) WHERE id = $8 RETURNING id`, [...v, id])
        : await sql.one<{ id: string }>(`INSERT INTO cities (name, code, state, status, manager_id, pins, notes, launch_date) VALUES ($1, $2, $3, $4::text, $5, $6, $7, CASE WHEN $4::text = 'Active' THEN ${TODAY} END) RETURNING id`, v)
      const cityId = saved!.id, h = [`${input.name} Hub`, input.hub.address, input.hub.locality, input.hub.pin, input.hub.phone, cityId]
      if (before) await sql.many(`UPDATE locations SET name = $1, address = $2, locality = $3, pin = $4, phone = $5 WHERE city_id = $6 AND type = 'Hub'`, h)
      else await sql.many(`INSERT INTO locations (name, address, locality, pin, phone, city_id, code, type, status, opened_on) VALUES ($1, $2, $3, $4, $5, $6, $7, 'Hub', $8::text, CASE WHEN $8::text = 'Active' THEN ${TODAY} END)`, [...h, `${input.code}-H`, input.status])
      if (before && before.managerId !== input.managerId) await this.releaseManager(sql, before.managerId)
      if (input.managerId && input.managerId !== before?.managerId) await sql.many('UPDATE employees SET access_reviewed = access_reviewed AND city_id IS NOT DISTINCT FROM $2, city_id = $2, location_id = NULL WHERE id = $1', [input.managerId, cityId])
      await audit(sql, me, 'Location', before ? 'City updated' : 'City created with its Hub', input.name, { before: before?.status, after: input.status, cityId })
      return sql.one(`${CITY} WHERE c.id = $1`, [cityId])
    })
  }
  setCityStatus(me: Me, id: string, next: string, reason: string) {
    inCity(me, id)
    return this.db.tx(async (sql) => {
      const c = await this.lockCity(sql, id)
      rule(next !== 'Active' || c.managerId, 'Assign a City Manager before making the city active.')
      await sql.many(`UPDATE cities SET status = $2::text, launch_date = COALESCE(launch_date, CASE WHEN $2::text = 'Active' THEN ${TODAY} END) WHERE id = $1`, [id, next])
      await sql.many(`UPDATE locations SET status = $2::text, opened_on = COALESCE(opened_on, CASE WHEN $2::text = 'Active' THEN ${TODAY} END) WHERE city_id = $1 AND type = 'Hub'`, [id, next])
      await audit(sql, me, 'Location', 'City status changed', c.name, { before: c.status, after: next, reason, cityId: id })
      return sql.one(`${CITY} WHERE c.id = $1`, [id])
    })
  }
  saveSpoke(me: Me, input: z.infer<typeof spoke>, id?: string) {
    inCity(me, input.cityId)
    return this.db.tx(async (sql) => {
      // The lock also keeps two new Spokes from getting the same code.
      const c = await this.lockCity(sql, input.cityId)
      const before = id ? await this.lockLocation(sql, id, 'Spoke') : undefined
      rule(!before || before.cityId === c.id, 'A Spoke cannot move to another city. Close it and open a new one.')
      rule(input.status !== 'Active' || c.status === 'Active', `${c.name} is not active yet, so its Spokes cannot be opened.`)
      const v = [input.name, input.status, input.address, input.locality, input.pin, input.phone]
      if (before) await this.updateLocation(sql, before.id, v)
      const saved = before ?? await sql.one<{ id: string }>(`INSERT INTO locations (name, status, address, locality, pin, phone, city_id, type, opened_on, code)
        VALUES ($1, $2::text, $3, $4, $5, $6, $7, 'Spoke', CASE WHEN $2::text = 'Active' THEN ${TODAY} END, $8::text || '-S' || (SELECT COALESCE(max(substring(code FROM '-S(\\d+)$')::int), 0) + 1 FROM locations WHERE city_id = $7 AND type = 'Spoke')) RETURNING id`, [...v, c.id, c.code])
      await audit(sql, me, 'Location', before ? 'Spoke updated' : 'Spoke created', input.name, { before: before?.status, after: input.status, cityId: c.id })
      return sql.one(`${LOCATION} WHERE l.id = $1`, [saved!.id])
    })
  }
  saveHub(me: Me, id: string, input: z.infer<typeof hub>) {
    return this.db.tx(async (sql) => {
      const before = await this.lockLocation(sql, id, 'Hub')
      inCity(me, before.cityId)
      await this.updateLocation(sql, id, [input.name, input.status, input.address, input.locality, input.pin, input.phone])
      await audit(sql, me, 'Location', 'Hub updated', input.name, { before: before.status, after: input.status, cityId: before.cityId })
      return sql.one(`${LOCATION} WHERE l.id = $1`, [id])
    })
  }

  private updateLocation = (sql: Sql, id: string, v: unknown[]) => sql.many(`UPDATE locations SET name = $1, status = $2::text, address = $3, locality = $4, pin = $5, phone = $6, opened_on = COALESCE(opened_on, CASE WHEN $2::text = 'Active' THEN ${TODAY} END) WHERE id = $7`, [...v, id])
  private async lockCity(sql: Sql, id: string) {
    const c = await sql.one<City>(`${CITY} WHERE c.id = $1 FOR UPDATE`, [id])
    if (!c) throw new NotFoundException('City not found.')
    return c
  }
  private async lockLocation(sql: Sql, id: string, type: Location['type']) {
    const l = await sql.one<Location>(`${LOCATION} WHERE l.id = $1 AND l.type = $2 FOR UPDATE`, [id, type])
    if (!l) throw new NotFoundException(`${type} not found.`)
    return l
  }
  private async checkManager(sql: Sql, managerId: string, cityId = '') {
    const m = await sql.one<{ ok: boolean; elsewhere: boolean }>(`SELECT e.status = 'Active' AND EXISTS (SELECT 1 FROM employee_roles r WHERE r.employee_id = e.id AND r.role_id = 'manager') AS ok, EXISTS (SELECT 1 FROM cities c WHERE c.manager_id = e.id AND c.id <> $2) AS elsewhere FROM employees e WHERE e.id = $1 FOR UPDATE OF e`, [managerId, cityId])
    rule(m?.ok, 'Choose an active employee with the City Manager role.')
    rule(!m.elsewhere, 'That City Manager already manages another city.')
  }
  /** A replaced manager loses access to the city until they are assigned again. */
  private releaseManager = async (sql: Sql, id: string | null) => { if (id) await sql.many('UPDATE employees SET city_id = NULL, location_id = NULL, access_reviewed = false WHERE id = $1', [id]) }
}

const PLACES = 'Cities & locations'
@Controller()
export class PlacesController {
  constructor(@Inject(PlacesService) private readonly places: PlacesService) {}
  @Can(PLACES, 'view') @Get('cities')
  cities(@CurrentUser() me: Me) { return this.places.cities(me) }
  @Can(PLACES, 'create') @Post('cities')
  createCity(@CurrentUser() me: Me, @Body(new Valid(city)) b: CityInput) { return this.places.saveCity(me, b) }
  @Can(PLACES, 'edit') @Put('cities/:id')
  updateCity(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(city)) b: CityInput) { return this.places.saveCity(me, b, id) }
  @Can(PLACES, 'edit') @Post('cities/:id/status') @HttpCode(200)
  cityStatus(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(cityStatus)) b: z.infer<typeof cityStatus>) { return this.places.setCityStatus(me, id, b.status, b.reason) }
  /** Any signed-in employee may read the locations they work in. */
  @Get('locations')
  locations(@CurrentUser() me: Me) { return this.places.locations(me) }
  @Get('locations/:id')
  location(@CurrentUser() me: Me, @Param('id') id: string) { return this.places.location(me, id) }
  @Can(PLACES, 'edit') @Put('hubs/:id')
  hub(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(hub)) b: z.infer<typeof hub>) { return this.places.saveHub(me, id, b) }
  @Can(PLACES, 'create') @Post('spokes')
  createSpoke(@CurrentUser() me: Me, @Body(new Valid(spoke)) b: z.infer<typeof spoke>) { return this.places.saveSpoke(me, b) }
  @Can(PLACES, 'edit') @Put('spokes/:id')
  updateSpoke(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(spoke)) b: z.infer<typeof spoke>) { return this.places.saveSpoke(me, b, id) }
}
