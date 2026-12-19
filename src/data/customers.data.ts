import type { Address, Customer, Enquiry, Fulfilment, IntakeRoute, Order, OrderStage, PickupRequest, PickupStatus, Quotation, TimelineEvent } from '@/types'
import { createRandom, daysAgo, demoMobile, hoursAgo, hoursAhead, pad, shift } from './seed-utils'

const r = createRandom(20261)

export const SERVICE_NAMES: string[] = ['Wash & Fold', 'Wash & Iron', 'Dry Clean', 'Steam Iron', 'Shoe Care', 'Home Linen']
export const GARMENT_TYPES: string[] = ['Shirt', 'Trousers', 'Saree', 'Kurta', 'Blazer', 'Mundu', 'Bedsheet', 'Curtain', 'T-shirt', 'Dress', 'Jacket', 'Towel']

const LOCALITIES: Record<string, [string, string][]> = {
  koc: [['Ernakulam South', '682016'], ['Kadavanthra', '682020'], ['Edappally', '682024'], ['Kakkanad', '682030'], ['Fort Kochi', '682001'], ['Kalamassery', '682036']],
  tvm: [['Palayam', '695001'], ['Kowdiar', '695003'], ['Medical College', '695011'], ['Kazhakuttam', '695582']],
  koz: [['Mananchira', '673001'], ['Nadakkavu', '673004'], ['Beypore Road', '673016']],
}
const HUB: Record<string, string> = { koc: 'koc-hub', tvm: 'tvm-hub', koz: 'koz-hub' }
const SPOKES: Record<string, string[]> = { koc: ['koc-s1', 'koc-s2'], tvm: ['tvm-s1'], koz: [] }
const RIDERS: Record<string, string[]> = { koc: ['e11', 'e12'], tvm: ['e13'], koz: ['e14'] }
const CODE: Record<string, string> = { koc: 'KOC', tvm: 'TVM', koz: 'KOZ' }
const CITY_MIX = ['koc', 'koc', 'tvm', 'koc', 'koz', 'koc', 'tvm']
const emailOf = (name: string) => `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`

const retailNames = ['Ananya Varma', 'Rahul Nambiar', 'Sneha George', 'Imran Sheikh', 'Kavya Ramesh', 'Joel Abraham', 'Priya Shenoy', 'Adarsh Pillai', 'Neethu Chandran', 'Faizal Rahman', 'Lakshmi Iyer', 'Deepak Warrier', 'Riya Paul', 'Harikrishnan S', 'Amina Yusuf', 'Vivek Kurian', 'Gayathri Mohan', 'Sajan Philip', 'Maya Unni', 'Tarun Bhat', 'Elsa Jacob', 'Naveen Rao', 'Shalini Dev', 'Bilal Kareem', 'Parvathy Nair', 'Christy Antony', 'Manoj Vasu', 'Irene Dsouza']
const b2bNames: [string, string][] = [['Backwater Suites', 'Leena Cherian'], ['Harbourline Hotel', 'Prakash Menon'], ['Cedar Dental Clinic', 'Asha Roy'], ['Northgate Fitness', 'Kiran Baby'], ['Palm Court Residency', 'Sunil Mathew'], ['Tidewater Restaurant', 'Rekha Nair']]

export const customers: Customer[] = [
  ...retailNames.map((name, i): Customer => ({
    id: `c${i + 1}`, code: `CUS-${pad(i + 1)}`, name, type: 'Retail', mobile: demoMobile(400 + i), altMobile: i % 5 === 0 ? demoMobile(700 + i) : '', email: i % 4 === 3 ? '' : emailOf(name),
    source: r.pick(['Customer PWA', 'Customer PWA', 'Store Panel', 'Customer Care'] as const),
    status: i === 9 ? 'Under review' : i === 23 ? 'Blacklisted' : 'Active',
    flagReason: i === 9 ? 'Three pickup attempts failed with no response.' : i === 23 ? 'Repeated false pickup requests. Authorised by the Owner.' : '',
    createdAt: daysAgo(r.int(4, 280)), prepaidBalance: i % 6 === 2 ? r.int(4, 30) * 100 : 0, loyaltyPoints: r.int(0, 420), whatsappConsent: i % 7 !== 4,
  })),
  ...b2bNames.map(([name, contactPerson], i): Customer => ({
    id: `b${i + 1}`, code: `CUS-${pad(101 + i)}`, name, type: 'B2B', mobile: demoMobile(800 + i), altMobile: '', email: `accounts@${name.toLowerCase().replace(/[^a-z]+/g, '')}.example.com`, source: 'Store Panel', status: 'Active', flagReason: '',
    createdAt: daysAgo(r.int(60, 290)), prepaidBalance: 0, loyaltyPoints: 0, whatsappConsent: true,
    b2b: { gstin: `DEMO-GSTIN-${pad(i + 1, 2)}`, contactPerson, creditLimit: r.int(3, 10) * 5000, paymentTermsDays: r.pick([15, 30]), billingCycle: r.pick(['Monthly', 'Fortnightly']) },
  })),
]

const LABELS = ['Home', 'Office'] as const
const PREMISES = ['Lake View', 'Green Park', 'Temple Road', 'Church Street', 'Skyline Towers', 'Market Lane']
export const addresses: Address[] = customers.flatMap((c, i) => {
  const count = c.type === 'B2B' || i % 3 === 0 ? 2 : 1
  return Array.from({ length: count }, (_, k): Address => {
    const cityId = k === 1 && i % 2 === 0 ? r.pick(['tvm', 'koz']) : CITY_MIX[i % CITY_MIX.length]
    const [locality, pin] = r.pick(LOCALITIES[cityId])
    return { id: `a-${c.id}-${k}`, customerId: c.id, label: c.type === 'B2B' ? 'Office' : LABELS[k], line: `${r.pick(['Flat', 'House', 'Villa', 'Unit'])} ${r.int(1, 90)}, ${r.pick(PREMISES)}`, locality, pin, cityId, isDefault: k === 0 }
  })
})

/* ---------- Orders ---------- */
const repeat = (stage: OrderStage, n: number) => Array<OrderStage>(n).fill(stage)
const ACTIVE: OrderStage[] = [
  ...repeat('Received at Spoke', 3), ...repeat('In Transit to Hub', 2), ...repeat('Inspection', 5), ...repeat('Awaiting Approval', 4),
  ...repeat('In Production', 11), ...repeat('Quality Control', 5), ...repeat('Packing', 4), ...repeat('Ready', 8), ...repeat('Out for Delivery', 3),
]
const STAGE_HOURS: Partial<Record<OrderStage, [number, number]>> = {
  'Received at Spoke': [2, 7], 'In Transit to Hub': [5, 12], Inspection: [3, 18], 'Awaiting Approval': [10, 30], 'In Production': [20, 50], 'Quality Control': [36, 60], Packing: [44, 66], Ready: [50, 84], 'Out for Delivery': [60, 90],
}
const rankOf = (s: OrderStage) => ACTIVE.indexOf(s)
const activeCustomers = customers.filter((c) => c.status === 'Active')

export const orders: Order[] = []
export const pickups: PickupRequest[] = []
export const quotations: Quotation[] = []

const TOTAL = 860
for (let i = 0; i < TOTAL; i++) {
  const active: OrderStage | undefined = ACTIVE[i]
  const spokeStage = active === 'Received at Spoke' || active === 'In Transit to Hub'
  let customer = r.pick(activeCustomers)
  let address = addresses.find((a) => a.customerId === customer.id && a.isDefault)!
  while (spokeStage && !SPOKES[address.cityId].length) {
    customer = r.pick(activeCustomers)
    address = addresses.find((a) => a.customerId === customer.id && a.isDefault)!
  }
  const cityId = address.cityId
  const spokes = SPOKES[cityId]
  const routes: IntakeRoute[] = spokes.length ? ['Home Pickup', 'Home Pickup', 'Home Pickup', 'Hub Walk-in', 'Spoke Walk-in'] : ['Home Pickup', 'Home Pickup', 'Hub Walk-in']
  const intake: IntakeRoute = spokeStage ? 'Spoke Walk-in' : r.pick(routes)
  const receiving = intake === 'Spoke Walk-in' ? r.pick(spokes) : HUB[cityId]
  const range = active ? STAGE_HOURS[active]! : [96, 2160]
  const age = active ? r.int(range[0] * 10, range[1] * 10) / 10 : 96 + ((i - ACTIVE.length) / (TOTAL - ACTIVE.length)) * 2040 + r.int(0, 10)
  const createdAt = hoursAgo(age)
  const stage: OrderStage = active ?? (i % 47 === 0 ? 'Returned Unprocessed' : 'Delivered')
  const fulfilment: Fulfilment = intake === 'Home Pickup' ? 'Home Delivery' : intake === 'Spoke Walk-in' ? 'Spoke Collection' : r.chance(0.5) ? 'Hub Collection' : 'Home Delivery'
  const n = 2400 - i
  const id = `o${n}`
  const garmentCount = customer.type === 'B2B' ? r.int(12, 20) : r.int(3, 8)
  const weightKg = Math.round(garmentCount * (0.35 + r.next() * 0.35) * 10) / 10
  const services = Array.from(new Set([r.pick(SERVICE_NAMES.slice(0, 4)), ...(r.chance(0.35) ? [r.pick(SERVICE_NAMES)] : [])]))
  // Line quantities always add up to the garment count.
  const lineCount = Math.min(r.int(2, 4), garmentCount)
  const lines = Array.from({ length: lineCount }, (_, k) => ({
    garment: GARMENT_TYPES[(n + k * 3) % GARMENT_TYPES.length], service: services[k % services.length],
    qty: Math.floor(garmentCount / lineCount) + (k < garmentCount % lineCount ? 1 : 0), amount: r.int(8, 42) * 10 * (customer.type === 'B2B' ? 3 : 1),
  }))
  const amount = lines.reduce((s, l) => s + l.amount, 0)
  const estimate = Math.round((amount * 0.9) / 10) * 10
  const closed = stage === 'Delivered' || stage === 'Returned Unprocessed'
  const closedAt = closed ? shift(createdAt, r.int(50, 92)) : null
  const paid = stage === 'Returned Unprocessed' ? 0
    : customer.type === 'B2B' ? (closed && age > 800 ? amount : 0)
      : stage === 'Delivered' ? amount
        : stage === 'Ready' || stage === 'Out for Delivery' ? (r.chance(0.3) ? amount : r.chance(0.3) ? Math.round(amount / 20) * 10 : 0) : 0
  const rank = active ? rankOf(active) : 99

  let pickupId: string | null = null
  const timeline: TimelineEvent[] = []
  if (intake === 'Home Pickup') {
    pickupId = `p${n}`
    pickups.push({
      id: pickupId, code: `PU-${CODE[cityId]}-${n + 500}`, customerId: customer.id, addressId: address.id, cityId, hubId: HUB[cityId], spokeId: spokes[0] ?? null, source: r.pick(['Customer PWA', 'Customer PWA', 'Customer Care'] as const), status: 'Handed over at Hub', services,
      scheduledAt: shift(createdAt, -2), createdAt: shift(createdAt, -20), riderId: r.pick(RIDERS[cityId]), orderId: id, bagId: `BAG-${n}`, estWeightKg: weightKg, estAmount: estimate, failReason: '',
      timeline: [{ at: shift(createdAt, -20), title: 'Pickup requested', by: customer.name }, { at: shift(createdAt, -2), title: 'Picked up and weighed', by: 'Rider' }, { at: createdAt, title: 'Handed over at Hub', by: 'Rider' }],
    })
    timeline.push({ at: shift(createdAt, -2), title: 'Collected by rider', by: 'Rider' })
  }
  timeline.push({ at: createdAt, title: intake === 'Spoke Walk-in' ? 'Received at Spoke' : 'Received at Hub', by: 'Store desk' })
  if (intake === 'Spoke Walk-in' && rank >= rankOf('In Transit to Hub')) timeline.push({ at: shift(createdAt, 2), title: 'Dispatched to Hub', by: 'Rider', internal: true })
  if (rank >= rankOf('Awaiting Approval')) timeline.push({ at: shift(createdAt, 5), title: 'Hub inspection completed', by: 'Production desk', internal: true }, { at: shift(createdAt, 6), title: 'Quotation sent', by: 'Store desk' })
  if (rank >= rankOf('In Production') && stage !== 'Returned Unprocessed') timeline.push({ at: shift(createdAt, 9), title: 'Quotation approved', by: customer.name }, { at: shift(createdAt, 10), title: 'Garment QR labels issued', by: 'Production desk', internal: true }, { at: shift(createdAt, 12), title: 'Processing started', by: 'Production desk' })
  if (rank >= rankOf('Packing') && stage !== 'Returned Unprocessed') timeline.push({ at: shift(createdAt, 34), title: 'Quality check passed', by: 'Production desk', internal: true })
  if (rank >= rankOf('Ready') && stage !== 'Returned Unprocessed') timeline.push({ at: shift(createdAt, 42), title: 'Ready', by: 'Production desk' })
  if (stage === 'Returned Unprocessed') timeline.push({ at: closedAt!, title: 'Quotation rejected. Garments returned unprocessed at Washinton’s cost', by: customer.name })
  if (stage === 'Out for Delivery') timeline.push({ at: hoursAgo(1.2), title: 'Picked up for delivery', by: 'Rider' })
  if (stage === 'Delivered') timeline.push({ at: closedAt!, title: fulfilment === 'Home Delivery' ? 'Delivered, OTP verified' : 'Collected by customer', by: fulfilment === 'Home Delivery' ? 'Rider' : 'Store desk' })

  orders.push({
    id, code: `WL-${CODE[cityId]}-${n}`, customerId: customer.id, cityId, hubId: HUB[cityId], receivingLocationId: receiving, pickupId, intake, fulfilment,
    destinationId: fulfilment === 'Home Delivery' ? address.id : receiving,
    stage, services, garmentCount, bagCount: garmentCount > 10 ? 2 : 1, weightKg, amount, paid, createdAt, dueAt: shift(createdAt, 72), closedAt, locality: address.locality, pin: address.pin,
    cancelRequest: i === 20 ? 'Customer asked to cancel. Declined: garments already in production.' : '', linkedOrderId: null, timeline,
  })

  if (rank >= rankOf('Awaiting Approval') && i < 60) {
    const decided = stage !== 'Awaiting Approval'
    const revised = i % 9 === 4
    if (revised) quotations.push({ id: `q${n}-1`, code: `QT-${n}-V1`, orderId: id, customerId: customer.id, cityId, version: 1, status: 'Superseded', lines: lines.map((l, k) => (k ? l : { ...l, amount: l.amount + 120 })), total: amount + 120, riderEstimate: estimate, changeReason: 'Stain treatment removed at customer request.', createdAt: shift(createdAt, 5), decidedAt: null, channel: null, recordedBy: '' })
    const channel = decided ? r.pick(['Customer PWA', 'Secure WhatsApp link', 'Customer Care (verbal)'] as const) : null
    quotations.push({
      id: `q${n}`, code: `QT-${n}-V${revised ? 2 : 1}`, orderId: id, customerId: customer.id, cityId, version: revised ? 2 : 1, status: stage === 'Returned Unprocessed' ? 'Rejected' : decided ? 'Approved' : 'Sent', lines, total: amount, riderEstimate: pickupId ? estimate : null,
      changeReason: i % 4 === 1 ? 'Hub inspection found additional garments.' : '', createdAt: shift(createdAt, 6), decidedAt: decided ? shift(createdAt, 9) : null, channel, recordedBy: channel === 'Customer Care (verbal)' ? 'Divya Krishnan' : '',
    })
  }
}

/* ---------- Open pickup requests: no order exists yet ---------- */
const openPickups: PickupStatus[] = ['Requested', 'Requested', 'Requested', 'Requested', 'Requested', 'Assigned', 'Assigned', 'Assigned', 'Assigned', 'On the way', 'On the way', 'Picked up', 'Picked up', 'Failed attempt', 'Failed attempt', 'Cancelled', 'Cancelled', 'Failed attempt']
const eligible = customers.filter((c) => c.status !== 'Blacklisted')
openPickups.forEach((status, i) => {
  const customer = eligible[(i * 5 + 2) % eligible.length]
  const address = addresses.find((a) => a.customerId === customer.id && a.isDefault)!
  const cityId = address.cityId
  const assigned = status !== 'Requested' && status !== 'Cancelled'
  const scheduledAt = status === 'Requested' || status === 'Assigned' ? hoursAhead(i * 2.1 - 2.5) : hoursAgo(0.5 + i * 0.4)
  const createdAt = hoursAgo(9 + i * 2.3)
  const picked = status === 'Picked up'
  const n = 2980 + i
  pickups.unshift({
    id: `p${n}`, code: `PU-${CODE[cityId]}-${n}`, customerId: customer.id, addressId: address.id, cityId, hubId: HUB[cityId], spokeId: SPOKES[cityId][0] ?? null, source: i % 3 ? 'Customer PWA' : 'Customer Care', status, services: [SERVICE_NAMES[i % 4]], scheduledAt, createdAt,
    riderId: assigned ? RIDERS[cityId][i % RIDERS[cityId].length] : null, orderId: null, bagId: picked ? `BAG-${n}` : null, estWeightKg: picked ? 3.4 + (i % 3) : null, estAmount: picked ? 460 + i * 20 : null,
    failReason: status === 'Failed attempt' ? ['Customer not available', 'Phone not answered', 'Address not found'][i % 3] : status === 'Cancelled' ? 'Cancelled by customer' : '',
    timeline: [
      { at: createdAt, title: 'Pickup requested', by: customer.name },
      ...(assigned ? [{ at: shift(createdAt, 1), title: 'Rider assigned', by: 'Divya Krishnan' }] : []),
      ...(status === 'Failed attempt' ? [{ at: scheduledAt, title: 'Attempt failed', by: 'Rider' }] : []),
      ...(picked ? [{ at: scheduledAt, title: 'Picked up and weighed', by: 'Rider' }] : []),
    ],
  })
})

const enquiryNames = ['Sandeep Varghese', 'Nisha Balan', 'Ameer Suhail', 'Rosmin Biju', 'Ganesh Moorthy', 'Teena Sebastian', 'Yadu Krishna', 'Sabitha Noor', 'Alwin Peter', 'Jyothi Lal', 'Mubarak P', 'Diya Elizabeth', 'Ravi Shankar', 'Hiba Nasrin', 'Kurian Job', 'Anu Sreedhar']
export const enquiries: Enquiry[] = enquiryNames.map((name, i) => {
  const cityId = CITY_MIX[i % CITY_MIX.length]
  const [locality, pin] = r.pick(LOCALITIES[cityId])
  const status = (['New', 'New', 'Follow-up', 'Follow-up', 'Converted', 'Closed'] as const)[i % 6]
  const createdAt = hoursAgo(3 + i * 17)
  return {
    id: `enq-${i + 1}`, code: `ENQ-${pad(220 - i)}`, name, mobile: demoMobile(900 + i), email: i % 2 ? '' : emailOf(name), cityId, locality, pin, services: [SERVICE_NAMES[i % 6]], source: (['Phone call', 'WhatsApp', 'Walk-in', 'Website', 'Referral'] as const)[i % 5], status,
    notes: ['Asked about turnaround for sarees.', 'Wants weekly pickup for a family of four.', 'Asked whether the Hub accepts walk-ins.', 'Interested in corporate linen service.'][i % 4], createdAt,
    nextFollowUpAt: status === 'Follow-up' ? hoursAhead(i * 5 - 14) : null,
    followUps: status === 'New' ? [] : [{ at: shift(createdAt, 2), by: 'Divya Krishnan', note: 'Explained services. Shared an approximate verbal estimate.', nextAt: null }],
  }
})
