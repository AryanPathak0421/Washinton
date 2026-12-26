import { HttpException, Inject, Injectable, UnauthorizedException } from '@nestjs/common'
import { audit } from '../common/audit.js'
import type { Me, PermissionAction, PermissionModule } from '../common/access.js'
import { rule } from '../common/http.js'
import { Db, type Sql } from '../db/db.js'
import { checkPassword, decrypt, encrypt, hashPassword, hashToken, matchMfaCode, newMfaSecret, newToken } from './crypto.js'

const MAX_WRONG = 5, LOCK_MINUTES = 15, CHALLENGE_MINUTES = 10
interface Account { id: string; name: string; email: string; status: string; passwordHash: string; mfaSecret: string | null; mfaLastStep: number | null; owner: boolean }
const ACCOUNT = `SELECT e.id, e.name, e.email, e.status, e.password_hash AS "passwordHash", e.mfa_secret AS "mfaSecret", e.mfa_last_step AS "mfaLastStep",
  EXISTS (SELECT 1 FROM employee_roles r WHERE r.employee_id = e.id AND r.role_id = 'owner') AS owner FROM employees e`
const wrong = () => new UnauthorizedException('Email or password is not correct.')

@Injectable()
export class AuthService {
  /** Compared when the email is unknown, so the reply takes as long as for a real account. */
  private readonly decoy = hashPassword(newToken())
  constructor(@Inject(Db) private readonly db: Db) {}

  async login(email: string, password: string, device: string) {
    const a = await this.db.one<Account>(`${ACCOUNT} WHERE lower(e.email) = lower($1)`, [email])
    if (a) await this.stopIfLocked(a.id)
    const ok = await checkPassword(password, a?.passwordHash ?? (await this.decoy))
    if (!a) throw wrong()
    if (!ok) { await this.event(this.db, a.id, 'Wrong password', device); throw wrong() }
    if (a.status !== 'Active') throw new UnauthorizedException('This account is not active. Contact your manager.')
    // MFA is mandatory for the Owner. Anyone else who has set it up is asked too.
    if (!a.owner && !a.mfaSecret) return this.db.tx((sql) => this.openSession(sql, a, device))
    const challenge = newToken(), secret = a.mfaSecret ? null : newMfaSecret()
    await this.db.many('DELETE FROM mfa_challenges WHERE expires_at < now()')
    await this.db.many(`INSERT INTO mfa_challenges (token_hash, employee_id, new_secret, expires_at) VALUES ($1, $2, $3, now() + interval '${CHALLENGE_MINUTES} minutes')`, [hashToken(challenge), a.id, secret && encrypt(secret)])
    return secret
      ? { status: 'mfa-setup' as const, challenge, secret, otpauthUrl: `otpauth://totp/${encodeURIComponent(`Washinton:${a.email}`)}?secret=${secret}&issuer=Washinton` }
      : { status: 'mfa' as const, challenge }
  }

  async verifyMfa(challenge: string, code: string, device: string) {
    const hash = hashToken(challenge)
    // Counted before the code is checked, so parallel guesses cannot get past the limit.
    const c = await this.db.one<{ employeeId: string; newSecret: string | null }>('UPDATE mfa_challenges SET attempts = attempts + 1 WHERE token_hash = $1 AND expires_at > now() AND attempts < $2 RETURNING employee_id AS "employeeId", new_secret AS "newSecret"', [hash, MAX_WRONG])
    if (!c) throw new UnauthorizedException('This sign-in has expired. Enter your password again.')
    await this.stopIfLocked(c.employeeId)
    const session = await this.db.tx(async (sql) => {
      const a = (await sql.one<Account>(`${ACCOUNT} WHERE e.id = $1 FOR UPDATE OF e`, [c.employeeId]))!
      // Two setups can be open at once. The first one to finish wins.
      if (a.status !== 'Active' || (c.newSecret && a.mfaSecret)) return null
      const secret = c.newSecret ?? a.mfaSecret
      const step = secret ? matchMfaCode(decrypt(secret), code, a.mfaLastStep) : undefined
      if (!step) return null
      await sql.many('UPDATE employees SET mfa_secret = $2, mfa_last_step = $3 WHERE id = $1', [a.id, secret, step])
      await sql.many('DELETE FROM mfa_challenges WHERE token_hash = $1', [hash])
      if (c.newSecret) await audit(sql, a, 'Security', 'MFA set up', a.name)
      return this.openSession(sql, a, device)
    })
    if (session) return session
    await this.event(this.db, c.employeeId, 'MFA failed', device)
    throw new UnauthorizedException('The code is not correct. Wait for a new code and try again.')
  }

  /** Loads the person behind a token, or undefined if the session is over. */
  async authenticate(token: string): Promise<Me | undefined> {
    const row = await this.db.one<Omit<Me, 'permissions' | 'cityId'> & { cityId: string | null; stale: boolean; grants: { module: PermissionModule; action: PermissionAction }[] }>(`
      SELECT e.id, e.name, e.email, e.city_id AS "cityId", e.location_id AS "locationId", e.must_change_password AS "mustChangePassword", s.id AS "sessionId", s.last_seen_at < now() - interval '1 minute' AS stale,
        ARRAY(SELECT r.name FROM employee_roles er JOIN roles r ON r.id = er.role_id WHERE er.employee_id = e.id ORDER BY r.sort) AS roles,
        COALESCE((SELECT json_agg(DISTINCT jsonb_build_object('module', p.module, 'action', p.action)) FROM employee_roles er JOIN role_permissions p ON p.role_id = er.role_id WHERE er.employee_id = e.id), '[]') AS grants
      FROM sessions s JOIN employees e ON e.id = s.employee_id
      WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND e.status = 'Active'`, [hashToken(token)])
    if (!row) return undefined
    const { grants, stale, ...me } = row
    if (stale) await this.db.many('WITH s AS (UPDATE sessions SET last_seen_at = now() WHERE id = $1) UPDATE employees SET last_active_at = now() WHERE id = $2', [me.sessionId, me.id])
    const permissions: Me['permissions'] = {}
    for (const g of grants) (permissions[g.module] ??= []).push(g.action)
    return { ...me, permissions }
  }

  async changePassword(me: Me, current: string, next: string) {
    await this.stopIfLocked(me.id)
    const a = (await this.db.one<Account>(`${ACCOUNT} WHERE e.id = $1`, [me.id]))!
    if (!(await checkPassword(current, a.passwordHash))) {
      await this.event(this.db, me.id, 'Wrong password', 'Password change')
      rule(false, 'Your current password is not correct.')
    }
    rule(current !== next, 'Choose a password you have not just used.')
    const hash = await hashPassword(next)
    await this.db.tx(async (sql) => {
      await sql.many('UPDATE employees SET password_hash = $2, must_change_password = false WHERE id = $1', [me.id, hash])
      await sql.many('UPDATE sessions SET revoked_at = now() WHERE employee_id = $1 AND id <> $2 AND revoked_at IS NULL', [me.id, me.sessionId])
      await audit(sql, me, 'Security', 'Password changed', me.name)
    })
  }
  logout = (me: Me) => this.db.many('UPDATE sessions SET revoked_at = now() WHERE id = $1', [me.sessionId])

  private async openSession(sql: Sql, a: Account, device: string) {
    const token = newToken()
    const s = await sql.one<{ expiresAt: Date }>('INSERT INTO sessions (token_hash, employee_id, device, expires_at) VALUES ($1, $2, $3, now() + make_interval(hours => $4)) RETURNING expires_at AS "expiresAt"', [hashToken(token), a.id, device, a.owner ? 12 : 24 * 7])
    await sql.many('UPDATE employees SET last_active_at = now() WHERE id = $1', [a.id])
    await this.event(sql, a.id, 'Success', device)
    return { status: 'signed-in' as const, token, expiresAt: s!.expiresAt }
  }
  private event = (sql: Sql, id: string, result: string, device: string) => sql.many('INSERT INTO login_events (employee_id, result, device) VALUES ($1, $2, $3)', [id, result, device])
  /** Counts failures since the last successful sign-in, within the lock window. */
  private async stopIfLocked(id: string) {
    const r = await this.db.one<{ n: number }>(`SELECT count(*) AS n FROM login_events WHERE employee_id = $1 AND result <> 'Success' AND at > now() - interval '${LOCK_MINUTES} minutes'
      AND at > COALESCE((SELECT max(at) FROM login_events WHERE employee_id = $1 AND result = 'Success'), '-infinity')`, [id])
    if (r!.n >= MAX_WRONG) throw new HttpException(`Too many wrong attempts. Try again in ${LOCK_MINUTES} minutes.`, 429)
  }
}
