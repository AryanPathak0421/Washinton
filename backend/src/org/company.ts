/** Company settings, working hours, holidays and the audit log. */
import { Body, Controller, Delete, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common'
import { z } from 'zod'
import { Can, CurrentUser, type Me } from '../common/access.js'
import { audit } from '../common/audit.js'
import { Valid, rule } from '../common/http.js'
import { Db, type Sql } from '../db/db.js'

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM.'), short = z.string().trim().max(200), rate = z.number().min(0).max(100).nullable()
/** Prefixes stay short: a GST invoice number may have 16 characters at most, such as INV-2627-000001. */
const company = z.object({
  legalName: short.min(1), brandName: short.min(1), gstin: z.string().trim().toUpperCase().regex(/^(\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d])?$/, 'Enter a valid 15-character GSTIN.'), registeredState: short, address: z.string().trim().max(500), supportPhone: short, supportEmail: z.union([z.literal(''), z.email()]),
  invoicePrefix: z.string().trim().regex(/^[A-Z0-9]{1,4}$/, 'Use up to 4 capital letters or numbers.'), creditNotePrefix: z.string().trim().regex(/^[A-Z0-9]{1,4}$/, 'Use up to 4 capital letters or numbers.'),
  expenseApprovalLimit: z.number().min(0).max(9_999_999_999).nullable(), discountApprovalLimitPct: rate, cgstRate: rate, sgstRate: rate, pickupChargePolicy: z.string().trim().max(2000), showItemPrices: z.boolean(), promiseDays: z.number().int().min(1).max(60).nullable(),
}).partial()
const COLUMNS: Record<keyof z.infer<typeof company>, string> = { legalName: 'legal_name', brandName: 'brand_name', gstin: 'gstin', registeredState: 'registered_state', address: 'address', supportPhone: 'support_phone', supportEmail: 'support_email', invoicePrefix: 'invoice_prefix', creditNotePrefix: 'credit_note_prefix', expenseApprovalLimit: 'expense_approval_limit', discountApprovalLimitPct: 'discount_approval_limit_pct', cgstRate: 'cgst_rate', sgstRate: 'sgst_rate', pickupChargePolicy: 'pickup_charge_policy', showItemPrices: 'show_item_prices', promiseDays: 'promise_days' }
const COMPANY = `SELECT id, ${Object.entries(COLUMNS).map(([k, c]) => `${c} AS "${k}"`).join(', ')} FROM company_settings`

const day = z.object({ day: z.enum(DAYS), closed: z.boolean(), open: time, close: time }).refine((d) => d.closed || d.open < d.close, { message: 'Closing time must be after opening time.', path: ['close'] })
const hours = z.object({ days: z.array(day).length(7, 'Send all seven days.').refine((v) => new Set(v.map((d) => d.day)).size === 7, 'Send each day once.') })
const holiday = z.object({ name: short.min(1, 'Required.'), date: z.iso.date('Enter a date.'), kind: z.enum(['Holiday', 'Emergency closure']), placeId: z.string().min(1).nullable(), reason: z.string().trim().max(500).default('') })
const auditQuery = z.object({ before: z.coerce.number().int().positive().optional(), limit: z.coerce.number().int().min(1).max(200).default(50), area: short.optional() })
type Day = z.infer<typeof day>
interface Holiday { id: string; name: string; date: string; kind: string; placeId: string | null; reason: string }
const HOLIDAY = 'SELECT id, name, date, kind, COALESCE(city_id, location_id) AS "placeId", reason FROM holidays'
const HOURS = `SELECT COALESCE(city_id, location_id) AS "placeId", weekday, closed, to_char(open, 'HH24:MI') AS open, to_char(close, 'HH24:MI') AS close FROM working_hours`

@Injectable()
export class CompanyService {
  constructor(@Inject(Db) private readonly db: Db) {}
  company = () => this.db.one(COMPANY)
  saveCompany(me: Me, patch: z.infer<typeof company>) {
    const changed = (Object.keys(patch) as (keyof typeof patch)[]).filter((k) => patch[k] !== undefined)
    return this.db.tx(async (sql) => {
      if (changed.length) {
        const before = await sql.one<Record<string, unknown>>(`${COMPANY} FOR UPDATE`), say = (o: Record<string, unknown>) => changed.map((k) => `${k}: ${o[k] ?? 'not set'}`).join('; ')
        await sql.many(`UPDATE company_settings SET ${changed.map((k, i) => `${COLUMNS[k]} = $${i + 1}`).join(', ')}`, changed.map((k) => patch[k]))
        await audit(sql, me, 'Configuration', 'Company settings updated', 'Company settings', { before: say(before!), after: say(patch) })
      }
      return sql.one(COMPANY)
    })
  }

  /** The company hours, and the own hours of each place that has them. */
  async hours() {
    const rows = await this.db.many<{ placeId: string | null; weekday: number } & Omit<Day, 'day'>>(`${HOURS} ORDER BY weekday`), byPlace = new Map<string | null, object[]>()
    for (const { placeId, weekday, ...h } of rows) byPlace.set(placeId, [...(byPlace.get(placeId) ?? []), { id: DAYS[weekday - 1], day: DAYS[weekday - 1], ...h }])
    return { company: byPlace.get(null) ?? [], places: [...byPlace].filter(([id]) => id).map(([id, days]) => ({ id, days })) }
  }
  async saveHours(me: Me, placeId: string | null, days: Day[]) {
    await this.db.tx(async (sql) => {
      const p = await this.place(sql, placeId)
      const had = await sql.many('DELETE FROM working_hours WHERE city_id IS NOT DISTINCT FROM $1 AND location_id IS NOT DISTINCT FROM $2 RETURNING weekday', [p.city, p.location])
      for (const d of days) await sql.many('INSERT INTO working_hours (city_id, location_id, weekday, closed, open, close) VALUES ($1, $2, $3, $4, $5, $6)', [p.city, p.location, DAYS.indexOf(d.day) + 1, d.closed, d.open, d.close])
      await audit(sql, me, 'Configuration', 'Working hours updated', p.name, placeId ? { before: had.length ? 'Own hours' : 'Inherited', after: 'Own hours', cityId: p.auditCity } : {})
    })
    return this.hours()
  }
  async clearHours(me: Me, placeId: string) {
    await this.db.tx(async (sql) => {
      const p = await this.place(sql, placeId)
      const had = await sql.many('DELETE FROM working_hours WHERE city_id = $1 OR location_id = $2 RETURNING weekday', [p.city, p.location])
      if (had.length) await audit(sql, me, 'Configuration', 'Working hours reset', p.name, { before: 'Own hours', after: 'Inherited', cityId: p.auditCity })
    })
    return this.hours()
  }

  holidays = () => this.db.many(`${HOLIDAY} ORDER BY date, name`)
  saveHoliday(me: Me, input: z.infer<typeof holiday>, id?: string) {
    rule(input.kind !== 'Emergency closure' || (input.placeId && input.reason), 'An emergency closure needs a city, Hub or Spoke, and a reason.')
    return this.db.tx(async (sql) => {
      const p = await this.place(sql, input.placeId, 'every location'), v = [input.name, input.date, input.kind, p.city, p.location, input.reason]
      const saved = id
        ? await sql.one<{ id: string }>('UPDATE holidays SET name = $1, date = $2, kind = $3, city_id = $4, location_id = $5, reason = $6 WHERE id = $7 RETURNING id', [...v, id])
        : await sql.one<{ id: string }>('INSERT INTO holidays (name, date, kind, city_id, location_id, reason) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id', v)
      if (!saved) throw new NotFoundException('Holiday not found.')
      await audit(sql, me, 'Configuration', `${input.kind} saved`, input.name, { reason: input.reason, after: `${input.date}, ${p.name}`, cityId: p.auditCity })
      return sql.one(`${HOLIDAY} WHERE id = $1`, [saved.id])
    })
  }
  removeHoliday(me: Me, id: string) {
    return this.db.tx(async (sql) => {
      const h = await sql.one<Holiday>(`${HOLIDAY} WHERE id = $1 FOR UPDATE`, [id])
      if (!h) throw new NotFoundException('Holiday not found.')
      const p = await this.place(sql, h.placeId)
      await sql.many('DELETE FROM holidays WHERE id = $1', [id])
      await audit(sql, me, 'Configuration', `${h.kind} removed`, h.name, { before: h.date, cityId: p.auditCity })
    })
  }

  /** Newest first. Pass the last id as `before` to get the next page. */
  auditLogs = (q: z.infer<typeof auditQuery>) => this.db.many('SELECT id, at, actor, area, action, entity, reason, before, after, city_id AS "cityId" FROM audit_logs WHERE ($1::bigint IS NULL OR id < $1) AND ($2::text IS NULL OR area = $2) ORDER BY id DESC LIMIT $3', [q.before ?? null, q.area ?? null, q.limit])

  private async place(sql: Sql, id: string | null, everywhere = 'Company hours') {
    if (!id) return { city: null, location: null, auditCity: null, name: everywhere }
    const p = await sql.one<{ city: string | null; location: string | null; auditCity: string; name: string }>('SELECT id AS city, NULL AS location, id AS "auditCity", name FROM cities WHERE id = $1 UNION ALL SELECT NULL, id, city_id, name FROM locations WHERE id = $1', [id])
    rule(p, 'Choose a city, Hub or Spoke.')
    return p
  }
}

const SETTINGS = 'Company settings'
@Controller()
export class CompanyController {
  constructor(@Inject(CompanyService) private readonly service: CompanyService) {}
  @Can(SETTINGS, 'view') @Get('company')
  company() { return this.service.company() }
  @Can(SETTINGS, 'edit') @Patch('company')
  saveCompany(@CurrentUser() me: Me, @Body(new Valid(company)) b: z.infer<typeof company>) { return this.service.saveCompany(me, b) }
  /** Hours and holidays can be read by all staff, because every booking is checked against them. */
  @Get('working-hours')
  hours() { return this.service.hours() }
  @Can(SETTINGS, 'edit') @Put('working-hours')
  companyHours(@CurrentUser() me: Me, @Body(new Valid(hours)) b: { days: Day[] }) { return this.service.saveHours(me, null, b.days) }
  @Can(SETTINGS, 'edit') @Put('working-hours/:placeId')
  placeHours(@CurrentUser() me: Me, @Param('placeId') id: string, @Body(new Valid(hours)) b: { days: Day[] }) { return this.service.saveHours(me, id, b.days) }
  @Can(SETTINGS, 'edit') @Delete('working-hours/:placeId')
  clearHours(@CurrentUser() me: Me, @Param('placeId') id: string) { return this.service.clearHours(me, id) }
  @Get('holidays')
  holidays() { return this.service.holidays() }
  @Can(SETTINGS, 'edit') @Post('holidays')
  addHoliday(@CurrentUser() me: Me, @Body(new Valid(holiday)) b: z.infer<typeof holiday>) { return this.service.saveHoliday(me, b) }
  @Can(SETTINGS, 'edit') @Put('holidays/:id')
  editHoliday(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(holiday)) b: z.infer<typeof holiday>) { return this.service.saveHoliday(me, b, id) }
  @Can(SETTINGS, 'edit') @Delete('holidays/:id') @HttpCode(204)
  async removeHoliday(@CurrentUser() me: Me, @Param('id') id: string) { await this.service.removeHoliday(me, id) }
  @Can('Security', 'view') @Get('audit-logs')
  auditLogs(@Query(new Valid(auditQuery)) q: z.infer<typeof auditQuery>) { return this.service.auditLogs(q) }
}
