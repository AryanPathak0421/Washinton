/** What a customer reports in the app, and the answers of the office. Both sides write in one conversation. */
import { Body, Controller, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Query } from '@nestjs/common'
import { z } from 'zod'
import { Can, CurrentUser, asMe, scopeOf, type Customer, type Me } from '../common/access.js'
import { Valid, page, paged, rule } from '../common/http.js'
import { tellCustomer, tellStaff } from '../common/notify.js'
import { Db, type Sql } from '../db/db.js'
import { text } from '../org/places.js'
import { once, requestId } from './shared.js'

export const CATEGORIES = ['Damaged item', 'Missing item', 'Not clean', 'Late', 'Payment', 'Something else'] as const, STATUSES = ['Open', 'Answered', 'Resolved'] as const
export const complaint = z.object({ category: z.enum(CATEGORIES, 'Choose what it is about.'), text: text(2000), orderId: z.string().min(1).nullable().default(null), requestId })
export const message = z.object({ text: text(2000) })
const reply = z.object({ text: text(2000), action: z.enum(['Reply', 'Reply and resolve', 'Internal note']) })
const query = z.object({ ...page, status: z.enum(STATUSES).optional() })
interface Complaint { id: string; code: string; status: string; customerId: string; cityId: string | null; category: string; customer: { name: string } }

const FIELDS = `x.id, x.code, x.category, x.status, x.created_at AS "createdAt", x.resolved_at AS "resolvedAt", x.order_id AS "orderId", (SELECT o.code FROM orders o WHERE o.id = x.order_id) AS "orderCode"`
const MESSAGES = (all: boolean) => `(SELECT json_agg(json_build_object('at', m.at, 'by', ${all ? 'm.by' : `CASE WHEN m.from_customer THEN m.by ELSE 'Washinton' END`}, 'fromCustomer', m.from_customer, 'internal', m.internal, 'text', m.text) ORDER BY m.id) FROM complaint_messages m WHERE m.complaint_id = x.id${all ? '' : ' AND NOT m.internal'}) AS messages`
const LAST = '(SELECT max(m.at) FROM complaint_messages m WHERE m.complaint_id = x.id)'
export const COMPLAINT = `SELECT ${FIELDS}, x.customer_id AS "customerId", x.city_id AS "cityId", (SELECT json_build_object('id', c.id, 'name', c.name, 'mobile', c.mobile) FROM customers c WHERE c.id = x.customer_id) AS customer, ${MESSAGES(true)} FROM complaints x`
/** Without a city it belongs to Customer Care and the Owner. */
export const COMPLAINT_SCOPE = '($1::boolean OR x.city_id = $2)'

@Injectable()
export class ComplaintsService {
  constructor(@Inject(Db) private readonly db: Db) {}
  private say = (sql: Sql, id: string, by: string, said: string, fromCustomer: boolean, internal = false) => sql.many('INSERT INTO complaint_messages (complaint_id, by, from_customer, internal, text) VALUES ($1, $2, $3, $4, $5)', [id, by, fromCustomer, internal, said])
  private tell = (sql: Sql, c: Customer, x: { id: string; code: string; category: string; cityId: string | null }) => tellStaff(sql, { id: '' }, 'Complaint received', { roles: ['manager', 'care'], cityId: x.cityId }, { customer: c.name, complaint_id: x.code, category: x.category }, `/complaints/${x.id}`)

  /* ---------- Customer ---------- */
  mine = async (c: Customer, q: { limit: number; offset: number }) => paged(await this.db.many(`SELECT ${FIELDS}, ${MESSAGES(false)}, count(*) OVER () AS total_rows FROM complaints x WHERE x.customer_id = $1 ORDER BY ${LAST} DESC, x.id LIMIT $2 OFFSET $3`, [c.id, q.limit, q.offset]))
  async mineOne(c: Customer, id: string, sql: Sql = this.db) {
    const x = await sql.one(`SELECT ${FIELDS}, ${MESSAGES(false)} FROM complaints x WHERE x.customer_id = $1 AND x.id = $2`, [c.id, id])
    if (!x) throw new NotFoundException('Complaint not found.')
    return x
  }
  report(c: Customer, b: z.infer<typeof complaint>) {
    return this.db.tx(async (sql) => this.mineOne(c, await once(sql, asMe(c), b.requestId, async () => {
      // One at a time for each customer, so that the daily limit holds.
      await sql.many('SELECT id FROM customers WHERE id = $1 FOR UPDATE', [c.id])
      rule((await sql.one<{ n: number }>(`SELECT count(*) AS n FROM complaints WHERE customer_id = $1 AND created_at > now() - interval '1 day'`, [c.id]))!.n < 10, 'You have sent many complaints today. Please call us.')
      const o = b.orderId ? await sql.one<{ cityId: string }>('SELECT city_id AS "cityId" FROM orders WHERE id = $1 AND customer_id = $2', [b.orderId, c.id]) : await sql.one<{ cityId: string }>('SELECT city_id AS "cityId" FROM addresses WHERE customer_id = $1 AND is_default', [c.id])
      if (b.orderId && !o) throw new NotFoundException('Order not found.')
      const x = (await sql.one<{ id: string; code: string }>('INSERT INTO complaints (customer_id, order_id, city_id, category) VALUES ($1, $2, $3, $4) RETURNING id, code', [c.id, b.orderId, o?.cityId ?? null, b.category]))!
      await this.say(sql, x.id, c.name, b.text, true)
      await this.tell(sql, c, { ...x, category: b.category, cityId: o?.cityId ?? null })
      return x.id
    }), sql))
  }
  /** Writing again opens it again. */
  write(c: Customer, id: string, said: string) {
    return this.db.tx(async (sql) => {
      const x = await sql.one<{ id: string; code: string; category: string; cityId: string | null }>(`UPDATE complaints SET status = 'Open', resolved_at = NULL WHERE id = $1 AND customer_id = $2 RETURNING id, code, category, city_id AS "cityId"`, [id, c.id])
      if (!x) throw new NotFoundException('Complaint not found.')
      rule((await sql.one<{ n: number }>(`SELECT count(*) AS n FROM complaint_messages WHERE complaint_id = $1 AND from_customer AND at > now() - interval '1 day'`, [id]))!.n < 30, 'You have written many messages today. Please call us.')
      await this.say(sql, id, c.name, said, true)
      await this.tell(sql, c, x)
      return this.mineOne(c, id, sql)
    })
  }

  /* ---------- Staff ---------- */
  list = async (me: Me, q: z.infer<typeof query>) => paged(await this.db.many(`${COMPLAINT.replace(' FROM complaints x', ', count(*) OVER () AS total_rows FROM complaints x')} WHERE ${COMPLAINT_SCOPE} AND ($3 = '' OR strpos(lower(x.code), lower($3)) > 0 OR EXISTS (SELECT 1 FROM customers c WHERE c.id = x.customer_id AND strpos(lower(c.name || ' ' || c.mobile_key), lower($3)) > 0)) AND ($4::text IS NULL OR x.status = $4) ORDER BY x.created_at DESC, x.id LIMIT $5 OFFSET $6`, [...scopeOf(me).slice(0, 2), q.q, q.status ?? null, q.limit, q.offset]))
  async get(me: Me, id: string, sql: Sql = this.db, lock = '') {
    const x = await sql.one<Complaint>(`${COMPLAINT} WHERE ${COMPLAINT_SCOPE} AND x.id = $3 ${lock}`, [...scopeOf(me).slice(0, 2), id])
    if (!x) throw new NotFoundException('Complaint not found.')
    return x
  }
  reply(me: Me, id: string, r: z.infer<typeof reply>) {
    return this.db.tx(async (sql) => {
      const x = await this.get(me, id, sql, 'FOR UPDATE OF x'), internal = r.action === 'Internal note'
      await this.say(sql, id, me.name, r.text, false, internal)
      if (!internal) {
        const done = r.action === 'Reply and resolve'
        await sql.many(`UPDATE complaints SET status = $2, resolved_at = CASE WHEN $3 THEN now() END WHERE id = $1`, [id, done ? 'Resolved' : 'Answered', done])
        await tellCustomer(sql, 'Complaint answered', x.customerId, x.cityId, { complaint_id: x.code }, `/complaints/${id}`)
      }
      return this.get(me, id, sql)
    })
  }
}

@Controller('complaints')
export class ComplaintsController {
  constructor(@Inject(ComplaintsService) private readonly complaints: ComplaintsService) {}
  @Can('Enquiries', 'view') @Get()
  list(@CurrentUser() me: Me, @Query(new Valid(query)) q: z.infer<typeof query>) { return this.complaints.list(me, q) }
  @Can('Enquiries', 'view') @Get(':id')
  get(@CurrentUser() me: Me, @Param('id') id: string) { return this.complaints.get(me, id) }
  @Can('Enquiries', 'edit') @Post(':id/reply') @HttpCode(200)
  reply(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(reply)) b: z.infer<typeof reply>) { return this.complaints.reply(me, id, b) }
}
