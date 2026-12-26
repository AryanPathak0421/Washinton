/** One customer profile works across every city, so customers are not limited by place. */
import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, Injectable, NotFoundException, Param, Post, Put, Query } from '@nestjs/common'
import { z } from 'zod'
import { Can, CurrentUser, isManager, isOwner, type Me } from '../common/access.js'
import { audit } from '../common/audit.js'
import { Valid, page, paged, rule } from '../common/http.js'
import { Db, type Sql } from '../db/db.js'
import { phone, pin, text } from '../org/places.js'
import { coverage, money } from './shared.js'

const TYPES = ['Retail', 'B2B'] as const, STATUSES = ['Active', 'Under review', 'Blacklisted'] as const
export const email = z.union([z.literal(''), z.email('Enter a valid email.').max(200)]).default('')
const customer = z.object({
  name: text(120), type: z.enum(TYPES), mobile: phone, altMobile: z.union([z.literal(''), phone]).default(''), email, source: z.enum(['Customer PWA', 'Store Panel', 'Customer Care']), whatsappConsent: z.boolean().default(false),
  b2b: z.object({ gstin: z.string().trim().toUpperCase().regex(/^(\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d])?$/, 'Enter a valid 15-character GSTIN.').default(''), contactPerson: text(120) }).optional(),
}).refine((c) => c.type === 'Retail' || c.b2b, { message: 'Enter the contact person.', path: ['b2b', 'contactPerson'] })
const terms = z.object({ creditLimit: money, paymentTermsDays: z.number().int().min(0).max(365), billingCycle: z.enum(['Weekly', 'Fortnightly', 'Monthly']) })
const flag = z.object({ status: z.enum(STATUSES), reason: text(500) })
export const address = z.object({ label: z.enum(['Home', 'Office', 'Gym', 'Other']), line: text(300), locality: text(120), pin, cityId: z.string().min(1), isDefault: z.boolean().default(false), lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional() }).refine((a) => (a.lat === undefined) === (a.lng === undefined), 'Send both lat and lng.')
const query = z.object({ ...page, type: z.enum(TYPES).optional(), status: z.enum(STATUSES).optional() })
export type CustomerInput = z.infer<typeof customer>
export type AddressInput = z.infer<typeof address>
interface Customer { type: string; prepaidBalance: number; id: string; code: string; name: string; status: string; b2b: { creditLimit: number; paymentTermsDays: number } | null }

const CUSTOMER = `SELECT c.id, c.code, c.name, c.type, c.mobile, c.alt_mobile AS "altMobile", c.email, c.source, c.status, c.flag_reason AS "flagReason", c.created_at AS "createdAt", c.prepaid_balance AS "prepaidBalance", c.loyalty_points AS "loyaltyPoints", c.whatsapp_consent AS "whatsappConsent",
  (SELECT json_build_object('gstin', b.gstin, 'contactPerson', b.contact_person, 'creditLimit', b.credit_limit, 'paymentTermsDays', b.payment_terms_days, 'billingCycle', b.billing_cycle) FROM b2b_accounts b WHERE b.customer_id = c.id) AS b2b`
const ADDRESS = 'SELECT id, customer_id AS "customerId", label, line, locality, pin, city_id AS "cityId", is_default AS "isDefault", lat, lng FROM addresses'

@Injectable()
export class CustomersService {
  constructor(@Inject(Db) private readonly db: Db) {}
  list = async (q: z.infer<typeof query>) => paged(await this.db.many(`${CUSTOMER}, count(*) OVER () AS total_rows FROM customers c WHERE ($1 = '' OR strpos(lower(c.name || ' ' || c.code || ' ' || c.email || ' ' || COALESCE((SELECT contact_person FROM b2b_accounts WHERE customer_id = c.id), '')), lower($1)) > 0
      OR ($1 ~ '^[0-9 +()-]*[0-9][0-9 +()-]*$' AND strpos(c.mobile_key, right(regexp_replace($1, '\\D', '', 'g'), 10)) > 0))
    AND ($2::text IS NULL OR c.type = $2) AND ($3::text IS NULL OR c.status = $3) ORDER BY c.created_at DESC, c.id LIMIT $4 OFFSET $5`, [q.q, q.type ?? null, q.status ?? null, q.limit, q.offset]))
  async get(id: string, sql: Sql = this.db) {
    const c = await sql.one<Customer>(`${CUSTOMER} FROM customers c WHERE c.id = $1`, [id])
    if (!c) throw new NotFoundException('Customer not found.')
    return { ...c, addresses: await sql.many(`${ADDRESS} WHERE customer_id = $1 AND removed_at IS NULL ORDER BY is_default DESC, id`, [id]) }
  }
  private async lock(sql: Sql, id: string) {
    const c = await sql.one<Customer>(`${CUSTOMER} FROM customers c WHERE c.id = $1 FOR UPDATE OF c`, [id])
    if (!c) throw new NotFoundException('Customer not found.')
    return c
  }

  save = (me: Me, input: CustomerInput, id?: string) => this.db.tx(async (sql) => this.get(await this.write(sql, me, input, id), sql))
  /** Used inside another transaction too, when an enquiry becomes a customer. */
  async write(sql: Sql, me: Me, input: CustomerInput, id?: string) {
    const before = id ? await this.lock(sql, id) : undefined
    const v = [input.name, input.type, input.mobile, input.altMobile, input.email, input.source, input.whatsappConsent]
    const row = (await sql.one<{ id: string; code: string }>(id
      ? 'UPDATE customers SET name = $1, type = $2, mobile = $3, alt_mobile = $4, email = $5, source = $6, whatsapp_consent = $7 WHERE id = $8 RETURNING id, code'
      : 'INSERT INTO customers (name, type, mobile, alt_mobile, email, source, whatsapp_consent) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, code', id ? [...v, id] : v))!
    if (input.type === 'B2B') await sql.many('INSERT INTO b2b_accounts (customer_id, gstin, contact_person) VALUES ($1, $2, $3) ON CONFLICT (customer_id) DO UPDATE SET gstin = EXCLUDED.gstin, contact_person = EXCLUDED.contact_person', [row.id, input.b2b!.gstin, input.b2b!.contactPerson])
    else if (await sql.one('SELECT 1 FROM b2b_accounts WHERE customer_id = $1', [row.id])) {
      if (!isManager(me)) throw new ForbiddenException('Only a manager can turn a B2B account into a retail customer.')
      await sql.many('DELETE FROM b2b_accounts WHERE customer_id = $1', [row.id])
    }
    if (before && before.type !== input.type) {
      // Retail and B2B orders are invoiced and released differently, so the type cannot change halfway through one.
      rule(!(await sql.one(`SELECT 1 FROM orders o WHERE o.customer_id = $1 AND (o.closed_at IS NULL OR (o.stage = 'Delivered' AND o.amount > 0 AND NOT EXISTS (SELECT 1 FROM invoice_orders x WHERE x.order_id = o.id)))`, [row.id])), 'Finish and invoice this customer’s orders before changing the type.')
      rule(!before.prepaidBalance, 'Use up or refund the prepaid balance before making this a B2B account.')
    }
    await audit(sql, me, 'Customer', id ? 'Customer updated' : 'Customer created', row.code)
    return row.id
  }
  /** Credit terms decide how much Washinton is owed, so they are kept apart from the profile. */
  setTerms(me: Me, id: string, t: z.infer<typeof terms>) {
    if (!isManager(me)) throw new ForbiddenException('Only a manager can change credit terms.')
    return this.db.tx(async (sql) => {
      const c = await this.lock(sql, id)
      rule(c.b2b, 'Credit terms are only for B2B customers.')
      await sql.many('UPDATE b2b_accounts SET credit_limit = $2, payment_terms_days = $3, billing_cycle = $4 WHERE customer_id = $1', [id, t.creditLimit, t.paymentTermsDays, t.billingCycle])
      await audit(sql, me, 'Financial', 'B2B credit terms changed', c.code, { before: `₹${c.b2b.creditLimit}, ${c.b2b.paymentTermsDays} days`, after: `₹${t.creditLimit}, ${t.paymentTermsDays} days` })
      return this.get(id, sql)
    })
  }
  setStatus(me: Me, id: string, status: string, reason: string) {
    return this.db.tx(async (sql) => {
      const c = await this.lock(sql, id)
      rule(c.status !== status, `This customer is already ${status.toLowerCase()}.`)
      if (!isOwner(me) && (status === 'Blacklisted' || c.status === 'Blacklisted')) throw new ForbiddenException('Only the Owner can blacklist a customer or lift a blacklisting.')
      await sql.many('UPDATE customers SET status = $2, flag_reason = $3 WHERE id = $1', [id, status, status === 'Active' ? '' : reason])
      await audit(sql, me, 'Customer', status === 'Active' ? 'Customer reinstated' : status === 'Blacklisted' ? 'Customer blacklisted' : 'Customer flagged for review', c.code, { before: c.status, after: status, reason })
      return this.get(id, sql)
    })
  }

  saveAddress = (customerId: string, input: AddressInput, id?: string) => this.db.tx(async (sql) => { await this.writeAddress(sql, customerId, input, id); return this.get(customerId, sql) })
  async writeAddress(sql: Sql, customerId: string, input: AddressInput, id?: string) {
    await this.lock(sql, customerId)
    const before = id ? await this.lockAddress(sql, customerId, id) : undefined
    if (before && (before.cityId !== input.cityId || before.pin !== input.pin)) rule(!(await this.inUse(sql, id!)), 'This address has an open pickup or delivery. Add a new address instead of moving it.')
    const first = !(await sql.one('SELECT 1 FROM addresses WHERE customer_id = $1 AND is_default AND id <> $2', [customerId, id ?? ''])), isDefault = input.isDefault || first
    if (isDefault) await sql.many('UPDATE addresses SET is_default = false WHERE customer_id = $1 AND is_default', [customerId])
    const v = [input.label, input.line, input.locality, input.pin, input.cityId, isDefault, customerId, input.lat ?? null, input.lng ?? null]
    // An edited address without a new point loses the old one, which would now be wrong.
    if (id) await sql.many('UPDATE addresses SET label = $1, line = $2, locality = $3, pin = $4::text, city_id = $5, is_default = $6, lat = CASE WHEN $8::float8 IS NOT NULL OR line <> $2 OR pin <> $4::text THEN $8::float8 ELSE lat END, lng = CASE WHEN $8::float8 IS NOT NULL OR line <> $2 OR pin <> $4::text THEN $9::float8 ELSE lng END WHERE customer_id = $7 AND id = $10', [...v, id])
    else await sql.many('INSERT INTO addresses (label, line, locality, pin, city_id, is_default, customer_id, lat, lng) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)', v)
  }
  removeAddress(customerId: string, id: string) {
    return this.db.tx(async (sql) => {
      await this.lock(sql, customerId)
      const a = await this.lockAddress(sql, customerId, id)
      rule(!a.isDefault, 'Choose another default address first.')
      rule(!(await this.inUse(sql, id)), 'This address has an open pickup or delivery.')
      await sql.many('UPDATE addresses SET removed_at = now() WHERE id = $1', [id])
      return this.get(customerId, sql)
    })
  }
  private async lockAddress(sql: Sql, customerId: string, id: string) {
    const a = await sql.one<{ isDefault: boolean; cityId: string; pin: string }>(`${ADDRESS} WHERE id = $1 AND customer_id = $2 AND removed_at IS NULL FOR UPDATE`, [id, customerId])
    if (!a) throw new NotFoundException('Address not found.')
    return a
  }
  private inUse = (sql: Sql, id: string) => sql.one(`SELECT 1 WHERE EXISTS (SELECT 1 FROM pickups WHERE address_id = $1 AND status NOT IN ('Handed over at Hub', 'Cancelled')) OR EXISTS (SELECT 1 FROM orders WHERE delivery_address_id = $1 AND closed_at IS NULL)`, [id])
  coverage = (cityId: string, pinCode: string) => coverage(this.db, cityId, pinCode)
}

const area = z.object({ cityId: z.string().min(1), pin })
@Controller()
export class CustomersController {
  constructor(@Inject(CustomersService) private readonly customers: CustomersService) {}
  @Get('coverage')
  coverage(@Query(new Valid(area)) q: z.infer<typeof area>) { return this.customers.coverage(q.cityId, q.pin) }
  @Can('Customers', 'view') @Get('customers')
  list(@Query(new Valid(query)) q: z.infer<typeof query>) { return this.customers.list(q) }
  @Can('Customers', 'view') @Get('customers/:id')
  get(@Param('id') id: string) { return this.customers.get(id) }
  @Can('Customers', 'create') @Post('customers')
  create(@CurrentUser() me: Me, @Body(new Valid(customer)) b: CustomerInput) { return this.customers.save(me, b) }
  @Can('Customers', 'edit') @Put('customers/:id')
  update(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(customer)) b: CustomerInput) { return this.customers.save(me, b, id) }
  @Can('Customers', 'edit') @Post('customers/:id/status') @HttpCode(200)
  status(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(flag)) b: z.infer<typeof flag>) { return this.customers.setStatus(me, id, b.status, b.reason) }
  @Can('Billing', 'edit') @Put('customers/:id/credit-terms')
  terms(@CurrentUser() me: Me, @Param('id') id: string, @Body(new Valid(terms)) b: z.infer<typeof terms>) { return this.customers.setTerms(me, id, b) }
  @Can('Customers', 'edit') @Post('customers/:id/addresses')
  addAddress(@Param('id') id: string, @Body(new Valid(address)) b: AddressInput) { return this.customers.saveAddress(id, b) }
  @Can('Customers', 'edit') @Put('customers/:id/addresses/:addressId')
  editAddress(@Param('id') id: string, @Param('addressId') addressId: string, @Body(new Valid(address)) b: AddressInput) { return this.customers.saveAddress(id, b, addressId) }
  @Can('Customers', 'edit') @Delete('customers/:id/addresses/:addressId')
  removeAddress(@Param('id') id: string, @Param('addressId') addressId: string) { return this.customers.removeAddress(id, addressId) }
}
