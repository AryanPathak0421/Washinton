/** Customers sign in with their mobile number and a code sent by WhatsApp. There is no password. */
import { randomInt } from 'node:crypto'
import { Body, Controller, HttpCode, HttpException, Inject, Injectable, Logger, Post, Req, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common'
import { z } from 'zod'
import { hashToken, newToken, same, sign } from '../auth/crypto.js'
import { CurrentCustomer, ForCustomer, Public, asMe, type Customer } from '../common/access.js'
import { Valid, rule } from '../common/http.js'
import { sendWhatsApp, whatsappConnected } from '../common/whatsapp.js'
import { Db, type Sql } from '../db/db.js'
import { text } from '../org/places.js'
import { CustomersService, email } from '../sales/customers.js'

const VALID_MINUTES = 10, MAX_TRIES = 5, PER_MOBILE = 5, PER_IP = 30, SESSION_DAYS = 90
/** Indian mobiles only. A stored number of another country could end in the same ten digits, so those are never matched. */
const mobile = z.string().trim().transform((v) => v.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '')).refine((v) => /^[6-9]\d{9}$/.test(v), 'Enter a 10-digit Indian mobile number.')
const ask = z.object({ mobile }), verify = z.object({ mobile, code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code.') })
const register = z.object({ signup: z.string().min(1).max(200), name: text(120), email, whatsappConsent: z.boolean().default(false) })
const INDIAN = `regexp_replace(c.mobile, '\\D', '', 'g') ~ '^(91|0)?[6-9][0-9]{9}$'`
interface Request { headers: Record<string, string | undefined>; ip?: string }
const device = (r: Request) => (r.headers['user-agent'] ?? '').slice(0, 200) || 'Unknown device'
/** For building the app before WhatsApp is connected: codes are written to the server log. Never in production. */
const logCodes = () => process.env.LOG_SIGN_IN_CODES === 'true' && process.env.NODE_ENV !== 'production'

@Injectable()
export class CustomerAuthService {
  private readonly log = new Logger('Customer sign-in')
  constructor(@Inject(Db) private readonly db: Db, @Inject(CustomersService) private readonly customers: CustomersService) {}

  /** Says the same whether or not the number belongs to a customer. */
  async sendCode(key: string, ip: string) {
    if (!whatsappConnected() && !logCodes()) throw new ServiceUnavailableException('Sign-in codes cannot be sent yet. Contact Washinton.')
    const code = String(randomInt(1_000_000)).padStart(6, '0')
    const id = await this.db.tx(async (sql) => {
      // One at a time for each number, so that parallel requests cannot get past the limits.
      await sql.many('SELECT pg_advisory_xact_lock(hashtextextended($1, 6))', [key])
      const n = (await sql.one<{ mobile: number; ip: number; recent: boolean }>(`SELECT count(*) FILTER (WHERE mobile_key = $1) AS mobile, count(*) FILTER (WHERE ip = $2) AS ip, COALESCE(bool_or(mobile_key = $1 AND created_at > now() - interval '30 seconds'), false) AS recent FROM customer_codes WHERE created_at > now() - interval '1 hour' AND (mobile_key = $1 OR ip = $2)`, [key, ip]))!
      if (n.recent) throw new HttpException('A code was just sent. Wait 30 seconds before asking for another.', 429)
      if (n.mobile >= PER_MOBILE || n.ip >= PER_IP) throw new HttpException('Too many codes. Try again in an hour.', 429)
      return (await sql.one<{ id: number }>('INSERT INTO customer_codes (mobile_key, code_hash, ip) VALUES ($1, $2, $3) RETURNING id', [key, sign('sign-in code', key + code), ip]))!.id
    })
    if (logCodes()) this.log.warn(`Code for ******${key.slice(-4)}: ${code}`)
    if (whatsappConnected()) try { await sendWhatsApp(`91${key}`, 'Sign-in code', [], code) } catch (e) {
      this.log.error((e as Error).message)
      await this.db.many('UPDATE customer_codes SET used_at = now() WHERE id = $1', [id])
      throw new ServiceUnavailableException('The code could not be sent. Check the number, or try again in a minute.')
    }
    return { sent: true, validMinutes: VALID_MINUTES }
  }

  async verify(key: string, code: string, on: string) {
    // The try is counted before the code is checked, so parallel guesses cannot get past the limit. Only the newest code works.
    const c = await this.db.one<{ id: number; hash: string }>(`UPDATE customer_codes SET tries = tries + 1 WHERE id = (SELECT max(id) FROM customer_codes WHERE mobile_key = $1) AND used_at IS NULL AND tries < $2 AND created_at > now() - interval '${VALID_MINUTES} minutes' RETURNING id, code_hash AS hash`, [key, MAX_TRIES])
    if (!c) throw new UnauthorizedException('This code has expired. Ask for a new one.')
    if (!same(c.hash, sign('sign-in code', key + code))) throw new UnauthorizedException('That code is not correct.')
    return this.db.tx(async (sql) => {
      if (!(await sql.one('UPDATE customer_codes SET used_at = now() WHERE id = $1 AND used_at IS NULL RETURNING id', [c.id]))) throw new UnauthorizedException('This code was already used. Ask for a new one.')
      const found = await sql.one<{ id: string; indian: boolean }>(`SELECT c.id, ${INDIAN} AS indian FROM customers c WHERE c.mobile_key = $1`, [key])
      rule(!found || found.indian, 'This number cannot be used to sign in. Contact Washinton.')
      if (found) return this.open(sql, found.id, on)
      const signup = newToken()
      await sql.many(`INSERT INTO customer_signups (token_hash, mobile_key, expires_at) VALUES ($1, $2, now() + interval '30 minutes')`, [hashToken(signup), key])
      return { status: 'new' as const, signup }
    })
  }
  /** Creates the profile of a mobile number that was just verified. */
  register(r: z.infer<typeof register>, on: string) {
    return this.db.tx(async (sql) => {
      const s = await sql.one<{ key: string }>('DELETE FROM customer_signups WHERE token_hash = $1 AND expires_at > now() RETURNING mobile_key AS key', [hashToken(r.signup)])
      if (!s) throw new UnauthorizedException('This sign-up has expired. Verify your number again.')
      const id = await this.customers.write(sql, { ...asMe({ id: '', name: r.name }), customerId: undefined }, { name: r.name, type: 'Retail', mobile: `+91 ${s.key.slice(0, 5)} ${s.key.slice(5)}`, altMobile: '', email: r.email, source: 'Customer PWA', whatsappConsent: r.whatsappConsent })
      return this.open(sql, id, on)
    })
  }
  private async open(sql: Sql, customerId: string, on: string) {
    const token = newToken()
    const s = await sql.one<{ expiresAt: Date }>(`INSERT INTO customer_sessions (token_hash, customer_id, device, expires_at) VALUES ($1, $2, $3, now() + interval '${SESSION_DAYS} days') RETURNING expires_at AS "expiresAt"`, [hashToken(token), customerId, on])
    return { status: 'signed-in' as const, token, expiresAt: s!.expiresAt }
  }
  async authenticate(token: string): Promise<Customer | undefined> {
    const row = await this.db.one<Customer & { stale: boolean }>(`SELECT c.id, c.name, c.mobile, c.type, s.id AS "sessionId", s.last_seen_at < now() - interval '5 minutes' AS stale FROM customer_sessions s JOIN customers c ON c.id = s.customer_id WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()`, [hashToken(token)])
    if (!row) return undefined
    const { stale, ...customer } = row
    if (stale) await this.db.many('UPDATE customer_sessions SET last_seen_at = now() WHERE id = $1', [customer.sessionId])
    return customer
  }
  logout = (c: Customer) => this.db.many('UPDATE customer_sessions SET revoked_at = now() WHERE id = $1', [c.sessionId])
}

@Controller('customer')
export class CustomerAuthController {
  constructor(@Inject(CustomerAuthService) private readonly auth: CustomerAuthService) {}
  @Public() @Post('code') @HttpCode(200)
  code(@Body(new Valid(ask)) b: z.infer<typeof ask>, @Req() r: Request) { return this.auth.sendCode(b.mobile, r.ip ?? '') }
  @Public() @Post('verify') @HttpCode(200)
  verify(@Body(new Valid(verify)) b: z.infer<typeof verify>, @Req() r: Request) { return this.auth.verify(b.mobile, b.code, device(r)) }
  @Public() @Post('register')
  register(@Body(new Valid(register)) b: z.infer<typeof register>, @Req() r: Request) { return this.auth.register(b, device(r)) }
  @ForCustomer() @Post('logout') @HttpCode(204)
  async logout(@CurrentCustomer() c: Customer) { await this.auth.logout(c) }
}
