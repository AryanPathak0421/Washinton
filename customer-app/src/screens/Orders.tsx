import { Shirt } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { orderAction, OrderTag, PickupTag } from '@/components/tag'
import { Button, Choice, Empty, Loading, Page } from '@/components/ui'
import { useApi } from '@/lib/api'
import type { List, Order, Pickup } from '@/lib/types'

type View = 'open' | 'past'
export function Orders() {
  const [search, setSearch] = useSearchParams(), view: View = search.get('view') === 'past' ? 'past' : 'open', [limit, setLimit] = useState(20)
  const orders = useApi<List<Order>>(`/customer/orders?open=${view === 'open'}&limit=${limit}`, view === 'open' ? 60 : undefined), pickups = useApi<List<Pickup>>(`/customer/pickups?open=${view === 'open'}&limit=50`, view === 'open' ? 60 : undefined)
  // A pickup that became an order is shown as that order. What waits for the customer comes first.
  const list = [...(pickups.data?.rows.filter((p) => !p.orderId) ?? []).map((p) => ({ first: false, at: p.createdAt, el: <PickupTag key={p.id} p={p} /> })), ...(orders.data?.rows ?? []).map((o) => ({ first: !!orderAction(o), at: o.createdAt, el: <OrderTag key={o.id} o={o} steps={view === 'open'} /> }))].sort((a, b) => Number(b.first) - Number(a.first) || b.at.localeCompare(a.at))
  return (
    <Page title="Orders">
      <Choice<View> label="Show" className="*:flex-1" options={[{ value: 'open', label: 'In progress' }, { value: 'past', label: 'Past' }]} value={view} onValue={(v) => setSearch(v === 'past' ? { view: v } : {}, { replace: true })} />
      {!orders.data || !pickups.data ? <Loading error={orders.error ?? pickups.error} retry={() => { void orders.reload(); void pickups.reload() }} /> : list.length ? <>{list.map((x) => x.el)}{orders.data.total > orders.data.rows.length && <Button look="plain" className="w-full" onClick={() => setLimit(limit + 20)}>Show older orders</Button>}</>
        : view === 'open' ? <Empty icon={Shirt} title="Nothing in progress" action={<Button to="/book">Book a pickup</Button>}>Your clothes are all with you.</Empty> : <Empty icon={Shirt} title="No past orders yet">Finished orders are kept here.</Empty>}
    </Page>
  )
}
