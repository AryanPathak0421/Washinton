/** How the laundry's own steps are told to a customer. */
import { BedDouble, Footprints, Shirt, Sparkles, WashingMachine, Wind, type LucideIcon } from 'lucide-react'
import type { Complaint, Event, Order, OrderStatus, Pickup, PickupStatus } from './types'

export type Tone = 'blue' | 'green' | 'amber' | 'red' | 'grey'
const SERVICES: Record<string, [LucideIcon, string]> = {
  'Wash & Fold': [WashingMachine, 'Everyday clothes, folded'], 'Wash & Iron': [Shirt, 'Washed and pressed'], 'Dry Clean': [Sparkles, 'Suits, silks, delicates'],
  'Steam Iron': [Wind, 'Only pressing'], 'Shoe Care': [Footprints, 'Cleaned by hand'], 'Home Linen': [BedDouble, 'Sheets, curtains, towels'],
}
export const serviceIcon = (s: string) => SERVICES[s]?.[0] ?? Shirt
/** Each service keeps its own colour everywhere in the app. */
const TINTS: Record<string, string> = { 'Wash & Fold': 'bg-sky-100 text-sky-800', 'Wash & Iron': 'bg-brand-100 text-brand-700', 'Dry Clean': 'bg-violet-100 text-violet-800', 'Steam Iron': 'bg-orange-100 text-orange-800', 'Shoe Care': 'bg-emerald-100 text-emerald-800', 'Home Linen': 'bg-rose-100 text-rose-800' }
export const serviceTint = (s: string) => TINTS[s] ?? 'bg-brand-100 text-brand-700'
export const serviceHint = (s: string) => SERVICES[s]?.[1] ?? ''

export const atHome = (o: Order) => o.fulfilment === 'Home Delivery'
export function orderState(o: Order): { text: string; tone: Tone } {
  switch (o.status) {
    case 'Received': return { text: 'With us, being checked', tone: 'blue' }
    case 'Awaiting Approval': return o.needsApproval ? { text: 'Waiting for your approval', tone: 'amber' } : { text: 'Approved, cleaning is next', tone: 'blue' }
    case 'In process': return { text: 'Being cleaned', tone: 'blue' }
    case 'Ready': return { text: atHome(o) ? 'Ready, delivery is next' : 'Ready to collect', tone: 'green' }
    case 'Out for Delivery': return { text: 'On the way to you', tone: 'green' }
    case 'Delivered': return { text: atHome(o) ? 'Delivered' : 'Collected', tone: 'grey' }
    case 'Returned Unprocessed': return { text: 'Returned without cleaning', tone: 'grey' }
    case 'Cancelled': return { text: 'Cancelled', tone: 'red' }
  }
}
export function orderSteps(o: Order) {
  const names: [OrderStatus, string][] = [['Received', 'Received'], ['Awaiting Approval', 'Approval'], ['In process', 'Cleaning'], ['Ready', 'Ready'], ...(atHome(o) ? [['Out for Delivery', 'On the way'] as [OrderStatus, string]] : []), ['Delivered', atHome(o) ? 'Delivered' : 'Collected']]
  return { names: names.map(([, n]) => n), at: names.findIndex(([s]) => s === o.status) + (o.status === 'Awaiting Approval' && !o.needsApproval ? 1 : 0), stopped: o.status === 'Cancelled' || o.status === 'Returned Unprocessed' }
}
const PICKUP: Record<PickupStatus, [string, Tone]> = {
  Requested: ['Pickup booked', 'blue'], Assigned: ['Pickup confirmed', 'blue'], 'On the way': ['Rider is on the way', 'green'], 'Picked up': ['Collected', 'green'],
  'Handed over at Hub': ['Reached us', 'grey'], 'Failed attempt': ['We could not collect it', 'red'], Cancelled: ['Cancelled', 'red'],
}
export const pickupState = (p: Pickup) => ({ text: PICKUP[p.status][0], tone: PICKUP[p.status][1] })
export const PICKUP_STEPS = ['Booked', 'Confirmed', 'On the way', 'Collected']
export const pickupStep = (p: Pickup) => ['Requested', 'Assigned', 'On the way', 'Picked up', 'Handed over at Hub'].indexOf(p.status)

export const complaintState = (c: Complaint): { text: string; tone: Tone } => (c.status === 'Open' ? { text: 'We are looking into it', tone: 'blue' } : c.status === 'Answered' ? { text: 'We answered', tone: 'amber' } : { text: 'Closed', tone: 'grey' })

/** null leaves an inside step out. */
const TITLES: [RegExp, string | null][] = [
  [/QR labels|count corrected|→|Dispatched|linked order|^Packing$|^Rider reassigned/, null], [/^Pickup requested/, 'Pickup booked'], [/^Rider assigned/, 'Pickup confirmed'],
  [/^Received at Spoke for collection/, 'Ready at the store'], [/^Received at/, 'Received by Washinton'], [/^Quotation sent/, 'Quotation sent to you'], [/^New quotation needed/, 'Price is being updated'],
  [/^(In Production|Processing started)/, 'Cleaning started'], [/^Quality Control/, 'Quality check'], [/held for clarification/, 'One item is on hold'], [/^Held garment released/, 'The item on hold was cleared'],
  [/^Quotation rejected/, 'You rejected the quotation'], [/^Picked up for delivery/, 'Out for delivery'], [/^Delivered/, 'Delivered'], [/^Fulfilment changed/, 'Delivery choice changed'],
]
export function events(list: Event[] = []) {
  const seen: Event[] = []
  for (const e of list) {
    const t = TITLES.find(([r]) => r.test(e.title)), title = t ? t[1] : e.title
    if (title && seen.at(-1)?.title !== title) seen.push({ at: e.at, title })
  }
  return seen.reverse()
}
