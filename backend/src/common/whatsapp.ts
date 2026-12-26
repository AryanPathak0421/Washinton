/** One message through Meta's WhatsApp Cloud API. It sends only wording that WhatsApp has approved, as a template. */
export const whatsappConnected = () => !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID)
/** Trying again will not help. */
export class Refused extends Error {}
/** An event named "Order ready" needs an approved template named order_ready with the same fields. */
export async function sendWhatsApp(to: string, event: string, values: string[], otp?: string | null) {
  const text = (v: string) => ({ type: 'text', text: v })
  const components = otp
    ? [{ type: 'body', parameters: [text(otp)] }, { type: 'button', sub_type: 'url', index: '0', parameters: [text(otp)] }]
    : values.length ? [{ type: 'body', parameters: values.map(text) }] : []
  const r = await fetch(`${process.env.WHATSAPP_API_URL || 'https://graph.facebook.com/v23.0'}/${process.env.WHATSAPP_PHONE_ID}/messages`, {
    method: 'POST', signal: AbortSignal.timeout(15_000), headers: { authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name: event.toLowerCase().replace(/\W+/g, '_'), language: { code: process.env.WHATSAPP_LANGUAGE || 'en' }, components } }),
  })
  if (r.ok) return
  const why = `WhatsApp ${r.status}: ${((await r.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ?? 'no details'}`
  throw r.status < 500 && r.status !== 429 ? new Refused(why) : new Error(why)
}
