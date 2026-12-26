import { sign } from '../auth/crypto.js'

/** The panel's page for one quotation (q) or invoice (i). Anyone with the link can open it, so it is given only to that customer. */
export const customerPath = (kind: 'q' | 'i', id: string) => `/${kind}/${id}.${sign(`${kind} link`, id)}`
/** The same with the web address, for messages. Without PUBLIC_URL the message still reads well. */
export const customerLink = (kind: 'q' | 'i', id: string) => (process.env.PUBLIC_URL ? process.env.PUBLIC_URL.replace(/\/$/, '') + customerPath(kind, id) : 'our team will call you')
