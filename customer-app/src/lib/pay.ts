/** Razorpay's own checkout. Card and UPI details are typed there and never reach Washinton. */
import { ApiError, call } from './api'
interface Checkout { keyId: string; orderId: string; amount: number; currency: string; description: string; prefill: { name: string; contact: string; email: string } }
interface Paid { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }
declare global { interface Window { Razorpay?: new (o: object) => { open: () => void } } }
export type Outcome = 'Closed' | 'Paid' | 'To check' | 'Waiting'

const script = () => new Promise<void>((done, fail) => {
  if (window.Razorpay) return done()
  const s = document.createElement('script')
  s.src = 'https://checkout.razorpay.com/v1/checkout.js'
  s.onload = () => done(); s.onerror = () => { s.remove(); fail(new ApiError('The payment page could not open. Check your connection and try again.')) }
  document.head.append(s)
})
/** `Waiting` means the money may have left the customer, but the server does not know yet. It finds out by itself. */
export async function payInvoice(id: string, checking: () => void): Promise<Outcome> {
  const [c] = await Promise.all([call<Checkout>('POST', `/customer/invoices/${id}/pay`), script()])
  return new Promise((done) => {
    new window.Razorpay!({
      key: c.keyId, order_id: c.orderId, amount: c.amount, currency: c.currency, name: 'Washinton', description: c.description, prefill: c.prefill, theme: { color: '#1f5fae' },
      modal: { ondismiss: () => done('Closed') },
      handler: (r: Paid) => { checking(); call<{ status: Outcome }>('POST', '/payments/online/confirm', { orderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature }).then((x) => done(x.status), () => done('Waiting')) },
    }).open()
  })
}
