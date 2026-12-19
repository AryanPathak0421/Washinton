import { Circle, LockKeyhole } from 'lucide-react'
import { z } from 'zod'
import { EntityForm, type FieldDef } from '@/components/data/EntityForm'
import { useFeedback } from '@/components/ui/overlay'
import { Button, Card, Notice } from '@/components/ui/primitives'
import { StatusBadge } from '@/components/ui/status'
import { useCan, useRecord } from '@/hooks/useData'
import { Page } from '@/layouts/Page'
import { saveIntegration } from '@/services/platform.service'
import type { Integration } from '@/types'
import { dateTime } from '@/utils/format'

const url = z.url('Enter a full address starting with https://').refine((v) => v.startsWith('https://'), 'Use an https:// address.')
interface Config { id: Integration['id']; intro: string; fields: FieldDef[]; secrets: string[]; checklist: string[] }
function IntegrationPage({ c }: { c: Config }) {
  const it = useRecord('integrations', c.id)!, can = useCan(), { toast } = useFeedback(), edit = can('Integrations', 'edit')
  return (
    <Page description={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={it.status} />{it.updatedAt ? `Saved ${dateTime(it.updatedAt)}` : c.intro}</span>}>
      <Notice>This screen prepares the configuration only. Nothing connects to {it.name} until the backend is in place.</Notice>
      <div className="grid items-start gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Configuration">
          <EntityForm fields={c.fields.map((f) => ({ ...f, disabled: !edit }))} defaults={it.values} onSubmit={(v) => { saveIntegration(c.id, Object.fromEntries(c.fields.map((f) => [f.name, String(v[f.name] ?? '')]))); toast('Configuration saved.') }}>
            <div className="rounded-lg border bg-canvas p-4"><p className="flex items-center gap-2 font-medium"><LockKeyhole className="size-4 text-brand-700" aria-hidden />Kept out of this screen</p><p className="mt-1 text-[13px] text-ink-mute">{c.secrets.join(', ')}. Add these to the server’s secret storage. Never put them in a browser form.</p></div>
            {edit && <div className="flex flex-wrap justify-end gap-2"><Button disabled title="Available after the backend is connected">Test connection</Button><Button type="submit" variant="primary">Save configuration</Button></div>}
          </EntityForm>
        </Card>
        <Card title="Before launch"><ul className="space-y-2.5">{c.checklist.map((x) => <li key={x} className="flex items-start gap-2.5"><Circle className="mt-0.5 size-4 shrink-0 text-ink-mute" aria-hidden />{x}</li>)}</ul></Card>
      </div>
    </Page>
  )
}
export const WhatsAppConfig = () => <IntegrationPage c={{ id: 'whatsapp', intro: 'Provider not chosen yet', secrets: ['Access token', 'App secret', 'Webhook verify token'], fields: [{ name: 'provider', label: 'Provider', placeholder: 'To be confirmed' }, { name: 'number', label: 'Business number', type: 'tel', required: true }, { name: 'accountId', label: 'Business account ID', required: true }, { name: 'phoneId', label: 'Phone number ID', required: true }, { name: 'webhook', label: 'Webhook address', schema: url, wide: true, placeholder: 'https://' }, { name: 'language', label: 'Default template language', type: 'select', options: ['English', 'Malayalam'] }, { name: 'retries', label: 'Retry limit', type: 'number', min: 0, max: 10, step: 1 }], checklist: ['Choose the provider', 'Verify Washinton’s business number', 'Get message templates approved', 'Verify webhook signatures on the server', 'Record customer consent'] }} />
export const PaymentConfig = () => <IntegrationPage c={{ id: 'payment', intro: 'Provider not chosen yet', secrets: ['Secret key', 'Webhook signing secret'], fields: [{ name: 'provider', label: 'Provider', placeholder: 'To be confirmed' }, { name: 'merchantId', label: 'Merchant account ID', required: true }, { name: 'mode', label: 'Mode', type: 'select', options: ['Test', 'Live'], required: true }, { name: 'publicKey', label: 'Public key ID', help: 'The publishable ID only, never the secret key.', schema: z.string().refine((v) => !/secret|^sk_/i.test(v), 'This looks like a secret key. Enter the public key ID.') }, { name: 'callback', label: 'Callback address', schema: url, wide: true, placeholder: 'https://' }, { name: 'settlement', label: 'Settlement account label', help: 'A Washinton business account. Do not enter the account number.', wide: true }], checklist: ['Choose the gateway', 'Use hosted payment pages, so card data never reaches Washinton', 'Verify payment webhooks on the server', 'Make callbacks safe to repeat', 'Reconcile settlements daily'] }} />
export const MapsConfig = () => <IntegrationPage c={{ id: 'maps', intro: 'Project not set up yet', secrets: ['Server API key'], fields: [{ name: 'project', label: 'Cloud project ID', required: true }, { name: 'region', label: 'Region', type: 'select', options: ['India'], required: true }, { name: 'domains', label: 'Allowed website domains', type: 'textarea', help: 'The browser key must be restricted to these.' }, { name: 'quota', label: 'Daily request limit', type: 'number', min: 1, step: 1 }, { name: 'alertEmail', label: 'Usage alert email', type: 'email' }, { name: 'mismatch', label: 'When PIN and map boundary disagree', type: 'textarea', placeholder: 'Not decided', help: 'This rule is still to be confirmed by the business.' }], checklist: ['Create the project and billing account', 'Turn on address lookup, maps and distance services', 'Restrict keys by domain and app', 'Draw city coverage boundaries', 'Set usage alerts'] }} />
