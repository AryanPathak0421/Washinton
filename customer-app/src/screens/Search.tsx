import { CalendarPlus, LifeBuoy, MapPin, MessageSquareWarning, ReceiptIndianRupee, Search as Glass, SearchX, Shirt, Wallet, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { ServiceArt } from '@/components/ServiceArt'
import { Empty, Page, Row, Rows } from '@/components/ui'
import { useApi } from '@/lib/api'
import type { About } from '@/lib/types'
import { serviceHint } from '@/lib/words'

/** What people call their things, so that “saree” finds dry cleaning. */
const WORDS: Record<string, string> = {
  'Wash & Fold': 'laundry daily clothes t-shirt tshirt jeans socks inner wear night wear', 'Wash & Iron': 'laundry shirt trousers pants kurta uniform office wear press', 'Dry Clean': 'suit blazer coat jacket saree sari silk lehenga sherwani gown dress wool sweater shawl',
  'Steam Iron': 'press ironing shirt saree sari kurta', 'Shoe Care': 'shoes sneakers boots sandals leather', 'Home Linen': 'bedsheet bed sheet curtain blanket towel pillow quilt duvet cover sofa carpet',
}
const SCREENS: [string, string, LucideIcon, string][] = [
  ['Book a pickup', '/book', CalendarPlus, 'new order collect rider'], ['Your orders', '/orders', Shirt, 'track status delivery'], ['Bills', '/bills', ReceiptIndianRupee, 'pay payment invoice due'],
  ['Prepaid balance', '/account/prepaid', Wallet, 'wallet money'], ['Addresses', '/account/addresses', MapPin, 'home office location'], ['Report a problem', '/complaints', MessageSquareWarning, 'complaint damage missing stain refund'], ['Help', '/help', LifeBuoy, 'call contact support phone'],
]
export function Search() {
  const { data: about } = useApi<About>('/customer/about'), [text, setText] = useState(''), asked = text.toLowerCase().split(/[\s&]+/).filter(Boolean)
  const fits = (...said: string[]) => { const all = said.join(' ').toLowerCase(); return asked.every((w) => all.includes(w)) }
  const services = (about?.services ?? []).filter((s) => fits(s, serviceHint(s), WORDS[s] ?? '')), screens = asked.length ? SCREENS.filter(([name, , , words]) => fits(name, words)) : []
  return (
    <Page title="Search" back="/">
      <div className="relative"><Glass className="absolute top-1/2 left-4 size-5 -translate-y-1/2 text-ink-mute" aria-hidden /><input autoFocus type="search" enterKeyHint="search" aria-label="Search for a service" placeholder="Saree, shoes, curtains…" value={text} onChange={(e) => setText(e.target.value)} className="h-13 w-full rounded-full border border-line-strong bg-white pr-4 pl-12 focus:border-brand-500 focus:outline-2 focus:outline-offset-0 focus:outline-brand-200" /></div>
      <div role="status" className="sr-only">{asked.length ? `${services.length + screens.length} found` : ''}</div>
      {services.length > 0 && <Rows>{services.map((s) => <Row key={s} to={`/book?service=${encodeURIComponent(s)}`} title={<span className="flex items-center gap-3"><ServiceArt of={s} className="size-11 shrink-0" /><span><span className="block">{s}</span><span className="block text-sm font-normal text-ink-mute">{serviceHint(s)}</span></span></span>} />)}</Rows>}
      {screens.length > 0 && <Rows>{screens.map(([name, to, icon]) => <Row key={to} icon={icon} title={name} to={to} />)}</Rows>}
      {about && asked.length > 0 && !services.length && !screens.length && <Empty icon={SearchX} title="Nothing found">Try the name of a piece of clothing, or call us from Help.</Empty>}
    </Page>
  )
}
