import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto'

const derive = (password: string, salt: Buffer) => new Promise<Buffer>((done, fail) => scrypt(password.normalize('NFKC'), salt, 32, { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (e, key) => (e ? fail(e) : done(key))))
export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  return `${salt.toString('base64')}.${(await derive(password, salt)).toString('base64')}`
}
export async function checkPassword(password: string, stored: string) {
  const [salt, key] = stored.split('.').map((v) => Buffer.from(v, 'base64'))
  return timingSafeEqual(await derive(password, salt), key)
}
export const newToken = () => randomBytes(32).toString('base64url')
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')
/** Easy to read out: no 0/O or 1/l/I. */
const READABLE = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const temporaryPassword = () => Array.from({ length: 14 }, () => READABLE[randomInt(READABLE.length)]).join('')

function appKey() {
  const key = Buffer.from(process.env.APP_KEY ?? '', 'base64')
  if (key.length !== 32) throw new Error('APP_KEY must be 32 random bytes in base64.')
  return key
}
export const checkAppKey = () => { appKey() }
/** A signature only this server can make. `use` keeps signatures for different purposes apart. */
export const sign = (use: string, text: string) => createHmac('sha256', appKey()).update(`${use}:${text}`).digest('base64url')
export const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
export function encrypt(text: string) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', appKey(), iv), body = Buffer.concat([c.update(text, 'utf8'), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64')
}
export function decrypt(value: string) {
  const b = Buffer.from(value, 'base64'), d = createDecipheriv('aes-256-gcm', appKey(), b.subarray(0, 12), { authTagLength: 16 })
  d.setAuthTag(b.subarray(12, 28))
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')
}

/* Authenticator-app codes (RFC 6238: SHA-1, 6 digits, 30 seconds). */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
export const newMfaSecret = () => Array.from({ length: 32 }, () => B32[randomInt(32)]).join('')
export function mfaCode(secret: string, step: number) {
  const bits = [...secret].map((c) => B32.indexOf(c).toString(2).padStart(5, '0')).join(''), key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const h = createHmac('sha1', key).update(counter).digest()
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}
/** The time step a code belongs to, allowing 30 seconds of clock drift. Steps up to `after` were already used. */
export function matchMfaCode(secret: string, code: string, after: number | null) {
  const now = Math.floor(Date.now() / 30_000)
  return [now, now - 1, now + 1].find((step) => step > (after ?? 0) && timingSafeEqual(Buffer.from(mfaCode(secret, step)), Buffer.from(code)))
}
