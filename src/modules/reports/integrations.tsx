import { hasMaps } from '@shared/maps'
import { Circle } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button, Card, Notice } from '@/components/ui/primitives'
import { StatusBadge } from '@/components/ui/status'
import { useCan } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { useSession } from '@/services/session'

interface Config { status: string; connected?: boolean; now: string; without: string; checklist: string[]; children?: ReactNode }
/** Accounts and keys are set on the server only. This screen shows what is connected, never the secrets. */
function IntegrationPage({ status, connected, now, without, checklist, children }: Config) {
  return (
    <Page description={<StatusBadge status={connected ? 'Active' : 'Pending'} label={status} />}>
      <Notice tone={connected ? 'success' : 'warning'}>{now}</Notice>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Card title={connected ? 'If it stops working' : 'How work continues until then'}><p className="text-ink-soft">{without}</p></Card>
        <Card title={connected ? 'Keep in place' : 'Before launch'}><ul className="space-y-2.5">{checklist.map((x) => <li key={x} className="flex items-start gap-2.5"><Circle className="mt-0.5 size-4 shrink-0 text-ink-mute" aria-hidden />{x}</li>)}</ul></Card>
      </div>
      {children}
      <p className="text-[13px] text-ink-mute">Accounts and secret keys are set on the server. They are never entered or shown in this panel.</p>
    </Page>
  )
}
export function WhatsAppConfig() {
  const { whatsappConnected } = useSession()
  return <IntegrationPage connected={whatsappConnected} status={whatsappConnected ? 'Connected' : 'Not connected'} now={whatsappConnected ? 'The server has a WhatsApp Business account. Customer messages are sent through it.' : 'The server has no WhatsApp Business account yet, so no message reaches a customer.'} without="Customer Care calls the customer. Staff copy the quotation or invoice link and send it themselves, and a delivery OTP can be read out by phone. Customers cannot sign in to the app, because the sign-in code comes by WhatsApp." checklist={['Verify Washinton’s business number', 'Get every message template approved by WhatsApp', 'Set the account details on the server', 'Record each customer’s consent']} />
}
export function PaymentConfig() {
  const { onlinePayments: on } = useSession(), can = useCan()
  return <IntegrationPage connected={on} status={on ? 'Connected' : 'Not connected'} now={on ? 'Customers can pay an issued invoice from its link or the customer app. The payment is recorded by itself.' : 'The server has no Razorpay account yet, so customers cannot pay online.'} without="Staff take cash, UPI and card payments as usual and record each one on the invoice with its reference." checklist={['Complete Washinton’s Razorpay account and bank details', 'Set the key, secret and webhook secret on the server', 'Add the webhook address in the Razorpay dashboard', 'Compare settlements with the bank every day']}>{can('Billing') && <Button to="/finance/online">See online payments</Button>}</IntegrationPage>
}
export const MapsConfig = () => <IntegrationPage connected={hasMaps} status={hasMaps ? 'Key set' : 'No key'} now={hasMaps ? 'Maps with stops and riders, address search and travel times are on in the panel and the apps. Google bills the account that owns the key.' : 'This site was built without a Google Maps key. The panel and the apps show links to Google Maps instead of maps.'} without="The written address and the Directions link always work. Coverage is checked by PIN code, not by the map." checklist={['Limit the key to your own site addresses in Google Cloud', 'Allow only Maps JavaScript, Places (New), Geocoding and Routes', 'Set a daily quota and a budget alert', 'Set VITE_GOOGLE_MAPS_KEY where the site is built']} />
