/** Push to a browser: RFC 8291 encrypts the message for that one browser, RFC 8292 says who sends it. No account with anyone is needed. */
import { createCipheriv, createECDH, createHmac, createPrivateKey, randomBytes, sign as signature } from 'node:crypto'
import { sign } from '../auth/crypto.js'

export interface Browser { token: string; p256dh: string; auth: string }
/** Only the push services of the browsers. The address comes from outside, and this server must not be sent anywhere else. */
const HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[\w-]+\.notify\.windows\.com)$/
export function pushAddress(v: string) {
  try { const u = new URL(v); return u.protocol === 'https:' && !u.port && !u.username && !u.password && HOSTS.test(u.hostname) } catch { return false }
}

const hmac = (key: Buffer, data: Buffer) => createHmac('sha256', key).update(data).digest(), b64 = (v: string) => Buffer.from(v, 'base64url')
/** The key pair follows from APP_KEY, so there is nothing more to set up. With a new APP_KEY, customers turn notifications on again. */
function keys() {
  const k = createECDH('prime256v1'), d = b64(sign('web push', 'key'))
  k.setPrivateKey(d)
  const pub = k.getPublicKey()
  return { pub, key: createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: d.toString('base64url'), x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } }) }
}
export const webPushKey = () => keys().pub.toString('base64url')

/** `own` and `salt` are new for every message. They can be given only to test against the example in the RFC. */
export function seal(text: string, to: Pick<Browser, 'p256dh' | 'auth'>, own?: Buffer, salt = randomBytes(16)) {
  const k = createECDH('prime256v1')
  if (own) k.setPrivateKey(own); else k.generateKeys()
  const theirs = b64(to.p256dh), mine = k.getPublicKey(), one = Buffer.from([1])
  const ikm = hmac(hmac(b64(to.auth), k.computeSecret(theirs)), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, mine, one])), prk = hmac(salt, ikm)
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16), nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12)
  const c = createCipheriv('aes-128-gcm', cek, nonce), size = Buffer.alloc(4)
  size.writeUInt32BE(4096)
  return Buffer.concat([salt, size, Buffer.from([mine.length]), mine, c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()])
}

/** Returns false if the browser is gone for good. */
export async function sendWebPush(to: Browser, message: object, contact: string): Promise<boolean> {
  const { pub, key } = keys(), part = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url')
  const head = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(to.token).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contact })}`
  const jwt = `${head}.${signature('sha256', Buffer.from(head), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`
  const r = await fetch(to.token, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000), headers: { 'content-type': 'application/octet-stream', 'content-encoding': 'aes128gcm', ttl: '3600', urgency: 'high', authorization: `vapid t=${jwt}, k=${pub.toString('base64url')}` }, body: new Uint8Array(seal(JSON.stringify(message), to)) })
  if ([403, 404, 410].includes(r.status)) return false
  if (!r.ok) throw new Error(`Browser push ${r.status}`)
  return true
}
