import { Body, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Put, Query } from '@nestjs/common'
import { z } from 'zod'
import { Can, CurrentUser, inCity, scopeOf, type Me } from '../common/access.js'
import { Valid, page, paged, rule } from '../common/http.js'
import { Db, type Sql } from '../db/db.js'
import { phone, pin, text } from '../org/places.js'
import { CustomersService, email } from './customers.js'
import { services, when } from './shared.js'

const STATUSES = ['New', 'Follow-up', 'Converted', 'Closed'] as const
const enquiry = z.object({ name: text(120), mobile: phone, email, cityId: z.string().min(1), locality: text(120), pin, services, source: z.enum(['Phone call', 'WhatsApp', 'Walk-in', 'Website', 'Referral']), notes: z.string().trim().max(2000).default('') })
const followUp = z.object({ note: text(1000), nextAt: when.nullable().default(null), close: z.boolean().default(false) })
const query = z.object({ ...page, status: z.enum(STATUSES).optional() })
export type EnquiryInput = z.infer<typeof enquiry>
interface Enquiry { id: string; status: string; cityId: string; name: string; mobile: string; email: string; locality: string; pin: string }

const ENQUIRY = `SELECT e.id, e.code, e.name, e.mobile, e.email, e.city_id AS "cityId", e.locality, e.pin, e.services, e.source, e.status, e.notes, e.created_at AS "createdAt", e.next_follow_up_at AS "nextFollowUpAt", e.customer_id AS "customerId",
  COALESCE((SELECT json_agg(json_build_object('at', f.at, 'by', f.by, 'note', f.note, 'nextAt', f.next_at) ORDER BY f.id DESC) FROM enquiry_follow_ups f WHERE f.enquiry_id = e.id), '[]') AS "followUps"`
const SCOPE = '($1::boolean OR e.city_id = $2)'

@Injectable()
export class EnquiriesService {
  constructor(@Inject(Db) private readonly db: Db, @Inject(CustomersService) private readonly customers: CustomersService) {}
  private scope = (me: Me) => scopeOf(me).slice(0, 2)
  list = async (me: Me, q: z.infer<typeof query>) => paged(await this.db.many(`${ENQUIRY}, count(*) OVER () AS total_rows FROM enquiries e WHERE ${SCOPE} AND ($3 = '' OR strpos(lower(e.name || ' ' || e.code || ' ' || e.mobile), lower($3)) > 0) AND ($4::text IS NULL OR e.status = $4) ORDER BY e.created_at DESC, e.id LIMIT $5 OFFSET $6`, [...this.scope(me), q.q, q.status ?? null, q.limit, q.offset]))
  async get(me: Me, id: string, sql: Sql = this.db, lock = '') {
    const e = await sql.one<Enquiry>(`${ENQUIRY} FROM enquiries e WHERE ${SCOPE} AND e.id = $3 ${lock}`, [...this.scope(me), id])
    if (!e) throw new NotFoundException('Enquiry not found.')
    return e
  }
  private async open(sql: Sql, me: Me, id: string) {
    const e = await this.get(me, id, sql, 'FOR UPDATE OF e')
    rule(e.status !== 'Converted', 'This enquiry is already a customer.')
    return e
  }
  save(me: Me, input: EnquiryInput, id?: string) {
    inCity(me, input.cityId)
    return this.db.tx(async (sql) => {
      if (id) await this.open(sql, me, id)
      const v = [input.name, input.mobile, input.email, input.cityId, input.locality, input.pin, input.services, input.source, input.notes]
      const row = await sql.one<{ id: string }>(id
        ? 'UPDATE enquiries SET name = $1, mobile = $2, email = $3, city_id = $4, locality = $5, pin = $6, services = $7, source = $8, notes = $9 WHERE id = $10 RETURNING id'
        : 'INSERT INTO enquiries (name, mobile, email, city_id, locality, pin, services, source, notes) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id', id ? [...v, id] : v)
      return this.get(me, row!.id, sql)
    })
  }
  followUp(me: Me, id: string, f: z.infer<typeof followUp>) {
    return this.db.tx(async (sql) => {
      await this.open(sql, me, id)
      const nextAt = f.close ? null : f.nextAt
      await sql.many('INSERT INTO enquiry_follow_ups (enquiry_id, by, note, next_at) VALUES ($1, $2, $3, $4)', [id, me.name, f.note, nextAt])
      await sql.many('UPDATE enquiries SET status = $2, next_follow_up_at = $3 WHERE id = $1', [id, f.close ? 'Closed' : 'Follow-up', nextAt])
      return this.get(me, id, sql)
    })
  }
  /** Links the customer who has this mobile number, or creates one. It does not book a pickup. */
  convert(me: Me, id: string) {
    return this.db.tx(async (sql) => {
      const e = await this.open(sql, me, id)
      let customerId = (await sql.one<{ id: string }>(`SELECT id FROM customers WHERE mobile_key = right(regexp_replace($1, '\\D', '', 'g'), 10)`, [e.mobile]))?.id
      if (!customerId) {
        customerId = await this.customers.write(sql, me, { name: e.name, type: 'Retail', mobile: e.mobile, altMobile: '', email: e.email, source: 'Customer Care', whatsappConsent: false })
        await this.customers.writeAddress(sql, customerId, { label: 'Home', line: 'To be confirmed', locality: e.locality, pin: e.pin, cityId: e.cityId, isDefault: true })
      }
      await sql.many(`UPDATE enquiries SET status = 'Converted', next_follow_up_at = NULL, customer_id = $2 WHERE id = $1`, [id, customerId])
      return this.get(me, id, sql)
    })
  }
}

@Controller('enquiries')
export class EnquiriesController {
  constructor(@Inject(EnquiriesService) private readonly enquiries: EnquiriesService) {}
  @Can('Enquiries', 'view') @Get()
  list(@CurrentUser() me: Me, @Query(new Valid(query)) q: z.infer<typeof query>) { return this.enquiries.list(me, q) }
  @Can('Enquiries', 'view') @Get(':id')
  get(@CurrentUser() me: Me, @Param('id') id: string) { return this.enquiries.get(me, id) }
  @Can('Enquiries', 'create') @Post()
  create(@CurrentUser() me: Me, @Body(new Valid(enquiry)) b: EnquiryInput) { return this.enquiries.save(me, b) }
  @Can('Enquiries', 'edit') @Put(':id')
  update(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(enquiry)) b: EnquiryInput) { return this.enquiries.save(me, b, id) }
  @Can('Enquiries', 'edit') @Post(':id/follow-ups') @HttpCode(200)
  followUp(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(followUp)) b: z.infer<typeof followUp>) { return this.enquiries.followUp(me, id, b) }
  @Can('Enquiries', 'edit') @Post(':id/convert') @HttpCode(200)
  convert(@CurrentUser() me: Me, @Param('id') id: string) { return this.enquiries.convert(me, id) }
}
